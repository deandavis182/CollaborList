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

// Everything in the workspace goes, except other people's private lists: the owner cannot see
// those and may not know they exist, so each moves to a workspace of its author's.
async function remove(pool, workspaceId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Holds off new lists until this is done, so none can slip in and be destroyed.
    await client.query('SELECT id FROM projects WHERE workspace_id = $1 FOR UPDATE', [workspaceId]);
    const authors = await client.query(
      `SELECT DISTINCT l.user_id FROM lists l JOIN projects p ON p.id = l.project_id JOIN workspaces w ON w.id = p.workspace_id
       WHERE w.id = $1 AND l.visibility = 'private' AND l.user_id <> w.owner_id`, [workspaceId]);
    for (const { user_id: id } of authors.rows) await movePrivateListsHome(client, workspaceId, id);
    // Lists only SET NULL when their project goes, so remove them explicitly.
    await client.query('DELETE FROM lists WHERE project_id IN (SELECT id FROM projects WHERE workspace_id = $1)', [workspaceId]);
    await client.query('DELETE FROM workspaces WHERE id = $1', [workspaceId]);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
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

// The General project of the oldest workspace this person owns, made on the spot if they own none.
async function homeProject(db, userId) {
  let ws = (await db.query('SELECT id FROM workspaces WHERE owner_id = $1 ORDER BY id LIMIT 1', [userId])).rows[0];
  if (!ws) {
    ws = (await db.query("INSERT INTO workspaces (name, owner_id) VALUES ('Personal', $1) RETURNING id", [userId])).rows[0];
    await db.query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1,$2,'owner')", [ws.id, userId]);
  }
  const found = await db.query(
    "SELECT id FROM projects WHERE workspace_id = $1 ORDER BY (name = 'General') DESC, id LIMIT 1", [ws.id]);
  if (found.rows.length) return found.rows[0].id;
  return (await db.query("INSERT INTO projects (workspace_id, name) VALUES ($1,'General') RETURNING id", [ws.id])).rows[0].id;
}

// Move someone's private lists out of a workspace and into one of their own.
async function movePrivateListsHome(db, workspaceId, userId) {
  const kept = (await db.query(
    `SELECT l.id FROM lists l JOIN projects p ON p.id = l.project_id
     WHERE p.workspace_id = $1 AND l.user_id = $2 AND l.visibility = 'private'`, [workspaceId, userId])).rows.map((r) => r.id);
  if (!kept.length) return;
  const home = await homeProject(db, userId);
  await db.query('UPDATE lists SET project_id = $2 WHERE id = ANY($1)', [kept, home]);
  // Tags and rules belong to the workspace being left; links to items staying behind are cut.
  await db.query('DELETE FROM item_tags it USING list_items li WHERE li.id = it.item_id AND li.list_id = ANY($1)', [kept]);
  await db.query(
    `DELETE FROM item_dependencies d USING list_items a, list_items b
     WHERE a.id = d.item_id AND b.id = d.depends_on_id AND (a.list_id = ANY($1)) <> (b.list_id = ANY($1))`, [kept]);
  await db.query('DELETE FROM automations WHERE list_id = ANY($1)', [kept]);
  // Goals go along. Cut loose, a progress goal would start counting the whole workspace.
  await db.query(
    `UPDATE goals SET workspace_id = (SELECT workspace_id FROM projects WHERE id = $2), project_id = NULL, owner_id = $3
     WHERE list_id = ANY($1)`, [kept, home, userId]);
}

// Offboarding: the person loses access to what the workspace shared, but their work stays.
// Lists they owned pass to the workspace owner and their open items become unassigned.
// Their private lists are the exception: nobody else could see those, so they go with them,
// into a workspace of their own. Left behind, they would die with this workspace and
// block deleting the project they sat in.
async function removeMember(pool, workspaceId, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const mine = `SELECT l.id FROM lists l JOIN projects p ON p.id = l.project_id WHERE p.workspace_id = $1`;
    await movePrivateListsHome(client, workspaceId, userId);
    await client.query(
      `UPDATE lists SET user_id = (SELECT owner_id FROM workspaces WHERE id = $1) WHERE user_id = $2 AND id IN (${mine})`,
      [workspaceId, userId]);
    await client.query(`DELETE FROM list_shares WHERE user_id = $2 AND list_id IN (${mine})`, [workspaceId, userId]);
    await client.query(
      `UPDATE list_items SET assignee_id = NULL WHERE assignee_id = $2 AND NOT completed AND list_id IN (${mine})`,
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
