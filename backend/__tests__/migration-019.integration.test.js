'use strict';
const pool = require('../db/pool');
const { runMigrations, migrations } = require('../db/migrations');

const DOMAIN = '@mig019.test';
const sql = () => migrations.find((m) => m.name === '019_rehome_remaining_orphan_lists').sql;
const cleanup = () => pool.query('DELETE FROM users WHERE email LIKE $1', [`%${DOMAIN}`]);
const user = async (name) => (await pool.query("INSERT INTO users (email, password_hash) VALUES ($1, 'x') RETURNING id", [name + DOMAIN])).rows[0].id;
const orphanList = async (userId) => (await pool.query(
  "INSERT INTO lists (name, user_id, visibility) VALUES ('Old list', $1, 'workspace') RETURNING id", [userId])).rows[0].id;
const home = async (listId) => (await pool.query(
  `SELECT l.visibility, p.name AS project, w.id AS workspace_id, w.name AS workspace, w.owner_id,
          (SELECT role FROM workspace_members m WHERE m.workspace_id = w.id AND m.user_id = l.user_id) AS role
   FROM lists l LEFT JOIN projects p ON p.id = l.project_id LEFT JOIN workspaces w ON w.id = p.workspace_id WHERE l.id = $1`, [listId])).rows[0];

beforeAll(async () => { await runMigrations(); await cleanup(); });
afterAll(async () => { await cleanup(); await pool.end(); });

test('a project-less list is re-homed when its owner renamed their Personal workspace', async () => {
  const id = await user('renamed');
  const w = (await pool.query("INSERT INTO workspaces (name, owner_id) VALUES ('Our house', $1) RETURNING id", [id])).rows[0].id;
  await pool.query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')", [w, id]);
  const listId = await orphanList(id);
  await pool.query(sql());
  expect(await home(listId)).toMatchObject({ visibility: 'private', project: 'General', workspace_id: w, role: 'owner' });
});

test('an owner with no workspace at all gets one', async () => {
  const id = await user('none');
  const listId = await orphanList(id);
  await pool.query(sql());
  expect(await home(listId)).toMatchObject({ visibility: 'private', project: 'General', workspace: 'Personal', owner_id: id, role: 'owner' });
});

test('lists that already have a project are left alone, and running twice changes nothing', async () => {
  const id = await user('settled');
  const w = (await pool.query("INSERT INTO workspaces (name, owner_id) VALUES ('Team', $1) RETURNING id", [id])).rows[0].id;
  const p = (await pool.query("INSERT INTO projects (workspace_id, name) VALUES ($1, 'Launch') RETURNING id", [w])).rows[0].id;
  const listId = (await pool.query("INSERT INTO lists (name, user_id, project_id) VALUES ('Plan', $1, $2) RETURNING id", [id, p])).rows[0].id;
  await pool.query(sql());
  await pool.query(sql());
  expect(await home(listId)).toMatchObject({ visibility: 'workspace', project: 'Launch' });
  expect((await pool.query('SELECT COUNT(*)::int AS n FROM projects WHERE workspace_id = $1', [w])).rows[0].n).toBe(1);
});
