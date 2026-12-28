'use strict';
const jwt = require('jsonwebtoken');
const { attachSockets } = require('../realtime/sockets');

// A stand-in for socket.io that hands back the handlers a connection registers.
async function connect() {
  let onConnection;
  const io = { use: () => {}, on: (_e, fn) => { onConnection = fn; }, in: () => ({ fetchSockets: async () => [] }) };
  const pool = { query: async () => ({ rows: [] }) };
  const bus = { workspace: () => {}, roomsFor: async () => new Set(['list-7']) };
  attachSockets(io, { pool, bus, jwtSecret: 's' });
  const handlers = {};
  const sent = [];
  const socket = {
    userId: 1, userEmail: 'a@example.com', rooms: new Set(),
    on: (event, fn) => { handlers[event] = fn; },
    join: (rooms) => [].concat(rooms).forEach((r) => socket.rooms.add(r)),
    emit: () => {},
    to: (room) => ({ emit: (event, data) => sent.push({ room, event, data }) }),
  };
  await onConnection(socket);
  return { handlers, sent };
}

describe('realtime/sockets', () => {
  test('typing is passed on to the others in a list the sender can open', async () => {
    const { handlers, sent } = await connect();
    handlers.typing({ itemId: '3', listId: 7, isTyping: 1 });
    expect(sent).toEqual([{ room: 'list-7', event: 'typing', data: { userId: 1, itemId: 3, isTyping: true } }]);
  });

  test.each([[null], [undefined], ['nonsense'], [42]])('a malformed typing message (%p) is ignored', async (payload) => {
    const { handlers, sent } = await connect();
    expect(() => handlers.typing(payload)).not.toThrow();
    expect(sent).toEqual([]);
  });

  test('a malformed presence message is ignored', async () => {
    const { handlers } = await connect();
    expect(() => handlers['presence-list']({ toString: null })).not.toThrow();
  });
});
