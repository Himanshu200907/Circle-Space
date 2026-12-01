import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { ensureGroupMember } from './groups.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const voiceDir = path.join(__dirname, '..', '..', 'uploads', 'voice');
fs.mkdirSync(voiceDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, voiceDir),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '') || '.m4a';
    cb(null, `voice_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
  },
});

const uploadVoice = multer({
  storage,
  limits: { fileSize: 15 * 1024 * 1024 },
});

const router = express.Router();

// Get message history for a group
router.get('/:groupId/messages', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const messages = db
    .prepare(
      `SELECT m.*, u.name AS sender_name, u.username AS sender_username,
              u.avatar_color AS sender_color, u.avatar_url AS sender_avatar,
              u.subscription_tier AS sender_tier
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.group_id = ?
       ORDER BY m.id ASC
       LIMIT 200`
    )
    .all(groupId);

  res.json({ messages });
});

// Send a voice message (CircleSpace Pro feature, supports multipart OR base64 JSON)
router.post('/:groupId/voice', authenticateToken, uploadVoice.single('audio'), (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  if (req.user.subscription_tier !== 'pro') {
    return res.status(403).json({
      error: 'Voice messages are a CircleSpace Pro feature. Upgrade to unlock!',
      upgradeRequired: true,
    });
  }

  let voiceUrl = '';
  if (req.file) {
    voiceUrl = `/uploads/voice/${req.file.filename}`;
  } else if (req.body?.base64) {
    const raw = req.body.base64.replace(/^data:audio\/[\w+-]+;base64,/, '');
    const ext = req.body.ext || '.m4a';
    const filename = `voice_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`;
    fs.writeFileSync(path.join(voiceDir, filename), Buffer.from(raw, 'base64'));
    voiceUrl = `/uploads/voice/${filename}`;
  } else {
    return res.status(400).json({ error: 'Audio file is required' });
  }

  const durationSec = Number(req.body.durationSec || 1);

  const result = db
    .prepare('INSERT INTO messages (group_id, sender_id, type, content, duration_sec) VALUES (?, ?, ?, ?, ?)')
    .run(groupId, req.user.id, 'voice', voiceUrl, durationSec);

  const savedMsg = db
    .prepare(
      `SELECT m.*, u.name AS sender_name, u.username AS sender_username,
              u.avatar_color AS sender_color, u.avatar_url AS sender_avatar,
              u.subscription_tier AS sender_tier
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       WHERE m.id = ?`
    )
    .get(result.lastInsertRowid);

  const io = req.app.get('io');
  if (io) {
    io.to(`group_${groupId}`).emit('receive_message', savedMsg);
  }

  res.status(201).json({ message: savedMsg });
});

export default router;
