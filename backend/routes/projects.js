// backend/routes/projects.js
'use strict';

const express = require('express');
const pool = require('../db/pool');
const proj = require('../services/projectService');
const { requireWorkspaceRole } = require('../middleware/permissions');
const { canViewListSql } = require('../services/access');
const { nullBus } = require('../realtime/bus');

module.exports = (authenticateToken, sanitize, bus = nullBus) => {
  const router = express.Router();
  router.use(authenticateToken);

  router.param('id', (req, res, next, value) => (/^\d{1,9}$/.test(value) ? next() : res.status(404).json({ error: 'Project not found' })));

  // Resolve the workspace for permission checks on a project id.
  async function attachWorkspace(req, res, next) {
    try {
      const wsId = await proj.getWorkspaceIdForProject(pool, req.params.id);
      if (!wsId) return res.status(404).json({ error: 'Project not found' });
      req.workspaceId = wsId;
      next();
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to resolve project' });
    }
  }

  // PUT /api/projects/:id — update project (requires >= member via workspace)
  router.put('/:id', attachWorkspace, requireWorkspaceRole(pool, 'member'), async (req, res) => {
    const fields = { ...req.body };
    if ('name' in fields) fields.name = sanitize(fields.name);
    try {
      if ('name' in fields && !fields.name) return res.status(400).json({ error: 'Project name required' });
      if (fields.color != null && !/^#[0-9a-fA-F]{6}$/.test(fields.color)) return res.status(400).json({ error: 'Invalid color' });
      if (fields.icon != null) fields.icon = String(fields.icon).slice(0, 16);
      const project = await proj.update(pool, req.params.id, fields);
      bus.workspace(req.workspaceId, 'entity', { type: 'projects', upsert: project });
      res.json(project);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to update project' });
    }
  });

  // DELETE /api/projects/:id — delete a project and its lists (requires >= admin)
  router.delete('/:id', attachWorkspace, requireWorkspaceRole(pool, 'admin'), async (req, res) => {
    try {
      // An admin cannot see other people's private lists, so must not destroy them unknowingly.
      const hidden = await pool.query(
        "SELECT 1 FROM lists WHERE project_id = $1 AND visibility = 'private' AND user_id <> $2 LIMIT 1",
        [req.params.id, req.user.id]
      );
      if (hidden.rows.length) {
        return res.status(409).json({ error: 'This project holds a private list that belongs to someone else. Archive the project instead.' });
      }
      const goals = await proj.remove(pool, req.params.id);
      for (const goal of goals) bus.workspace(req.workspaceId, 'entity', { type: 'goals', remove: goal });
      bus.workspace(req.workspaceId, 'entity', { type: 'projects', remove: Number(req.params.id) });
      res.json({ success: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to delete project' });
    }
  });

  // GET /api/projects/:id/lists — lists in a project (requires >= member of its workspace)
  router.get('/:id/lists', attachWorkspace, requireWorkspaceRole(pool, 'guest'), async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT l.* FROM lists l WHERE l.project_id=$1 AND ${canViewListSql('$2')} ORDER BY l.created_at DESC`,
        [req.params.id, req.user.id]
      );
      res.json(r.rows);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to fetch project lists' });
    }
  });

  // GET /api/projects/:id/items — all items across the project's lists, with list name + tags
  router.get('/:id/items', attachWorkspace, requireWorkspaceRole(pool, 'guest'), async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT li.*, l.name AS list_name,
           COALESCE((SELECT json_agg(json_build_object('id',t.id,'name',t.name,'color',t.color) ORDER BY t.name)
                     FROM item_tags it JOIN tags t ON t.id=it.tag_id WHERE it.item_id=li.id), '[]'::json) AS tags,
           COALESCE((SELECT json_object_agg(f.key, f.value) FROM item_fields f WHERE f.item_id=li.id), '{}'::json) AS fields
         FROM list_items li
         JOIN lists l ON l.id = li.list_id
         WHERE l.project_id = $1 AND li.deleted_at IS NULL AND ${canViewListSql('$2')}
         ORDER BY li.due_date ASC NULLS LAST, li.position`,
        [req.params.id, req.user.id]
      );
      res.json(r.rows);
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to fetch project items' });
    }
  });

  return router;
};
