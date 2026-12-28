// End-to-end API tests against the real app and a real database.
'use strict';
process.env.TZ = 'UTC';
process.env.AUTH_RATE_LIMIT = '1000';
const request = require('supertest');
const pool = require('../db/pool');
const { createApp } = require('../app');
const { runOverdueSweep } = require('../services/automationService');
const { runDueNotices, emptyTrash } = require('../jobs/housekeeping');
const { findDueItems } = require('../jobs/reminders');

const JWT_SECRET = 'test-secret';
const DOMAIN = '@api-int.test';
let app;
let events;
const people = {};

const recorder = () => ({
  list: (id, event, data) => events.push({ room: `list-${id}`, event, data }),
  workspace: (id, event, data) => events.push({ room: `workspace-${id}`, event, data }),
  user: (id, event, data) => events.push({ room: `user-${id}`, event, data }),
  syncUsers: async () => {}, syncWorkspace: async () => {},
});

const api = (who, method, url, body) => {
  const r = request(app)[method](`/api${url}`).set('X-CSRF-Token', '1');
  if (who) r.set('Authorization', `Bearer ${people[who].token}`);
  return body === undefined ? r : r.send(body);
};
const ok = async (promise, status = 200) => {
  const res = await promise;
  if (res.status !== status) throw new Error(`expected ${status}, got ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body;
};
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

let ws; let project; let list;
const newList = (who = 'owner', extra = {}) => ok(api(who, 'post', '/lists', { name: 'L', project_id: project.id, ...extra }), 201);
const newItem = (who, listId, extra = {}) => ok(api(who, 'post', `/lists/${listId}/items`, { text: 'Thing', ...extra }), 201);

const cleanup = () => pool.query('DELETE FROM users WHERE email LIKE $1', [`%${DOMAIN}`]);

beforeAll(async () => {
  events = [];
  app = createApp({ pool, bus: recorder(), jwtSecret: JWT_SECRET });
  await cleanup();
  for (const name of ['owner', 'admin', 'member', 'guest', 'outsider']) {
    people[name] = await ok(request(app).post('/api/auth/register').send({ email: name + DOMAIN, password: 'Passw0rdA', name }), 201);
  }
  ws = await ok(api('owner', 'post', '/workspaces', { name: 'Team' }), 201);
  for (const role of ['admin', 'member', 'guest']) {
    await ok(api('owner', 'post', `/workspaces/${ws.id}/members`, { email: role + DOMAIN, role }), 201);
  }
  project = await ok(api('owner', 'post', `/workspaces/${ws.id}/projects`, { name: 'P', color: '#257de0' }), 201);
  list = await newList();
});
beforeEach(() => { events = []; });
afterAll(async () => { await cleanup(); await pool.end(); });

describe('who can do what', () => {
  test('a workspace member can open a list someone else made, add to it and check things off', async () => {
    const item = await newItem('owner', list.id, { text: 'Milk' });
    const seen = await ok(api('member', 'get', `/lists/${list.id}/items`));
    expect(seen.map((i) => i.text)).toContain('Milk');
    const done = await ok(api('member', 'put', `/items/${item.id}`, { completed: true }));
    expect(done).toMatchObject({ completed: true, status: 'Done', completed_by: people.member.user.id });
    await newItem('member', list.id);
  });

  test('a guest can look and comment but not change anything', async () => {
    const item = await newItem('owner', list.id);
    await ok(api('guest', 'get', `/items/${item.id}`));
    await ok(api('guest', 'post', `/items/${item.id}/comments`, { body: 'Nice' }), 201);
    for (const call of [
      api('guest', 'put', `/items/${item.id}`, { text: 'x' }), api('guest', 'delete', `/items/${item.id}`),
      api('guest', 'post', `/lists/${list.id}/items`, { text: 'x' }), api('guest', 'put', `/lists/${list.id}`, { name: 'x' }),
      api('guest', 'post', '/lists', { name: 'x', project_id: project.id }), api('guest', 'post', `/workspaces/${ws.id}/goals`, { name: 'x' }),
      api('guest', 'post', `/items/${item.id}/time`, { minutes: 5 }), api('guest', 'get', `/workspaces/${ws.id}/export.csv`),
    ]) expect((await call).status).toBe(403);
  });

  test('an outsider sees nothing', async () => {
    const item = await newItem('owner', list.id);
    for (const [method, url, body] of [
      ['get', `/lists/${list.id}`], ['get', `/lists/${list.id}/items`], ['get', `/items/${item.id}`], ['put', `/items/${item.id}`, { text: 'x' }],
      ['delete', `/items/${item.id}`], ['post', `/items/${item.id}/restore`], ['delete', `/lists/${list.id}`],
    ]) expect((await api('outsider', method, url, body)).status).toBe(404);
    for (const path of ['snapshot', 'insights', 'trash', 'export.csv', 'search?q=thing', 'members']) {
      expect((await api('outsider', 'get', `/workspaces/${ws.id}/${path}`)).status).toBe(403);
    }
    expect((await request(app).get(`/api/workspaces/${ws.id}/snapshot`)).status).toBe(401);
  });

  test('private lists stay private everywhere, even from admins', async () => {
    const secret = await newList('member', { visibility: 'private', name: 'Gift ideas' });
    const item = await newItem('member', secret.id, { text: 'Surprise necklace', due_date: day(1) });
    await ok(api('member', 'put', `/items/${item.id}`, { status: 'Doing' }));
    for (const who of ['owner', 'admin']) {
      expect((await api(who, 'get', `/items/${item.id}`)).status).toBe(404);
      const paths = ['snapshot', 'search?q=necklace', 'trash', 'export.csv'];
      for (const p of paths) {
        const res = await api(who, 'get', `/workspaces/${ws.id}/${p}`);
        expect(JSON.stringify(res.body) + res.text).not.toMatch(/necklace|Gift ideas/);
      }
      for (const url of [`/activity/workspace/${ws.id}`, `/projects/${project.id}/items`, `/projects/${project.id}/lists`, '/me/items', '/lists']) {
        expect(JSON.stringify((await api(who, 'get', url)).body)).not.toMatch(/necklace|Gift ideas/);
      }
    }
    expect(events.filter((e) => e.room.startsWith('workspace-')).map((e) => JSON.stringify(e)).join()).not.toMatch(/necklace/);
    expect((await api('admin', 'delete', `/projects/${project.id}`)).status).toBe(409);
    // …until shared directly.
    await ok(api('member', 'post', `/lists/${secret.id}/share`, { email: `outsider${DOMAIN}`, permission: 'view' }), 201);
    expect((await api('outsider', 'get', `/items/${item.id}`)).body.can_edit).toBe(false);
    expect((await api('outsider', 'put', `/items/${item.id}`, { text: 'x' })).status).toBe(403);
    const other = (await ok(api('outsider', 'get', '/workspaces')))[0];
    const snap = await ok(api('outsider', 'get', `/workspaces/${other.id}/snapshot`));
    expect(snap.lists.map((l) => l.name)).toContain('Gift ideas');
  });

  test('removing a member hands their lists to the owner and cuts access', async () => {
    const extra = await ok(request(app).post('/api/auth/register').send({ email: `leaver${DOMAIN}`, password: 'Passw0rdA' }), 201);
    people.leaver = extra;
    await ok(api('owner', 'post', `/workspaces/${ws.id}/members`, { email: `leaver${DOMAIN}` }), 201);
    const theirs = await newList('leaver');
    const item = await newItem('leaver', theirs.id, { assignee_id: extra.user.id });
    expect((await api('admin', 'delete', `/workspaces/${ws.id}/members/${extra.user.id}`)).status).toBe(403);
    await ok(api('owner', 'delete', `/workspaces/${ws.id}/members/${extra.user.id}`));
    expect((await api('leaver', 'get', `/lists/${theirs.id}`)).status).toBe(404);
    expect((await ok(api('owner', 'get', `/items/${item.id}`))).item.assignee_id).toBeNull();
    expect((await api('owner', 'delete', `/workspaces/${ws.id}/members/${people.owner.user.id}`)).status).toBe(400);
  });

  test('a private list stays with the person who made it when they leave the workspace', async () => {
    people.quitter = await ok(request(app).post('/api/auth/register').send({ email: `quitter${DOMAIN}`, password: 'Passw0rdA' }), 201);
    const me = people.quitter.user.id;
    await ok(api('owner', 'post', `/workspaces/${ws.id}/members`, { email: `quitter${DOMAIN}` }), 201);
    const corner = await ok(api('owner', 'post', `/workspaces/${ws.id}/projects`, { name: 'Corner' }), 201);
    const tag = await ok(api('owner', 'post', `/workspaces/${ws.id}/tags`, { name: 'leaving-tag' }), 201);
    const secret = await ok(api('quitter', 'post', '/lists', { name: 'Diary', visibility: 'private', project_id: corner.id }), 201);
    const item = await newItem('quitter', secret.id, { text: 'Dear diary', assignee_id: me, tags: [tag.id] });
    const open = await newList('quitter', { name: 'Team notes' });
    const goal = await ok(api('quitter', 'post', `/workspaces/${ws.id}/goals`, { name: 'Write daily', metric: 'tasks', list_id: secret.id }), 201);
    await ok(api('quitter', 'delete', `/workspaces/${ws.id}/members/${me}`));

    // The owner inherits the shared list, never the private one.
    expect((await ok(api('owner', 'get', `/lists/${open.id}`))).owner_id).toBe(people.owner.user.id);
    expect((await api('owner', 'get', `/lists/${secret.id}`)).status).toBe(404);
    expect((await api('owner', 'get', `/items/${item.id}`)).status).toBe(404);

    // It moves with its author into their own workspace, still assigned, minus the old workspace's tags.
    const home = (await ok(api('quitter', 'get', '/workspaces')))[0];
    expect(await ok(api('quitter', 'get', `/lists/${secret.id}`))).toMatchObject({ owner_id: me, workspace_id: home.id, visibility: 'private' });
    expect((await ok(api('quitter', 'get', `/items/${item.id}`))).item).toMatchObject({ assignee_id: me, tags: [] });
    // So nothing of theirs is left to block, or be destroyed by, cleaning up the old workspace.
    await ok(api('owner', 'delete', `/projects/${corner.id}`));
    await ok(api('quitter', 'get', `/lists/${secret.id}`));
    const snap = await ok(api('quitter', 'get', `/workspaces/${home.id}/snapshot`));
    expect(snap.lists.map((l) => l.id)).toContain(secret.id);
    expect(snap.items.map((i) => i.id)).toContain(item.id);
    expect(snap.lists.map((l) => l.id)).not.toContain(open.id);
    // A goal on that list goes along, still tied to it.
    expect(snap.goals.find((g) => g.id === goal.id)).toMatchObject({ list_id: secret.id, owner_id: me });
    expect((await ok(api('owner', 'get', `/workspaces/${ws.id}/snapshot`))).goals.map((g) => g.id)).not.toContain(goal.id);
  });
});

describe('what a private list gives away', () => {
  const scoped = async (who, listId) => ({
    goal: await ok(api(who, 'post', `/workspaces/${ws.id}/goals`, { name: 'Ring fund', metric: 'tasks', list_id: listId }), 201),
    rule: await ok(api(who, 'post', `/workspaces/${ws.id}/automations`, {
      name: 'Ring plan', list_id: listId, trigger: { type: 'item_created' }, actions: [{ type: 'comment', value: 'Hide the ring' }],
    }), 201),
  });
  const snapshot = async (who) => ok(api(who, 'get', `/workspaces/${ws.id}/snapshot`));
  const told = (who) => events.filter((e) => e.room === `user-${people[who].user.id}` || e.room === `workspace-${ws.id}`);

  test('its goals and automations are only for people who can open it', async () => {
    const secret = await newList('member', { visibility: 'private' });
    events = [];
    const { goal, rule } = await scoped('member', secret.id);
    await newItem('member', secret.id); // runs the rule, which announces its new run count
    await ok(api('member', 'put', `/goals/${goal.id}`, { description: 'For the ring' }));
    for (const who of ['owner', 'admin', 'guest']) {
      expect(JSON.stringify(await snapshot(who))).not.toMatch(/ring/i);
      expect(JSON.stringify(told(who))).not.toMatch(/ring/i);
    }
    for (const path of [`/goals/${goal.id}`, `/automations/${rule.id}`]) {
      expect((await api('owner', 'put', path, { name: 'x', enabled: false })).status).toBe(404);
      expect((await api('owner', 'delete', path)).status).toBe(404);
    }
    const mine = await snapshot('member');
    expect(mine.goals.map((g) => g.id)).toContain(goal.id);
    expect(mine.automations.find((a) => a.id === rule.id).run_count).toBe(1);
    expect(JSON.stringify(told('member'))).toMatch(/Ring fund.*Ring plan/);

    // Someone the list is shared with sees them too.
    await ok(api('member', 'post', `/lists/${secret.id}/share`, { email: `admin${DOMAIN}`, permission: 'view' }), 201);
    expect((await snapshot('admin')).goals.map((g) => g.id)).toContain(goal.id);
  });

  test('attaching a goal to a private list takes it away from everyone else', async () => {
    const secret = await newList('member', { visibility: 'private' });
    const goal = await ok(api('member', 'post', `/workspaces/${ws.id}/goals`, { name: 'Open goal', metric: 'tasks' }), 201);
    expect((await snapshot('owner')).goals.map((g) => g.id)).toContain(goal.id);
    events = [];
    await ok(api('member', 'put', `/goals/${goal.id}`, { list_id: secret.id, name: 'Now secret' }));
    expect(told('owner').map((e) => e.data)).toEqual([{ type: 'goals', remove: goal.id }]);
    expect((await snapshot('owner')).goals.map((g) => g.id)).not.toContain(goal.id);
  });

  test('deleting a list or project never leaves a progress goal counting the whole workspace', async () => {
    const secret = await newList('member', { visibility: 'private' });
    const { goal } = await scoped('member', secret.id);
    const savings = await ok(api('member', 'post', `/workspaces/${ws.id}/goals`, { name: 'Ring savings', metric: 'number', list_id: secret.id }), 201);
    await ok(api('member', 'delete', `/lists/${secret.id}`));
    const doomed = await ok(api('owner', 'post', `/workspaces/${ws.id}/projects`, { name: 'Doomed' }), 201);
    const inside = await newList('owner', { project_id: doomed.id });
    const { goal: byList } = await scoped('owner', inside.id);
    const byProject = await ok(api('owner', 'post', `/workspaces/${ws.id}/goals`, { name: 'P', metric: 'tasks', project_id: doomed.id }), 201);
    const money = await ok(api('owner', 'post', `/workspaces/${ws.id}/goals`, { name: 'Money', metric: 'number', project_id: doomed.id }), 201);
    await ok(api('owner', 'delete', `/projects/${doomed.id}`));
    const left = (await pool.query('SELECT id, project_id, list_id FROM goals WHERE id = ANY($1)', [[goal.id, savings.id, byList.id, byProject.id, money.id]])).rows;
    expect(left).toEqual([{ id: money.id, project_id: null, list_id: null }]); // a number someone tracks by hand still makes sense
  });

  test('deleting a workspace moves other people\'s private lists to a workspace of their own', async () => {
    const team = await ok(api('owner', 'post', '/workspaces', { name: 'Short lived' }), 201);
    for (const who of ['member', 'admin']) await ok(api('owner', 'post', `/workspaces/${team.id}/members`, { email: who + DOMAIN }), 201);
    const p = await ok(api('owner', 'post', `/workspaces/${team.id}/projects`, { name: 'P' }), 201);
    const make = (who, visibility) => newList(who, { project_id: p.id, visibility });
    const [diary, adminDiary, shared, ownersOwn] = [await make('member', 'private'), await make('admin', 'private'), await make('member', 'workspace'), await make('owner', 'private')];
    const item = await newItem('member', diary.id, { text: 'Dear diary' });
    const goal = await ok(api('member', 'post', `/workspaces/${team.id}/goals`, { name: 'Write daily', metric: 'tasks', list_id: diary.id }), 201);

    expect((await api('member', 'delete', `/workspaces/${team.id}`)).status).toBe(403);
    await ok(api('owner', 'delete', `/workspaces/${team.id}`));

    const moved = await ok(api('member', 'get', `/lists/${diary.id}`));
    expect(moved).toMatchObject({ owner_id: people.member.user.id, visibility: 'private' });
    expect(moved.workspace_id).not.toBe(team.id);
    const home = await ok(api('member', 'get', `/workspaces/${moved.workspace_id}/snapshot`));
    expect(home.workspace.owner_id).toBe(people.member.user.id);
    expect(home.items.map((i) => i.id)).toContain(item.id);
    expect(home.goals.find((g) => g.id === goal.id)).toMatchObject({ list_id: diary.id, owner_id: people.member.user.id });
    await ok(api('admin', 'get', `/lists/${adminDiary.id}`));
    expect((await api('owner', 'get', `/lists/${diary.id}`)).status).toBe(404);
    const gone = await pool.query('SELECT id FROM lists WHERE id = ANY($1)', [[shared.id, ownersOwn.id]]);
    expect(gone.rows).toEqual([]);
  });
});

describe('items', () => {
  test('an item in Trash cannot be changed until it is restored', async () => {
    const l = await newList();
    const item = await newItem('owner', l.id);
    const other = await newItem('owner', l.id);
    const waiting = await newItem('owner', l.id);
    await ok(api('owner', 'post', `/items/${waiting.id}/dependencies`, { depends_on_id: item.id }), 201);
    const comment = await ok(api('owner', 'post', `/items/${item.id}/comments`, { body: 'Before' }), 201);
    const time = await ok(api('owner', 'post', `/items/${item.id}/time`, { minutes: 5 }), 201);
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const attach = () => request(app).post(`/api/items/${item.id}/attachments`).set('X-CSRF-Token', '1')
      .set('Authorization', `Bearer ${people.owner.token}`).attach('file', png, { filename: 'a.png', contentType: 'image/png' });
    const file = await ok(attach(), 201);
    await ok(api('owner', 'delete', `/items/${item.id}`));

    for (const [method, url, body] of [
      ['get', `/items/${item.id}`], ['put', `/items/${item.id}`, { text: 'x' }], ['delete', `/items/${item.id}`],
      ['get', `/items/${item.id}/comments`], ['post', `/items/${item.id}/comments`, { body: 'x' }], ['delete', `/comments/${comment.id}`],
      ['post', `/items/${item.id}/time`, { minutes: 5 }], ['delete', `/time/${time.id}`],
      ['put', `/items/${item.id}/fields`, { key: 'cost', type: 'number', value: 5 }],
      ['get', `/items/${item.id}/attachments`], ['get', `/attachments/${file.id}/download`], ['delete', `/attachments/${file.id}`],
      ['post', `/items/${item.id}/dependencies`, { depends_on_id: other.id }], ['post', `/items/${other.id}/dependencies`, { depends_on_id: item.id }],
      ['delete', `/items/${item.id}/dependencies/${other.id}`],
    ]) expect([method, url, (await api('owner', method, url, body)).status]).toEqual([method, url, 404]);
    expect((await attach()).status).toBe(404);
    await ok(api('owner', 'put', `/me/plan/${day(0)}`, { item_ids: [item.id, other.id] }));
    expect((await pool.query('SELECT item_id FROM day_plans WHERE user_id = $1 AND plan_date = $2', [people.owner.user.id, day(0)])).rows).toEqual([{ item_id: other.id }]);
    expect((await ok(api('owner', 'get', `/items/${waiting.id}`))).item.blocked_by).toEqual([]);

    // Restoring brings everything back, and tells people the waiting item is blocked again.
    events = [];
    await ok(api('owner', 'post', `/items/${item.id}/restore`));
    const back = await ok(api('owner', 'get', `/items/${item.id}`));
    expect([back.comments.length, back.time_entries.length, back.attachments.length]).toEqual([1, 1, 1]);
    const upserts = events.filter((e) => e.event === 'items').flatMap((e) => e.data.upsert);
    expect(upserts.find((i) => i.id === waiting.id).blocked_by).toEqual([item.id]);
    await ok(api('owner', 'delete', `/attachments/${file.id}`));
  });

  test('text keeps its punctuation, and dates stay the same calendar day', async () => {
    const item = await newItem('owner', list.id, { text: `Mom's "big" (red) [list]; <b>`, due_date: '2027-03-14', start_date: '2027-03-10', estimate: 2.5, priority: 3 });
    expect(item).toMatchObject({ text: `Mom's "big" (red) [list]; <b>`, due_date: '2027-03-14', start_date: '2027-03-10', estimate: 2.5, priority: 3 });
  });

  test('rejects invalid values with 400', async () => {
    const item = await newItem('owner', list.id);
    for (const bad of [{ text: '  ' }, { status: 'Nope' }, { priority: 9 }, { due_date: '2027-02-31' }, { due_date: 'soon' }, { estimate: -1 },
      { position: 'x' }, { recur_unit: 'eon' }, { tags: 'x' }, { parent_id: item.id }, { assignee_id: people.outsider.user.id }]) {
      expect((await api('owner', 'put', `/items/${item.id}`, bad)).status).toBe(400);
    }
    expect((await api('owner', 'get', '/items/abc')).status).toBe(404);
  });

  test('status and completed stay in step, and completion is stamped and cleared', async () => {
    const item = await newItem('owner', list.id);
    const done = await ok(api('owner', 'put', `/items/${item.id}`, { status: 'Done' }));
    expect(done.completed).toBe(true); expect(done.completed_at).toBeTruthy();
    const back = await ok(api('owner', 'put', `/items/${item.id}`, { completed: false }));
    expect(back).toMatchObject({ status: 'To do', completed_at: null, completed_by: null });
  });

  test('moving between lists takes subtasks along; a private target drops assignees who cannot see it', async () => {
    const parent = await newItem('owner', list.id, { assignee_id: people.member.user.id });
    const child = await newItem('owner', list.id, { parent_id: parent.id });
    const target = await newList('owner', { visibility: 'private' });
    const moved = await ok(api('owner', 'put', `/items/${parent.id}`, { list_id: target.id }));
    expect(moved).toMatchObject({ list_id: target.id, assignee_id: null });
    expect((await ok(api('owner', 'get', `/items/${child.id}`))).item).toMatchObject({ list_id: target.id, parent_id: parent.id });
    expect(events.find((e) => e.room === `list-${list.id}` && e.event === 'items' && e.data.moved).data.remove.sort()).toEqual([parent.id, child.id].sort());
    expect((await api('member', 'put', `/items/${child.id}`, { list_id: list.id })).status).toBe(404);
  });

  test('cannot nest an item inside its own subtask', async () => {
    const a = await newItem('owner', list.id); const b = await newItem('owner', list.id, { parent_id: a.id });
    expect((await api('owner', 'put', `/items/${a.id}`, { parent_id: b.id })).status).toBe(400);
  });

  test('delete goes to Trash with its subtasks and undo restores exactly those', async () => {
    const a = await newItem('owner', list.id); const b = await newItem('owner', list.id, { parent_id: a.id }); const c = await newItem('owner', list.id, { parent_id: a.id });
    await ok(api('owner', 'delete', `/items/${c.id}`));
    expect((await ok(api('owner', 'delete', `/items/${a.id}`))).ids.sort()).toEqual([a.id, b.id].sort());
    expect((await ok(api('owner', 'get', `/workspaces/${ws.id}/trash`))).map((x) => x.id)).toEqual(expect.arrayContaining([a.id, c.id]));
    expect((await ok(api('owner', 'post', `/items/${a.id}/restore`))).map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
    await pool.query("UPDATE list_items SET deleted_at = NOW() - interval '31 days' WHERE id = $1", [c.id]);
    await emptyTrash(pool);
    expect((await pool.query('SELECT 1 FROM list_items WHERE id = $1', [c.id])).rows).toHaveLength(0);
  });

  test('finishing an overdue repeating chore schedules the next one in the future', async () => {
    const l = await newList();
    const item = await newItem('owner', l.id, { due_date: day(-20), recur_unit: 'week', recur_interval: 1, priority: 2 });
    await ok(api('owner', 'put', `/items/${item.id}`, { completed: true }));
    const next = (await ok(api('owner', 'get', `/lists/${l.id}/items`))).find((i) => !i.completed);
    expect(next).toMatchObject({ due_date: day(1), priority: 2, recur_unit: 'week' });
  });

  test('a new item sent twice with the same key is added once', async () => {
    const l = await newList();
    const body = { text: 'Eggs', client_key: 'tab1-0001' };
    const first = await ok(api('member', 'post', `/lists/${l.id}/items`, body), 201);
    events = [];
    const again = await ok(api('member', 'post', `/lists/${l.id}/items`, body), 201);
    expect(again).toEqual(first);
    expect(events).toEqual([]); // nothing announced, logged or automated a second time
    expect(first).not.toHaveProperty('client_key');
    // The key is each person's own: someone else using the same one is not handed this item.
    const theirs = await ok(api('owner', 'post', `/lists/${l.id}/items`, body), 201);
    expect(theirs.id).not.toBe(first.id);
    expect((await ok(api('member', 'get', `/lists/${l.id}/items`))).map((i) => i.id).sort()).toEqual([first.id, theirs.id].sort());
    // Deleted in the meantime: the retry must not bring it back or make another.
    await ok(api('member', 'delete', `/items/${first.id}`));
    expect((await api('member', 'post', `/lists/${l.id}/items`, body)).status).toBe(404);
    for (const client_key of ['', 7, 'x'.repeat(65)]) {
      expect((await api('member', 'post', `/lists/${l.id}/items`, { text: 'Eggs', client_key })).status).toBe(400);
    }
  });

  test('bulk edit applies what it can and reports the rest', async () => {
    const mine = await newItem('owner', list.id);
    const secret = await newList('member', { visibility: 'private' }); const theirs = await newItem('member', secret.id);
    const r = await ok(api('owner', 'post', '/items/bulk', { ids: [mine.id, theirs.id], patch: { priority: 4 } }));
    expect(r.updated.map((i) => i.id)).toEqual([mine.id]); expect(r.failed).toBe(1);
    expect((await ok(api('owner', 'post', '/items/bulk', { ids: [mine.id], action: 'delete' }))).removed).toEqual([mine.id]);
  });

  test('dependencies refuse loops, and finishing the last blocker notifies the waiting person', async () => {
    const a = await newItem('owner', list.id); const b = await newItem('owner', list.id, { assignee_id: people.member.user.id });
    expect((await ok(api('owner', 'post', `/items/${b.id}/dependencies`, { depends_on_id: a.id }), 201)).blocked_by).toEqual([a.id]);
    expect((await api('owner', 'post', `/items/${a.id}/dependencies`, { depends_on_id: b.id })).status).toBe(400);
    await ok(api('owner', 'put', `/items/${a.id}`, { completed: true }));
    expect((await ok(api('member', 'get', '/me/notifications')))[0]).toMatchObject({ kind: 'unblocked', item_id: b.id });
  });

  test('assigning, mentioning and commenting reach the right inboxes', async () => {
    const item = await newItem('owner', list.id, { assignee_id: people.member.user.id });
    await ok(api('owner', 'post', `/items/${item.id}/comments`, { body: 'hey @admin look' }), 201);
    expect((await ok(api('member', 'get', '/me/notifications'))).slice(0, 2).map((n) => n.kind)).toEqual(['commented', 'assigned']);
    expect((await ok(api('admin', 'get', '/me/notifications')))[0]).toMatchObject({ kind: 'mentioned', item_id: item.id });
    await ok(api('admin', 'post', '/me/notifications/read', {}));
    expect((await ok(api('admin', 'get', '/me/notifications'))).every((n) => n.read_at)).toBe(true);
  });

  test('someone who can no longer open a list hears nothing more about its items', async () => {
    const l = await newList('owner');
    const blocker = await newItem('owner', l.id);
    const item = await newItem('owner', l.id, { assignee_id: people.member.user.id, due_date: day(-1) });
    await ok(api('owner', 'post', `/items/${item.id}/dependencies`, { depends_on_id: blocker.id }), 201);
    await ok(api('owner', 'put', `/lists/${l.id}`, { visibility: 'private' }));
    events = [];
    await ok(api('owner', 'post', `/items/${item.id}/comments`, { body: 'Secret now' }), 201);
    await ok(api('owner', 'put', `/items/${blocker.id}`, { completed: true }));
    expect(await runDueNotices(pool, recorder())).toBe(0);
    expect((await findDueItems(pool, new Date())).map((i) => i.id)).not.toContain(item.id);
    const kinds = await pool.query('SELECT kind FROM notifications WHERE user_id = $1 AND item_id = $2', [people.member.user.id, item.id]);
    expect(kinds.rows.map((r) => r.kind)).toEqual(['assigned']);
    expect(events.filter((e) => e.room === `user-${people.member.user.id}` && e.event === 'notification')).toEqual([]);
  });

  test('comments on a private list are not announced to the rest of the workspace', async () => {
    const secret = await newList('member', { visibility: 'private' });
    const item = await newItem('member', secret.id);
    await ok(api('admin', 'post', `/activity/workspace/${ws.id}/read`, {}));
    events = [];
    await ok(api('member', 'post', `/items/${item.id}/comments`, { body: 'Just for me, @admin' }), 201);
    expect(events.filter((e) => e.event === 'activity-created').map((e) => e.room)).toEqual([`list-${secret.id}`]);
    expect((await ok(api('admin', 'get', `/workspaces/${ws.id}/snapshot`))).unread_activity).toBe(0);
    expect((await ok(api('admin', 'get', `/activity/workspace/${ws.id}`))).unread).toBe(0);
  });
});

describe('automations', () => {
  const rule = (body, who = 'owner') => ok(api(who, 'post', `/workspaces/${ws.id}/automations`, { name: 'Rule', ...body }), 201);

  test('runs its actions, records the run and shows who did it', async () => {
    const l = await newList(); const next = await newList();
    const a = await rule({ list_id: l.id, trigger: { type: 'status_changed', to: 'In review' }, actions: [
      { type: 'assign', value: people.admin.user.id }, { type: 'set_priority', value: 3 }, { type: 'move_to_list', value: next.id }, { type: 'comment', value: 'Ready' }] });
    const item = await newItem('member', l.id);
    const after = await ok(api('member', 'put', `/items/${item.id}`, { status: 'In review' }));
    expect(after).toMatchObject({ assignee_id: people.admin.user.id, priority: 3, list_id: next.id });
    const detail = await ok(api('member', 'get', `/items/${item.id}`));
    expect(detail.comments).toHaveLength(1);
    expect(detail.activity.some((x) => x.meta.via === 'Rule')).toBe(true);
    const saved = (await ok(api('owner', 'get', `/workspaces/${ws.id}/snapshot`))).automations.find((x) => x.id === a.id);
    expect(saved).toMatchObject({ run_count: 1, last_error: null });
  });

  test('two rules that undo each other stop instead of looping', async () => {
    const l = await newList();
    await rule({ list_id: l.id, trigger: { type: 'status_changed', to: 'Doing' }, actions: [{ type: 'set_status', value: 'Blocked' }] });
    await rule({ list_id: l.id, trigger: { type: 'status_changed', to: 'Blocked' }, actions: [{ type: 'set_status', value: 'Doing' }] });
    const item = await newItem('owner', l.id);
    expect((await api('owner', 'put', `/items/${item.id}`, { status: 'Doing' })).status).toBe(200);
  });

  test("never touches a list its author cannot edit, and only the author can rewrite it", async () => {
    const a = await rule({ trigger: { type: 'item_created' }, actions: [{ type: 'set_priority', value: 4 }] }, 'member');
    const secret = await newList('owner', { visibility: 'private' });
    expect((await newItem('owner', secret.id)).priority).toBe(0);
    expect((await api('admin', 'put', `/automations/${a.id}`, { actions: [{ type: 'set_priority', value: 1 }] })).status).toBe(403);
    await ok(api('admin', 'put', `/automations/${a.id}`, { enabled: false }));
    expect((await api('admin', 'put', `/automations/${a.id}`, { enabled: true })).status).toBe(403);
  });

  test('an admin cannot switch someone else\'s rule back on, however the request is worded', async () => {
    const a = await rule({ trigger: { type: 'item_created' }, actions: [{ type: 'set_priority', value: 4 }] }, 'member');
    await ok(api('admin', 'put', `/automations/${a.id}`, { enabled: false }));
    for (const enabled of [0, null, '', 'yes']) {
      expect((await api('admin', 'put', `/automations/${a.id}`, { enabled })).status).toBe(403);
    }
    const saved = (await ok(api('owner', 'get', `/workspaces/${ws.id}/snapshot`))).automations.find((x) => x.id === a.id);
    expect(saved.enabled).toBe(false);
    expect((await ok(api('member', 'put', `/automations/${a.id}`, { enabled: true }))).enabled).toBe(true);
  });

  test('overdue rules leave lists their author cannot edit alone, and record no failure', async () => {
    const secret = await newList('member', { visibility: 'private' });
    const hidden = await newItem('member', secret.id, { due_date: day(-1) });
    const open = await newItem('member', (await newList('member')).id, { due_date: day(-1) });
    const a = await rule({ trigger: { type: 'item_overdue' }, actions: [{ type: 'set_priority', value: 4 }, { type: 'notify', value: people.member.user.id }] });
    await runOverdueSweep(pool, recorder());
    const runs = async () => (await pool.query('SELECT item_id FROM automation_overdue_runs WHERE automation_id = $1', [a.id])).rows.map((r) => r.item_id);
    expect(await runs()).toContain(open.id);
    expect(await runs()).not.toContain(hidden.id);
    expect((await pool.query('SELECT last_error FROM automations WHERE id = $1', [a.id])).rows[0].last_error).toBeNull();
    expect((await pool.query("SELECT 1 FROM notifications WHERE item_id = $1 AND kind = 'automation'", [hidden.id])).rows).toEqual([]);
    // Once the author may edit the list, the rule applies there as well.
    await ok(api('member', 'post', `/lists/${secret.id}/share`, { email: `owner${DOMAIN}`, permission: 'edit' }), 201);
    await runOverdueSweep(pool, recorder());
    expect(await runs()).toContain(hidden.id);
    await ok(api('owner', 'delete', `/automations/${a.id}`));
  });

  test('overdue rules fire once per due date; due notices go out once', async () => {
    const l = await newList();
    await rule({ list_id: l.id, trigger: { type: 'item_overdue' }, actions: [{ type: 'set_priority', value: 4 }] });
    const item = await newItem('owner', l.id, { due_date: day(-1), assignee_id: people.member.user.id });
    const bus = recorder();
    await runOverdueSweep(pool, bus);
    expect((await ok(api('owner', 'get', `/items/${item.id}`))).item.priority).toBe(4);
    await ok(api('owner', 'put', `/items/${item.id}`, { priority: 1 }));
    await runOverdueSweep(pool, bus);
    expect((await ok(api('owner', 'get', `/items/${item.id}`))).item.priority).toBe(1);
    await runDueNotices(pool, bus); await runDueNotices(pool, bus);
    const n = (await ok(api('member', 'get', '/me/notifications'))).filter((x) => x.item_id === item.id && x.kind === 'overdue');
    expect(n).toHaveLength(1);
  });
});

describe('workspace features', () => {
  test('invite links: work once signed in, respect the address, expire, and never change an existing role', async () => {
    const joiner = await ok(request(app).post('/api/auth/register').send({ email: `joiner${DOMAIN}`, password: 'Passw0rdA' }), 201);
    people.joiner = joiner;
    expect((await api('member', 'post', `/workspaces/${ws.id}/invites`, {})).status).toBe(403);
    const addressed = await ok(api('owner', 'post', `/workspaces/${ws.id}/invites`, { email: `someone${DOMAIN}` }), 201);
    expect((await api('joiner', 'post', `/join/${addressed.token}`)).status).toBe(403);
    const open = await ok(api('owner', 'post', `/workspaces/${ws.id}/invites`, { role: 'guest' }), 201);
    expect(await ok(request(app).get(`/api/join/${open.token}`))).toMatchObject({ workspace_name: 'Team', inviter: 'owner' });
    await ok(api('joiner', 'post', `/join/${open.token}`));
    await ok(api('member', 'post', `/join/${open.token}`));
    const members = await ok(api('owner', 'get', `/workspaces/${ws.id}/members`));
    expect(members.find((m) => m.user_id === joiner.user.id).role).toBe('guest');
    expect(members.find((m) => m.user_id === people.member.user.id).role).toBe('member');
    await pool.query("UPDATE invites SET expires_at = NOW() - interval '1 minute' WHERE id = $1", [open.id]);
    expect((await request(app).get(`/api/join/${open.token}`)).status).toBe(404);
  });

  test.each(['groceries', 'chores', 'trip', 'move', 'event', 'sprint', 'launch', 'onboarding', 'client'])('template "%s" applies cleanly', async (key) => {
    const made = await ok(api('owner', 'post', `/workspaces/${ws.id}/templates/${key}`, { start_date: '2027-01-04' }), 201);
    const rows = await ok(api('member', 'get', `/lists/${made.list_ids[0]}/items`));
    expect(rows.length).toBeGreaterThan(0);
  });

  test('insights add up', async () => {
    const l = await newList(); const a = await newItem('owner', l.id, { due_date: day(0) }); await newItem('owner', l.id, { due_date: day(-3), assignee_id: people.member.user.id });
    await ok(api('member', 'put', `/items/${a.id}`, { completed: true }));
    const r = await ok(api('owner', 'get', `/workspaces/${ws.id}/insights?days=30&list_id=${l.id}&tz=UTC`));
    expect(r.totals).toMatchObject({ created: 2, completed: 1, open: 1, overdue: 1, due_on_time: 1, due_done: 1 });
    expect(r.series).toHaveLength(30);
    expect(r.series.at(-1)).toMatchObject({ created: 2, completed: 1, open: 1 });
    expect(r.people.find((p) => p.user_id === people.member.user.id)).toMatchObject({ open: 1, overdue: 1, completed: 1 });
    const empty = await newList();
    expect((await ok(api('owner', 'get', `/workspaces/${ws.id}/insights?list_id=${empty.id}`))).totals.open).toBe(0);
  });

  test('goals validate their links and saved views stay personal unless shared', async () => {
    const g = await ok(api('member', 'post', `/workspaces/${ws.id}/goals`, { name: 'Read 12 books', metric: 'number', target_value: 12, unit: 'books', due_date: '2027-12-31' }), 201);
    expect((await ok(api('owner', 'put', `/goals/${g.id}`, { current_value: 3 }))).current_value).toBe(3);
    expect((await api('outsider', 'put', `/goals/${g.id}`, { current_value: 1 })).status).toBe(404);
    const v = await ok(api('member', 'post', `/workspaces/${ws.id}/views`, { name: 'Mine', config: { group: 'status' } }), 201);
    expect((await ok(api('owner', 'get', `/workspaces/${ws.id}/snapshot`))).views.map((x) => x.id)).not.toContain(v.id);
    expect((await api('owner', 'delete', `/views/${v.id}`)).status).toBe(403);
  });

  test('CSV export neutralises formulas', async () => {
    await newItem('owner', list.id, { text: '=HYPERLINK("http://x")' });
    expect((await api('owner', 'get', `/workspaces/${ws.id}/export.csv`)).text).toContain(`"'=HYPERLINK(""http://x"")"`);
  });

  test('time tracking, planning and history show up on the item and snapshot', async () => {
    const item = await newItem('owner', list.id);
    await ok(api('owner', 'post', `/items/${item.id}/time`, { minutes: 25 }), 201);
    await ok(api('owner', 'put', `/me/plan/${day(0)}`, { item_ids: [item.id] }));
    const snap = await ok(api('owner', 'get', `/workspaces/${ws.id}/snapshot`));
    expect(snap.items.find((i) => i.id === item.id).tracked_minutes).toBe(25);
    expect(snap.plan).toEqual([{ item_id: item.id, date: day(0) }]);
    expect((await ok(api('owner', 'get', `/items/${item.id}`))).activity.map((a) => a.verb)).toContain('created');
  });
});
