'use strict';
// Dates are stored as UTC calendar days; pin the process so node-postgres agrees everywhere.
process.env.TZ = 'UTC';
require('dotenv').config();
const http = require('http');
const socketIo = require('socket.io');

const pool = require('./db/pool');
const { ensureBaseSchema } = require('./db/baseSchema');
const { runMigrations } = require('./db/migrations');
const { createApp } = require('./app');
const { createBus } = require('./realtime/bus');
const { attachSockets } = require('./realtime/sockets');
const { ensureUploadDir } = require('./lib/uploads');

const PORT = process.env.PORT || 3001;
const DEFAULT_SECRET = 'your-secret-key-change-in-production';
const jwtSecret = process.env.JWT_SECRET || DEFAULT_SECRET;
const googleClientId = process.env.GOOGLE_CLIENT_ID;

if (process.env.NODE_ENV === 'production') {
  const errors = [];
  if (jwtSecret === DEFAULT_SECRET) errors.push('JWT_SECRET must be configured in production');
  if (!process.env.FRONTEND_URL) errors.push('FRONTEND_URL should be configured for proper CORS in production');
  if (errors.length) {
    console.error(`Security configuration errors:\n  - ${errors.join('\n  - ')}`);
    process.exit(1);
  }
}

async function start() {
  await ensureBaseSchema(pool);
  const failed = await runMigrations(pool);
  if (failed.length) {
    // Each migration rolls back on failure, so data is intact, but this code needs the new columns.
    throw new Error(`migrations did not apply: ${failed.join(', ')}`);
  }
  ensureUploadDir();

  // socket.io claims /socket.io from the listeners present when it attaches, so the app goes in first.
  let app;
  const server = http.createServer((req, res) => app(req, res));
  const io = socketIo(server, { cors: { origin: '*', methods: ['GET', 'POST'] } });
  const bus = createBus(io, pool);
  app = createApp({ pool, bus, jwtSecret, googleClientId });
  attachSockets(io, { pool, bus, jwtSecret });

  server.listen(PORT, () => {
    console.log(`CollaborList is running on port ${PORT}`);
    require('./jobs/reminders').startReminderJob(pool, {});
    require('./jobs/housekeeping').startHousekeeping(pool, bus);
  });
}

start().catch((e) => {
  console.error('CollaborList could not start:', e);
  process.exit(1);
});
