'use strict';
const express = require('express');
const { HttpError, handle, idParam } = require('../lib/http');
const { cleanText } = require('../lib/text');
const { requireList, canViewListSql } = require('../services/access');
const { getWorkspaceIdForProject } = require('../services/projectService');
const { getWorkspaceRole, ROLE_ORDER } = require('../middleware/permissions');
const { inTransaction } = require('../services/itemService');
const { removeGoalsOfLists } = require('../services/listScope');
const { nullBus } = require('../realtime/bus');

const KINDS = ['tasks', 'checklist'];
const VISIBILITY = ['workspace', 'private'];

// List row as the client sees it. archived_done counts finished items too old to be in the snapshot.
const DONE_WINDOW_DAYS = 45;
const LIST_SELECT = (user) => `
  SELECT l.id, l.name, l.description, l.user_id AS owner_id, l.project_id, l.kind, l.visibility, l.icon, l.position,
    l.archived, l.created_at, l.updated_at, p.workspace_id,
    (l.user_id = ${user} OR (l.visibility = 'workspace' AND wm.role IN ('owner','admin'))) AS can_manage,
    (l.user_id = ${user} OR (l.visibility = 'workspace' AND wm.role IN ('owner','admin','member'))
      OR EXISTS (SELECT 1 FROM list_shares s WHERE s.list_id = l.id AND s.user_id = ${user} AND s.permission = 'edit')) AS can_edit,
    COALESCE((SELECT json_agg(json_build_object('user_id', s.user_id, 'email', su.email, 'name', su.name, 'permission', s.permission) ORDER BY s.id)
      FROM list_shares s JOIN users su ON su.id = s.user_id WHERE s.list_id = l.id), '[]'::json) AS shares,
    COALESCE((SELECT json_agg(d ORDER BY d.position, d.id) FROM field_defs d WHERE d.list_id = l.id), '[]'::json) AS field_defs,
    (SELECT COUNT(*)::int FROM list_items li WHERE li.list_id = l.id AND li.completed AND li.deleted_at IS NULL
       AND li.completed_at <= NOW() - interval '${DONE_WINDOW_DAYS} days') AS archived_done
  FROM lists l
  LEFT JOIN projects p ON p.id = l.project_id
  LEFT JOIN workspace_members wm ON wm.workspace_id = p.workspace_id AND wm.user_id = ${user}`;

const getList = async (pool, id, userId) => (await pool.query(`${LIST_SELECT('$2')} WHERE l.id = $1`, [id, userId])).rows[0];

async function requireProjectMember(pool, projectId, userId) {
  const wsId = projectId && await getWorkspaceIdForProject(pool, projectId);
  const role = wsId && await getWorkspaceRole(pool, wsId, userId);
  if (!role) throw new HttpError(403, 'No access to that project');
  if (ROLE_ORDER[role] < ROLE_ORDER.member) throw new HttpError(403, 'Guests cannot create or move lists');
  return wsId;
}

// Tell everyone who can see the list; can_edit etc. differ per person, so each client refetches the row.
const announce = (bus, listId) => bus.list(listId, 'list-changed', { id: Number(listId) });

function createRouter(authenticate, pool, bus = nullBus) {
  const router = express.Router();
  router.use(authenticate);

  router.get('/', handle(async (req, res) => {
    const r = await pool.query(`${LIST_SELECT('$1')} WHERE ${canViewListSql('$1')} ORDER BY l.position, l.id`, [req.user.id]);
    res.json(r.rows);
  }));

  router.get('/:id', handle(async (req, res) => {
    const id = idParam(req.params.id);
    await requireList(pool, id, req.user.id);
    res.json(await getList(pool, id, req.user.id));
  }));

  router.post('/', handle(async (req, res) => {
    const b = req.body;
    const name = cleanText(String(b.name ?? ''), 255);
    if (!name) throw new HttpError(400, 'List name is required');
    const kind = b.kind ?? 'tasks';
    const visibility = b.visibility ?? 'workspace';
    if (!KINDS.includes(kind) || !VISIBILITY.includes(visibility)) throw new HttpError(400, 'Invalid list options');
    const wsId = await requireProjectMember(pool, b.project_id, req.user.id);
    const r = await pool.query(
      `INSERT INTO lists (name, description, user_id, project_id, kind, visibility, icon, position)
       VALUES ($1,$2,$3,$4,$5,$6,$7, (SELECT COALESCE(MAX(position),0) + 1024 FROM lists WHERE project_id = $4)) RETURNING id`,
      [name, cleanText(String(b.description ?? ''), 5000), req.user.id, b.project_id, kind, visibility, cleanText(b.icon ?? null, 16)]);
    const id = r.rows[0].id;
    await bus.syncWorkspace(wsId);
    announce(bus, id);
    res.status(201).json(await getList(pool, id, req.user.id));
  }));

  router.put('/:id', handle(async (req, res) => {
    const id = idParam(req.params.id);
    const access = await requireList(pool, id, req.user.id, 'canEdit');
    const b = req.body;
    const set = {};
    if (b.name !== undefined) {
      set.name = cleanText(String(b.name ?? ''), 255);
      if (!set.name) throw new HttpError(400, 'List name is required');
    }
    if (b.description !== undefined) set.description = cleanText(String(b.description ?? ''), 5000);
    if (b.icon !== undefined) set.icon = b.icon === null ? null : cleanText(String(b.icon), 16);
    if (b.position !== undefined) {
      if (!Number.isFinite(b.position)) throw new HttpError(400, 'Invalid position');
      set.position = b.position;
    }
    if (b.kind !== undefined) {
      if (!KINDS.includes(b.kind)) throw new HttpError(400, 'Invalid list type');
      set.kind = b.kind;
    }
    if (b.archived !== undefined) set.archived = Boolean(b.archived);
    if (b.visibility !== undefined && b.visibility !== access.visibility) {
      if (!VISIBILITY.includes(b.visibility)) throw new HttpError(400, 'Invalid visibility');
      const owner = (await pool.query('SELECT user_id FROM lists WHERE id = $1', [id])).rows[0].user_id;
      if (owner !== req.user.id) throw new HttpError(403, 'Only the person who created this list can change who sees it');
      set.visibility = b.visibility;
    }
    const movingProject = b.project_id !== undefined && b.project_id !== access.projectId;
    if (movingProject) {
      const wsId = await requireProjectMember(pool, b.project_id, req.user.id);
      if (wsId !== access.workspaceId) throw new HttpError(400, 'Lists can only move between projects in the same workspace');
      set.project_id = b.project_id;
    }
    const keys = Object.keys(set);
    if (keys.length) {
      await pool.query(
        `UPDATE lists SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = NOW() WHERE id = $1`,
        [id, ...keys.map((k) => set[k])]);
    }
    if (set.visibility) await bus.syncWorkspace(access.workspaceId, { refetch: true });
    announce(bus, id);
    res.json(await getList(pool, id, req.user.id));
  }));

  router.delete('/:id', handle(async (req, res) => {
    const id = idParam(req.params.id);
    const access = await requireList(pool, id, req.user.id, 'isOwner');
    const goals = await inTransaction(pool, async (db) => {
      const removed = await removeGoalsOfLists(db, [id]);
      await db.query('DELETE FROM lists WHERE id = $1', [id]);
      return removed;
    });
    for (const goal of goals) bus.workspace(access.workspaceId, 'entity', { type: 'goals', remove: goal });
    bus.list(id, 'entity', { type: 'lists', remove: id });
    res.json({ success: true });
  }));

  // Sharing one list with someone, inside or outside the workspace.
  router.get('/:id/shares', handle(async (req, res) => {
    const id = idParam(req.params.id);
    await requireList(pool, id, req.user.id);
    res.json((await getList(pool, id, req.user.id)).shares);
  }));

  router.post('/:id/share', handle(async (req, res) => {
    const id = idParam(req.params.id);
    await requireList(pool, id, req.user.id, 'isOwner');
    const permission = req.body.permission ?? 'edit';
    if (!['view', 'edit'].includes(permission)) throw new HttpError(400, 'Invalid permission');
    const email = String(req.body.email || '').trim().toLowerCase();
    const user = (await pool.query('SELECT id FROM users WHERE LOWER(email) = $1', [email])).rows[0];
    // Same message whether or not the account exists.
    if (!user || user.id === req.user.id) throw new HttpError(400, 'Unable to share with that address. They need a CollaborList account first; you can send them a workspace invite link instead.');
    await pool.query(
      `INSERT INTO list_shares (list_id, user_id, permission) VALUES ($1,$2,$3)
       ON CONFLICT (list_id, user_id) DO UPDATE SET permission = $3`, [id, user.id, permission]);
    await bus.syncUsers([user.id], { refetch: true });
    announce(bus, id);
    res.status(201).json(await getList(pool, id, req.user.id));
  }));

  router.delete('/:id/shares/:userId', handle(async (req, res) => {
    const id = idParam(req.params.id);
    const userId = idParam(req.params.userId);
    // Owners can remove anyone; anyone can remove themselves.
    await requireList(pool, id, req.user.id, userId === req.user.id ? 'canView' : 'isOwner');
    await pool.query('DELETE FROM list_shares WHERE list_id = $1 AND user_id = $2', [id, userId]);
    await bus.syncUsers([userId], { refetch: true });
    announce(bus, id);
    res.json({ success: true });
  }));

  return router;
}

module.exports = { createRouter, LIST_SELECT, DONE_WINDOW_DAYS };
