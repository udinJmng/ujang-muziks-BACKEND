import crypto from 'node:crypto';
import express from 'express';
import { pool } from '../db.js';
import { optionalAuth, requireAuth } from '../auth.js';

export const playlistsRouter = express.Router();

function generateShareCode() {
  return crypto.randomBytes(5).toString('base64url');
}

async function getAccessRole(playlist, userId) {
  if (!playlist) return null;
  if (userId && playlist.owner_id === userId) return 'owner';
  if (userId) {
    const [rows] = await pool.query(
      'SELECT role FROM playlist_members WHERE playlist_id = ? AND user_id = ? LIMIT 1',
      [playlist.id, userId]
    );
    if (rows.length > 0) return rows[0].role;
  }
  if (playlist.is_public) return 'viewer';
  return null;
}

// GET /playlists — list playlists owned by or shared with the authenticated user
playlistsRouter.get('/', requireAuth, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT DISTINCT p.*,
        CASE
          WHEN p.owner_id = ? THEN 'owner'
          ELSE pm.role
        END AS my_role,
        u.name AS owner_name,
        (SELECT COUNT(*) FROM playlist_tracks pt WHERE pt.playlist_id = p.id) AS track_count
     FROM playlists p
     JOIN users u ON u.id = p.owner_id
     LEFT JOIN playlist_members pm ON pm.playlist_id = p.id AND pm.user_id = ?
     WHERE p.owner_id = ? OR pm.user_id = ?
     ORDER BY p.updated_at DESC`,
    [req.userId, req.userId, req.userId, req.userId]
  );
  return res.json({ playlists: rows });
});

// POST /playlists — create a new shared playlist
playlistsRouter.post('/', requireAuth, async (req, res) => {
  const { title, description = null, is_public = false, allow_collab = false, tracks = [] } = req.body || {};
  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'title is required' });
  }

  const id = crypto.randomUUID();
  const shareCode = generateShareCode();
  const now = Date.now();

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO playlists (id, owner_id, title, description, share_code, is_public, allow_collab, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.userId, title.trim(), description, shareCode, is_public ? 1 : 0, allow_collab ? 1 : 0, now, now]
    );

    if (Array.isArray(tracks) && tracks.length > 0) {
      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        if (!t?.video_id || !t?.title) continue;
        await conn.query(
          `INSERT INTO playlist_tracks (id, playlist_id, video_id, title, artist, album, thumbnail_url, duration_sec, position, added_by, added_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            crypto.randomUUID(),
            id,
            String(t.video_id),
            String(t.title),
            String(t.artist || ''),
            t.album ? String(t.album) : null,
            t.thumbnail_url ? String(t.thumbnail_url) : null,
            typeof t.duration_sec === 'number' ? t.duration_sec : null,
            i,
            req.userId,
            now,
          ]
        );
      }
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }

  return res.status(201).json({
    playlist: {
      id,
      owner_id: req.userId,
      title: title.trim(),
      description,
      share_code: shareCode,
      is_public: is_public ? 1 : 0,
      allow_collab: allow_collab ? 1 : 0,
      created_at: now,
      updated_at: now,
    },
  });
});

// GET /playlists/share/:code — view a playlist by share_code
playlistsRouter.get('/share/:code', optionalAuth, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT p.*, u.name AS owner_name, u.avatar_url AS owner_avatar
     FROM playlists p
     JOIN users u ON u.id = p.owner_id
     WHERE p.share_code = ? LIMIT 1`,
    [req.params.code]
  );
  if (rows.length === 0) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  const playlist = rows[0];
  const role = await getAccessRole(playlist, req.userId);
  const [tracks] = await pool.query(
    `SELECT pt.*, u.name AS added_by_name
     FROM playlist_tracks pt
     LEFT JOIN users u ON u.id = pt.added_by
     WHERE pt.playlist_id = ?
     ORDER BY pt.position ASC, pt.added_at ASC`,
    [playlist.id]
  );
  return res.json({ playlist, role: role || 'viewer', tracks });
});

// POST /playlists/share/:code/join — join a shared playlist
playlistsRouter.post('/share/:code/join', requireAuth, async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM playlists WHERE share_code = ? LIMIT 1', [req.params.code]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  const playlist = rows[0];
  if (playlist.owner_id === req.userId) {
    return res.json({ playlist_id: playlist.id, role: 'owner' });
  }

  const role = playlist.allow_collab ? 'editor' : 'viewer';
  const now = Date.now();
  await pool.query(
    `INSERT INTO playlist_members (playlist_id, user_id, role, joined_at)
     VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE role = VALUES(role)`,
    [playlist.id, req.userId, role, now]
  );
  return res.json({ playlist_id: playlist.id, role });
});

// GET /playlists/:id — get playlist details + tracks
playlistsRouter.get('/:id', optionalAuth, async (req, res) => {
  const [rows] = await pool.query(
    `SELECT p.*, u.name AS owner_name, u.avatar_url AS owner_avatar
     FROM playlists p
     JOIN users u ON u.id = p.owner_id
     WHERE p.id = ? LIMIT 1`,
    [req.params.id]
  );
  if (rows.length === 0) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  const playlist = rows[0];
  const role = await getAccessRole(playlist, req.userId);
  if (!role) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const [tracks] = await pool.query(
    `SELECT pt.*, u.name AS added_by_name
     FROM playlist_tracks pt
     LEFT JOIN users u ON u.id = pt.added_by
     WHERE pt.playlist_id = ?
     ORDER BY pt.position ASC, pt.added_at ASC`,
    [playlist.id]
  );
  return res.json({ playlist, role, tracks });
});

// PATCH /playlists/:id — update title/visibility/collab (owner only)
playlistsRouter.patch('/:id', requireAuth, async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM playlists WHERE id = ? LIMIT 1', [req.params.id]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  const playlist = rows[0];
  if (playlist.owner_id !== req.userId) {
    return res.status(403).json({ error: 'Only owner can update playlist settings' });
  }

  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : playlist.title;
  const description = req.body?.description !== undefined ? req.body.description : playlist.description;
  const isPublic = req.body?.is_public !== undefined ? (req.body.is_public ? 1 : 0) : playlist.is_public;
  const allowCollab = req.body?.allow_collab !== undefined ? (req.body.allow_collab ? 1 : 0) : playlist.allow_collab;
  const now = Date.now();

  await pool.query(
    'UPDATE playlists SET title = ?, description = ?, is_public = ?, allow_collab = ?, updated_at = ? WHERE id = ?',
    [title, description, isPublic, allowCollab, now, playlist.id]
  );
  return res.json({ ok: true, updated_at: now });
});

// DELETE /playlists/:id — delete playlist (owner only)
playlistsRouter.delete('/:id', requireAuth, async (req, res) => {
  const [result] = await pool.query('DELETE FROM playlists WHERE id = ? AND owner_id = ?', [
    req.params.id,
    req.userId,
  ]);
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'Playlist not found or not owner' });
  }
  return res.json({ ok: true });
});

// POST /playlists/:id/tracks — append track(s) (owner or editor)
playlistsRouter.post('/:id/tracks', requireAuth, async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM playlists WHERE id = ? LIMIT 1', [req.params.id]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  const playlist = rows[0];
  const role = await getAccessRole(playlist, req.userId);
  if (role !== 'owner' && role !== 'editor') {
    return res.status(403).json({ error: 'Editor permission required' });
  }

  const incoming = Array.isArray(req.body?.tracks) ? req.body.tracks : [req.body];
  const validTracks = incoming.filter((t) => t && t.video_id && t.title);
  if (validTracks.length === 0) {
    return res.status(400).json({ error: 'At least one track with video_id and title is required' });
  }

  const [[{ max_pos }]] = await pool.query(
    'SELECT COALESCE(MAX(position), -1) AS max_pos FROM playlist_tracks WHERE playlist_id = ?',
    [playlist.id]
  );

  const now = Date.now();
  const inserted = [];
  let pos = Number(max_pos) + 1;

  for (const t of validTracks) {
    const trackId = crypto.randomUUID();
    await pool.query(
      `INSERT INTO playlist_tracks (id, playlist_id, video_id, title, artist, album, thumbnail_url, duration_sec, position, added_by, added_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        trackId,
        playlist.id,
        String(t.video_id),
        String(t.title),
        String(t.artist || ''),
        t.album ? String(t.album) : null,
        t.thumbnail_url ? String(t.thumbnail_url) : null,
        typeof t.duration_sec === 'number' ? t.duration_sec : null,
        pos++,
        req.userId,
        now,
      ]
    );
    inserted.push({ id: trackId, video_id: t.video_id, title: t.title, position: pos - 1 });
  }

  await pool.query('UPDATE playlists SET updated_at = ? WHERE id = ?', [now, playlist.id]);
  return res.status(201).json({ added: inserted, updated_at: now });
});

// DELETE /playlists/:id/tracks/:trackId — remove a track (owner or editor)
playlistsRouter.delete('/:id/tracks/:trackId', requireAuth, async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM playlists WHERE id = ? LIMIT 1', [req.params.id]);
  if (rows.length === 0) {
    return res.status(404).json({ error: 'Playlist not found' });
  }
  const playlist = rows[0];
  const role = await getAccessRole(playlist, req.userId);
  if (role !== 'owner' && role !== 'editor') {
    return res.status(403).json({ error: 'Editor permission required' });
  }

  const [result] = await pool.query('DELETE FROM playlist_tracks WHERE id = ? AND playlist_id = ?', [
    req.params.trackId,
    playlist.id,
  ]);
  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'Track not found' });
  }

  const now = Date.now();
  await pool.query('UPDATE playlists SET updated_at = ? WHERE id = ?', [now, playlist.id]);
  return res.json({ ok: true, updated_at: now });
});
