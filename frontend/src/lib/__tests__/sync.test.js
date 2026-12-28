import { beforeEach, expect, test, vi } from 'vitest'

const sockets = []
vi.mock('socket.io-client', () => ({
  io: vi.fn((opts) => {
    const socket = { opts, on: vi.fn(), emit: vi.fn(), connect: vi.fn(), disconnect: vi.fn() }
    sockets.push(socket)
    return socket
  }),
}))

import { session } from '../api'
import { useStore } from '../store'
import { startSync, stopSync } from '../sync'

const tokenOf = (socket) => { let sent; socket.opts.auth((a) => { sent = a.token }); return sent }

beforeEach(() => { stopSync(); sockets.length = 0; localStorage.clear() })

test('one connection is kept however often the app asks for it', () => {
  startSync(); startSync()
  expect(sockets).toHaveLength(1)
})

test('the next person to sign in gets a connection of their own', () => {
  session.save({ token: 'first', user: { id: 1 } })
  startSync()
  useStore.setState({ connected: true, online: [{ user_id: 1 }] })
  stopSync()
  expect(sockets[0].disconnect).toHaveBeenCalled()
  expect(useStore.getState()).toMatchObject({ connected: false, online: [] })

  session.save({ token: 'second', user: { id: 2 } })
  startSync()
  expect(sockets).toHaveLength(2)
  expect(tokenOf(sockets[1])).toBe('second')
})
