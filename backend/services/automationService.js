'use strict';
/**
 * "When X happens, do Y" rules.
 *
 * A rule acts with the permissions of the person who created it, never more. Rules can
 * trigger other rules, up to MAX_DEPTH, so two rules that undo each other cannot loop.
 */
const { HttpError } = require('../lib/http');
const { cleanText } = require('../lib/text');
const inbox = require('./inbox');
const { canEditListSql } = require('./access');
const { announceScoped } = require('./listScope');

const MAX_DEPTH = 3;
const TRIGGERS = ['item_created', 'item_completed', 'status_changed', 'priority_changed', 'item_assigned', 'item_overdue'];
const ACTIONS = ['set_status', 'set_priority', 'assign', 'add_tag', 'move_to_list', 'set_due', 'add_subtasks', 'comment', 'notify'];

function validate({ name, trigger, actions }) {
  const cleanName = cleanText(String(name || ''), 120);
  if (!cleanName) throw new HttpError(400, 'Give the automation a name');
  if (!trigger || !TRIGGERS.includes(trigger.type)) throw new HttpError(400, 'Choose what starts the automation');
  if (!Array.isArray(actions) || !actions.length || actions.length > 10) throw new HttpError(400, 'Add between 1 and 10 actions');
  const { STATUSES } = require('./itemService');
  const cleaned = actions.map((a) => {
    if (!a || !ACTIONS.includes(a.type)) throw new HttpError(400, 'Unknown action');
    const bad = () => { throw new HttpError(400, 'An action is missing its value'); };
    switch (a.type) {
      case 'set_status': return STATUSES.includes(a.value) ? { type: a.type, value: a.value } : bad();
      case 'set_priority': return Number.isInteger(a.value) && a.value >= 0 && a.value <= 4 ? { type: a.type, value: a.value } : bad();
      case 'set_due': return Number.isInteger(a.value) && a.value >= 0 && a.value <= 365 ? { type: a.type, value: a.value } : bad();
      case 'assign': case 'add_tag': case 'move_to_list': case 'notify':
        return Number.isInteger(a.value) && a.value > 0 ? { type: a.type, value: a.value } : bad();
      case 'comment': { const v = cleanText(a.value, 1000); return v ? { type: a.type, value: v } : bad(); }
      default: { // add_subtasks
        const v = (Array.isArray(a.value) ? a.value : []).map((t) => cleanText(String(t), 300)).filter(Boolean).slice(0, 30);
        return v.length ? { type: a.type, value: v } : bad();
      }
    }
  });
  const t = { type: trigger.type };
  if (trigger.to !== undefined && trigger.to !== null && trigger.to !== '') t.to = trigger.to;
  return { name: cleanName, trigger: t, actions: cleaned };
}

const matches = (trigger, event) => trigger.type === event.type && (trigger.to === undefined || String(trigger.to) === String(event.to));

async function run(ctx, access, event) {
  const depth = ctx.depth || 0;
  if (depth >= MAX_DEPTH || !access.workspaceId) return;
  const rules = (await ctx.pool.query(
    `SELECT * FROM automations WHERE enabled AND workspace_id = $1
       AND (project_id IS NULL OR project_id = $2) AND (list_id IS NULL OR list_id = $3)
       AND trigger->>'type' = $4 ORDER BY id`,
    [access.workspaceId, access.projectId, event.item.list_id, event.type]
  )).rows;
  for (const rule of rules) {
    if (!matches(rule.trigger, event)) continue;
    // Skip lists the rule's author cannot edit (e.g. someone else's private list).
    const author = await require('./access').getListAccess(ctx.pool, event.item.list_id, rule.created_by);
    if (author.canEdit) await execute(ctx, access, rule, event.item, depth);
  }
}

async function execute(ctx, access, rule, item, depth = 0) {
  const items = require('./itemService');
  const inner = { ...ctx, user: { id: rule.created_by }, via: rule.name, depth: depth + 1 };
  let error = null;
  try {
    for (const action of rule.actions) await perform(items, inner, access, item, action);
  } catch (e) {
    error = e instanceof HttpError ? e.message : 'Unexpected error';
    if (!(e instanceof HttpError)) console.error(`automation ${rule.id} failed:`, e);
  }
  const updated = await ctx.pool.query(
    'UPDATE automations SET run_count = run_count + 1, last_run_at = NOW(), last_error = $2 WHERE id = $1 RETURNING *',
    [rule.id, error]);
  if (updated.rows.length) await announceScoped(ctx.pool, ctx.bus, 'automations', updated.rows[0]);
}

async function perform(items, ctx, access, item, { type, value }) {
  switch (type) {
    case 'set_status': return items.updateItem(ctx, item.id, { status: value });
    case 'set_priority': return items.updateItem(ctx, item.id, { priority: value });
    case 'assign': return items.updateItem(ctx, item.id, { assignee_id: value });
    case 'move_to_list': return items.updateItem(ctx, item.id, { list_id: value });
    case 'set_due': {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + value);
      return items.updateItem(ctx, item.id, { due_date: d.toISOString().slice(0, 10) });
    }
    case 'add_tag': {
      const current = await items.fetchItem(ctx.pool, item.id);
      return items.updateItem(ctx, item.id, { tags: [...current.tags, value] });
    }
    case 'add_subtasks': {
      if (item.parent_id) return null; // never let "on create, add subtasks" recurse into its own output
      return items.createMany(ctx, item.list_id, value.map((text) => ({ text, parent_id: item.id })));
    }
    case 'comment':
      await require('./access').requireItem(ctx.pool, item.id, ctx.user.id, 'canComment');
      await ctx.pool.query('INSERT INTO comments (item_id, user_id, body) VALUES ($1,$2,$3)', [item.id, ctx.user.id, value]);
      ctx.bus.list(item.list_id, 'comment-created', { listId: item.list_id, itemId: item.id });
      return items.broadcastItem(ctx, item.id);
    case 'notify': {
      const audience = await require('./access').listAudience(ctx.pool, item.list_id);
      if (!audience.includes(value)) throw new HttpError(400, 'The person to notify cannot see this list');
      return inbox.notify(ctx.pool, ctx.bus, { userId: value, workspaceId: access.workspaceId, itemId: item.id, kind: 'automation', body: ctx.via });
    }
    default: return null;
  }
}

// Called on a timer: fire "item is overdue" rules once per item per due date.
// As in run(), lists the rule's author cannot edit are skipped.
async function runOverdueSweep(pool, bus) {
  const due = (await pool.query(
    `SELECT a.id AS automation_id, li.id AS item_id, li.due_date::date AS due_date, p.id AS project_id, a.workspace_id
     FROM automations a
     JOIN projects p ON p.workspace_id = a.workspace_id AND (a.project_id IS NULL OR a.project_id = p.id)
     JOIN lists l ON l.project_id = p.id AND NOT l.archived AND (a.list_id IS NULL OR a.list_id = l.id)
     JOIN list_items li ON li.list_id = l.id AND NOT li.completed AND li.deleted_at IS NULL AND li.due_date < CURRENT_DATE
     WHERE a.enabled AND a.trigger->>'type' = 'item_overdue' AND ${canEditListSql('a.created_by')}
       AND NOT EXISTS (SELECT 1 FROM automation_overdue_runs r WHERE r.automation_id = a.id AND r.item_id = li.id AND r.due_date = li.due_date::date)
     LIMIT 200`)).rows;
  const items = require('./itemService');
  for (const row of due) {
    const claimed = await pool.query(
      'INSERT INTO automation_overdue_runs (automation_id, item_id, due_date) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1',
      [row.automation_id, row.item_id, row.due_date]);
    const rule = (await pool.query('SELECT * FROM automations WHERE id = $1', [row.automation_id])).rows[0];
    const item = await items.fetchItem(pool, row.item_id);
    if (!claimed.rows.length || !rule || !item) continue;
    await execute({ pool, bus, user: { id: rule.created_by } }, { workspaceId: row.workspace_id, projectId: row.project_id }, rule, item);
  }
  return due.length;
}

module.exports = { TRIGGERS, ACTIONS, validate, run, runOverdueSweep };
