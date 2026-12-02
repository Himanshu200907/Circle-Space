import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const postsDir = path.join(__dirname, '..', '..', 'uploads', 'personal');
fs.mkdirSync(postsDir, { recursive: true });

const uploadPersonal = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, postsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '.jpg';
      cb(null, `post_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const router = express.Router();

function saveImageFromReq(req, prefix) {
  if (req.file) {
    return `/uploads/personal/${req.file.filename}`;
  }
  if (req.body?.base64) {
    const raw = req.body.base64.replace(/^data:image\/\w+;base64,/, '');
    const filename = `${prefix}_${Date.now()}_${Math.round(Math.random() * 1e6)}.jpg`;
    fs.writeFileSync(path.join(postsDir, filename), Buffer.from(raw, 'base64'));
    return `/uploads/personal/${filename}`;
  }
  return null;
}

// Home Feed: personal posts from me, accepted friends, and public accounts
router.get('/feed', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const rows = db
    .prepare(
      `SELECT p.*, u.name AS creator_name, u.username AS creator_username,
              u.avatar_color AS creator_color, u.avatar_url AS creator_avatar,
              (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS likes_count,
              EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = ?) AS liked_by_me
       FROM personal_posts p
       JOIN users u ON u.id = p.user_id
       WHERE u.is_public = 1
          OR p.user_id = ?
          OR p.user_id IN (
            SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
            FROM friendships
            WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
          )
       ORDER BY p.id DESC
       LIMIT 60`
    )
    .all(userId, userId, userId, userId, userId);

  res.json({ posts: rows });
});

// Get current user's personal posts & active 24h stories
router.get('/me', authenticateToken, (req, res) => {
  const posts = db
    .prepare(
      `SELECT p.*,
         (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS likes_count
       FROM personal_posts p WHERE p.user_id = ? ORDER BY p.id DESC`
    )
    .all(req.user.id);

  const stories = db
    .prepare(
      `SELECT * FROM stories
       WHERE user_id = ? AND datetime(expires_at) > datetime('now')
       ORDER BY id DESC`
    )
    .all(req.user.id);

  res.json({ posts, stories });
});

// Create a personal profile post (with optional song & audio preview URL)
router.post('/', authenticateToken, uploadPersonal.single('photo'), (req, res) => {
  const imageUrl = saveImageFromReq(req, 'post') || '';
  const caption = (req.body.caption || '').trim();
  const filter = (req.body.filter || 'original').trim();
  const postType = req.body.postType === 'blog' ? 'blog' : 'photo';
  const song = (req.body.song || '').trim().slice(0, 80);
  const songPreviewUrl = (req.body.songPreviewUrl || '').trim().slice(0, 400);

  if (!imageUrl && !caption) {
    return res.status(400).json({ error: 'Please add a photo or write a caption' });
  }

  const result = db
    .prepare(
      'INSERT INTO personal_posts (user_id, image_url, caption, filter, post_type, song, song_preview_url) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(req.user.id, imageUrl, caption, filter, postType, song, songPreviewUrl);

  const post = db.prepare('SELECT * FROM personal_posts WHERE id = ?').get(result.lastInsertRowid);
  res.status(201).json({ post });
});

// Toggle like on a personal post
router.post('/:postId/like', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const existing = db
    .prepare('SELECT id FROM post_likes WHERE post_id = ? AND user_id = ?')
    .get(postId, req.user.id);

  if (existing) {
    db.prepare('DELETE FROM post_likes WHERE id = ?').run(existing.id);
    return res.json({ liked: false });
  }

  db.prepare('INSERT INTO post_likes (post_id, user_id) VALUES (?, ?)').run(postId, req.user.id);
  res.json({ liked: true });
});

// Delete own personal post
router.delete('/:postId', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const post = db.prepare('SELECT * FROM personal_posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });

  db.prepare('DELETE FROM personal_posts WHERE id = ?').run(postId);
  res.json({ message: 'Post deleted' });
});

// List active stories (Public stories visible to friends, Close Friends stories visible ONLY to selected recipients!)
router.get('/stories/feed', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const rows = db
    .prepare(
      `SELECT s.*, u.name, u.username, u.avatar_color, u.avatar_url
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE datetime(s.expires_at) > datetime('now')
         AND (
           s.user_id = ?
           OR (
             s.is_private = 0
             AND s.user_id IN (
               SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
               FROM friendships
               WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
             )
           )
           OR (
             s.is_private = 1
             AND EXISTS (
               SELECT 1 FROM story_recipients sr WHERE sr.story_id = s.id AND sr.user_id = ?
             )
           )
         )
       ORDER BY s.id DESC`
    )
    .all(userId, userId, userId, userId, userId);

  const byUser = new Map();
  for (const row of rows) {
    if (!byUser.has(row.user_id)) {
      byUser.set(row.user_id, {
        userId: row.user_id,
        name: row.name,
        username: row.username,
        avatar_color: row.avatar_color,
        avatar_url: row.avatar_url,
        hasPrivateStory: false,
        items: [],
      });
    }
    const entry = byUser.get(row.user_id);
    if (row.is_private === 1) entry.hasPrivateStory = true;
    entry.items.push({
      id: row.id,
      image_url: row.image_url,
      caption: row.caption,
      filter: row.filter,
      is_private: row.is_private,
      song: row.song,
      song_preview_url: row.song_preview_url,
      created_at: row.created_at,
      expires_at: row.expires_at,
    });
  }

  res.json({ storyUsers: Array.from(byUser.values()) });
});

// Post a story (Public or Close Friends / Private with selected friend IDs + optional song)
router.post('/stories', authenticateToken, uploadPersonal.single('photo'), (req, res) => {
  const imageUrl = saveImageFromReq(req, 'story');
  if (!imageUrl) {
    return res.status(400).json({ error: 'Photo is required for story' });
  }
  const caption = (req.body.caption || '').trim();
  const filter = (req.body.filter || 'original').trim();
  const isPrivate = req.body.isPrivate ? 1 : 0;
  const recipientIds = Array.isArray(req.body.recipientIds) ? req.body.recipientIds.map(Number) : [];
  const song = (req.body.song || '').trim().slice(0, 80);
  const songPreviewUrl = (req.body.songPreviewUrl || '').trim().slice(0, 400);

  const result = db
    .prepare(
      `INSERT INTO stories (user_id, image_url, caption, filter, is_private, song, song_preview_url, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+24 hours'))`
    )
    .run(req.user.id, imageUrl, caption, filter, isPrivate, song, songPreviewUrl);

  const storyId = result.lastInsertRowid;
  if (isPrivate && recipientIds.length > 0) {
    const insertRec = db.prepare('INSERT OR IGNORE INTO story_recipients (story_id, user_id) VALUES (?, ?)');
    for (const rid of recipientIds) {
      insertRec.run(storyId, rid);
    }
  }

  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(storyId);
  res.status(201).json({ story });
});

export default router;
