// HINGLISH SUMMARY (BE-B): Ye file Group ke Photos tab aur Memory Game ke throwback photos handle karti hai — group photo upload (jisse streak badhti hai) aur photo par emoji reactions.
// Isme getAllGroupMemories() helper bhi hai jo Memory Game me dice roll hone par selected date range ki random photos server.js ko deta hai.

/**
 * @fileoverview Group Photo Wall & Unified Memories gallery routes.
 *
 * Layer / Owner : Backend Express Router, mounted in `backend/src/index.js`.
 * Storage       : SQLite (`photos`, `photo_reactions`, `messages`, `users`) and Multer disk
 *                 storage under `backend/uploads/photos/`.
 *
 * Key Exports   : `router` (default), `getAllGroupMemories` (shared with the Memory Game socket
 *                 handler to pull both Photo Wall uploads and chat-shared photos).
 *
 * Data Flow:
 *  1. `GET /:groupId/photos` merges explicit Photo Wall items (`photos`) with image files sent
 *     in group chat (`messages`) into a unified newest-first timeline.
 *  2. `POST /:groupId/photos` accepts either multipart form data or base64 JSON, stores the
 *     photo with optional caption/filter, and increments the group's daily streak.
 *  3. `POST /photos/:photoId/react` toggles an emoji reaction per user on a Photo Wall item.
 *  4. `DELETE /photos/:photoId` permits only the uploader or a group `'admin'` and unlinks the file.
 */

import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { ensureGroupMember, recordGroupDailyActivity } from './groups.js';

// ============================================================================
// Photo Storage & Multer Configuration
// ============================================================================

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const photosDir = path.join(__dirname, '..', '..', 'uploads', 'photos');
// Ensure the group photos folder exists on startup
fs.mkdirSync(photosDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, photosDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '') || '.jpg';
    cb(null, `photo_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
  },
});

// 15 MB upload limit per photo
const uploadPhoto = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
});

const router = express.Router();

// ============================================================================
// Memory Aggregation Helpers
// ============================================================================

/**
 * Checks whether a filename or URL ends with a supported raster image extension.
 *
 * @param {string} [name=''] - Filename or URL string.
 * @returns {boolean} True if the path looks like an image file.
 */
function isChatImageUrl(name = '') {
  return /\.(jpg|jpeg|png|gif|webp|heic)(\?|$)/i.test(String(name));
}

/**
 * Combines explicit Photo Wall uploads (`photos` table) with image attachments posted in
 * group chat (`messages` table) for a given group, sorted newest-first.
 *
 * @param {number} groupId - Target group ID.
 * @param {number} viewerId - Authenticated viewer ID (used to compute `reacted_by_me` flags).
 * @returns {Array<object>} Unified array of memory objects tagged with `source: 'wall' | 'chat'`.
 */
// Unified group memories helper: merges Photo Wall uploads + images shared inside Group Chat messages
export function getAllGroupMemories(groupId, viewerId) {
  const wallPhotos = db
    .prepare(
      `SELECT p.*, u.name AS uploader_name, u.username AS uploader_username,
              u.avatar_color AS uploader_color, u.avatar_url AS uploader_avatar
       FROM photos p
       JOIN users u ON u.id = p.uploaded_by
       WHERE p.group_id = ?
       ORDER BY p.id DESC`
    )
    .all(groupId)
    .map((photo) => {
      // Aggregate emoji reaction counts and whether the current viewer has reacted
      const reactions = db
        .prepare(
          `SELECT emoji, COUNT(*) AS count,
             MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS reacted_by_me
           FROM photo_reactions
           WHERE photo_id = ?
           GROUP BY emoji`
        )
        .all(viewerId, photo.id);
      return { ...photo, source: 'wall', reactions };
    });

  // Include chat image attachments while excluding forwarded stories and GIF/sticker media items
  const chatFiles = db
    .prepare(
      `SELECT m.id, m.group_id, m.sender_id AS uploaded_by, m.file_url AS image_url,
              m.file_name, m.content, m.type, m.created_at,
              u.name AS uploader_name, u.username AS uploader_username,
              u.avatar_color AS uploader_color, u.avatar_url AS uploader_avatar
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.group_id = ? AND m.file_url != '' AND m.shared_story_id IS NULL AND (m.media_kind IS NULL OR m.media_kind = '')
       ORDER BY m.id DESC`
    )
    .all(groupId)
    .filter((m) => m.type === 'photo' || isChatImageUrl(m.file_name || m.image_url))
    .map((m) => ({
      // Prefix ID with `chat_` to avoid colliding with numeric `photos.id` keys in FlatLists
      id: `chat_${m.id}`,
      rawMessageId: m.id,
      group_id: m.group_id,
      uploaded_by: m.uploaded_by,
      image_url: m.image_url,
      caption: m.content && m.content !== m.file_name ? m.content : '',
      filter: 'original',
      created_at: m.created_at,
      uploader_name: m.uploader_name,
      uploader_username: m.uploader_username,
      uploader_color: m.uploader_color,
      uploader_avatar: m.uploader_avatar,
      source: 'chat',
      reactions: [],
    }));

  const combined = [...wallPhotos, ...chatFiles];
  combined.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  return combined;
}

// ============================================================================
// Photo Wall Routes
// ============================================================================

/**
 * GET /api/groups/:groupId/photos
 * Lists all group memories (Photo Wall uploads + chat gallery photos) newest-first.
 */
// List all photos in a group (Photo Wall + Chat Gallery images sorted newest-first for Date sections & Memory Game)
router.get('/:groupId/photos', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const photos = getAllGroupMemories(groupId, req.user.id);
  res.json({ photos });
});

/**
 * POST /api/groups/:groupId/photos
 * Uploads a photo to the group's Photo Wall (supports multipart `photo` or base64 JSON)
 * and updates the group's daily streak via `recordGroupDailyActivity`.
 */
// Upload a photo to the group's Photo Wall (supports multipart file OR base64 JSON, unlimited for all plans)
router.post('/:groupId/photos', authenticateToken, uploadPhoto.single('photo'), (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  let imageUrl = '';
  if (req.file) {
    imageUrl = `/uploads/photos/${req.file.filename}`;
  } else if (req.body?.base64) {
    // Web/base64 fallback writes decoded JPEG bytes directly to uploads/photos
    const raw = req.body.base64.replace(/^data:image\/\w+;base64,/, '');
    const filename = `photo_${Date.now()}_${Math.round(Math.random() * 1e6)}.jpg`;
    fs.writeFileSync(path.join(photosDir, filename), Buffer.from(raw, 'base64'));
    imageUrl = `/uploads/photos/${filename}`;
  } else {
    return res.status(400).json({ error: 'Photo file or base64 data is required' });
  }

  const caption = (req.body.caption || '').trim();
  const filter = (req.body.filter || 'original').trim();

  const result = db
    .prepare('INSERT INTO photos (group_id, uploaded_by, image_url, caption, filter) VALUES (?, ?, ?, ?, ?)')
    .run(groupId, req.user.id, imageUrl, caption, filter);

  const streakCount = recordGroupDailyActivity(groupId, req.app.get('io'));

  const photo = db
    .prepare(
      `SELECT p.*, u.name AS uploader_name, u.username AS uploader_username,
              u.avatar_color AS uploader_color, u.avatar_url AS uploader_avatar
       FROM photos p
       JOIN users u ON u.id = p.uploaded_by
       WHERE p.id = ?`
    )
    .get(result.lastInsertRowid);

  res.status(201).json({ photo: { ...photo, reactions: [] }, streakCount });
});

/**
 * POST /api/photos/:photoId/react
 * Toggles an emoji reaction for the current group member on a Photo Wall photo.
 */
// Toggle reaction on a photo
router.post('/photos/:photoId/react', authenticateToken, (req, res) => {
  const photoId = Number(req.params.photoId);
  const emoji = (req.body.emoji || '❤️').trim();

  const photo = db.prepare('SELECT * FROM photos WHERE id = ?').get(photoId);
  if (!photo) {
    return res.status(404).json({ error: 'Photo not found' });
  }

  if (!ensureGroupMember(photo.group_id, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const existing = db
    .prepare('SELECT id FROM photo_reactions WHERE photo_id = ? AND user_id = ? AND emoji = ?')
    .get(photoId, req.user.id, emoji);

  if (existing) {
    db.prepare('DELETE FROM photo_reactions WHERE id = ?').run(existing.id);
    return res.json({ action: 'removed', emoji });
  }

  db.prepare('INSERT INTO photo_reactions (photo_id, user_id, emoji) VALUES (?, ?, ?)').run(
    photoId,
    req.user.id,
    emoji
  );
  res.json({ action: 'added', emoji });
});

/**
 * DELETE /api/photos/:photoId
 * Deletes a Photo Wall entry and its local image file (restricted to uploader or group `'admin'`).
 */
// Delete own photo (or group admin)
router.delete('/photos/:photoId', authenticateToken, (req, res) => {
  const photoId = Number(req.params.photoId);
  const photo = db.prepare('SELECT * FROM photos WHERE id = ?').get(photoId);
  if (!photo) {
    return res.status(404).json({ error: 'Photo not found' });
  }

  const membership = ensureGroupMember(photo.group_id, req.user.id);
  if (!membership) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  if (photo.uploaded_by !== req.user.id && membership.role !== 'admin') {
    return res.status(403).json({ error: 'Only the uploader or group admin can delete this photo' });
  }

  db.prepare('DELETE FROM photos WHERE id = ?').run(photoId);

  const filePath = path.join(__dirname, '..', '..', photo.image_url);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }

  res.json({ message: 'Photo deleted' });
});

export default router;
