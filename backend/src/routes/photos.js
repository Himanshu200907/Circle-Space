import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { ensureGroupMember } from './groups.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const photosDir = path.join(__dirname, '..', '..', 'uploads', 'photos');
fs.mkdirSync(photosDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, photosDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '') || '.jpg';
    cb(null, `photo_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
  },
});

const uploadPhoto = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
});

const router = express.Router();

function updateGroupDailyStreak(groupId) {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const yesterdayDate = new Date(now);
  yesterdayDate.setDate(now.getDate() - 1);
  const yesterday = yesterdayDate.toISOString().slice(0, 10);

  const group = db
    .prepare('SELECT streak_count, last_photo_date FROM groups WHERE id = ?')
    .get(groupId);

  let nextStreak = group?.streak_count || 0;
  if (group?.last_photo_date === today) {
    nextStreak = Math.max(1, nextStreak);
  } else if (group?.last_photo_date === yesterday) {
    nextStreak = nextStreak + 1;
  } else {
    nextStreak = 1;
  }

  db.prepare('UPDATE groups SET streak_count = ?, last_photo_date = ? WHERE id = ?').run(
    nextStreak,
    today,
    groupId
  );

  return nextStreak;
}

function isChatImageUrl(name = '') {
  return /\.(jpg|jpeg|png|gif|webp|heic)(\?|$)/i.test(String(name));
}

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

// List all photos in a group (Photo Wall + Chat Gallery images sorted newest-first for Date sections & Memory Game)
router.get('/:groupId/photos', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const photos = getAllGroupMemories(groupId, req.user.id);
  res.json({ photos });
});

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

  const streakCount = updateGroupDailyStreak(groupId);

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
