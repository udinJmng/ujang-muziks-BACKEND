import crypto from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import { OAuth2Client } from 'google-auth-library';
import { pool } from './db.js';

const oauthClient = new OAuth2Client();

function getGoogleClientIds() {
  return (process.env.GOOGLE_CLIENT_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured');
  }
  return secret;
}

export function signAppToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      name: user.name,
    },
    getJwtSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '30d' }
  );
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    return res.status(401).json({ error: 'Missing Authorization bearer token' });
  }
  try {
    const payload = jwt.verify(token, getJwtSecret());
    req.userId = payload.sub;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function optionalAuth(req, _res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (token) {
    try {
      const payload = jwt.verify(token, getJwtSecret());
      req.userId = payload.sub;
    } catch {
      // Treat invalid optional token as anonymous
    }
  }
  return next();
}

export const authRouter = express.Router();

// POST /auth/google { id_token }
authRouter.post('/google', async (req, res) => {
  const { id_token: idToken } = req.body || {};
  if (!idToken || typeof idToken !== 'string') {
    return res.status(400).json({ error: 'id_token is required' });
  }

  const audiences = getGoogleClientIds();
  if (audiences.length === 0) {
    return res.status(500).json({ error: 'GOOGLE_CLIENT_IDS is not configured on server' });
  }

  try {
    const ticket = await oauthClient.verifyIdToken({
      idToken,
      audience: audiences,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub) {
      return res.status(401).json({ error: 'Invalid Google ID token payload' });
    }

    const now = Date.now();
    const googleSub = payload.sub;
    const email = payload.email || null;
    const name = payload.name || payload.email || 'Listener';
    const avatarUrl = payload.picture || null;

    const [existing] = await pool.query(
      'SELECT id, google_sub, email, name, avatar_url FROM users WHERE google_sub = ? LIMIT 1',
      [googleSub]
    );

    let user;
    if (existing.length > 0) {
      user = existing[0];
      await pool.query(
        'UPDATE users SET email = ?, name = ?, avatar_url = ?, updated_at = ? WHERE id = ?',
        [email, name, avatarUrl, now, user.id]
      );
      user = { ...user, email, name, avatar_url: avatarUrl };
    } else {
      const id = crypto.randomUUID();
      await pool.query(
        'INSERT INTO users (id, google_sub, email, name, avatar_url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, googleSub, email, name, avatarUrl, now, now]
      );
      user = { id, google_sub: googleSub, email, name, avatar_url: avatarUrl };
    }

    const token = signAppToken(user);
    return res.json({ token, user });
  } catch (err) {
    console.error('Google auth failed:', err?.message || err);
    return res.status(401).json({ error: 'Failed to verify Google ID token' });
  }
});

// GET /auth/me
authRouter.get('/me', requireAuth, async (req, res) => {
  const [rows] = await pool.query(
    'SELECT id, email, name, avatar_url, created_at FROM users WHERE id = ? LIMIT 1',
    [req.userId]
  );
  if (rows.length === 0) {
    return res.status(404).json({ error: 'User not found' });
  }
  return res.json({ user: rows[0] });
});
