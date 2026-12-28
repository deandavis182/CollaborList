// backend/services/projectService.js
'use strict';
const { inTransaction } = require('./itemService');
const { removeGoalsOfLists } = require('./listScope');

async function listForWorkspace(pool, workspaceId) {
  const r = await pool.query(
    'SELECT * FROM projects WHERE workspace_id=$1 ORDER BY position, created_at', [workspaceId]);
  return r.rows;
}

async function create(pool, workspaceId, { name, color = null, wedding_date = null, icon = null }) {
  const r = await pool.query(
    'INSERT INTO projects (workspace_id, name, color, wedding_date, icon) VALUES ($1,$2,$3,$4,$5) RETURNING *',
    [workspaceId, name, color, wedding_date, icon]);
  return r.rows[0];
}

async function getWorkspaceIdForProject(pool, projectId) {
  const r = await pool.query('SELECT workspace_id FROM projects WHERE id=$1', [projectId]);
  return r.rows.length ? r.rows[0].workspace_id : null;
}

async function update(pool, projectId, fields) {
  const allowed = ['name', 'color', 'wedding_date', 'archived', 'position', 'icon'];
  const sets = [], vals = [];
  for (const k of allowed) {
    if (k in fields && fields[k] !== undefined) {
      vals.push(fields[k]);
      sets.push(`${k}=$${vals.length}`);
    }
  }
  if (!sets.length) {
    const r = await pool.query('SELECT * FROM projects WHERE id=$1', [projectId]);
    return r.rows[0];
  }
  vals.push(projectId);
  const r = await pool.query(
    `UPDATE projects SET ${sets.join(', ')} WHERE id=$${vals.length} RETURNING *`, vals);
  return r.rows[0];
}

// Lists go with their project. (The FK alone would leave them orphaned and unreachable.)
// So do progress goals measured by the project, which would otherwise start counting the whole workspace.
// Returns the ids of the goals removed.
async function remove(pool, projectId) {
  return inTransaction(pool, async (db) => {
    const lists = (await db.query('SELECT id FROM lists WHERE project_id=$1', [projectId])).rows.map((r) => r.id);
    const goals = await removeGoalsOfLists(db, lists);
    const own = await db.query("DELETE FROM goals WHERE project_id=$1 AND metric='tasks' RETURNING id", [projectId]);
    await db.query('DELETE FROM lists WHERE project_id=$1', [projectId]);
    await db.query('DELETE FROM projects WHERE id=$1', [projectId]);
    return [...goals, ...own.rows.map((r) => r.id)];
  });
}

module.exports = { listForWorkspace, create, getWorkspaceIdForProject, update, remove };
