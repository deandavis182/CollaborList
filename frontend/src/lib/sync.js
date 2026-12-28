import { io } from 'socket.io-client'
import { session } from './api'
import {
  useStore, upsertItems, removeItems, reloadList, putEntity, refresh, loadBootstrap, loadWorkspace, flushOutbox, toast,
} from './store'

let socket = null
export const emit = (event, data) => socket?.emit(event, data)

// Small pub/sub for things only an open screen cares about (comments, typing, activity).
const listeners = new Map()
export function onSync(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set())
  listeners.get(event).add(fn)
  return () => listeners.get(event).delete(fn)
}
const publish = (event, data) => listeners.get(event)?.forEach((fn) => fn(data))

// Listeners on the page itself are added once, however many connections come and go.
let watching = false
function watchPage() {
  if (watching) return
  watching = true
  window.addEventListener('online', () => { if (socket) { socket.connect(); flushOutbox() } })
  // Covers a busy or restarting server, where no event says it is ready again.
  setInterval(() => { if (socket && useStore.getState().outbox.length) flushOutbox() }, 20000)
}

// A connection belongs to the person who opened it. When their session ends it must go,
// or the next person to sign in would keep receiving the last person's updates.
export function stopSync() {
  if (!socket) return
  socket.disconnect()
  socket = null
  useStore.setState({ connected: false, online: [] })
}

export function startSync() {
  if (socket) return
  socket = io({ auth: (cb) => cb({ token: session.token }) })
  let seenFirst = false

  socket.on('ready', () => {
    useStore.setState({ connected: true })
    // The first connection follows the initial load. Later ones mean we may have missed changes.
    if (seenFirst) refresh(); else flushOutbox()
    seenFirst = true
  })
  socket.on('disconnect', () => useStore.setState({ connected: false, online: [] }))

  socket.on('items', ({ upsert, remove }) => { if (remove.length) removeItems(remove); upsertItems(upsert) })
  socket.on('list-changed', ({ id }) => reloadList(id))
  socket.on('entity', (e) => putEntity(e))
  socket.on('resync', async () => {
    const { wsId } = useStore.getState()
    const { workspaces } = await loadBootstrap()
    if (!workspaces.some((w) => w.id === wsId)) {
      toast('You no longer have access to that workspace')
      loadWorkspace(workspaces[0].id)
      window.history.replaceState(null, '', `/w/${workspaces[0].id}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    } else refresh()
  })
  socket.on('presence-update', ({ workspace_id: id, online }) => { if (id === useStore.getState().wsId) useStore.setState({ online }) })
  socket.on('notification', (n) => {
    useStore.setState((s) => ({ notifications: [n, ...s.notifications.filter((x) => x.id !== n.id)] }))
    publish('notification', n)
  })
  socket.on('activity-created', (a) => {
    const s = useStore.getState()
    if (a.workspace_id === s.wsId && a.actor_id !== s.user?.id) useStore.setState({ unread: s.unread + 1 })
    publish('activity-created', a)
  })
  for (const event of ['comment-created', 'comment-deleted', 'typing']) socket.on(event, (d) => publish(event, d))

  watchPage()
}
