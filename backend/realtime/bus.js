'use strict';
/**
 * Outbound realtime. Rooms: user-{id}, list-{id}, workspace-{id}.
 *
 * Room membership is derived from the database (never from client requests), and is
 * recomputed whenever access changes, so a socket only ever hears about lists its
 * user can open.
 */
const { canViewListSql } = require('../services/access');

const noop = () => {};
const nullBus = {
  list: noop, workspace: noop, user: noop,
  syncUsers: async () => {}, syncWorkspace: async () => {}, syncListAudience: async () => {},
};

function createBus(io, pool) {
  const send = (room, event, data) => {
    try { io.to(room).emit(event, data); } catch (e) { console.error('realtime emit failed:', e); }
  };

  async function roomsFor(userId) {
    const [lists, ws] = await Promise.all([
      pool.query(`SELECT l.id FROM lists l WHERE ${canViewListSql('$1')}`, [userId]),
      pool.query('SELECT workspace_id FROM workspace_members WHERE user_id = $1', [userId]),
    ]);
    return new Set([
      ...lists.rows.map((r) => `list-${r.id}`),
      ...ws.rows.map((r) => `workspace-${r.workspace_id}`),
    ]);
  }

  // Bring every connected socket of these users in line with what they may see now.
  // `refetch` additionally tells the client to reload its snapshot.
  async function syncUsers(userIds, { refetch = false } = {}) {
    for (const userId of new Set(userIds)) {
      try {
        const sockets = await io.in(`user-${userId}`).fetchSockets();
        if (!sockets.length) continue;
        const want = await roomsFor(userId);
        for (const s of sockets) {
          for (const room of s.rooms) {
            if (/^(list|workspace)-/.test(room) && !want.has(room)) s.leave(room);
          }
          s.join([...want]);
        }
        if (refetch) send(`user-${userId}`, 'resync', {});
      } catch (e) {
        console.error('realtime room sync failed:', e);
      }
    }
  }

  async function syncWorkspace(workspaceId, opts) {
    const r = await pool.query('SELECT user_id FROM workspace_members WHERE workspace_id = $1', [workspaceId]);
    await syncUsers(r.rows.map((x) => x.user_id), opts);
  }

  return {
    list: (id, event, data) => send(`list-${id}`, event, data),
    workspace: (id, event, data) => send(`workspace-${id}`, event, data),
    user: (id, event, data) => send(`user-${id}`, event, data),
    roomsFor, syncUsers, syncWorkspace,
  };
}

module.exports = { createBus, nullBus };
