'use strict';
// In-app notifications. Push (OS-level) delivery stays in notificationService.
const { canViewListSql, canViewItem } = require('./access');

const SELECT = `
  SELECT n.id, n.user_id, n.workspace_id, n.item_id, n.actor_id, n.kind, n.body, n.read_at, n.created_at,
         COALESCE(ua.name, split_part(ua.email, '@', 1)) AS actor_name, ua.email AS actor_email, ua.avatar_color AS actor_color,
         li.text AS item_text, li.list_id, li.completed AS item_completed, l.project_id
  FROM notifications n
  LEFT JOIN users ua ON ua.id = n.actor_id
  LEFT JOIN list_items li ON li.id = n.item_id
  LEFT JOIN lists l ON l.id = li.list_id`;

async function notify(pool, bus, { userId, actorId = null, workspaceId, itemId = null, kind, body = null }) {
  if (userId == null || (actorId != null && Number(userId) === Number(actorId))) return null;
  // Nothing about an item goes to someone who can no longer open its list.
  if (itemId != null && !(await canViewItem(pool, itemId, userId))) return null;
  const ins = await pool.query(
    `INSERT INTO notifications (user_id, workspace_id, item_id, actor_id, kind, body)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [userId, workspaceId, itemId, actorId, kind, body]
  );
  const row = (await pool.query(`${SELECT} WHERE n.id = $1`, [ins.rows[0].id])).rows[0];
  bus.user(userId, 'notification', row);
  return row;
}

async function listFor(pool, userId, limit = 100) {
  const r = await pool.query(
    `${SELECT} WHERE n.user_id = $1 AND (n.item_id IS NULL OR (li.deleted_at IS NULL AND ${canViewListSql('$1')}))
     ORDER BY n.id DESC LIMIT $2`,
    [userId, limit]
  );
  return r.rows;
}

async function setRead(pool, userId, { ids = null, read = true }) {
  await pool.query(
    `UPDATE notifications SET read_at = ${read ? 'COALESCE(read_at, NOW())' : 'NULL'}
     WHERE user_id = $1 AND ($2::int[] IS NULL OR id = ANY($2))`,
    [userId, ids]
  );
}

module.exports = { notify, listFor, setRead };
