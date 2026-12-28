'use strict';
// Who gets told which list someone has open, over real connections.
const http = require('http');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { io: connect } = require('socket.io-client');
const pool = require('../db/pool');
const { createBus } = require('../realtime/bus');
const { attachSockets } = require('../realtime/sockets');

const SECRET = 'test-secret';
const DOMAIN = '@presence.test';
const id = async (sql, params) => (await pool.query(`${sql} RETURNING id`, params)).rows[0].id;
const cleanup = () => pool.query('DELETE FROM users WHERE email LIKE $1', [`%${DOMAIN}`]);
let server; let io; let me; let friend; let shared; let elsewhere; let secret; let open;
const sockets = [];

async function join(userId) {
  const socket = connect(`http://localhost:${server.address().port}`, { auth: { token: jwt.sign({ id: userId, email: `u${userId}` }, SECRET) }, transports: ['websocket'] });
  sockets.push(socket);
  const seen = [];
  socket.on('presence-update', (d) => seen.push(d));
  await new Promise((resolve) => { socket.on('ready', resolve); });
  return { socket, seen };
}
// Every list `watcher` was told `me` has open, in the workspace they share, once `mover` opens one.
async function afterOpening(mover, watcher, listId) {
  await settled(watcher); // whatever joining set off
  watcher.seen.length = 0;
  mover.socket.emit('presence-list', listId);
  await settled(watcher);
  return watcher.seen.filter((d) => d.workspace_id === shared).map((d) => d.online.find((p) => p.user_id === me).list_id);
}
// Resolves when at least one message is in and no more have come for a moment.
async function settled({ seen }) {
  let count = 0;
  while (!seen.length || seen.length !== count) {
    count = seen.length;
    await new Promise((resolve) => { setTimeout(resolve, 100); });
  }
}

beforeAll(async () => {
  await cleanup();
  const user = (name) => id("INSERT INTO users (email, password_hash) VALUES ($1, 'x')", [name + DOMAIN]);
  me = await user('me'); friend = await user('friend');
  const workspace = async (name, members) => {
    const ws = await id('INSERT INTO workspaces (name, owner_id) VALUES ($1, $2)', [name, me]);
    for (const m of members) await pool.query('INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1,$2,$3)', [ws, m, m === me ? 'owner' : 'member']);
    return { ws, project: await id("INSERT INTO projects (workspace_id, name) VALUES ($1, 'P')", [ws]) };
  };
  const a = await workspace('Shared', [me, friend]);
  const b = await workspace('Only me', [me]);
  shared = a.ws;
  const list = (project, visibility) => id("INSERT INTO lists (name, user_id, project_id, visibility) VALUES ('L', $1, $2, $3)", [me, project, visibility]);
  open = await list(a.project, 'workspace'); secret = await list(a.project, 'private'); elsewhere = await list(b.project, 'workspace');

  server = http.createServer();
  io = new Server(server);
  attachSockets(io, { pool, bus: createBus(io, pool), jwtSecret: SECRET });
  await new Promise((resolve) => { server.listen(0, resolve); });
});
afterAll(async () => {
  sockets.forEach((s) => s.disconnect());
  await new Promise((resolve) => { io.close(resolve); });
  await cleanup();
  await pool.end();
});

test('people only learn which list someone has open when they can open it too', async () => {
  const watcher = await join(friend);
  const mover = await join(me);
  expect(await afterOpening(mover, watcher, open)).toEqual([open]);
  expect(await afterOpening(mover, watcher, secret)).toEqual([null]);
  // A list everyone in another workspace can see is still nothing to people outside it.
  expect(await afterOpening(mover, watcher, elsewhere)).toEqual([null]);
  await pool.query("INSERT INTO list_shares (list_id, user_id, permission) VALUES ($1, $2, 'view')", [secret, friend]);
  expect(await afterOpening(mover, watcher, secret)).toEqual([secret]);
});
