// backend/services/workspaceService.js
'use strict';

async function listForUser(pool, userId) {
  const r = await pool.query(
    `SELECT w.*, m.role FROM workspaces w
     JOIN workspace_members m ON m.workspace_id = w.id
     WHERE m.user_id = $1 ORDER BY w.created_at`,
    [userId]
  );
  return r.rows;
}

async function create(pool, userId, name) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const w = await client.query(
      'INSERT INTO workspaces (name, owner_id) VALUES ($1,$2) RETURNING *',
      [name, userId]
    );
    await client.query(
      "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1,$2,'owner')",
      [w.rows[0].id, userId]
    );
    await client.query('COMMIT');
    return { ...w.rows[0], role: 'owner' };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function rename(pool, workspaceId, name) {
  const r = await pool.query(
    'UPDATE workspaces SET name=$1 WHERE id=$2 RETURNING *',
    [name, workspaceId]
  );
  return r.rows[0];
}

async function remove(pool, workspaceId) {
  await pool.query('DELETE FROM workspaces WHERE id=$1', [workspaceId]);
}

async function listMembers(pool, workspaceId) {
  const r = await pool.query(
    `SELECT m.user_id, u.email, u.name, u.avatar_color, m.role, m.capacity_hours FROM workspace_members m
     JOIN users u ON u.id = m.user_id WHERE m.workspace_id=$1 ORDER BY m.role`,
    [workspaceId]
  );
  return r.rows;
}

async function addMemberByEmail(pool, workspaceId, email, role) {
  const u = await pool.query('SELECT id, email FROM users WHERE email=$1', [email]);
  if (!u.rows.length) {
    const e = new Error('No such user');
    e.code = 'NO_USER';
    throw e;
  }
  const userId = u.rows[0].id;
  const safeRole = ['guest', 'member', 'admin'].includes(role) ? role : 'member';
  await pool.query(
    `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1,$2,$3)
     ON CONFLICT (workspace_id, user_id) DO UPDATE SET role = EXCLUDED.role
       WHERE workspace_members.role <> 'owner'`,
    [workspaceId, userId, safeRole]
  );
  return { user_id: userId, email: u.rows[0].email, role: safeRole };
}

// Offboarding: the person loses access to what the workspace shared, but their work stays.
// Lists they owned pass to the workspace owner and their open items become unassigned.
// Their private lists are the exception: nobody else could see those, so they stay theirs.
async function removeMember(pool, workspaceId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const mine = `SELECT l.id FROM lists l JOIN projects p ON p.id = l.project_id WHERE p.workspace_id = $1`;
    await client.query(
      `UPDATE lists SET user_id = (SELECT owner_id FROM workspaces WHERE id = $1)
       WHERE user_id = $2 AND visibility <> 'private' AND id IN (${mine})`,
      [workspaceId, userId]);
    await client.query(`DELETE FROM list_shares WHERE user_id = $2 AND list_id IN (${mine})`, [workspaceId, userId]);
    await client.query(
      `UPDATE list_items SET assignee_id = NULL WHERE assignee_id = $2 AND NOT completed
         AND list_id IN (${mine} AND NOT (l.user_id = $2 AND l.visibility = 'private'))`,
      [workspaceId, userId]);
    await client.query('DELETE FROM automations WHERE workspace_id = $1 AND created_by = $2', [workspaceId, userId]);
    await client.query('DELETE FROM notifications WHERE workspace_id = $1 AND user_id = $2', [workspaceId, userId]);
    await client.query('DELETE FROM workspace_members WHERE workspace_id = $1 AND user_id = $2', [workspaceId, userId]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Provisioning for new users — their own workspace + General project + owner membership (one txn).
async function provisionNewUser(pool, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Named after its owner, because this is what people they invite will see.
    const w = await client.query(
      `INSERT INTO workspaces (name, owner_id)
       SELECT CASE WHEN name IS NULL OR name = '' THEN 'Personal' ELSE split_part(name, ' ', 1) || '''s workspace' END, id
       FROM users WHERE id = $1 RETURNING id`,
      [userId]
    );
    const wsId = w.rows[0].id;
    await client.query(
      "INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1,$2,'owner')",
      [wsId, userId]
    );
    await client.query(
      "INSERT INTO projects (workspace_id, name) VALUES ($1,'General')",
      [wsId]
    );
    await client.query('COMMIT');
    return wsId;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

module.exports = {
  listForUser,
  create,
  rename,
  remove,
  listMembers,
  addMemberByEmail,
  removeMember,
  provisionNewUser,
};
