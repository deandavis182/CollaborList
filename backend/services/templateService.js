'use strict';
const templates = require('../lib/templates');
const { HttpError } = require('../lib/http');
const { cleanText } = require('../lib/text');
const fieldService = require('./fieldService');

const summaries = () => templates.map(({ key, group, icon, color, name, blurb, single, lists }) => ({
  key, group, icon, color, name, blurb, single: Boolean(single),
  lists: lists.map((l) => ({ name: l.name, icon: l.icon, count: l.items.length })),
}));

const addDays = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// Runs inside the caller's transaction. Adds to `projectId` when given, otherwise makes a new project.
async function apply(db, { key, workspaceId, userId, projectId, startDate, name }) {
  const template = templates.find((x) => x.key === key);
  if (!template) throw new HttpError(404, 'Template not found');
  let project = projectId;
  if (!project) {
    project = (await db.query(
      `INSERT INTO projects (workspace_id, name, color, icon, position)
       VALUES ($1,$2,$3,$4, (SELECT COALESCE(MAX(position),0) + 1 FROM projects WHERE workspace_id = $1)) RETURNING id`,
      [workspaceId, name || template.name, template.color, template.icon])).rows[0].id;
  }
  const byText = new Map();
  const waits = [];
  const listIds = [];
  for (const list of template.lists) {
    const listName = cleanText(projectId && template.single && name ? name : list.name, 255);
    const listId = (await db.query(
      `INSERT INTO lists (name, user_id, project_id, kind, icon, position)
       VALUES ($1,$2,$3,$4,$5, (SELECT COALESCE(MAX(position),0) + 1024 FROM lists WHERE project_id = $3)) RETURNING id`,
      [listName, userId, project, list.kind, list.icon])).rows[0].id;
    listIds.push(listId);
    if (list.preset) await fieldService.applyPreset(db, listId, list.preset);
    let position = 0;
    const insert = async (item, parentId) => {
      position += 1024;
      const due = item.day === undefined ? null : addDays(startDate, item.day);
      const id = (await db.query(
        `INSERT INTO list_items (list_id, text, position, parent_id, priority, estimate, due_date, start_date, recur_unit, recur_interval, created_by, status, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'To do','') RETURNING id`,
        [listId, item.text, position, parentId, item.priority || 0, item.estimate ?? null, due,
          item.span ? addDays(due, -item.span) : null, item.recur?.[0] ?? null, item.recur?.[1] ?? null, userId])).rows[0].id;
      byText.set(item.text, id);
      if (item.after) waits.push([id, item.after]);
      for (const child of item.children || []) await insert({ text: child }, id);
    };
    for (const item of list.items) await insert(item, null);
  }
  for (const [id, after] of waits) {
    await db.query('INSERT INTO item_dependencies (item_id, depends_on_id) VALUES ($1,$2)', [id, byText.get(after)]);
  }
  return { project_id: project, list_ids: listIds };
}

module.exports = { summaries, apply };
