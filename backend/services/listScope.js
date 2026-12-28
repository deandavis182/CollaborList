'use strict';
/**
 * Goals and automations belong to a workspace but can be attached to one list. Those
 * attached to a list are only for people who can open it: their names and contents
 * would otherwise give a private list away.
 */
const { canViewListSql } = require('./access');

// SQL predicate: may the user bound at `userParam` see the goal or automation aliased `alias`?
const canViewScopedSql = (userParam, alias) =>
  `(${alias}.list_id IS NULL OR EXISTS (SELECT 1 FROM lists l WHERE l.id = ${alias}.list_id AND ${canViewListSql(userParam)}))`;

// Tell everyone who may see a changed goal or automation, and take it away from those who no longer may.
async function announceScoped(pool, bus, type, row, before = row) {
  if (row.list_id == null) {
    bus.workspace(row.workspace_id, 'entity', { type, upsert: row });
    return;
  }
  if (before.list_id !== row.list_id) bus.workspace(row.workspace_id, 'entity', { type, remove: row.id });
  const r = await pool.query(
    `SELECT m.user_id FROM workspace_members m JOIN lists l ON l.id = $2
     WHERE m.workspace_id = $1 AND ${canViewListSql('m.user_id')}`, [row.workspace_id, row.list_id]);
  for (const { user_id: id } of r.rows) bus.user(id, 'entity', { type, upsert: row });
}

// Call before deleting lists. Without its list, a progress goal would start counting the whole
// workspace, and any goal on a private list would become visible to everyone. Returns the ids removed.
async function removeGoalsOfLists(db, listIds) {
  const r = await db.query(
    `DELETE FROM goals g USING lists l
     WHERE l.id = g.list_id AND l.id = ANY($1) AND (g.metric = 'tasks' OR l.visibility = 'private') RETURNING g.id`, [listIds]);
  return r.rows.map((x) => x.id);
}

module.exports = { canViewScopedSql, announceScoped, removeGoalsOfLists };
