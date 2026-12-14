import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { ensureGroupMember, recordGroupDailyActivity } from './groups.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const voiceDir = path.join(__dirname, '..', '..', 'uploads', 'voice');
const filesDir = path.join(__dirname, '..', '..', 'uploads', 'files');
fs.mkdirSync(voiceDir, { recursive: true });
fs.mkdirSync(filesDir, { recursive: true });

const uploadVoice = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, voiceDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '.m4a';
      cb(null, `voice_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
});

const uploadFile = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, filesDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '';
      cb(null, `file_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 50 * 1024 * 1024 },
});

const router = express.Router();

function emitGroupChatNotification(req, groupId, savedMsg) {
  const io = req.app.get('io');
  recordGroupDailyActivity(groupId, io);
  if (!io) return;
  io.to(`group_${groupId}`).emit('receive_message', savedMsg);
  const members = db
    .prepare('SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?')
    .all(groupId, savedMsg.sender_id);
  const grp = db.prepare('SELECT name FROM groups WHERE id = ?').get(groupId);
  for (const m of members) {
    io.to(`user_${m.user_id}`).emit('notify_chat', {
      kind: 'group',
      chatId: groupId,
      chatName: grp?.name || 'Group Chat',
      senderId: savedMsg.sender_id,
      senderName: savedMsg.sender_name || 'Member',
      body:
        savedMsg.media_kind === 'gif'
          ? 'Sent a GIF'
          : savedMsg.media_kind === 'sticker'
          ? 'Sent a sticker'
          : savedMsg.media_kind === 'post_share'
          ? 'Shared a post'
          : savedMsg.media_kind === 'profile_share'
          ? 'Shared a profile'
          : savedMsg.type === 'voice'
          ? 'Sent a voice message'
          : savedMsg.file_url
          ? 'Sent an attachment'
          : savedMsg.content || 'New message',
      messageId: savedMsg.id,
    });
  }
}

// Mark group messages read for current user
router.post('/:groupId/read', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM messages WHERE group_id = ?')
    .get(groupId);
  const maxId = Number(maxRow?.max_id || 0);
  db.prepare(
    `INSERT INTO group_read_state (user_id, group_id, last_read_msg_id)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id, group_id) DO UPDATE SET last_read_msg_id = MAX(last_read_msg_id, excluded.last_read_msg_id)`
  ).run(req.user.id, groupId, maxId);
  res.json({ last_read_msg_id: maxId });
});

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

  const maxId = messages.length ? messages[messages.length - 1].id : 0;
  if (maxId > 0) {
    db.prepare(
      `INSERT INTO group_read_state (user_id, group_id, last_read_msg_id)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id, group_id) DO UPDATE SET last_read_msg_id = MAX(last_read_msg_id, excluded.last_read_msg_id)`
    ).run(req.user.id, groupId, maxId);
  }

  res.json({ messages });
});

// Save recorded voice note inside "Dive into Old Memories" game chat (playable on tap, not auto-played)
router.post('/:groupId/memory-voice', authenticateToken, uploadVoice.single('audio'), (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'Audio file is required' });
  }
  const voiceUrl = `/uploads/voice/${req.file.filename}`;
  const durationSec = Math.max(1, Number(req.body?.durationSec || 1));

  const voiceMsg = {
    id: `mv_${Date.now()}_${req.user.id}`,
    type: 'voice',
    senderId: req.user.id,
    senderName: req.user.name,
    senderUsername: req.user.username,
    senderColor: req.user.avatar_color,
    audioUrl: voiceUrl,
    durationSec,
    text: `Voice note (${durationSec}s)`,
    createdAt: new Date().toISOString(),
  };

  const gamesMap = req.app.get('activeMemoryGames');
  const game = gamesMap?.get(groupId);
  if (game) {
    game.chatMessages.push(voiceMsg);
    if (game.chatMessages.length > 80) game.chatMessages.shift();
  }

  const io = req.app.get('io');
  if (io) {
    io.to(`memory_game_${groupId}`).emit('memory_game_chat_msg', voiceMsg);
  }
  res.status(201).json({ message: voiceMsg, audioUrl: voiceUrl, durationSec });
});

// Send a GIF or Sticker in group chat
router.post('/:groupId/media-item', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const kind = req.body?.kind === 'gif' ? 'gif' : req.body?.kind === 'sticker' ? 'sticker' : '';
  if (!kind) {
    return res.status(400).json({ error: 'Valid kind (gif or sticker) is required' });
  }

  const url = String(req.body?.url || '').trim().slice(0, 500);
  const title = String(req.body?.title || (kind === 'gif' ? 'GIF' : 'Sticker')).trim().slice(0, 80);
  const stickerJson = req.body?.sticker ? JSON.stringify(req.body.sticker).slice(0, 2000) : '';

  if (kind === 'gif' && !url) {
    return res.status(400).json({ error: 'GIF url is required' });
  }
  if (kind === 'sticker' && !url && !stickerJson) {
    return res.status(400).json({ error: 'Sticker payload is required' });
  }

  const result = db
    .prepare(
      `INSERT INTO messages (group_id, sender_id, type, content, file_url, file_name, media_kind, sticker_json)
       VALUES (?, ?, 'text', ?, ?, ?, ?, ?)`
    )
    .run(groupId, req.user.id, title, url, title, kind, stickerJson);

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

  emitGroupChatNotification(req, groupId, savedMsg);
  res.status(201).json({ message: savedMsg });
});

// Send a voice message (CircleSpace Pro feature)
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

  emitGroupChatNotification(req, groupId, savedMsg);

  res.status(201).json({ message: savedMsg });
});

// Send an attachment/file in group chat (PDF, docs, images, etc.)
router.post('/:groupId/file', authenticateToken, uploadFile.single('file'), (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  let fileUrl = '';
  let fileName = req.file?.originalname || req.body?.fileName || 'Attachment';

  if (req.file) {
    fileUrl = `/uploads/files/${req.file.filename}`;
  } else if (req.body?.base64) {
    const raw = req.body.base64.replace(/^data:[\w/+-]+;base64,/, '');
    const ext = path.extname(fileName) || '.jpg';
    const savedName = `file_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`;
    fs.writeFileSync(path.join(filesDir, savedName), Buffer.from(raw, 'base64'));
    fileUrl = `/uploads/files/${savedName}`;
  } else {
    return res.status(400).json({ error: 'File is required' });
  }

  const rawType = String(req.body?.type || '').trim();
  const msgType = ['photo', 'video', 'file'].includes(rawType) ? rawType : 'text';

  const result = db
    .prepare(
      'INSERT INTO messages (group_id, sender_id, type, content, file_url, file_name) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(groupId, req.user.id, msgType, fileName, fileUrl, fileName);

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

  emitGroupChatNotification(req, groupId, savedMsg);

  res.status(201).json({ message: savedMsg });
});

// Send live location pin in group chat
router.post('/:groupId/location', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const lat = Number(req.body.lat);
  const lng = Number(req.body.lng);
  const label = (req.body.label || 'Shared Live Location').trim();

  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    return res.status(400).json({ error: 'Valid latitude and longitude required' });
  }

  const result = db
    .prepare(
      'INSERT INTO messages (group_id, sender_id, type, content, location_lat, location_lng, location_label) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(groupId, req.user.id, 'text', label, lat, lng, label);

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

  emitGroupChatNotification(req, groupId, savedMsg);

  res.status(201).json({ message: savedMsg });
});

// Delete a group chat message or uploaded attachment/voice note (sender or group admin)
router.delete('/:groupId/messages/:messageId', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  const messageId = Number(req.params.messageId);
  const membership = ensureGroupMember(groupId, req.user.id);
  if (!membership) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const msg = db
    .prepare('SELECT * FROM messages WHERE id = ? AND group_id = ?')
    .get(messageId, groupId);
  if (!msg) {
    return res.status(404).json({ error: 'Message not found' });
  }

  if (msg.sender_id !== req.user.id && membership.role !== 'admin') {
    return res.status(403).json({ error: 'Only the sender or group admin can delete this upload' });
  }

  db.prepare('DELETE FROM messages WHERE id = ?').run(messageId);

  const uploadUrl = msg.file_url || (msg.type === 'voice' ? msg.content : '');
  if (!msg.shared_story_id && uploadUrl && uploadUrl.startsWith('/uploads/')) {
    const filePath = path.join(__dirname, '..', '..', uploadUrl);
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {
        // ignore cleanup failure
      }
    }
  }

  const io = req.app.get('io');
  if (io) {
    io.to(`group_${groupId}`).emit('delete_message', { messageId });
  }

  res.json({ message: 'Message deleted' });
});

export default router;
