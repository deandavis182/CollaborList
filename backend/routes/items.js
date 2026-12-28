'use strict';
const express = require('express');
const { HttpError, handle, idParam } = require('../lib/http');
const { requireItem, requireList, canViewListSql } = require('../services/access');
const items = require('../services/itemService');
const commentService = require('../services/commentService');
const attachmentService = require('../services/attachmentService');

module.exports = (authenticate, pool, bus) => {
  const router = express.Router();
  router.use(authenticate);
  const ctxOf = (req) => ({ pool, bus, user: req.user });

  // Every live item in a list, including completed ones older than the snapshot window.
  router.get('/lists/:listId/items', handle(async (req, res) => {
    const id = idParam(req.params.listId);
    await requireList(pool, id, req.user.id);
    const r = await pool.query(`${items.ITEM_SELECT} WHERE li.list_id = $1 AND li.deleted_at IS NULL ORDER BY li.position, li.id`, [id]);
    res.json(r.rows);
  }));

  router.post('/lists/:listId/items', handle(async (req, res) => {
    res.status(201).json(await items.createItem(ctxOf(req), idParam(req.params.listId), req.body));
  }));

  router.post('/lists/:listId/items/batch', handle(async (req, res) => {
    res.status(201).json(await items.createMany(ctxOf(req), idParam(req.params.listId), req.body.items));
  }));

  // One patch (or delete) across a selection. Items the caller may not change are reported, not fatal.
  router.post('/items/bulk', handle(async (req, res) => {
    const { ids, patch, action } = req.body;
    if (!Array.isArray(ids) || !ids.length || ids.length > 500) throw new HttpError(400, 'Select between 1 and 500 items');
    const updated = [];
    const removed = [];
    let failed = 0;
    let firstError = null;
    for (const raw of [...new Set(ids)]) {
      try {
        const id = idParam(raw);
        if (action === 'delete') removed.push(...(await items.deleteItem(ctxOf(req), id)).ids);
        else {
          const { add_tag: addTag, ...rest } = patch || {};
          if (addTag) rest.tags = [...((await items.fetchItem(pool, id))?.tags || []), addTag];
          updated.push(await items.updateItem(ctxOf(req), id, rest));
        }
      } catch (e) {
        if (!(e instanceof HttpError)) throw e;
        if (action === 'delete' && e.status === 404) continue; // already gone with its parent
        failed += 1;
        firstError = firstError || e.message;
      }
    }
    if (failed && !updated.length && !removed.length) throw new HttpError(400, firstError);
    res.json({ updated, removed, failed });
  }));

  router.get('/items/:id', handle(async (req, res) => {
    const id = idParam(req.params.id);
    const access = await requireItem(pool, id, req.user.id);
    const item = await items.fetchItem(pool, id);
    if (!item) throw new HttpError(404, 'Item not found');
    const [comments, attachments, history, time] = await Promise.all([
      commentService.list(pool, id),
      attachmentService.listForItem(pool, id),
      pool.query('SELECT id, actor_id, verb, meta, created_at FROM activity WHERE item_id = $1 ORDER BY id DESC LIMIT 100', [id]),
      pool.query('SELECT id, user_id, minutes, created_at FROM time_entries WHERE item_id = $1 ORDER BY id DESC LIMIT 50', [id]),
    ]);
    res.json({
      item, comments, attachments, activity: history.rows, time_entries: time.rows,
      can_edit: access.canEdit, can_comment: access.canComment,
    });
  }));

  router.put('/items/:id', handle(async (req, res) => {
    res.json(await items.updateItem(ctxOf(req), idParam(req.params.id), req.body));
  }));

  router.delete('/items/:id', handle(async (req, res) => {
    res.json(await items.deleteItem(ctxOf(req), idParam(req.params.id)));
  }));

  router.post('/items/:id/restore', handle(async (req, res) => {
    res.json(await items.restoreItem(ctxOf(req), idParam(req.params.id)));
  }));

  router.post('/items/:id/dependencies', handle(async (req, res) => {
    res.status(201).json(await items.addDependency(ctxOf(req), idParam(req.params.id), idParam(req.body.depends_on_id)));
  }));

  router.delete('/items/:id/dependencies/:other', handle(async (req, res) => {
    res.json(await items.removeDependency(ctxOf(req), idParam(req.params.id), idParam(req.params.other)));
  }));

  router.post('/items/:id/time', handle(async (req, res) => {
    const id = idParam(req.params.id);
    await requireItem(pool, id, req.user.id, 'canEdit');
    const minutes = Number(req.body.minutes);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new HttpError(400, 'Time must be between 1 minute and 24 hours');
    const r = await pool.query('INSERT INTO time_entries (item_id, user_id, minutes) VALUES ($1,$2,$3) RETURNING id, user_id, minutes, created_at', [id, req.user.id, minutes]);
    await items.broadcastItem(ctxOf(req), id);
    res.status(201).json(r.rows[0]);
  }));

  router.delete('/time/:id', handle(async (req, res) => {
    const r = await pool.query(
      `DELETE FROM time_entries t USING list_items li
       WHERE t.id = $1 AND t.user_id = $2 AND li.id = t.item_id AND li.deleted_at IS NULL RETURNING t.item_id`, [idParam(req.params.id), req.user.id]);
    if (!r.rows.length) throw new HttpError(404, 'Time entry not found');
    await items.broadcastItem(ctxOf(req), r.rows[0].item_id);
    res.json({ success: true });
  }));

  // Today's plan is personal: which items I picked for a given day.
  router.put('/me/plan/:date', handle(async (req, res) => {
    const { cleanDate } = require('../lib/text');
    const date = cleanDate(req.params.date);
    if (!date || !Array.isArray(req.body.item_ids) || req.body.item_ids.length > 100) throw new HttpError(400, 'Invalid plan');
    const ids = req.body.item_ids.map(idParam);
    await items.inTransaction(pool, async (db) => {
      await db.query('DELETE FROM day_plans WHERE user_id = $1 AND plan_date = $2', [req.user.id, date]);
      await db.query(
        `INSERT INTO day_plans (user_id, item_id, plan_date)
         SELECT $1, li.id, $2 FROM list_items li JOIN lists l ON l.id = li.list_id WHERE li.id = ANY($3) AND li.deleted_at IS NULL AND ${canViewListSql('$1')}`,
        [req.user.id, date, ids]);
    });
    res.json({ date, item_ids: ids });
  }));

  return router;
};
