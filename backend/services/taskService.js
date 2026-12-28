// backend/services/taskService.js
'use strict';

async function forUser(pool, userId, { limit = 200 } = {}) {
  const r = await pool.query(
    `SELECT li.*, l.name AS list_name, l.project_id AS project_id, p.name AS project_name, p.workspace_id AS workspace_id
FROM list_items li
JOIN lists l ON l.id = li.list_id
LEFT JOIN projects p ON p.id = l.project_id
WHERE li.assignee_id = $1
  AND li.deleted_at IS NULL
  AND (
    l.user_id = $1
    OR EXISTS (SELECT 1 FROM list_shares ls WHERE ls.list_id = l.id AND ls.user_id = $1)
    OR (l.visibility = 'workspace' AND EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = p.workspace_id AND wm.user_id = $1))
  )
ORDER BY li.due_date ASC NULLS LAST, li.created_at ASC
LIMIT $2`,
    [userId, limit]
  );
  return r.rows;
}

async function accessibleForUser(pool, userId, { limit = 500 } = {}) {
  const r = await pool.query(
    `SELECT li.*, l.name AS list_name, l.project_id AS project_id, p.name AS project_name, p.workspace_id AS workspace_id,
            u.email AS assignee_email
FROM list_items li
JOIN lists l ON l.id = li.list_id
LEFT JOIN projects p ON p.id = l.project_id
LEFT JOIN users u ON u.id = li.assignee_id
WHERE li.deleted_at IS NULL
  AND (
    l.user_id = $1
    OR EXISTS (SELECT 1 FROM list_shares ls WHERE ls.list_id = l.id AND ls.user_id = $1)
    OR (l.visibility = 'workspace' AND EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.workspace_id = p.workspace_id AND wm.user_id = $1))
  )
ORDER BY li.due_date ASC NULLS LAST, li.created_at ASC
LIMIT $2`,
    [userId, limit]
  );
  return r.rows;
}

module.exports = { forUser, accessibleForUser };
