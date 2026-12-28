'use strict';
const express = require('express');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const { HttpError, handle } = require('../lib/http');
const { cleanText } = require('../lib/text');
const workspaceService = require('../services/workspaceService');

const TOKEN_DAYS = 30;
const REFRESH_AFTER_SECONDS = 24 * 60 * 60;
const USER_COLUMNS = 'id, email, name, avatar_color';

module.exports = (authenticate, pool, { jwtSecret, googleClientId }) => {
  const router = express.Router();
  const googleOn = Boolean(googleClientId && !googleClientId.includes('your-'));
  const sign = (user) => jwt.sign({ id: user.id, email: user.email }, jwtSecret, { expiresIn: `${TOKEN_DAYS}d` });
  const session = (user) => ({ token: sign(user), user });
  const provision = (id) => workspaceService.provisionNewUser(pool, id)
    .catch((e) => console.error('Failed to provision workspace for new user:', e));

  router.post('/auth/register', handle(async (req, res) => {
    if (googleOn) throw new HttpError(403, 'Registration is currently disabled. Please use Google Sign-In instead.');
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) throw new HttpError(400, 'Email and password required');
    const name = cleanText(req.body.name ? String(req.body.name) : '', 80) || null;
    const hash = await bcrypt.hash(password, 10);
    const r = await pool.query(
      `INSERT INTO users (email, password_hash, name) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING ${USER_COLUMNS}`,
      [email, hash, name]);
    if (!r.rows.length) throw new HttpError(400, 'Unable to create account. Please try again or use a different email.');
    await provision(r.rows[0].id);
    res.status(201).json(session(r.rows[0]));
  }));

  router.post('/auth/login', handle(async (req, res) => {
    const { email, password } = req.body;
    if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) throw new HttpError(400, 'Email and password required');
    const r = await pool.query(`SELECT ${USER_COLUMNS}, password_hash FROM users WHERE email = $1`, [email]);
    const user = r.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) throw new HttpError(401, 'Invalid email or password');
    delete user.password_hash;
    res.json(session(user));
  }));

  router.post('/auth/google', handle(async (req, res) => {
    if (!googleOn) throw new HttpError(501, 'Google OAuth not configured. Set GOOGLE_CLIENT_ID in environment variables.');
    let payload;
    try {
      const ticket = await new OAuth2Client(googleClientId).verifyIdToken({ idToken: req.body.credential, audience: googleClientId });
      payload = ticket.getPayload();
    } catch (e) {
      console.error('Google auth error:', e.message);
      throw new HttpError(401, 'Invalid Google token');
    }
    if (!payload.email_verified) throw new HttpError(401, 'Your Google email address is not verified');
    const email = payload.email.toLowerCase();
    // Prefer the linked Google account; fall back to the address it was registered with.
    let user = (await pool.query(
      `SELECT ${USER_COLUMNS}, google_id FROM users WHERE google_id = $1 OR LOWER(email) = $2 ORDER BY (google_id = $1) DESC NULLS LAST LIMIT 1`,
      [payload.sub, email])).rows[0];
    if (!user) {
      user = (await pool.query(
        `INSERT INTO users (email, google_id, password_hash, name) VALUES ($1,$2,'google-oauth-no-password',$3) RETURNING ${USER_COLUMNS}`,
        [email, payload.sub, cleanText(payload.name || '', 80) || null])).rows[0];
      await provision(user.id);
    } else {
      user = (await pool.query(
        `UPDATE users SET google_id = COALESCE(google_id, $2), name = COALESCE(name, $3) WHERE id = $1 RETURNING ${USER_COLUMNS}`,
        [user.id, payload.sub, cleanText(payload.name || '', 80) || null])).rows[0];
    }
    res.json(session(user));
  }));

  // First call after load: who am I, which workspaces, and a renewed session when the old one is a day old.
  router.get('/bootstrap', authenticate, handle(async (req, res) => {
    const user = (await pool.query(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [req.user.id])).rows[0];
    if (!user) throw new HttpError(401, 'Account not found');
    let workspaces = await workspaceService.listForUser(pool, user.id);
    if (!workspaces.length) {
      await provision(user.id);
      workspaces = await workspaceService.listForUser(pool, user.id);
    }
    const stale = Date.now() / 1000 - (req.user.iat || 0) > REFRESH_AFTER_SECONDS;
    res.json({ user, workspaces, ...(stale ? { token: sign(user) } : {}) });
  }));

  return router;
};
