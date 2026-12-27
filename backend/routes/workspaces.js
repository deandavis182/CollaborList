'use strict';

const express = require('express');
const pool = require('../db/pool');
const svc = require('../services/workspaceService');
const proj = require('../services/projectService');
const tagSvc = require('../services/tagService');
const { requireWorkspaceRole } = require('../middleware/permissions');
const { HttpError, handle, idParam } = require('../lib/http');
const { nullBus } = require('../realtime/bus');

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const cleanColor = (c) => (typeof c === 'string' && COLOR_RE.test(c) ? c : null);

module.exports = (authenticateToken, sanitize, bus = nullBus) => {
  const router = express.Router();
  router.use(authenticateToken);
  router.param('workspaceId', (req, res, next, value) => (/^\d{1,9}$/.test(value) ? next() : res.status(404).json({ error: 'Not found' })));
  const role = (min) => requireWorkspaceRole(pool, min);
  const entity = (req, payload) => bus.workspace(req.params.workspaceId, 'entity', payload);

  router.get('/', handle(async (req, res) => {
    res.json(await svc.listForUser(pool, req.user.id));
  }));

  router.post('/', handle(async (req, res) => {
    const name = sanitize(req.body.name);
    if (!name) throw new HttpError(400, 'Workspace name required');
    const ws = await svc.create(pool, req.user.id, name);
    await bus.syncUsers([req.user.id]);
    res.status(201).json(ws);
  }));

  router.put('/:workspaceId', role('admin'), handle(async (req, res) => {
    const name = sanitize(req.body.name);
    if (!name) throw new HttpError(400, 'Workspace name required');
    const updated = await svc.rename(pool, req.params.workspaceId, name);
    entity(req, { type: 'workspace', upsert: { id: updated.id, name: updated.name } });
    res.json(updated);
  }));

  router.delete('/:workspaceId', role('owner'), handle(async (req, res) => {
    const members = await svc.listMembers(pool, req.params.workspaceId);
    // Lists only SET NULL when their project goes, so remove them explicitly.
    await pool.query('DELETE FROM lists WHERE project_id IN (SELECT id FROM projects WHERE workspace_id = $1)', [req.params.workspaceId]);
    await svc.remove(pool, req.params.workspaceId);
    await bus.syncUsers(members.map((m) => m.user_id), { refetch: true });
    res.json({ success: true });
  }));

  // ── Members ──────────────────────────────────────────────────────────────
  router.get('/:workspaceId/members', role('guest'), handle(async (req, res) => {
    res.json(await svc.listMembers(pool, req.params.workspaceId));
  }));

  router.post('/:workspaceId/members', role('admin'), handle(async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    let member;
    try {
      member = await svc.addMemberByEmail(pool, req.params.workspaceId, email, req.body.role);
    } catch (e) {
      if (e.code === 'NO_USER') throw new HttpError(404, 'No user with that email');
      throw e;
    }
    await bus.syncUsers([member.user_id], { refetch: true });
    await bus.syncWorkspace(req.params.workspaceId, { refetch: true });
    res.status(201).json(member);
  }));

  router.put('/:workspaceId/members/:userId', role('admin'), handle(async (req, res) => {
    const userId = idParam(req.params.userId);
    const target = (await svc.listMembers(pool, req.params.workspaceId)).find((m) => m.user_id === userId);
    if (!target) throw new HttpError(404, 'Member not found');
    if (req.body.role !== undefined && req.body.role !== target.role) {
      if (!['guest', 'member', 'admin'].includes(req.body.role)) throw new HttpError(400, 'Invalid role');
      if (target.role === 'owner') throw new HttpError(403, 'The workspace owner cannot be changed');
      await pool.query('UPDATE workspace_members SET role = $3 WHERE workspace_id = $1 AND user_id = $2', [req.params.workspaceId, userId, req.body.role]);
    }
    if (req.body.capacity_hours !== undefined) {
      const hours = Number(req.body.capacity_hours);
      if (!(hours >= 0 && hours <= 168)) throw new HttpError(400, 'Capacity must be between 0 and 168 hours');
      await pool.query('UPDATE workspace_members SET capacity_hours = $3 WHERE workspace_id = $1 AND user_id = $2', [req.params.workspaceId, userId, hours]);
    }
    await bus.syncWorkspace(req.params.workspaceId, { refetch: true });
    res.json((await svc.listMembers(pool, req.params.workspaceId)).find((m) => m.user_id === userId));
  }));

  // Owners remove anyone but themselves; everyone else can only leave.
  router.delete('/:workspaceId/members/:userId', role('guest'), handle(async (req, res) => {
    const userId = idParam(req.params.userId);
    const members = await svc.listMembers(pool, req.params.workspaceId);
    const target = members.find((m) => m.user_id === userId);
    if (userId !== req.user.id && req.workspaceRole !== 'owner') throw new HttpError(403, 'Insufficient workspace permission');
    if (!target) throw new HttpError(404, 'Member not found');
    if (target.role === 'owner') throw new HttpError(400, 'The owner cannot leave their own workspace');
    await svc.removeMember(pool, req.params.workspaceId, userId);
    await bus.syncUsers([userId], { refetch: true });
    await bus.syncWorkspace(req.params.workspaceId, { refetch: true });
    res.json({ success: true });
  }));

  // ── Projects ─────────────────────────────────────────────────────────────
  router.get('/:workspaceId/projects', role('guest'), handle(async (req, res) => {
    res.json(await proj.listForWorkspace(pool, req.params.workspaceId));
  }));

  router.post('/:workspaceId/projects', role('member'), handle(async (req, res) => {
    const name = sanitize(req.body.name);
    if (!name) throw new HttpError(400, 'Project name required');
    const project = await proj.create(pool, req.params.workspaceId, {
      name,
      color: cleanColor(req.body.color),
      wedding_date: req.body.wedding_date || null,
      icon: req.body.icon ? String(req.body.icon).slice(0, 16) : null,
    });
    entity(req, { type: 'projects', upsert: project });
    res.status(201).json(project);
  }));

  // ── Tags ─────────────────────────────────────────────────────────────────
  router.get('/:workspaceId/tags', role('guest'), handle(async (req, res) => {
    res.json(await tagSvc.listForWorkspace(pool, req.params.workspaceId));
  }));

  router.post('/:workspaceId/tags', role('member'), handle(async (req, res) => {
    const name = sanitize(req.body.name)?.slice(0, 100);
    if (!name) throw new HttpError(400, 'Tag name required');
    const existing = (await tagSvc.listForWorkspace(pool, req.params.workspaceId)).find((t) => t.name.toLowerCase() === name.toLowerCase());
    if (existing) return res.status(200).json(existing);
    const tag = await tagSvc.create(pool, req.params.workspaceId, { name, color: cleanColor(req.body.color) });
    entity(req, { type: 'tags', upsert: tag });
    return res.status(201).json(tag);
  }));

  router.delete('/:workspaceId/tags/:tagId', role('member'), handle(async (req, res) => {
    const tagId = idParam(req.params.tagId);
    const wsId = await tagSvc.workspaceIdOfTag(pool, tagId);
    if (!wsId) throw new HttpError(404, 'Tag not found');
    if (String(wsId) !== String(req.params.workspaceId)) throw new HttpError(403, 'Tag does not belong to this workspace');
    await tagSvc.remove(pool, tagId);
    entity(req, { type: 'tags', remove: tagId });
    res.json({ success: true });
  }));

  return router;
};
