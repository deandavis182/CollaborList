import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { session } from '../api'
import { kv } from '../idb'
import { claimDevice, createItem, deleteItems, endSession, flushOutbox, loadWorkspace, putEntity, updateItem, upsertItems, useStore } from '../store'

const row = (o) => ({ id: 1, list_id: 9, text: 'Milk', status: 'To do', completed: false, position: 1024, parent_id: null, tags: [], blocked_by: [], fields: {}, ...o })
const ok = (body) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
const fail = (status, error) => Promise.resolve(new Response(JSON.stringify({ error }), { status }))
const offlineBodies = []
const offline = (url, o) => { if (o?.body) offlineBodies.push(JSON.parse(o.body)); return Promise.reject(new TypeError('Failed to fetch')) }
const s = () => useStore.getState()
const calls = () => fetch.mock.calls.map(([url, o]) => `${o.method} ${url.replace('/api', '')}`)

beforeEach(() => {
  localStorage.clear(); offlineBodies.length = 0
  globalThis.fetch = vi.fn()
  useStore.setState({ wsId: 1, lists: { 9: { id: 9, workspace_id: 1 } }, items: { 1: row() }, outbox: [], toasts: [], selection: new Set(), panelId: null })
})

describe('changing an item', () => {
  test('shows at once and keeps status and tick in step', async () => {
    let answer; fetch.mockReturnValue(new Promise((r) => { answer = r }))
    const p = updateItem(1, { completed: true })
    expect(s().items[1]).toMatchObject({ completed: true, status: 'Done' })
    answer(await ok(row({ completed: true, status: 'Done' }))); await p
  })
  test('goes back, and says why, when the server refuses', async () => {
    fetch.mockReturnValue(fail(403, 'No edit permission'))
    await updateItem(1, { text: 'Oat milk' })
    expect(s().items[1].text).toBe('Milk')
    expect(s().toasts[0]).toMatchObject({ kind: 'error', message: 'No edit permission' })
  })
  test('an older echo does not undo a newer edit still being sent', async () => {
    let answer; fetch.mockReturnValue(new Promise((r) => { answer = r }))
    const p = updateItem(1, { text: 'New' })
    upsertItems([row({ text: 'Old', priority: 2 })])
    expect(s().items[1]).toMatchObject({ text: 'New', priority: 2 })
    answer(await ok(row({ text: 'New' }))); await p
  })
})

describe('offline', () => {
  test('work waits in order, survives a reload, then sends with real ids', async () => {
    fetch.mockImplementation(offline)
    const made = await createItem(9, { text: 'Eggs' })
    await updateItem(made.id, { completed: true })
    await updateItem(1, { text: 'Oat milk' })
    expect(s().outbox).toHaveLength(3)
    expect(JSON.parse(localStorage.getItem('outbox'))).toHaveLength(3)
    expect(s().items[made.id]).toMatchObject({ text: 'Eggs', completed: true })

    await flushOutbox() // still down
    fetch.mockReset()
    fetch.mockImplementation((url, o) => (o.method === 'POST' ? ok(row({ id: 50, text: 'Eggs' })) : ok(row({ id: Number(url.split('/').pop()), ...JSON.parse(o.body), status: 'Done' }))))
    await flushOutbox()
    expect(calls()).toEqual(['POST /lists/9/items', 'PUT /items/50', 'PUT /items/1'])
    expect(s().outbox).toEqual([])
    expect(Object.keys(s().items)).toEqual(['1', '50'])
    expect(s().toasts.at(-1).message).toBe('Back online. 3 changes saved.')
  })
  test('one refused change does not block the rest', async () => {
    fetch.mockImplementation(offline)
    await updateItem(1, { text: 'A' }); await updateItem(1, { priority: 3 })
    await flushOutbox()
    fetch.mockReset(); fetch.mockImplementation((url, o) => (o.method === 'GET' ? ok({ item: row() }) : JSON.parse(o.body).text ? fail(400, 'Too long') : ok(row({ priority: 3 }))))
    await flushOutbox()
    expect(s().outbox).toEqual([]); expect(s().items[1].priority).toBe(3)
  })
  test('a refused change is undone on screen, keeping what is still waiting', async () => {
    fetch.mockImplementation(offline)
    await updateItem(1, { text: 'A' }); await updateItem(1, { priority: 3 })
    await flushOutbox() // still down
    let answer
    fetch.mockReset(); fetch.mockImplementation((url, o) => (o.method === 'GET' ? ok({ item: row() }) : JSON.parse(o.body).text ? fail(403, 'No edit permission') : new Promise((r) => { answer = r })))
    const flushing = flushOutbox()
    await vi.waitFor(() => expect(s().items[1]).toMatchObject({ text: 'Milk', priority: 3 }))
    expect(s().toasts.at(-1)).toMatchObject({ kind: 'error' })
    expect(s().outbox.map((o) => o.patch)).toEqual([{ priority: 3 }])
    answer(await ok(row({ priority: 3 }))); await flushing
  })
  test('a refused new item is taken off the screen', async () => {
    fetch.mockImplementation(offline)
    const made = await createItem(9, { text: 'Eggs' })
    await flushOutbox() // still down
    fetch.mockReset(); fetch.mockReturnValue(fail(403, 'No edit permission'))
    await flushOutbox()
    expect(s().items[made.id]).toBeUndefined(); expect(s().outbox).toEqual([])
  })
  test('a server error keeps the change waiting, and it is given up on only after several tries', async () => {
    fetch.mockImplementation(offline); await updateItem(1, { text: 'A' })
    fetch.mockReset(); fetch.mockImplementation((url, o) => (o.method === 'GET' ? ok({ item: row() }) : fail(500, 'Boom')))
    for (let i = 0; i < 4; i++) await flushOutbox()
    expect(s().outbox).toHaveLength(1); expect(s().items[1].text).toBe('A')
    expect(JSON.parse(localStorage.getItem('outbox'))).toHaveLength(1)
    await flushOutbox()
    expect(s().outbox).toEqual([]); expect(s().items[1].text).toBe('Milk')
  })
  test('a new item is sent with a key, and sent again with the same one when no answer came', async () => {
    fetch.mockImplementation(offline)
    await createItem(9, { text: 'Eggs' })
    fetch.mockReset(); fetch.mockReturnValue(ok(row({ id: 50, text: 'Eggs' })))
    await flushOutbox()
    const keys = [...offlineBodies, ...fetch.mock.calls.map(([, o]) => JSON.parse(o.body))].map((b) => b.client_key)
    expect(keys).toHaveLength(2); expect(keys[0]).toMatch(/^[\w-]{8,64}$/); expect(keys[1]).toBe(keys[0])
  })
  test('a change that fails while another is being sent is not thrown away with it', async () => {
    const waiting = {}
    const later = (name) => new Promise((resolve, reject) => { waiting[name] = { resolve, reject } })
    fetch.mockImplementation((url, o) => (o.method === 'POST' ? later('create') : offline()))
    const creating = createItem(9, { text: 'Eggs' }) // sent directly, answer pending
    await deleteItems([1]) // offline: waits in the queue
    fetch.mockImplementation((url, o) => (o.method === 'DELETE' ? later('remove') : offline()))
    const flushing = flushOutbox() // now sending the delete
    await vi.waitFor(() => expect(waiting.remove).toBeDefined())
    waiting.create.reject(new TypeError('Failed to fetch')); await creating // the create joins the front of the queue
    fetch.mockImplementation(offline)
    waiting.remove.resolve(await ok({ success: true })); await flushing
    expect(s().outbox.map((o) => o.kind)).toEqual(['create'])
  })
  test('stays queued while the server is down', async () => {
    fetch.mockImplementation(offline); await updateItem(1, { text: 'A' }); await flushOutbox()
    expect(s().outbox).toHaveLength(1)
  })
})

test('deleting an item whose creation is still on its way deletes it', async () => {
  let answer
  fetch.mockImplementation((url, o) => (o.method === 'POST' ? new Promise((r) => { answer = r }) : ok({ success: true })))
  const creating = createItem(9, { text: 'Eggs' })
  const temp = Number(Object.keys(s().items).find((id) => Number(id) < 0))
  await deleteItems([temp])
  expect(s().items[temp]).toBeUndefined()
  answer(await ok(row({ id: 50, text: 'Eggs' }))); await creating
  await vi.waitFor(() => expect(calls()).toEqual(['POST /lists/9/items', 'DELETE /items/50']))
  await vi.waitFor(() => expect(s().outbox).toEqual([]))
  expect(Object.keys(s().items)).toEqual(['1'])
})

describe('more than one tab', () => {
  // Stands in for the Web Locks API: each open tab holds a lock named after itself.
  const open = new Set()
  const locks = { request: async (name, options, run) => (typeof options === 'function' ? (open.add(name), new Promise(() => {})) : run(open.has(name) ? null : {})) }
  const theirs = (tab, extra = {}) => ({ uid: `${tab}-1`, tab, kind: 'update', id: 1, patch: { text: 'Theirs' }, offline: true, ...extra })
  const stored = () => JSON.parse(localStorage.getItem('outbox'))
  beforeEach(() => { open.clear(); open.add('collaborlist-tab-other'); vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks })) })
  afterEach(() => vi.unstubAllGlobals())

  test('changes waiting in another open tab are left for that tab, and not overwritten', async () => {
    localStorage.setItem('outbox', JSON.stringify([theirs('other')]))
    fetch.mockImplementation(offline)
    await flushOutbox()
    expect(fetch).not.toHaveBeenCalled()
    await updateItem(1, { text: 'Mine' })
    expect(s().outbox.map((o) => o.patch.text)).toEqual(['Mine'])
    expect(stored().map((o) => o.patch.text)).toEqual(['Theirs', 'Mine'])
    fetch.mockReset(); fetch.mockReturnValue(ok(row({ text: 'Mine' })))
    await flushOutbox()
    expect(calls()).toEqual(['PUT /items/1'])
    expect(stored().map((o) => o.patch.text)).toEqual(['Theirs'])
  })
  test('changes left behind by a closed tab are picked up and sent once', async () => {
    localStorage.setItem('outbox', JSON.stringify([theirs('gone'), { kind: 'update', id: 1, patch: { priority: 2 } }])) // the second from before tabs were tracked
    fetch.mockImplementation((url, o) => ok(row(JSON.parse(o.body))))
    await Promise.all([flushOutbox(), flushOutbox()])
    expect(calls()).toEqual(['PUT /items/1', 'PUT /items/1'])
    expect(stored()).toEqual([])
  })
  test('reopening the app without a connection shows the saved copy with the waiting changes on top', async () => {
    const snap = { workspace: { id: 1, role: 'member' }, members: [], projects: [], tags: [], lists: [{ id: 9, workspace_id: 1 }], items: [row()], goals: [], automations: [], views: [], notifications: [], plan: [], unread_activity: 0 }
    vi.spyOn(kv, 'get').mockResolvedValue(snap)
    localStorage.setItem('outbox', JSON.stringify([{ kind: 'update', id: 1, patch: { text: 'Oat milk' }, offline: true, tab: 'closed' }]))
    fetch.mockImplementation(offline)
    await loadWorkspace(1)
    expect(s().items[1].text).toBe('Oat milk')
    expect(s().outbox).toHaveLength(1)
    vi.restoreAllMocks()
  })
  test('a change made under another account is never sent', async () => {
    session.save({ token: 't', user: { id: 7 } })
    localStorage.setItem('outbox', JSON.stringify([theirs('gone', { user: 99 })]))
    fetch.mockReturnValue(ok(row()))
    await flushOutbox()
    expect(fetch).not.toHaveBeenCalled(); expect(stored()).toEqual([])
  })
  test('a queue emptied elsewhere (someone else signed in) is not sent from this tab', async () => {
    fetch.mockImplementation(offline); await updateItem(1, { text: 'Mine' })
    localStorage.setItem('outbox', '[]')
    fetch.mockReset(); fetch.mockReturnValue(ok(row()))
    await flushOutbox()
    expect(fetch).not.toHaveBeenCalled(); expect(s().outbox).toEqual([])
  })
})

test('deleting takes subtasks along and offers undo', async () => {
  useStore.setState({ items: { 1: row(), 2: row({ id: 2, parent_id: 1 }), 3: row({ id: 3 }) } })
  fetch.mockReturnValue(ok({ success: true }))
  await deleteItems([1])
  expect(Object.keys(s().items)).toEqual(['3'])
  fetch.mockReturnValue(ok([row(), row({ id: 2, parent_id: 1 })]))
  await s().toasts.at(-1).action.run(); await vi.waitFor(() => expect(Object.keys(s().items)).toHaveLength(3))
})

test('another person signing in on this device does not send the last person’s waiting changes', async () => {
  claimDevice(1); fetch.mockImplementation(offline); await updateItem(1, { text: 'A' })
  claimDevice(1); expect(s().outbox).toHaveLength(1)
  claimDevice(2); expect(s().outbox).toEqual([]); expect(JSON.parse(localStorage.getItem('outbox'))).toEqual([])
})

test('when a session ends, nothing of the last person stays on screen', () => {
  const waiting = [{ kind: 'update', id: 1, patch: { text: 'Oat milk' } }]
  useStore.setState({ user: { id: 7 }, workspaces: [{ id: 1 }], ready: true, notifications: [{ id: 3 }], outbox: waiting, panelId: 1 })
  endSession()
  expect(s()).toMatchObject({ user: null, workspaces: [], wsId: null, items: {}, lists: {}, notifications: [], ready: false, panelId: null })
  // The same person may sign straight back in; claimDevice clears it for anyone else.
  expect(s().outbox).toEqual(waiting)
})

test('live updates for another workspace stay out of the one on screen', () => {
  useStore.setState({ wsId: 1, goals: [] })
  putEntity({ type: 'goals', upsert: { id: 5, workspace_id: 2, name: 'Elsewhere' } })
  expect(s().goals).toEqual([])
  putEntity({ type: 'goals', upsert: { id: 6, workspace_id: 1, name: 'Here' } })
  expect(s().goals).toHaveLength(1)
})
