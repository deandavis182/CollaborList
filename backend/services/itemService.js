'use strict';
/**
 * Every change to a list item goes through here, whether it came from the API, a bulk
 * edit or an automation, so permissions, activity, notifications, realtime events,
 * recurrence and automations behave the same everywhere.
 *
 * ctx = { pool, bus, user: { id }, via?: string, depth?: number }
 */
const { HttpError } = require('../lib/http');
const { cleanText, cleanDate } = require('../lib/text');
const { requireList, requireItem, listAudience } = require('./access');
const activity = require('./activityService');
const inbox = require('./inbox');
const notificationService = require('./notificationService');
const recurrenceService = require('./recurrenceService');

const STATUSES = ['To do', 'Doing', 'In review', 'Blocked', 'Done'];
const RECUR_UNITS = ['day', 'week', 'month', 'year'];
const GAP = 1024;

const ITEM_SELECT = `
  SELECT li.id, li.list_id, li.text, COALESCE(li.notes, '') AS notes, li.completed,
    COALESCE(li.status, CASE WHEN li.completed THEN 'Done' ELSE 'To do' END) AS status,
    li.priority, li.estimate, li.position, li.parent_id, li.assignee_id,
    to_char(li.start_date, 'YYYY-MM-DD') AS start_date, to_char(li.due_date, 'YYYY-MM-DD') AS due_date,
    li.recur_unit, li.recur_interval, li.created_by, li.created_at, li.updated_at,
    li.completed_at, li.completed_by,
    COALESCE((SELECT json_agg(it.tag_id ORDER BY it.tag_id) FROM item_tags it WHERE it.item_id = li.id), '[]'::json) AS tags,
    COALESCE((SELECT json_object_agg(f.key, f.value) FROM item_fields f WHERE f.item_id = li.id), '{}'::json) AS fields,
    COALESCE((SELECT json_agg(d.depends_on_id) FROM item_dependencies d JOIN list_items b ON b.id = d.depends_on_id
      WHERE d.item_id = li.id AND b.deleted_at IS NULL), '[]'::json) AS blocked_by,
    (SELECT COUNT(*)::int FROM comments c WHERE c.item_id = li.id) AS comment_count,
    (SELECT COUNT(*)::int FROM attachments a WHERE a.item_id = li.id) AS attachment_count,
    COALESCE((SELECT SUM(t.minutes)::int FROM time_entries t WHERE t.item_id = li.id), 0) AS tracked_minutes
  FROM list_items li`;

async function fetchItems(db, ids) {
  if (!ids.length) return [];
  return (await db.query(`${ITEM_SELECT} WHERE li.id = ANY($1) AND li.deleted_at IS NULL`, [ids])).rows;
}
const fetchItem = async (db, id) => (await fetchItems(db, [id]))[0] || null;

// Re-read an item and tell everyone watching its list. Used after side-table changes.
async function broadcastItem(ctx, id) {
  const item = await fetchItem(ctx.pool, id);
  if (item) ctx.bus.list(item.list_id, 'items', { upsert: [item], remove: [] });
  return item;
}

function int(value, name, { min, max, nullable = true }) {
  if (value === null && nullable) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `Invalid ${name}`);
  return n;
}

// Validate a client patch into column values. Unknown keys are ignored.
function normalize(patch) {
  const out = {};
  if (patch.text !== undefined) {
    out.text = cleanText(String(patch.text ?? ''), 1000);
    if (!out.text) throw new HttpError(400, 'Item text is required');
  }
  if (patch.notes !== undefined) out.notes = cleanText(String(patch.notes ?? ''), 20000);
  if (patch.status !== undefined) {
    if (!STATUSES.includes(patch.status)) throw new HttpError(400, 'Invalid status');
    out.status = patch.status;
  } else if (patch.completed !== undefined) {
    out.status = patch.completed ? 'Done' : 'To do';
  }
  if (out.status !== undefined) out.completed = out.status === 'Done';
  if (patch.priority !== undefined) out.priority = int(patch.priority, 'priority', { min: 0, max: 4, nullable: false });
  if (patch.estimate !== undefined) {
    const n = patch.estimate === null || patch.estimate === '' ? null : Number(patch.estimate);
    if (n !== null && !(n >= 0 && n <= 10000)) throw new HttpError(400, 'Invalid estimate');
    out.estimate = n;
  }
  if (patch.position !== undefined) {
    if (!Number.isFinite(patch.position)) throw new HttpError(400, 'Invalid position');
    out.position = patch.position;
  }
  for (const key of ['start_date', 'due_date']) {
    if (patch[key] === undefined) continue;
    out[key] = cleanDate(patch[key]);
    if (out[key] === undefined) throw new HttpError(400, `Invalid ${key.replace('_', ' ')}`);
  }
  for (const key of ['parent_id', 'assignee_id']) {
    if (patch[key] !== undefined) out[key] = int(patch[key], key.replace('_id', ''), { min: 1, max: 2147483647 });
  }
  if (patch.list_id !== undefined) out.list_id = int(patch.list_id, 'list', { min: 1, max: 2147483647, nullable: false });
  if (patch.recur_unit !== undefined) {
    if (patch.recur_unit !== null && !RECUR_UNITS.includes(patch.recur_unit)) throw new HttpError(400, 'Invalid repeat');
    out.recur_unit = patch.recur_unit;
    out.recur_interval = patch.recur_unit === null ? null : int(patch.recur_interval ?? 1, 'repeat', { min: 1, max: 365, nullable: false });
  }
  if (patch.tags !== undefined) {
    if (!Array.isArray(patch.tags) || patch.tags.length > 50) throw new HttpError(400, 'Invalid tags');
    out.tags = [...new Set(patch.tags.map((t) => int(t, 'tag', { min: 1, max: 2147483647, nullable: false })))];
  }
  return out;
}

async function checkAssignee(pool, listId, assigneeId) {
  if (assigneeId == null) return;
  if (!(await listAudience(pool, listId)).includes(assigneeId)) {
    throw new HttpError(400, 'That person does not have access to this list');
  }
}

async function checkParent(db, listId, parentId, itemId = null) {
  if (parentId == null) return;
  const r = await db.query('SELECT 1 FROM list_items WHERE id = $1 AND list_id = $2 AND deleted_at IS NULL', [parentId, listId]);
  if (!r.rows.length) throw new HttpError(400, 'Invalid parent item');
  if (itemId != null && (await subtreeIds(db, itemId)).includes(parentId)) {
    throw new HttpError(400, 'An item cannot be nested inside itself');
  }
}

async function subtreeIds(db, id) {
  const r = await db.query(
    `WITH RECURSIVE t AS (
       SELECT id FROM list_items WHERE id = $1
       UNION SELECT li.id FROM list_items li JOIN t ON li.parent_id = t.id
     ) SELECT id FROM t`, [id]);
  return r.rows.map((x) => x.id);
}

async function setTags(db, itemId, tagIds, workspaceId) {
  await db.query('DELETE FROM item_tags WHERE item_id = $1', [itemId]);
  if (tagIds.length) {
    await db.query(
      `INSERT INTO item_tags (item_id, tag_id)
       SELECT $1, t.id FROM tags t WHERE t.id = ANY($2) AND t.workspace_id = $3`,
      [itemId, tagIds, workspaceId]
    );
  }
}

async function inTransaction(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

const nextPosition = async (db, listId, parentId) => (await db.query(
  'SELECT COALESCE(MAX(position), 0) + $3 AS p FROM list_items WHERE list_id = $1 AND parent_id IS NOT DISTINCT FROM $2',
  [listId, parentId, GAP]
)).rows[0].p;

// Best effort: history, notifications and automations must never undo a saved change.
async function sideEffects(label, fn) {
  try { await fn(); } catch (e) { console.error(`${label} failed (non-fatal):`, e); }
}

async function log(ctx, access, item, verb, meta = {}) {
  if (!access.workspaceId) return;
  await sideEffects('activity', async () => {
    const row = await activity.record(ctx.pool, {
      workspaceId: access.workspaceId, projectId: access.projectId, actorId: ctx.user.id, verb,
      target: { itemId: item.id, listId: item.list_id, text: item.text },
      meta: ctx.via ? { ...meta, via: ctx.via } : meta,
    });
    ctx.bus.list(item.list_id, 'activity-created', row);
  });
}

async function notifyAssigned(ctx, access, item) {
  if (item.assignee_id == null || item.assignee_id === ctx.user.id) return;
  await sideEffects('assignment notification', async () => {
    await inbox.notify(ctx.pool, ctx.bus, {
      userId: item.assignee_id, actorId: ctx.user.id, workspaceId: access.workspaceId, itemId: item.id, kind: 'assigned',
    });
    await notificationService.notifyAssignment(ctx.pool, {
      assigneeId: item.assignee_id, actorId: ctx.user.id, item,
      projectId: access.projectId, listId: item.list_id, workspaceId: access.workspaceId,
    });
  });
}

const automate = (ctx, access, event) => sideEffects('automation', () =>
  require('./automationService').run(ctx, access, event));

async function insertItem(db, ctx, access, data, clientKey = null) {
  const v = { status: 'To do', completed: false, notes: '', priority: 0, parent_id: null, ...data };
  if (v.position === undefined) v.position = await nextPosition(db, access.listId, v.parent_id);
  const r = await db.query(
    `INSERT INTO list_items (list_id, text, notes, status, completed, completed_at, completed_by, priority, estimate,
       position, parent_id, assignee_id, start_date, due_date, recur_unit, recur_interval, created_by, client_key)
     VALUES ($1,$2,$3,$4,$5, CASE WHEN $5 THEN NOW() END, CASE WHEN $5 THEN $15::int END, $6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     RETURNING id`,
    [access.listId, v.text, v.notes, v.status, v.completed, v.priority, v.estimate ?? null, v.position, v.parent_id,
      v.assignee_id ?? null, v.start_date ?? null, v.due_date ?? null, v.recur_unit ?? null, v.recur_interval ?? null, ctx.user.id, clientKey]
  );
  if (v.tags?.length) await setTags(db, r.rows[0].id, v.tags, access.workspaceId);
  return r.rows[0].id;
}

// A client that never heard back sends the same new item again, with the same key. It gets
// the item it already made: nothing is added, announced or automated a second time.
async function alreadyCreated(ctx, key) {
  const seen = await ctx.pool.query('SELECT id FROM list_items WHERE created_by = $1 AND client_key = $2', [ctx.user.id, key]);
  if (!seen.rows.length) return null;
  const item = await fetchItem(ctx.pool, seen.rows[0].id);
  if (!item) throw new HttpError(404, 'Item not found'); // deleted since
  return item;
}

async function createItem(ctx, listId, input) {
  const access = await requireList(ctx.pool, listId, ctx.user.id, 'canEdit');
  const key = input.client_key === undefined ? null : input.client_key;
  if (key !== null && (typeof key !== 'string' || !/^[\w-]{1,64}$/.test(key))) throw new HttpError(400, 'Invalid client key');
  const data = normalize(input);
  if (data.text === undefined) throw new HttpError(400, 'Item text is required');
  const before = key && await alreadyCreated(ctx, key);
  if (before) return before;
  await checkAssignee(ctx.pool, access.listId, data.assignee_id);
  await checkParent(ctx.pool, access.listId, data.parent_id);
  let id;
  try {
    id = await insertItem(ctx.pool, ctx, access, data, key);
  } catch (e) {
    // The same request arriving twice at once: the unique index lets one in.
    if (key && e.code === '23505') return alreadyCreated(ctx, key);
    throw e;
  }
  const item = await broadcastItem(ctx, id);
  await log(ctx, access, item, 'created');
  await notifyAssigned(ctx, access, item);
  await automate(ctx, access, { type: 'item_created', item });
  return item;
}

// Add many simple lines at once (pasting a shopping list, adding subtasks).
async function createMany(ctx, listId, rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 200) throw new HttpError(400, 'Add between 1 and 200 items at a time');
  const access = await requireList(ctx.pool, listId, ctx.user.id, 'canEdit');
  const clean = rows.map((row) => normalize(typeof row === 'string' ? { text: row } : row));
  for (const row of clean) {
    if (row.text === undefined) throw new HttpError(400, 'Item text is required');
    await checkAssignee(ctx.pool, access.listId, row.assignee_id);
    await checkParent(ctx.pool, access.listId, row.parent_id);
  }
  const ids = await inTransaction(ctx.pool, async (db) => {
    const out = [];
    for (const row of clean) out.push(await insertItem(db, ctx, access, row));
    return out;
  });
  const items = await fetchItems(ctx.pool, ids);
  ctx.bus.list(access.listId, 'items', { upsert: items, remove: [] });
  if (items.length) await log(ctx, access, items[0], 'created', items.length > 1 ? { count: items.length } : {});
  for (const item of items) {
    await notifyAssigned(ctx, access, item);
    await automate(ctx, access, { type: 'item_created', item });
  }
  return items;
}

const COLUMNS = ['text', 'notes', 'status', 'completed', 'priority', 'estimate', 'position', 'start_date', 'due_date',
  'parent_id', 'assignee_id', 'list_id', 'recur_unit', 'recur_interval'];

async function updateItem(ctx, id, patchInput) {
  const { pool, bus, user } = ctx;
  const access = await requireItem(pool, id, user.id, 'canEdit');
  const patch = normalize(patchInput);
  const moving = patch.list_id !== undefined && patch.list_id !== access.listId;
  if (!moving) delete patch.list_id;
  const target = moving ? await requireList(pool, patch.list_id, user.id, 'canEdit') : access;
  if (moving && patch.parent_id === undefined) patch.parent_id = null;

  const before = await fetchItem(pool, id);
  if (!before) throw new HttpError(404, 'Item not found');
  if (patch.assignee_id != null && (moving || patch.assignee_id !== before.assignee_id)) {
    await checkAssignee(pool, target.listId, patch.assignee_id);
  }

  let movedIds = [];
  const wasCompleted = await inTransaction(pool, async (db) => {
    const locked = await db.query('SELECT completed FROM list_items WHERE id = $1 FOR UPDATE', [id]);
    if (patch.parent_id != null) await checkParent(db, target.listId, patch.parent_id, Number(id));
    if (moving) {
      movedIds = await subtreeIds(db, id);
      if (patch.position === undefined) patch.position = await nextPosition(db, target.listId, patch.parent_id);
    }

    const sets = ['updated_at = NOW()'];
    const params = [id];
    for (const col of COLUMNS) {
      if (patch[col] === undefined) continue;
      params.push(patch[col]);
      sets.push(`${col} = $${params.length}`);
    }
    if (patch.due_date !== undefined) sets.push('reminder_sent = FALSE');
    if (patch.completed !== undefined && patch.completed !== locked.rows[0].completed) {
      params.push(patch.completed ? user.id : null);
      sets.push(`completed_at = ${patch.completed ? 'NOW()' : 'NULL'}`, `completed_by = $${params.length}`);
    }
    await db.query(`UPDATE list_items SET ${sets.join(', ')} WHERE id = $1`, params);
    if (patch.tags) await setTags(db, id, patch.tags, target.workspaceId);

    if (moving) {
      await db.query('UPDATE list_items SET list_id = $2 WHERE id = ANY($1)', [movedIds, target.listId]);
      // Anything that does not exist on the other side is dropped rather than left dangling.
      const audience = await listAudience(db, target.listId);
      await db.query(
        'UPDATE list_items SET assignee_id = NULL WHERE id = ANY($1) AND assignee_id IS NOT NULL AND NOT (assignee_id = ANY($2))',
        [movedIds, audience]);
      if (target.workspaceId !== access.workspaceId) {
        await db.query('DELETE FROM item_tags USING tags t WHERE item_id = ANY($1) AND t.id = tag_id AND t.workspace_id IS DISTINCT FROM $2', [movedIds, target.workspaceId]);
        await db.query('DELETE FROM item_dependencies WHERE item_id = ANY($1) OR depends_on_id = ANY($1)', [movedIds]);
      }
    }
    return locked.rows[0].completed;
  });

  const touched = await fetchItems(pool, moving ? movedIds : [Number(id)]);
  const item = touched.find((x) => x.id === Number(id));
  if (moving) bus.list(access.listId, 'items', { upsert: [], remove: touched.map((x) => x.id), moved: true });
  bus.list(item.list_id, 'items', { upsert: touched, remove: [] });

  // History
  const completedNow = item.completed && !wasCompleted;
  if (moving) await log(ctx, target, item, 'moved', { fromListId: access.listId });
  if (item.text !== before.text) await log(ctx, target, item, 'renamed', { from: before.text });
  if (item.status !== before.status) {
    await log(ctx, target, item, completedNow ? 'completed' : before.completed ? 'reopened' : 'status_changed', { from: before.status, to: item.status });
  }
  if (item.assignee_id !== before.assignee_id) {
    await log(ctx, target, item, item.assignee_id ? 'assigned' : 'unassigned', { assigneeId: item.assignee_id, from: before.assignee_id });
    await notifyAssigned(ctx, target, item);
  }
  if (item.due_date !== before.due_date) await log(ctx, target, item, 'due_changed', { from: before.due_date, to: item.due_date });
  if (item.priority !== before.priority) await log(ctx, target, item, 'priority_changed', { from: before.priority, to: item.priority });

  if (completedNow) {
    await sideEffects('recurrence', () => spawnNext(ctx, item));
    await sideEffects('unblock notification', () => notifyUnblocked(ctx, target, item));
  }

  // Automations
  if (item.status !== before.status) {
    await automate(ctx, target, { type: 'status_changed', item, to: item.status });
    if (completedNow) await automate(ctx, target, { type: 'item_completed', item });
  }
  if (item.priority !== before.priority) await automate(ctx, target, { type: 'priority_changed', item, to: item.priority });
  if (item.assignee_id !== before.assignee_id && item.assignee_id) await automate(ctx, target, { type: 'item_assigned', item, to: item.assignee_id });

  // Automations may have changed it again; hand back the final state.
  return ctx.depth ? item : (await fetchItem(pool, id)) || item;
}

async function spawnNext(ctx, item) {
  const next = await recurrenceService.maybeSpawnNext(ctx.pool, { item, prevCompleted: false });
  if (!next) return;
  // Finishing a weekly chore three weeks late should schedule the next one, not another overdue one.
  await ctx.pool.query(
    `UPDATE list_items n SET priority = o.priority, estimate = o.estimate, notes = o.notes, created_by = o.created_by,
       start_date = CASE WHEN o.start_date IS NULL THEN NULL ELSE n.due_date::date - (o.due_date::date - o.start_date) END
     FROM list_items o WHERE n.id = $1 AND o.id = $2`, [next.id, item.id]);
  await ctx.pool.query(
    `UPDATE list_items SET due_date = (
       SELECT MIN(d) FROM generate_series(due_date, due_date + interval '6 years', make_interval(
         days => CASE recur_unit WHEN 'day' THEN recur_interval WHEN 'week' THEN 7 * recur_interval ELSE 0 END,
         months => CASE recur_unit WHEN 'month' THEN recur_interval WHEN 'year' THEN 12 * recur_interval ELSE 0 END)) d
       WHERE d >= CURRENT_DATE)
     WHERE id = $1 AND due_date < CURRENT_DATE AND due_date > CURRENT_DATE - interval '5 years'`, [next.id]);
  await ctx.pool.query('INSERT INTO item_tags (item_id, tag_id) SELECT $1, tag_id FROM item_tags WHERE item_id = $2 ON CONFLICT DO NOTHING', [next.id, item.id]);
  await broadcastItem(ctx, next.id);
}

// When the last open blocker is done, tell the people who were waiting.
async function notifyUnblocked(ctx, access, item) {
  const r = await ctx.pool.query(
    `SELECT w.id, w.assignee_id FROM item_dependencies d JOIN list_items w ON w.id = d.item_id
     WHERE d.depends_on_id = $1 AND NOT w.completed AND w.deleted_at IS NULL AND w.assignee_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM item_dependencies d2 JOIN list_items b ON b.id = d2.depends_on_id
                       WHERE d2.item_id = w.id AND NOT b.completed AND b.deleted_at IS NULL)`, [item.id]);
  for (const w of r.rows) {
    await inbox.notify(ctx.pool, ctx.bus, {
      userId: w.assignee_id, actorId: ctx.user.id, workspaceId: access.workspaceId, itemId: w.id, kind: 'unblocked', body: item.text,
    });
  }
}

// Soft delete, with everything nested under it. Kept in Trash for 30 days.
async function deleteItem(ctx, id) {
  const access = await requireItem(ctx.pool, id, ctx.user.id, 'canEdit');
  const item = await fetchItem(ctx.pool, id);
  if (!item) throw new HttpError(404, 'Item not found');
  const ids = await subtreeIds(ctx.pool, id);
  const r = await ctx.pool.query('UPDATE list_items SET deleted_at = NOW() WHERE id = ANY($1) AND deleted_at IS NULL RETURNING id', [ids]);
  ctx.bus.list(access.listId, 'items', { upsert: [], remove: r.rows.map((x) => x.id) });
  await log(ctx, access, item, 'deleted');
  return { ids: r.rows.map((x) => x.id) };
}

async function restoreItem(ctx, id) {
  const access = await requireItem(ctx.pool, id, ctx.user.id, 'canEdit', { trashed: true });
  const row = (await ctx.pool.query('SELECT deleted_at FROM list_items WHERE id = $1', [id])).rows[0];
  if (!row.deleted_at) return fetchItems(ctx.pool, [Number(id)]);
  // Bring back only what went to Trash in the same action, compared in SQL to keep full precision.
  const restored = await ctx.pool.query(
    `UPDATE list_items SET deleted_at = NULL,
       parent_id = CASE WHEN id = $2 AND EXISTS (SELECT 1 FROM list_items p WHERE p.id = list_items.parent_id AND p.deleted_at IS NOT NULL)
                        THEN NULL ELSE parent_id END
     WHERE id = ANY($1) AND deleted_at = (SELECT deleted_at FROM list_items WHERE id = $2) RETURNING id`,
    [await subtreeIds(ctx.pool, id), id]);
  const items = await fetchItems(ctx.pool, restored.rows.map((x) => x.id));
  ctx.bus.list(access.listId, 'items', { upsert: items, remove: [] });
  // Items waiting on something restored are blocked again.
  const waiting = await ctx.pool.query(
    'SELECT DISTINCT item_id FROM item_dependencies WHERE depends_on_id = ANY($1) AND NOT (item_id = ANY($1))', [items.map((x) => x.id)]);
  for (const w of waiting.rows) await broadcastItem(ctx, w.item_id);
  const root = items.find((x) => x.id === Number(id));
  await log(ctx, access, root, 'restored');
  return items;
}

async function addDependency(ctx, id, dependsOnId) {
  const access = await requireItem(ctx.pool, id, ctx.user.id, 'canEdit');
  const other = await requireItem(ctx.pool, dependsOnId, ctx.user.id);
  if (access.workspaceId !== other.workspaceId) throw new HttpError(400, 'Both items must be in the same workspace');
  const loop = await ctx.pool.query(
    `WITH RECURSIVE up AS (
       SELECT $1::int AS id UNION SELECT d.depends_on_id FROM item_dependencies d JOIN up ON d.item_id = up.id
     ) SELECT 1 FROM up WHERE id = $2::int`, [dependsOnId, id]);
  if (loop.rows.length) throw new HttpError(400, 'That would make the two items wait on each other');
  await ctx.pool.query('INSERT INTO item_dependencies (item_id, depends_on_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [id, dependsOnId]);
  return broadcastItem(ctx, id);
}

async function removeDependency(ctx, id, dependsOnId) {
  await requireItem(ctx.pool, id, ctx.user.id, 'canEdit');
  await ctx.pool.query('DELETE FROM item_dependencies WHERE item_id = $1 AND depends_on_id = $2', [id, dependsOnId]);
  return broadcastItem(ctx, id);
}

module.exports = {
  STATUSES, RECUR_UNITS, GAP, ITEM_SELECT, fetchItem, fetchItems, broadcastItem, inTransaction, insertItem, log,
  createItem, createMany, updateItem, deleteItem, restoreItem, addDependency, removeDependency,
};
