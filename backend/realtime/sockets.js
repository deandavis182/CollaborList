'use strict';
const jwt = require('jsonwebtoken');
const presence = require('./presence');
const events = require('./events');
const { canViewListSql } = require('../services/access');

function attachSockets(io, { pool, bus, jwtSecret }) {
  io.use((socket, next) => {
    try {
      const user = jwt.verify(socket.handshake.auth.token, jwtSecret);
      socket.userId = user.id;
      socket.userEmail = user.email;
      next();
    } catch {
      next(new Error('Authentication error'));
    }
  });

  // One at a time, so an older picture can never arrive after a newer one.
  let queue = Promise.resolve();
  const broadcastPresence = (userId) => { queue = queue.then(() => sendPresence(userId)); };

  // Which online people can open each list that someone has open right now.
  async function audiences(online) {
    const lists = [...new Set(online.map((p) => p.currentListId).filter((id) => id != null))];
    if (!lists.length) return new Map();
    const r = await pool.query(
      `SELECT l.id, array_agg(u.id) AS ids FROM lists l JOIN users u ON u.id = ANY($2)
       WHERE l.id = ANY($1) AND ${canViewListSql('u.id')} GROUP BY l.id`, [lists, online.map((p) => p.userId)]);
    return new Map(r.rows.map((row) => [row.id, new Set(row.ids)]));
  }

  // Each workspace hears only about its own members, and which list someone has open
  // is only sent to people who can open that list too.
  async function sendPresence(userId) {
    try {
      const r = await pool.query(
        `SELECT m.workspace_id, array_agg(m.user_id) AS ids FROM workspace_members m
         WHERE m.workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = $1) GROUP BY 1`, [userId]);
      const online = presence.snapshot();
      const canOpen = await audiences(online);
      for (const ws of r.rows) {
        const here = online.filter((p) => ws.ids.includes(p.userId));
        for (const viewer of here) {
          bus.user(viewer.userId, events.PRESENCE_UPDATE, {
            workspace_id: ws.workspace_id,
            online: here.map((p) => ({ user_id: p.userId, list_id: canOpen.get(p.currentListId)?.has(viewer.userId) ? p.currentListId : null })),
          });
        }
      }
    } catch (err) {
      console.error('Error broadcasting presence:', err);
    }
  }

  // Clients choose what they send. An error thrown in a handler would end the whole process.
  const id = (value) => ((typeof value === 'number' || typeof value === 'string') && Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);

  io.on('connection', async (socket) => {
    // Register handlers before any await so nothing sent early is missed.
    socket.on('presence-list', (value) => {
      const listId = id(value);
      // Only lists they can open themselves. Who else gets to know is decided in sendPresence.
      const visible = listId != null && socket.rooms.has(`list-${listId}`) ? listId : null;
      presence.setCurrentList(socket.userId, visible);
      broadcastPresence(socket.userId);
    });
    socket.on('typing', (message) => {
      const { itemId, listId, isTyping } = message && typeof message === 'object' ? message : {};
      const room = `list-${id(listId)}`;
      if (!socket.rooms.has(room)) return;
      socket.to(room).emit(events.TYPING, { userId: socket.userId, itemId: Number(itemId), isTyping: Boolean(isTyping) });
    });
    socket.on('disconnect', async () => {
      try {
        // Someone with the app open on a phone and a laptop is still online when one closes.
        if ((await io.in(`user-${socket.userId}`).fetchSockets()).length) return;
        presence.setOffline(socket.userId);
        broadcastPresence(socket.userId);
      } catch (err) {
        console.error('Error handling disconnect:', err);
      }
    });

    socket.join(`user-${socket.userId}`);
    try {
      socket.join([...(await bus.roomsFor(socket.userId))]);
    } catch (err) {
      console.error('Error joining rooms:', err);
    }
    presence.setOnline(socket.userId, socket.userEmail);
    broadcastPresence(socket.userId);
    socket.emit('ready');
  });
}

module.exports = { attachSockets };
