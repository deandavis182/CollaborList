import { beforeEach, describe, expect, test, vi } from 'vitest'
import { claimDevice, createItem, deleteItems, endSession, flushOutbox, putEntity, updateItem, upsertItems, useStore } from '../store'

const row = (o) => ({ id: 1, list_id: 9, text: 'Milk', status: 'To do', completed: false, position: 1024, parent_id: null, tags: [], blocked_by: [], fields: {}, ...o })
const ok = (body) => Promise.resolve(new Response(JSON.stringify(body), { status: 200 }))
const fail = (status, error) => Promise.resolve(new Response(JSON.stringify({ error }), { status }))
const offline = () => Promise.reject(new TypeError('Failed to fetch'))
const s = () => useStore.getState()
const calls = () => fetch.mock.calls.map(([url, o]) => `${o.method} ${url.replace('/api', '')}`)

beforeEach(() => {
  localStorage.clear()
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
    fetch.mockReset(); fetch.mockReturnValueOnce(fail(404, 'Item not found')).mockReturnValueOnce(ok(row({ priority: 3 })))
    await flushOutbox()
    expect(s().outbox).toEqual([]); expect(s().items[1].priority).toBe(3)
  })
  test('stays queued while the server is down', async () => {
    fetch.mockImplementation(offline); await updateItem(1, { text: 'A' }); await flushOutbox()
    expect(s().outbox).toHaveLength(1)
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
