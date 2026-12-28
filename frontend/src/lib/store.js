import { create } from 'zustand'
import { api, session } from './api'
import { kv } from './idb'
import { today } from './dates'

/**
 * The whole workspace lives in memory, keyed by id, and every screen reads from it.
 * Changes apply immediately, are sent in the background, and roll back if refused.
 * If the network is down they queue in the outbox and go out when it returns.
 */
const readJson = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback } catch { return fallback } }
const writeJson = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { console.warn('Could not save locally:', e) } }
const byId = (rows) => Object.fromEntries(rows.map((r) => [r.id, r]))

const EMPTY = {
  wsId: null, workspace: null, role: null, members: [], projects: [], tags: [], lists: {}, items: {}, goals: [],
  automations: [], views: [], notifications: [], plan: {}, unread: 0, online: [], ready: false,
}

export const useStore = create(() => ({
  user: session.user, workspaces: [], ...EMPTY,
  connected: false, loadError: null,
  outbox: readJson('outbox', []),
  theme: localStorage.getItem('theme') || 'system',
  prefs: readJson('viewPrefs', {}),
  panelId: null, selection: new Set(), toasts: [], dialog: null, focusId: null,
}))
const set = useStore.setState
const get = useStore.getState

// ── Toasts and dialogs ──────────────────────────────────────────────────────
let toastId = 0
export function toast(message, { kind = 'info', action = null, ms = 5000 } = {}) {
  const id = ++toastId
  set((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, kind, action }] }))
  setTimeout(() => dismissToast(id), ms)
}
export const dismissToast = (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
export const toastError = (e) => toast(e.message, { kind: 'error' })
// Run an API call and surface any failure. Resolves to undefined on error.
export const attempt = async (fn) => { try { return await fn() } catch (e) { toastError(e); return undefined } }

export const openDialog = (name, props = {}) => set({ dialog: { name, props } })
export const closeDialog = () => set({ dialog: null })
export const openItem = (id) => set({ panelId: id })
export const setTheme = (theme) => { localStorage.setItem('theme', theme); set({ theme }) }
export const setPref = (scope, patch) => {
  const prefs = { ...get().prefs, [scope]: { ...get().prefs[scope], ...patch } }
  writeJson('viewPrefs', prefs)
  set({ prefs })
}
export const toggleSelect = (id) => set((s) => { const n = new Set(s.selection); if (!n.delete(id)) n.add(id); return { selection: n } })
export const clearSelection = () => set({ selection: new Set() })

// ── Loading ─────────────────────────────────────────────────────────────────
let loadSeq = 0
export async function loadBootstrap() {
  const b = await api.get('/bootstrap')
  session.save(b)
  set({ user: b.user, workspaces: b.workspaces })
  return b
}

function applySnapshot(wsId, snap) {
  // Changes still waiting in the outbox sit on top of whatever the server knows.
  const items = byId(snap.items)
  for (const op of get().outbox) {
    if (op.kind === 'update' && items[op.id]) items[op.id] = { ...items[op.id], ...derive(op.patch) }
    if (op.kind === 'create' && snap.lists.some((l) => l.id === op.listId)) items[op.tempId] = draftItem(op.tempId, op.listId, op.data)
    if (op.kind === 'delete') delete items[op.id]
  }
  const plan = {}
  for (const p of snap.plan) (plan[p.date] ||= []).push(p.item_id)
  set({
    wsId, workspace: snap.workspace, role: snap.workspace.role, members: snap.members, projects: snap.projects, tags: snap.tags,
    lists: byId(snap.lists.map((l) => ({ ...l, external: l.workspace_id !== wsId }))), items, goals: snap.goals,
    automations: snap.automations, views: snap.views, notifications: snap.notifications, plan, unread: snap.unread_activity,
    ready: true, loadError: null,
  })
}

export async function loadWorkspace(wsId, { quiet = false } = {}) {
  const seq = ++loadSeq
  if (!quiet) {
    set({ ...EMPTY, wsId, panelId: null, selection: new Set() })
    const cached = await kv.get(`snap-${session.user?.id}-${wsId}`)
    if (cached && seq === loadSeq && !get().ready) applySnapshot(wsId, cached)
  }
  try {
    await flushOutbox()
    const snap = await api.get(`/workspaces/${wsId}/snapshot`)
    if (seq !== loadSeq) return
    applySnapshot(wsId, snap)
    localStorage.setItem('lastWorkspace', String(wsId))
    kv.set(`snap-${session.user?.id}-${wsId}`, snap)
  } catch (e) {
    if (seq !== loadSeq) return
    if (!get().ready) set({ loadError: e })
    else if (!e.offline) toastError(e)
  }
}
export const refresh = () => (get().wsId ? loadWorkspace(get().wsId, { quiet: true }) : Promise.resolve())

// Someone else signing in on a shared device must not send, or see, what the last person left behind.
export function claimDevice(userId) {
  if (localStorage.getItem('lastUser') !== String(userId)) {
    saveOutbox([])
    localStorage.removeItem('lastWorkspace')
    kv.clear()
  }
  localStorage.setItem('lastUser', String(userId))
}

// The session is over (expired or refused) but the page stays open: drop what was loaded for that person,
// so whoever signs in next starts from their own data. Waiting changes stay; claimDevice decides their fate.
export function endSession() {
  loadSeq++
  set({ ...EMPTY, user: null, workspaces: [], loadError: null, panelId: null, selection: new Set(), dialog: null })
}

export async function signOut() {
  session.clear()
  localStorage.removeItem('outbox')
  localStorage.removeItem('lastWorkspace')
  await kv.clear()
  window.location.assign('/login')
}

// ── Items ───────────────────────────────────────────────────────────────────
// Mirror the server's rule that status and completed always agree.
function derive(patch) {
  const p = { ...patch }
  if (p.status !== undefined) p.completed = p.status === 'Done'
  else if (p.completed !== undefined) p.status = p.completed ? 'Done' : 'To do'
  if (p.completed !== undefined) {
    p.completed_at = p.completed ? new Date().toISOString() : null
    p.completed_by = p.completed ? session.user?.id ?? null : null
  }
  return p
}
const draftItem = (id, listId, data) => ({
  id, list_id: listId, text: '', notes: '', status: 'To do', completed: false, priority: 0, estimate: null, position: Date.now(),
  parent_id: null, assignee_id: null, start_date: null, due_date: null, recur_unit: null, recur_interval: null, tags: [], fields: {},
  blocked_by: [], comment_count: 0, attachment_count: 0, tracked_minutes: 0, created_by: session.user?.id, created_at: new Date().toISOString(),
  completed_at: null, completed_by: null, pending: true, ...derive(data),
})

// Patches sent but not yet confirmed, so a realtime echo of an older change cannot undo a newer one on screen.
const inflight = new Map()
const overlay = (item) => (inflight.get(item.id) || []).reduce((i, p) => ({ ...i, ...p }), item)

export function upsertItems(rows) {
  if (!rows.length) return
  set((s) => {
    const items = { ...s.items }
    for (const r of rows) if (s.lists[r.list_id]) items[r.id] = overlay(r)
    return { items }
  })
}
export function removeItems(ids) {
  set((s) => {
    const items = { ...s.items }
    for (const id of ids) delete items[id]
    const selection = new Set([...s.selection].filter((id) => items[id]))
    return { items, selection, panelId: ids.includes(s.panelId) ? null : s.panelId }
  })
}

let tempId = -Date.now()
const tempIds = new Map() // temp id → server id, for edits made before a new item was confirmed

const saveOutbox = (outbox) => { writeJson('outbox', outbox); set({ outbox }) }
// Anything queued behind an offline change is waiting for the same reason.
const queue = (op, offline = false) => saveOutbox([...get().outbox, { ...op, offline: offline || get().outbox.some((o) => o.offline) }])
const creating = new Set() // temp ids whose creation is on its way to the server

async function send(op) {
  if (op.kind === 'create') {
    const parent = op.data.parent_id < 0 ? tempIds.get(op.data.parent_id) : op.data.parent_id
    const item = await api.post(`/lists/${op.listId}/items`, { ...op.data, ...(parent ? { parent_id: parent } : {}) })
    tempIds.set(op.tempId, item.id)
    // Edits made while this was being created are queued behind it; keep showing them.
    const later = get().outbox.filter((o) => o.kind === 'update' && o.id === op.tempId).map((o) => derive(o.patch))
    set((s) => ({
      items: Object.fromEntries(Object.entries(s.items).filter(([id]) => Number(id) !== op.tempId)),
      panelId: s.panelId === op.tempId ? item.id : s.panelId,
    }))
    upsertItems([Object.assign({}, item, ...later)])
    return item
  }
  const id = op.id < 0 ? tempIds.get(op.id) : op.id
  if (!id) return undefined // its creation was refused, so there is nothing to change
  if (op.kind === 'delete') return api.del(`/items/${id}`)
  const item = await api.put(`/items/${id}`, op.patch)
  upsertItems([item])
  return item
}

let flushing = null
export function flushOutbox() {
  if (flushing) return flushing
  flushing = (async () => {
    let sent = 0
    while (get().outbox.length) {
      const [op] = get().outbox
      if (creating.has(op.id)) break // createItem flushes again once the item exists
      try {
        await send(op)
        if (op.offline) sent += 1
      } catch (e) {
        if (e.offline || e.status === 401 || e.status === 429) break // try again later
        toast(`One offline change could not be saved: ${e.message}`, { kind: 'error', ms: 9000 })
      }
      saveOutbox(get().outbox.slice(1))
    }
    if (sent && !get().outbox.length) toast(`Back online. ${sent} change${sent === 1 ? '' : 's'} saved.`)
  })().finally(() => { flushing = null })
  return flushing
}

export async function createItem(listId, data) {
  const id = --tempId
  // Append after existing siblings straight away; the server picks the same spot.
  const siblings = Object.values(get().items).filter((i) => i.list_id === listId && i.parent_id === (data.parent_id ?? null))
  const position = data.position ?? siblings.reduce((m, i) => Math.max(m, i.position), 0) + 1024
  set((s) => ({ items: { ...s.items, [id]: { ...draftItem(id, listId, data), position } } }))
  const op = { kind: 'create', tempId: id, listId, data }
  if (get().outbox.length) { queue(op); flushOutbox(); return get().items[id] }
  creating.add(id)
  try {
    return await send(op)
  } catch (e) {
    if (e.offline) { saveOutbox([{ ...op, offline: true }, ...get().outbox]); return get().items[id] }
    removeItems([id])
    toastError(e)
    return undefined
  } finally {
    creating.delete(id)
    if (get().outbox.length) flushOutbox()
  }
}

export async function updateItem(id, patch) {
  const before = get().items[id]
  if (!before) return undefined
  const local = derive(patch)
  set((s) => ({ items: { ...s.items, [id]: { ...before, ...local } } }))
  const op = { kind: 'update', id, patch }
  if (get().outbox.length || creating.has(id)) { queue(op); flushOutbox(); return get().items[id] }
  inflight.set(id, [...(inflight.get(id) || []), local])
  const settle = () => {
    const rest = (inflight.get(id) || []).filter((p) => p !== local)
    if (rest.length) inflight.set(id, rest); else inflight.delete(id)
  }
  try {
    const item = await send(op)
    settle()
    if (item) upsertItems([item])
    return item
  } catch (e) {
    settle()
    if (e.offline) { queue(op, true); return get().items[id] }
    // Put back only what this change touched; anything newer stays.
    set((s) => (s.items[id] ? { items: { ...s.items, [id]: { ...s.items[id], ...Object.fromEntries(Object.keys(local).map((k) => [k, before[k]])) } } } : {}))
    toastError(e)
    return undefined
  }
}

export async function toggleDone(item) {
  const next = !item.completed
  await updateItem(item.id, { completed: next })
}

const withChildren = (ids) => {
  const all = Object.values(get().items)
  const out = new Set(ids)
  let grew = true
  while (grew) { grew = false; for (const i of all) if (i.parent_id && out.has(i.parent_id) && !out.has(i.id)) { out.add(i.id); grew = true } }
  return [...out]
}

export async function deleteItems(ids) {
  const before = withChildren(ids).map((id) => get().items[id]).filter(Boolean)
  const roots = ids.filter((id) => !ids.includes(get().items[id]?.parent_id))
  removeItems(before.map((i) => i.id))
  try {
    if (get().outbox.length) throw Object.assign(new Error('queued'), { offline: true })
    if (roots.length === 1) await send({ kind: 'delete', id: roots[0] })
    else await api.post('/items/bulk', { ids: roots, action: 'delete' })
  } catch (e) {
    if (!e.offline) { upsertItems(before); toastError(e); return }
    roots.forEach((id) => queue({ kind: 'delete', id }, true))
    return
  }
  toast(roots.length === 1 ? 'Moved to Trash' : `${roots.length} items moved to Trash`, {
    action: { label: 'Undo', run: () => attempt(async () => { for (const id of roots) upsertItems(await api.post(`/items/${tempIds.get(id) || id}/restore`)) }) },
  })
}

export async function bulkUpdate(ids, patch) {
  const r = await attempt(() => api.post('/items/bulk', { ids, patch }))
  if (!r) return
  upsertItems(r.updated)
  toast(`${r.updated.length} updated${r.failed ? `, ${r.failed} could not be changed` : ''}`, { kind: r.failed ? 'error' : 'info' })
}

export async function addMany(listId, rows) {
  const items = await attempt(() => api.post(`/lists/${listId}/items/batch`, { items: rows }))
  if (items) upsertItems(items)
  return items
}

// ── Plan for the day ────────────────────────────────────────────────────────
export async function setPlan(ids, date = today()) {
  const before = get().plan
  const clean = [...new Set(ids)].filter((id) => id > 0)
  set({ plan: { ...before, [date]: clean } })
  try { await api.put(`/me/plan/${date}`, { item_ids: clean }) } catch (e) { set({ plan: before }); toastError(e) }
}
export const togglePlanned = (id) => {
  const now = get().plan[today()] || []
  return setPlan(now.includes(id) ? now.filter((x) => x !== id) : [...now, id])
}

// ── Lists and other records ─────────────────────────────────────────────────
export const putList = (l) => set((s) => ({ lists: { ...s.lists, [l.id]: { ...l, external: l.workspace_id !== s.wsId } } }))
export async function saveList(id, patch) {
  const before = get().lists[id]
  putList({ ...before, ...patch })
  try { putList(await api.put(`/lists/${id}`, patch)) } catch (e) { putList(before); toastError(e) }
}
export function dropList(id) {
  set((s) => ({
    lists: Object.fromEntries(Object.entries(s.lists).filter(([k]) => Number(k) !== id)),
    items: Object.fromEntries(Object.entries(s.items).filter(([, i]) => i.list_id !== id)),
  }))
}
// Reload one list after someone else changed it, or when it has just become visible to us.
export async function reloadList(id) {
  try {
    const known = get().lists[id]
    const list = await api.get(`/lists/${id}`)
    if (list.workspace_id !== get().wsId && !known) return
    putList(list)
    if (!known) upsertItems(await api.get(`/lists/${id}/items`))
  } catch (e) {
    if (e.status === 404) dropList(id)
    else if (!e.offline) console.error('Could not refresh list', e)
  }
}

export function putEntity({ type, upsert, remove }) {
  if (type === 'lists') { if (remove) dropList(remove); return }
  if (type === 'workspace') {
    set((s) => ({ workspace: { ...s.workspace, ...upsert }, workspaces: s.workspaces.map((w) => (w.id === upsert.id ? { ...w, ...upsert } : w)) }))
    return
  }
  const key = type === 'members' ? 'user_id' : 'id'
  set((s) => {
    const rows = s[type]
    // Updates arrive for every workspace this person is in, not only the one on screen.
    if (!rows || (upsert?.workspace_id && upsert.workspace_id !== s.wsId)) return {}
    if (remove) return { [type]: rows.filter((r) => r[key] !== remove) }
    const exists = rows.some((r) => r[key] === upsert[key])
    if (!exists && type === 'members') return {}
    return { [type]: exists ? rows.map((r) => (r[key] === upsert[key] ? { ...r, ...upsert } : r)) : [...rows, upsert] }
  })
}

export async function markRead(ids, read = true) {
  const stamp = read ? new Date().toISOString() : null
  set((s) => ({ notifications: s.notifications.map((n) => (!ids || ids.includes(n.id) ? { ...n, read_at: stamp } : n)) }))
  await attempt(() => api.post('/me/notifications/read', { ...(ids ? { ids } : {}), read }))
}

// Development and end-to-end tests only.
if (import.meta.env?.DEV) window.__store = useStore
