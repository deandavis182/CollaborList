'use strict';
const express = require('express');
const compression = require('compression');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const { createSecurityMiddleware } = require('./security');
const { sanitizeInput } = require('./lib/text');
const { upload } = require('./lib/uploads');

// Builds the HTTP app with no side effects (no listening, no timers), so tests run the real thing.
function createApp({ pool, bus, jwtSecret, googleClientId }) {
  const app = express();
  // Behind Traefik/nginx: read the client address from one proxy hop, so rate limits are per person.
  app.set('trust proxy', 1);
  app.use(compression());
  app.use(express.json({ limit: '1mb' }));
  createSecurityMiddleware(app, cors, jwtSecret);

  const authenticate = (req, res, next) => {
    const token = (req.headers.authorization || '').split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Access token required' });
    return jwt.verify(token, jwtSecret, (err, user) => {
      if (err) return res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
      req.user = user;
      return next();
    });
  };

  app.get('/api/health', (req, res) => res.json({ status: 'healthy', auth: true, realtime: true }));

  // Order matters: routers that authenticate everything beneath /api go last, because
  // sign-in, invite previews and attachment downloads (?token=) must be reachable first.
  app.use('/api', require('./routes/auth')(authenticate, pool, { jwtSecret, googleClientId }));
  app.use('/api', require('./routes/hub')(authenticate, pool, bus));
  app.use('/api', require('./routes/attachments')(authenticate, upload, bus));
  app.use('/api/lists', require('./routes/lists').createRouter(authenticate, pool, bus));
  app.use('/api/workspaces', require('./routes/workspaces')(authenticate, sanitizeInput, bus));
  app.use('/api/projects', require('./routes/projects')(authenticate, sanitizeInput, bus));
  app.use('/api/activity', require('./routes/activity')(authenticate));
  app.use('/api/me', require('./routes/tasks')(authenticate));
  app.use('/api', require('./routes/items')(authenticate, pool, bus));
  app.use('/api', require('./routes/comments')(authenticate, (s) => sanitizeInput(s), bus));
  app.use('/api', require('./routes/fields')(authenticate, sanitizeInput, bus));
  app.use('/api', require('./routes/push')(authenticate));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // Body parse failures, oversized uploads and the like.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Files can be up to 10 MB' });
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error('Unhandled request error:', err);
    return res.status(status).json({ error: status < 500 ? 'Invalid request' : 'Something went wrong. Please try again.' });
  });
  return app;
}

module.exports = { createApp };
