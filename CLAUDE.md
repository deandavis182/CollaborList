# CLAUDE.md

CollaborList is a shared list app that scales from a couple's groceries to a team's projects. Live at collaborlist.com.

The product rule behind most decisions: **a list stays simple until someone needs more.** `lists.kind` is `checklist` (tick things off) or `tasks` (statuses, dates, people, boards). Do not add project-management furniture to checklists.

## Stack

- **Backend**: Node 18, Express 4, Socket.io 4, PostgreSQL 15 through `pg` with raw SQL, JWT, bcrypt, web-push
- **Frontend**: React 18, Vite 5, Tailwind 3, zustand, React Router 6, dnd-kit, Radix primitives, lucide icons, installable PWA
- **Hosting**: Docker Compose, with Traefik for SSL and nginx for the built frontend

## Layout

```
backend/
  server.js            Starts everything: migrations, sockets, jobs, listen
  app.js               createApp({ pool, bus, ... }): the Express app, with no side effects
  db/                  baseSchema.js, migrations.js, pool.js
  routes/              Thin. Check access, call a service, respond
  services/
    access.js          Who can see and edit a list. The only place that decides
    itemService.js     Every item change goes through here (rules, activity, notices, automations, broadcast)
    automationService.js, insightsService.js, templateService.js, inbox.js, ...
  realtime/            bus.js (how the rest of the code broadcasts), sockets.js (rooms, presence, typing)
  jobs/housekeeping.js Overdue notices, trash clean-up
  scripts/seed-demo.js Sample data
frontend/src/
  App.jsx              Routes, theme, error boundary
  lib/
    store.js           zustand store and every action that changes data
    sync.js            Socket events into the store
    query.js           Filter, sort, group, goals, workload. Pure functions
    parse.js           "friday !high @maya" into fields. Pure
    aisles.js          Shopping list sorting. Pure
    api.js, idb.js, hooks.js, dates.js, constants.js, push.js
  ui/                  Design system: index.jsx (controls), icons.jsx, charts.jsx
  features/
    shell/             Sidebar, top bar, dialogs, command palette, focus mode
    views/             WorkView (list, board, calendar, timeline) and ChecklistView
    items/             Item panel, field pickers, quick add
    pages/             One file per screen
    auth/              Sign in, join by invite
```

## How data moves

1. Opening a workspace loads one **snapshot** (`GET /api/workspaces/:id/snapshot`): lists, items, people, goals and so on. It is kept in memory, and in IndexedDB for the next start. Finished items older than 45 days are left out and only counted (`archived_done`); search finds them.
2. Screens read from the store and work out what they show. They do not fetch lists or items themselves.
3. A change goes through an action in `store.js`. It shows at once, is sent, and rolls back with a message if refused. Without a connection it waits in the **outbox** and is sent in order later.
4. The server broadcasts to everyone who can open the list. `sync.js` merges it. After a reconnect the snapshot is loaded again.

## Rules that are easy to break

- **Access**: never write your own permission SQL. Use `requireList` / `getListAccess` for one list and `canViewListSql` in queries. Anything that returns rows across lists needs it, including counts.
- **Goals and automations attached to a list** are only for people who can open it. Read them with `canViewScopedSql` and announce them with `announceScoped` (`services/listScope.js`), and call `removeGoalsOfLists` before deleting lists.
- **Trash**: `getItemAccess` and `requireItem` treat a trashed item as not found. Only restoring asks for it, with `{ trashed: true }`.
- **Item changes** go through `itemService`, inside a transaction. Updating `list_items` directly skips activity, automations, dependencies, recurrence and live updates.
- `status` and `completed` always agree (`Done` means completed). The server enforces it and `derive` in `store.js` mirrors it.
- **Broadcast** with `bus`, never `io` directly.
- **Dates** (`due_date`, `start_date`) are calendar days, sent as `YYYY-MM-DD` text. Do not pass them through `new Date()` without a time; use `lib/dates.js`.
- `position` is a float. New items go to the end; a moved item takes the midpoint of its neighbours.
- Text is stored as typed (`cleanText` only removes control characters and trims). React escapes it on output. Never render raw HTML.
- Writes need the `X-CSRF-Token` header. `api.js` adds it.
- Push links have the form `/w/:workspace/p/:project/l/:list?item=:id`, and installed service workers hold old ones. Keep that route working.

## Roles

| | Look | Comment | Edit items and lists | Manage people | Delete workspace |
|---|---|---|---|---|---|
| Owner | yes | yes | yes | yes | yes |
| Admin | yes | yes | yes | yes | no |
| Member | yes | yes | yes | no | no |
| Guest | yes | yes | no | no | no |

A **private** list is visible to its owner and the people it is shared with, and to nobody else, admins included. A list can also be shared with someone outside the workspace (`list_shares`, view or edit).

## Design

- Colours are CSS variables in `index.css`, used through Tailwind names (`bg-surface`, `text-muted`, `bg-brand`). Never hard-code a hex value in a screen, or dark mode breaks.
- Charts use `--c1` to `--c3` in that order (checked for colour blindness) and `--seq0` to `--seq5` for amounts. Red, amber and green mean state, and always come with an icon or words.
- Status is always shape and colour together (`StatusIcon`).
- Check a new screen at phone width, in dark mode, and as a guest.
- Words: short, plain, sentence case. Say what happened and what to do next.

## Commands

```bash
docker compose up -d --build                       # everything, on :3000
cd backend  && npm test                            # unit
cd backend  && npm run test:integration            # needs its own database
cd frontend && npm test && npm run build
cd frontend && API_URL=http://localhost:3001 npm run dev
```

## Adding things

- **A column**: new migration, then `ITEM_SELECT` and the allowed fields in `itemService`, `draftItem` in `store.js`, and the UI.
- **A kind of automation**: add it in `automationService.js`, then label it in `AutomationsPage.jsx`.
- **A template**: `backend/lib/templates.js`. Nothing else.
- **A screen**: a page in `features/pages`, a route in `Shell.jsx`, a link in `Sidebar.jsx`, and an entry in `CommandPalette.jsx`.

## Limits to know about

- Rate limits and presence live in memory, so run one backend instance.
- A workspace's open items are all held in the browser. That is comfortable for many thousands, not for hundreds of thousands.
- The app does not send email. Invites are links that people pass on themselves.
