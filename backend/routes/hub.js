'use strict';
// Workspace-level features: snapshot, insights, goals, automations, views, invites, templates, trash, export.
const express = require('express');
const crypto = require('crypto');
const { HttpError, handle, idParam } = require('../lib/http');
const { cleanText, cleanDate } = require('../lib/text');
const { requireWorkspaceRole, getWorkspaceRole, ROLE_ORDER } = require('../middleware/permissions');
const { canViewListSql, requireList } = require('../services/access');
const { ITEM_SELECT, inTransaction } = require('../services/itemService');
const { LIST_SELECT, DONE_WINDOW_DAYS } = require('./lists');
const workspaceService = require('../services/workspaceService');
const projectService = require('../services/projectService');
const tagService = require('../services/tagService');
const activityService = require('../services/activityService');
const automationService = require('../services/automationService');
const templateService = require('../services/templateService');
const inbox = require('../services/inbox');
const { canViewScopedSql, announceScoped } = require('../services/listScope');
const { insights } = require('../services/insightsService');

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const INVITE_DAYS = 14;

const GOAL_SELECT = `SELECT g.id, g.workspace_id, g.name, g.description, g.owner_id, g.metric, g.project_id, g.list_id,
  g.start_value, g.current_value, g.target_value, g.unit, to_char(g.start_date,'YYYY-MM-DD') AS start_date,
  to_char(g.due_date,'YYYY-MM-DD') AS due_date, g.created_at FROM goals g`;

function csvCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheets running cell text as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function validTz(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; }
}

module.exports = (authenticate, pool, bus) => {
  const router = express.Router();
  const ws = express.Router({ mergeParams: true });
  const role = (min) => requireWorkspaceRole(pool, min);
  const entity = (wsId, payload) => bus.workspace(wsId, 'entity', payload);

  // Everything the client needs to render a workspace instantly.
  ws.get('/snapshot', role('guest'), handle(async (req, res) => {
    const wsId = Number(req.workspaceId);
    const me = req.user.id;
    // Lists shared with me from workspaces I do not belong to come along in every snapshot.
    const visible = `(p.workspace_id = $1 OR ((p.workspace_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM workspace_members sm WHERE sm.workspace_id = p.workspace_id AND sm.user_id = $2))
      AND EXISTS (SELECT 1 FROM list_shares sh WHERE sh.list_id = l.id AND sh.user_id = $2)))`;
    const [workspace, members, projects, tags, lists, items, goals, automations, views, notifications, plan, unread] = await Promise.all([
      pool.query('SELECT id, name, owner_id, created_at FROM workspaces WHERE id = $1', [wsId]),
      workspaceService.listMembers(pool, wsId),
      projectService.listForWorkspace(pool, wsId),
      tagService.listForWorkspace(pool, wsId),
      pool.query(`${LIST_SELECT('$2')} WHERE ${visible} AND ${canViewListSql('$2')} ORDER BY l.position, l.id`, [wsId, me]),
      pool.query(
        `${ITEM_SELECT} JOIN lists l ON l.id = li.list_id LEFT JOIN projects p ON p.id = l.project_id
         WHERE ${visible} AND ${canViewListSql('$2')} AND li.deleted_at IS NULL
           AND (NOT li.completed OR li.completed_at IS NULL OR li.completed_at > NOW() - interval '${DONE_WINDOW_DAYS} days')
         ORDER BY li.position, li.id`, [wsId, me]),
      pool.query(`${GOAL_SELECT} WHERE g.workspace_id = $1 AND ${canViewScopedSql('$2', 'g')} ORDER BY g.due_date NULLS LAST, g.id`, [wsId, me]),
      pool.query(`SELECT a.* FROM automations a WHERE a.workspace_id = $1 AND ${canViewScopedSql('$2', 'a')} ORDER BY a.id`, [wsId, me]),
      pool.query('SELECT * FROM saved_views WHERE workspace_id = $1 AND (shared OR user_id = $2) ORDER BY id', [wsId, me]),
      inbox.listFor(pool, me),
      pool.query("SELECT item_id, to_char(plan_date,'YYYY-MM-DD') AS date FROM day_plans WHERE user_id = $1 AND plan_date >= CURRENT_DATE - 1", [me]),
      activityService.unreadCount(pool, wsId, me),
    ]);
    res.json({
      workspace: { ...workspace.rows[0], role: req.workspaceRole }, members, projects, tags,
      lists: lists.rows, items: items.rows, goals: goals.rows, automations: automations.rows,
      views: views.rows, notifications, plan: plan.rows, unread_activity: unread, done_window_days: DONE_WINDOW_DAYS,
    });
  }));

  ws.get('/insights', role('guest'), handle(async (req, res) => {
    const days = [7, 14, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const tz = req.query.tz && validTz(String(req.query.tz)) ? String(req.query.tz) : 'UTC';
    res.json(await insights(pool, {
      workspaceId: req.workspaceId, userId: req.user.id, days, tz,
      projectId: req.query.project_id ? idParam(req.query.project_id) : null,
      listId: req.query.list_id ? idParam(req.query.list_id) : null,
    }));
  }));

  // Finds items the snapshot leaves out: old completed ones.
  ws.get('/search', role('guest'), handle(async (req, res) => {
    const term = cleanText(String(req.query.q || ''), 100);
    if (term.length < 2) return res.json([]);
    const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
    const r = await pool.query(
      `${ITEM_SELECT} JOIN lists l ON l.id = li.list_id JOIN projects p ON p.id = l.project_id
       WHERE p.workspace_id = $1 AND ${canViewListSql('$2')} AND li.deleted_at IS NULL AND (li.text ILIKE $3 OR li.notes ILIKE $3)
       ORDER BY li.completed, li.updated_at DESC LIMIT 50`, [req.workspaceId, req.user.id, like]);
    return res.json(r.rows);
  }));

  ws.get('/trash', role('guest'), handle(async (req, res) => {
    const r = await pool.query(
      `SELECT li.id, li.text, li.list_id, l.name AS list_name, li.deleted_at FROM list_items li
       JOIN lists l ON l.id = li.list_id JOIN projects p ON p.id = l.project_id
       WHERE p.workspace_id = $1 AND li.deleted_at IS NOT NULL AND ${canViewListSql('$2')}
         AND NOT EXISTS (SELECT 1 FROM list_items par WHERE par.id = li.parent_id AND par.deleted_at = li.deleted_at)
       ORDER BY li.deleted_at DESC LIMIT 200`, [req.workspaceId, req.user.id]);
    res.json(r.rows);
  }));

  ws.get('/export.csv', role('member'), handle(async (req, res) => {
    const r = await pool.query(
      `SELECT p.name AS project, l.name AS list, li.id, li.text, li.status, li.priority, ua.email AS assignee,
         to_char(li.start_date,'YYYY-MM-DD') AS start_date, to_char(li.due_date,'YYYY-MM-DD') AS due_date, li.estimate,
         (SELECT string_agg(t.name, ', ' ORDER BY t.name) FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.item_id = li.id) AS tags,
         li.parent_id, to_char(li.created_at,'YYYY-MM-DD HH24:MI') AS created_at, to_char(li.completed_at,'YYYY-MM-DD HH24:MI') AS completed_at, li.notes
       FROM list_items li JOIN lists l ON l.id = li.list_id JOIN projects p ON p.id = l.project_id LEFT JOIN users ua ON ua.id = li.assignee_id
       WHERE p.workspace_id = $1 AND li.deleted_at IS NULL AND ${canViewListSql('$2')} ORDER BY p.position, p.id, l.position, l.id, li.position`,
      [req.workspaceId, req.user.id]);
    const cols = ['project', 'list', 'id', 'text', 'status', 'priority', 'assignee', 'start_date', 'due_date', 'estimate', 'tags', 'parent_id', 'created_at', 'completed_at', 'notes'];
    const labels = { 0: '', 1: 'Low', 2: 'Medium', 3: 'High', 4: 'Urgent' };
    const lines = r.rows.map((row) => cols.map((c) => csvCell(c === 'priority' ? labels[row[c]] : row[c])).join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="collaborlist-export.csv"');
    res.send(`\uFEFF${cols.join(',')}\n${lines.join('\n')}\n`);
  }));

  // ── Goals ────────────────────────────────────────────────────────────────
  async function goalValues(body, wsId, userId) {
    const v = {};
    if (body.name !== undefined) {
      v.name = cleanText(String(body.name ?? ''), 160);
      if (!v.name) throw new HttpError(400, 'Goal name is required');
    }
    if (body.description !== undefined) v.description = cleanText(String(body.description ?? ''), 5000);
    if (body.unit !== undefined) v.unit = cleanText(String(body.unit ?? ''), 16);
    if (body.metric !== undefined) {
      if (!['tasks', 'number'].includes(body.metric)) throw new HttpError(400, 'Invalid goal type');
      v.metric = body.metric;
    }
    for (const k of ['start_value', 'current_value', 'target_value']) {
      if (body[k] === undefined) continue;
      v[k] = Number(body[k]);
      if (!Number.isFinite(v[k])) throw new HttpError(400, 'Goal values must be numbers');
    }
    if (body.due_date !== undefined) {
      v.due_date = cleanDate(body.due_date);
      if (v.due_date === undefined) throw new HttpError(400, 'Invalid due date');
    }
    if (body.owner_id !== undefined) {
      if (body.owner_id !== null && !(await getWorkspaceRole(pool, wsId, idParam(body.owner_id)))) throw new HttpError(400, 'Goal owner must be in the workspace');
      v.owner_id = body.owner_id;
    }
    if (body.project_id !== undefined) {
      if (body.project_id !== null && (await projectService.getWorkspaceIdForProject(pool, idParam(body.project_id))) !== Number(wsId)) throw new HttpError(400, 'Invalid project');
      v.project_id = body.project_id;
    }
    if (body.list_id !== undefined) {
      if (body.list_id !== null && (await requireList(pool, idParam(body.list_id), userId)).workspaceId !== Number(wsId)) throw new HttpError(400, 'Invalid list');
      v.list_id = body.list_id;
    }
    return v;
  }
  const goalById = async (id) => (await pool.query(`${GOAL_SELECT} WHERE g.id = $1`, [id])).rows[0];

  ws.post('/goals', role('member'), handle(async (req, res) => {
    const v = await goalValues({ owner_id: req.user.id, ...req.body, name: req.body.name ?? '' }, req.workspaceId, req.user.id);
    const keys = Object.keys(v);
    const r = await pool.query(
      `INSERT INTO goals (workspace_id, ${keys.join(', ')}) VALUES ($1, ${keys.map((_, i) => `$${i + 2}`).join(', ')}) RETURNING id`,
      [req.workspaceId, ...keys.map((k) => v[k])]);
    const goal = await goalById(r.rows[0].id);
    await announceScoped(pool, bus, 'goals', goal);
    res.status(201).json(goal);
  }));

  // For /goals/:id, /automations/:id, /views/:id, /invites/:id: the row decides the workspace.
  async function owned(table, req, min = 'member') {
    const row = (await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [idParam(req.params.id)])).rows[0];
    const r = row && await getWorkspaceRole(pool, row.workspace_id, req.user.id);
    if (!r) throw new HttpError(404, 'Not found');
    if (row.list_id != null) await requireList(pool, row.list_id, req.user.id); // 404 for those who cannot open it
    if (ROLE_ORDER[r] < ROLE_ORDER[min]) throw new HttpError(403, 'You do not have permission to change this');
    return { row, role: r };
  }

  router.put('/goals/:id', authenticate, handle(async (req, res) => {
    const { row } = await owned('goals', req);
    const v = await goalValues(req.body, row.workspace_id, req.user.id);
    const keys = Object.keys(v);
    if (keys.length) await pool.query(`UPDATE goals SET ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} WHERE id = $1`, [row.id, ...keys.map((k) => v[k])]);
    const goal = await goalById(row.id);
    await announceScoped(pool, bus, 'goals', goal, row);
    res.json(goal);
  }));

  router.delete('/goals/:id', authenticate, handle(async (req, res) => {
    const { row } = await owned('goals', req);
    await pool.query('DELETE FROM goals WHERE id = $1', [row.id]);
    entity(row.workspace_id, { type: 'goals', remove: row.id });
    res.json({ success: true });
  }));

  // ── Automations ──────────────────────────────────────────────────────────
  async function automationScope(body, wsId, userId) {
    const projectId = body.project_id ? idParam(body.project_id) : null;
    const listId = body.list_id ? idParam(body.list_id) : null;
    if (projectId && (await projectService.getWorkspaceIdForProject(pool, projectId)) !== Number(wsId)) throw new HttpError(400, 'Invalid project');
    if (listId && (await requireList(pool, listId, userId, 'canEdit')).workspaceId !== Number(wsId)) throw new HttpError(400, 'Invalid list');
    return { projectId, listId };
  }

  ws.post('/automations', role('member'), handle(async (req, res) => {
    const a = automationService.validate(req.body);
    const { projectId, listId } = await automationScope(req.body, req.workspaceId, req.user.id);
    const r = await pool.query(
      `INSERT INTO automations (workspace_id, project_id, list_id, created_by, name, trigger, actions) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [req.workspaceId, projectId, listId, req.user.id, a.name, a.trigger, JSON.stringify(a.actions)]);
    await announceScoped(pool, bus, 'automations', r.rows[0]);
    res.status(201).json(r.rows[0]);
  }));

  // A rule runs as its author, so only the author may change what it does. Admins can switch it off or delete it.
  router.put('/automations/:id', authenticate, handle(async (req, res) => {
    const { row, role: r } = await owned('automations', req);
    const isAuthor = row.created_by === req.user.id;
    if (!isAuthor && ROLE_ORDER[r] < ROLE_ORDER.admin) throw new HttpError(403, 'Only the author or an admin can change this automation');
    const editing = ['name', 'trigger', 'actions', 'project_id', 'list_id'].some((k) => req.body[k] !== undefined);
    if (editing && !isAuthor) throw new HttpError(403, 'Only the author can edit what this automation does');
    if (!isAuthor && req.body.enabled !== undefined && req.body.enabled !== false) throw new HttpError(403, 'Only the author can switch this automation on');
    const next = { ...row, ...req.body };
    const a = automationService.validate(next);
    const { projectId, listId } = editing ? await automationScope(next, row.workspace_id, req.user.id) : { projectId: row.project_id, listId: row.list_id };
    const u = await pool.query(
      `UPDATE automations SET name=$2, trigger=$3, actions=$4, project_id=$5, list_id=$6, enabled=$7, last_error=NULL WHERE id=$1 RETURNING *`,
      [row.id, a.name, a.trigger, JSON.stringify(a.actions), projectId, listId, next.enabled !== false]);
    await announceScoped(pool, bus, 'automations', u.rows[0], row);
    res.json(u.rows[0]);
  }));

  router.delete('/automations/:id', authenticate, handle(async (req, res) => {
    const { row, role: r } = await owned('automations', req);
    if (row.created_by !== req.user.id && ROLE_ORDER[r] < ROLE_ORDER.admin) throw new HttpError(403, 'Only the author or an admin can delete this automation');
    await pool.query('DELETE FROM automations WHERE id = $1', [row.id]);
    entity(row.workspace_id, { type: 'automations', remove: row.id });
    res.json({ success: true });
  }));

  // ── Saved views ──────────────────────────────────────────────────────────
  ws.post('/views', role('guest'), handle(async (req, res) => {
    const name = cleanText(String(req.body.name ?? ''), 80);
    const config = req.body.config;
    if (!name) throw new HttpError(400, 'Name this view');
    if (!config || typeof config !== 'object' || JSON.stringify(config).length > 5000) throw new HttpError(400, 'Invalid view');
    const shared = Boolean(req.body.shared) && ROLE_ORDER[req.workspaceRole] >= ROLE_ORDER.member;
    const r = await pool.query('INSERT INTO saved_views (workspace_id, user_id, name, shared, config) VALUES ($1,$2,$3,$4,$5) RETURNING *',
      [req.workspaceId, req.user.id, name, shared, config]);
    if (shared) entity(req.workspaceId, { type: 'views', upsert: r.rows[0] });
    res.status(201).json(r.rows[0]);
  }));

  router.delete('/views/:id', authenticate, handle(async (req, res) => {
    const { row } = await owned('saved_views', req, 'guest');
    if (row.user_id !== req.user.id) throw new HttpError(403, 'Only the person who saved this view can delete it');
    await pool.query('DELETE FROM saved_views WHERE id = $1', [row.id]);
    if (row.shared) entity(row.workspace_id, { type: 'views', remove: row.id });
    res.json({ success: true });
  }));

  // ── Invites ──────────────────────────────────────────────────────────────
  ws.get('/invites', role('admin'), handle(async (req, res) => {
    const r = await pool.query('SELECT id, email, role, created_by, created_at, expires_at, uses FROM invites WHERE workspace_id = $1 AND expires_at > NOW() ORDER BY id DESC', [req.workspaceId]);
    res.json(r.rows);
  }));

  // The token is returned once and only its hash is stored.
  ws.post('/invites', role('admin'), handle(async (req, res) => {
    const inviteRole = req.body.role ?? 'member';
    if (!['guest', 'member', 'admin'].includes(inviteRole)) throw new HttpError(400, 'Invalid role');
    const email = req.body.email ? String(req.body.email).trim().toLowerCase().slice(0, 255) : null;
    const token = crypto.randomBytes(24).toString('base64url');
    const r = await pool.query(
      `INSERT INTO invites (workspace_id, token_hash, email, role, created_by, expires_at)
       VALUES ($1,$2,$3,$4,$5, NOW() + interval '${INVITE_DAYS} days') RETURNING id, email, role, created_at, expires_at, uses`,
      [req.workspaceId, sha(token), email, inviteRole, req.user.id]);
    res.status(201).json({ ...r.rows[0], token });
  }));

  router.delete('/invites/:id', authenticate, handle(async (req, res) => {
    const { row } = await owned('invites', req, 'admin');
    await pool.query('DELETE FROM invites WHERE id = $1', [row.id]);
    res.json({ success: true });
  }));

  const findInvite = async (token) => {
    const row = (await pool.query(
      `SELECT i.*, w.name AS workspace_name, COALESCE(u.name, split_part(u.email, '@', 1)) AS inviter
       FROM invites i JOIN workspaces w ON w.id = i.workspace_id LEFT JOIN users u ON u.id = i.created_by
       WHERE i.token_hash = $1 AND i.expires_at > NOW()`, [sha(String(token))])).rows[0];
    if (!row) throw new HttpError(404, 'This invite link has expired or was cancelled');
    return row;
  };

  // Public: shown before sign-in.
  router.get('/join/:token', handle(async (req, res) => {
    const i = await findInvite(req.params.token);
    res.json({ workspace_name: i.workspace_name, inviter: i.inviter, role: i.role, for_someone: Boolean(i.email) });
  }));

  router.post('/join/:token', authenticate, handle(async (req, res) => {
    const i = await findInvite(req.params.token);
    const me = (await pool.query('SELECT email FROM users WHERE id = $1', [req.user.id])).rows[0];
    if (i.email && i.email !== me.email.toLowerCase()) throw new HttpError(403, 'This invite was sent to a different email address');
    // Never changes the role of someone already in the workspace.
    const added = await pool.query(
      'INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1',
      [i.workspace_id, req.user.id, i.role]);
    if (added.rows.length) {
      // An invite addressed to one person is spent once used; an open link keeps working until it expires.
      if (i.email) await pool.query('DELETE FROM invites WHERE id = $1', [i.id]);
      else await pool.query('UPDATE invites SET uses = uses + 1 WHERE id = $1', [i.id]);
      if (i.created_by) await inbox.notify(pool, bus, { userId: i.created_by, actorId: req.user.id, workspaceId: i.workspace_id, kind: 'joined' });
      await bus.syncWorkspace(i.workspace_id, { refetch: true });
    }
    res.json({ workspace_id: i.workspace_id });
  }));

  // ── Templates ────────────────────────────────────────────────────────────
  router.get('/templates', authenticate, (req, res) => res.json(templateService.summaries()));

  ws.post('/templates/:key', role('member'), handle(async (req, res) => {
    const startDate = req.body.start_date ? cleanDate(req.body.start_date) : new Date().toISOString().slice(0, 10);
    if (!startDate) throw new HttpError(400, 'Invalid start date');
    const projectId = req.body.project_id ? idParam(req.body.project_id) : null;
    if (projectId && (await projectService.getWorkspaceIdForProject(pool, projectId)) !== Number(req.workspaceId)) throw new HttpError(400, 'Invalid project');
    const made = await inTransaction(pool, (db) => templateService.apply(db, {
      key: req.params.key, workspaceId: Number(req.workspaceId), userId: req.user.id, projectId, startDate,
      name: cleanText(req.body.name ? String(req.body.name) : '', 255),
    }));
    await bus.syncWorkspace(req.workspaceId, { refetch: true });
    res.status(201).json(made);
  }));

  router.use('/workspaces/:workspaceId', authenticate, (req, res, next) => (/^\d{1,9}$/.test(req.params.workspaceId) ? next() : res.status(404).json({ error: 'Not found' })), ws);

  // ── Me ───────────────────────────────────────────────────────────────────
  router.get('/me/notifications', authenticate, handle(async (req, res) => res.json(await inbox.listFor(pool, req.user.id))));
  router.post('/me/notifications/read', authenticate, handle(async (req, res) => {
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(idParam) : null;
    await inbox.setRead(pool, req.user.id, { ids, read: req.body.read !== false });
    res.json({ success: true });
  }));

  router.patch('/me', authenticate, handle(async (req, res) => {
    const name = req.body.name === undefined ? undefined : cleanText(String(req.body.name ?? ''), 80);
    const color = req.body.avatar_color;
    if (color != null && !/^#[0-9a-fA-F]{6}$/.test(color)) throw new HttpError(400, 'Invalid color');
    const r = await pool.query(
      'UPDATE users SET name = COALESCE($2, name), avatar_color = COALESCE($3, avatar_color) WHERE id = $1 RETURNING id, email, name, avatar_color',
      [req.user.id, name || null, color ?? null]);
    const spaces = await pool.query('SELECT workspace_id FROM workspace_members WHERE user_id = $1', [req.user.id]);
    for (const { workspace_id: id } of spaces.rows) {
      entity(id, { type: 'members', upsert: { user_id: req.user.id, name: r.rows[0].name, avatar_color: r.rows[0].avatar_color } });
    }
    res.json(r.rows[0]);
  }));

  return router;
};
