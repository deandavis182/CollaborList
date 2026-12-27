'use strict';
/**
 * Fills a DEVELOPMENT database with a believable demo: a couple's home workspace and a
 * nine-person team, with about three months of history.
 *
 *   npm run seed:demo          sign in as dean@demo.test / Demo1234
 *
 * Replaces any earlier demo data. Only ever touches accounts ending in @demo.test.
 */
process.env.TZ = 'UTC';
require('dotenv').config();
const bcrypt = require('bcrypt');
const pool = require('../db/pool');
const { ensureBaseSchema } = require('../db/baseSchema');
const { runMigrations } = require('../db/migrations');
const templateService = require('../services/templateService');
const { inTransaction } = require('../services/itemService');

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo data in production.');
  process.exit(1);
}

// Deterministic, so screenshots and bug reports are repeatable.
let seed = 42;
const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const pick = (a) => a[Math.floor(rand() * a.length)];
const between = (a, b) => a + Math.floor(rand() * (b - a + 1));
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const stamp = (n, hour = between(8, 20)) => { const d = new Date(Date.now() + n * 864e5); d.setUTCHours(hour, between(0, 59), 0, 0); return new Date(Math.min(d.getTime(), Date.now() - 60000)); };

const q = (sql, p) => pool.query(sql, p).then((r) => r.rows);
const one = async (sql, p) => (await q(sql, p))[0];

const TEAM = [['Dean', '#0e6b54'], ['Sam', '#ec4647'], ['Priya', '#6a4ce2'], ['Marcus', '#257de0'], ['Elena', '#f47230'], ['Tomás', '#008a17'], ['Aisha', '#ee7fac'], ['Jun', '#00a888'], ['Nora', '#d28e05']];
const WORK = {
  'Website refresh': ['🌐', '#257de0', {
    Design: ['Audit current pages', 'Homepage wireframes', 'Design system tokens', 'Pricing page mockups', 'Mobile navigation', 'Icon set', 'Usability test round 1', 'Accessibility review', 'Dark mode palette', 'Illustration brief'],
    Build: ['Set up component library', 'Build homepage', 'Build pricing page', 'Migrate blog posts', 'Image optimisation', 'Search indexing', 'Cookie banner', 'Analytics events', 'Performance budget', 'Launch redirect map'],
  }],
  'Mobile app 2.0': ['📱', '#6a4ce2', {
    Backlog: ['Offline mode spike', 'Widget support', 'Tablet layout', 'Haptic feedback', 'Share sheet extension', 'Localisation: Spanish', 'Localisation: German'],
    'Current sprint': ['Sign-in with passkeys', 'Push notification settings', 'Crash on cold start', 'Rebuild settings screen', 'Sync conflict handling', 'App Store screenshots', 'Beta feedback triage', 'Upgrade build tooling', 'Onboarding carousel'],
  }],
  'Customer success': ['🎧', '#f47230', {
    Accounts: ['Quarterly review: Northwind', 'Renewal: Contoso', 'Onboard Fabrikam', 'Churn risk call: Tailspin', 'Case study: Wingtip', 'Training webinar', 'Health score model'],
    'Help centre': ['Rewrite getting started', 'Billing FAQ', 'Video: automations', 'Update screenshots', 'Translate top 10 articles'],
  }],
};
const DONE_WORK = ['Fix footer links', 'Review pull request', 'Update roadmap', 'Send weekly summary', 'Refactor form validation', 'Interview candidate', 'Prepare board slides', 'Renew certificates', 'Clean up staging', 'Write release notes', 'Tune alerts', 'Archive old tickets', 'Plan offsite', 'Fix flaky test', 'Reply to partner', 'Update contract', 'Draft survey', 'Compress assets'];

async function main() {
  await ensureBaseSchema(pool);
  const failed = await runMigrations(pool);
  if (failed.length) throw new Error(`migrations failed: ${failed}`);
  await pool.query("DELETE FROM users WHERE email LIKE '%@demo.test'");

  const hash = await bcrypt.hash('Demo1234', 10);
  const users = [];
  for (const [name, color] of TEAM) {
    const email = `${name.normalize('NFD').replace(/[^a-zA-Z]/g, '').toLowerCase()}@demo.test`;
    users.push((await one('INSERT INTO users (email, password_hash, name, avatar_color) VALUES ($1,$2,$3,$4) RETURNING id', [email, hash, name, color])).id);
  }
  const [dean, sam] = users;

  const workspace = async (name, members) => {
    const id = (await one('INSERT INTO workspaces (name, owner_id) VALUES ($1,$2) RETURNING id', [name, dean])).id;
    for (const u of members) await q('INSERT INTO workspace_members (workspace_id, user_id, role, capacity_hours) VALUES ($1,$2,$3,$4)', [id, u, u === dean ? 'owner' : u === users[2] ? 'admin' : 'member', u === users[8] ? 24 : 36]);
    return id;
  };
  const project = async (ws, name, icon, color, pos) => (await one('INSERT INTO projects (workspace_id, name, icon, color, position) VALUES ($1,$2,$3,$4,$5) RETURNING id', [ws, name, icon, color, pos])).id;
  const list = async (p, name, { kind = 'tasks', icon = null, owner = dean, visibility = 'workspace', pos = 1024 } = {}) => (await one('INSERT INTO lists (name, user_id, project_id, kind, icon, visibility, position, description) VALUES ($1,$2,$3,$4,$5,$6,$7,\'\') RETURNING id', [name, owner, p, kind, icon, visibility, pos])).id;
  let position = 0;
  const item = async (listId, text, o = {}) => {
    position += 1024;
    const done = o.status === 'Done';
    return (await one(
      `INSERT INTO list_items (list_id, text, notes, position, status, completed, completed_at, completed_by, priority, estimate, assignee_id, start_date, due_date, recur_unit, recur_interval, created_by, created_at, parent_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
      [listId, text, o.notes || '', position, o.status || 'To do', done, done ? o.doneAt : null, done ? (o.doneBy || o.assignee || dean) : null, o.priority || 0, o.estimate ?? null, o.assignee ?? null, o.start ?? null, o.due ?? null, o.recur?.[0] ?? null, o.recur?.[1] ?? null, o.by || dean, o.createdAt || stamp(-between(1, 30)), o.parent ?? null])).id;
  };

  // ── Home: Dean and Sam ─────────────────────────────────────────────────
  const home = await workspace('Home', [dean, sam]);
  const household = await project(home, 'Household', '🏡', '#008a17', 0);
  const groceries = await list(household, 'Groceries', { kind: 'checklist', icon: '🛒' });
  for (const text of ['Bananas', 'Baby spinach', 'Avocados x3', 'Whole milk', 'Greek yogurt', 'Eggs', 'Sourdough bread', 'Chicken thighs', 'Salmon fillets', 'Pasta', 'Olive oil', 'Coffee beans', 'Frozen peas', 'Dish soap', 'Paper towels']) await item(groceries, text, { by: pick([dean, sam]) });
  for (const text of ['Oat milk', 'Tortillas', 'Cherry tomatoes', 'Butter', 'Rice', 'Sparkling water', 'Eggs', 'Bananas', 'Whole milk']) await item(groceries, text, { status: 'Done', doneAt: stamp(-between(3, 20)), doneBy: pick([dean, sam]), createdAt: stamp(-25) });
  const chores = await list(household, 'Chores', { icon: '🧹', pos: 2048 });
  for (const [text, due, who, recur] of [['Take out bins', 0, dean, ['week', 1]], ['Water the plants', 0, sam, ['day', 3]], ['Vacuum downstairs', 1, sam, ['week', 1]], ['Change bed sheets', 3, dean, ['week', 2]], ['Pay water bill', -1, dean, ['month', 1]], ['Clean out the fridge', 5, null, ['month', 1]]]) await item(chores, text, { due: day(due), assignee: who, recur, priority: due < 0 ? 3 : 0 });
  const repairs = await list(household, 'House projects', { icon: '🔨', pos: 3072 });
  const paint = await item(repairs, 'Repaint the guest room', { status: 'Doing', assignee: dean, start: day(-3), due: day(6), estimate: 10, priority: 2, notes: 'Colour picked: **Soft Sage**. Two coats.\n\n- Tape edges\n- Move the bed first' });
  for (const [t, s] of [['Buy paint and rollers', 'Done'], ['Fill nail holes', 'Done'], ['First coat', 'To do'], ['Second coat', 'To do']]) await item(repairs, t, { parent: paint, status: s, doneAt: stamp(-1) });
  await item(repairs, 'Get quotes for new windows', { assignee: sam, due: day(12), priority: 2 });
  await item(repairs, 'Fix dripping kitchen tap', { due: day(2), assignee: dean, priority: 3 });
  const trip = await inTransaction(pool, (db) => templateService.apply(db, { key: 'trip', workspaceId: home, userId: dean, startDate: day(-4), name: 'Lisbon in spring' }));
  await q('UPDATE list_items SET assignee_id = CASE WHEN id % 2 = 0 THEN $2::int ELSE $3::int END WHERE list_id = ANY($1)', [trip.list_ids.slice(0, 2), dean, sam]);
  const flights = await one("SELECT id FROM list_items WHERE list_id = $1 AND text = 'Book flights'", [trip.list_ids[0]]);
  await q("INSERT INTO item_fields (item_id, key, type, value) VALUES ($1,'cost','number','640'), ($1,'payment','status','\"Booked\"')", [flights.id]);
  await list(household, 'Gift ideas for Sam', { icon: '🎁', visibility: 'private', pos: 4096 }).then(async (l) => { for (const x of ['Pottery class', 'That blue scarf']) await item(l, x); });
  await q("INSERT INTO goals (workspace_id, name, owner_id, metric, start_value, current_value, target_value, unit, start_date, due_date) VALUES ($1,'Save for the house deposit',$2,'number',0,18500,30000,'$',CURRENT_DATE - 180,CURRENT_DATE + 180)", [home, dean]);
  await q("INSERT INTO goals (workspace_id, name, owner_id, metric, project_id, start_date, due_date) VALUES ($1,'Lisbon trip fully booked',$2,'tasks',$3,CURRENT_DATE - 14,CURRENT_DATE + 20)", [home, sam, trip.project_id]);

  // ── Acme: a nine-person team ───────────────────────────────────────────
  const acme = await workspace('Acme Studio', users);
  const tagIds = [];
  for (const [n, c] of [['bug', '#ec4647'], ['design', '#6a4ce2'], ['customer', '#f47230'], ['quick win', '#008a17'], ['research', '#257de0']]) tagIds.push((await one('INSERT INTO tags (workspace_id, name, color) VALUES ($1,$2,$3) RETURNING id', [acme, n, c])).id);
  const listIds = []; const projectIds = []; let pos = 0;
  for (const [name, [icon, color, lists]] of Object.entries(WORK)) {
    const p = await project(acme, name, icon, color, pos++); projectIds.push(p);
    let lp = 0;
    for (const [listName, texts] of Object.entries(lists)) {
      const l = await list(p, listName, { pos: (lp += 1024) }); listIds.push([l, p]);
      const made = [];
      for (const [i, text] of texts.entries()) {
        const status = listName === 'Backlog' ? 'To do' : pick(['To do', 'To do', 'Doing', 'Doing', 'In review', 'Blocked', 'Done']);
        const start = between(-10, 14); const length = between(2, 9);
        const id = await item(l, text, {
          status, priority: pick([0, 1, 2, 2, 3, 3, 4]), estimate: pick([2, 4, 6, 8, 12, 16]),
          assignee: listName === 'Backlog' && rand() < 0.5 ? null : pick(users), by: pick(users),
          start: listName === 'Backlog' ? null : day(start), due: listName === 'Backlog' ? null : day(start + length),
          createdAt: stamp(-between(12, 40)), doneAt: stamp(-between(0, 9)),
          notes: i % 4 === 0 ? 'Agreed in planning. Keep the scope small and share early.' : '',
        });
        made.push(id);
        if (rand() < 0.6) await q('INSERT INTO item_tags (item_id, tag_id) VALUES ($1,$2)', [id, pick(tagIds)]);
        if (i > 1 && rand() < 0.35 && listName !== 'Backlog') await q('INSERT INTO item_dependencies (item_id, depends_on_id) VALUES ($1,$2)', [id, made[i - 1]]);
        if (rand() < 0.25) await q('INSERT INTO comments (item_id, user_id, body, created_at) VALUES ($1,$2,$3,$4)', [id, pick(users), pick(['Looks good to me.', 'Can we ship this by Thursday?', 'Waiting on the final copy.', 'I pushed a first version.']), stamp(-between(0, 6))]);
        if (rand() < 0.3) for (const s of ['Draft', 'Review', 'Sign-off']) await item(l, `${text}: ${s.toLowerCase()}`, { parent: id, status: s === 'Draft' ? 'Done' : 'To do', doneAt: stamp(-2) });
      }
    }
  }
  // Three months of finished work, busier on weekdays and gently accelerating.
  for (let d = -88; d <= 0; d++) {
    const dow = new Date(Date.now() + d * 864e5).getUTCDay();
    const n = dow === 0 || dow === 6 ? between(0, 1) : between(2, 4) + Math.floor((d + 88) / 35);
    for (let i = 0; i < n; i++) {
      const [l] = pick(listIds); const lead = between(1, 11); const who = pick(users);
      await item(l, pick(DONE_WORK), { status: 'Done', assignee: who, doneAt: stamp(d, pick([9, 10, 10, 11, 13, 14, 14, 15, 15, 16, 17])), createdAt: stamp(d - lead), due: day(d + between(-2, 4)), estimate: pick([1, 2, 4]), priority: pick([1, 2, 3]) });
    }
  }
  for (const [name, metric, extra] of [['Ship the new website', 'tasks', { project_id: projectIds[0] }], ['Mobile 2.0 in the App Store', 'tasks', { project_id: projectIds[1] }], ['Net revenue retention', 'number', { start: 96, current: 108, target: 115, unit: '%' }]]) {
    await q('INSERT INTO goals (workspace_id, name, owner_id, metric, project_id, start_value, current_value, target_value, unit, start_date, due_date) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,CURRENT_DATE - 40,CURRENT_DATE + 45)',
      [acme, name, pick(users), metric, extra.project_id ?? null, extra.start ?? 0, extra.current ?? 0, extra.target ?? 100, extra.unit ?? null]);
  }
  for (const [name, trigger, actions, runs] of [
    ['Reviews go to Priya', { type: 'status_changed', to: 'In review' }, [{ type: 'assign', value: users[2] }], 23],
    ['Overdue becomes urgent', { type: 'item_overdue' }, [{ type: 'set_priority', value: 4 }], 0],
  ]) await q('INSERT INTO automations (workspace_id, created_by, name, trigger, actions, run_count, last_run_at, enabled) VALUES ($1,$2,$3,$4,$5,$6,NOW() - interval \'3 hours\',$7)', [acme, dean, name, trigger, JSON.stringify(actions), runs, runs > 0]);

  // Recent history and an inbox with something in it.
  const recent = await q("SELECT li.id, li.text, li.list_id, l.project_id, li.completed FROM list_items li JOIN lists l ON l.id = li.list_id JOIN projects p ON p.id = l.project_id WHERE p.workspace_id = $1 AND li.parent_id IS NULL ORDER BY li.updated_at DESC, li.id LIMIT 60", [acme]);
  for (let i = 0; i < 40; i++) {
    const it = pick(recent); const who = pick(users.slice(1));
    await q('INSERT INTO activity (workspace_id, project_id, actor_id, verb, target, meta, item_id, list_id, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [acme, it.project_id, who, ...pick([['completed', { from: 'Doing', to: 'Done' }], ['created', {}], ['status_changed', { from: 'To do', to: 'Doing' }], ['commented', {}], ['priority_changed', { from: 1, to: 3 }]]).flatMap((x, k) => (k ? [{ itemId: it.id, listId: it.list_id, text: it.text }, x] : [x])), it.id, it.list_id, new Date(Date.now() - i * between(8, 55) * 60000)]);
  }
  const mine = await q("SELECT li.id FROM list_items li JOIN lists l ON l.id = li.list_id JOIN projects p ON p.id = l.project_id WHERE p.workspace_id = $1 AND li.assignee_id = $2 AND NOT li.completed LIMIT 4", [acme, dean]);
  for (const [i, m] of mine.entries()) await q('INSERT INTO notifications (user_id, workspace_id, item_id, actor_id, kind, body, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [dean, acme, m.id, users[i + 2], ['assigned', 'mentioned', 'commented', 'assigned'][i], i === 1 ? '@dean can you take a look before Friday?' : i === 2 ? 'I pushed a first version.' : null, new Date(Date.now() - (i + 1) * 47 * 60000)]);

  console.log('Demo ready. Sign in as dean@demo.test or sam@demo.test with password Demo1234');
}

main().then(() => pool.end()).catch((e) => { console.error(e); process.exit(1); });
