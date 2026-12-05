import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dmUploadDir = path.join(__dirname, '..', '..', 'uploads', 'dm');
fs.mkdirSync(dmUploadDir, { recursive: true });

function createDmUploader(fileSizeLimit) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, dmUploadDir),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
        cb(null, `dm_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
      },
    }),
    limits: { fileSize: fileSizeLimit },
  });
}

const uploadDmAttachment = createDmUploader(50 * 1024 * 1024);
const uploadDmWallpaper = createDmUploader(10 * 1024 * 1024);

const router = express.Router();

export function getDmRoomId(userA, userB) {
  const a = Number(userA);
  const b = Number(userB);
  return a < b ? `dm_${a}_${b}` : `dm_${b}_${a}`;
}

export function areAcceptedFriends(userA, userB) {
  const row = db
    .prepare(
      `SELECT id FROM friendships
       WHERE ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
         AND status = 'accepted'`
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

function getDmSendState(userId, targetId) {
  const isFriend = areAcceptedFriends(userId, targetId);
  const sentCount = db
    .prepare('SELECT COUNT(*) AS c FROM direct_messages WHERE sender_id = ? AND receiver_id = ?')
    .get(userId, targetId).c;
  return { isFriend, sentCount, canSend: isFriend || sentCount < 1 };
}

function hasConversationAccess(userId, targetId) {
  if (areAcceptedFriends(userId, targetId)) return true;
  return Boolean(
    db
      .prepare(
        `SELECT id FROM direct_messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         LIMIT 1`
      )
      .get(userId, targetId, targetId, userId)
  );
}

function getConversationSettings(userId, targetId) {
  return db
    .prepare(
      'SELECT chat_bg_url FROM dm_conversation_settings WHERE user_low_id = ? AND user_high_id = ?'
    )
    .get(Math.min(userId, targetId), Math.max(userId, targetId));
}

function getSavedDmMessage(messageId) {
  return db
    .prepare(
      `SELECT dm.*, u.name AS sender_name, u.avatar_color AS sender_color, u.avatar_url AS sender_avatar
       FROM direct_messages dm
       JOIN users u ON u.id = dm.sender_id
       WHERE dm.id = ?`
    )
    .get(messageId);
}

function emitDmMessage(req, userId, targetId, message) {
  const io = req.app.get('io');
  if (io) {
    io.to(getDmRoomId(userId, targetId)).emit('receive_dm', message);
  }
}

// List all friends + any pending 1-time intro DM conversations
router.get('/conversations', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const users = db
    .prepare(
      `SELECT DISTINCT u.id, u.name, u.username, u.avatar_color, u.avatar_url, u.status_text, u.subscription_tier
       FROM users u
       WHERE u.id != ? AND (
         u.id IN (
           SELECT CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
           FROM friendships f
           WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'accepted'
         )
         OR u.id IN (
           SELECT CASE WHEN dm.sender_id = ? THEN dm.receiver_id ELSE dm.sender_id END
           FROM direct_messages dm
           WHERE dm.sender_id = ? OR dm.receiver_id = ?
         )
       )
       ORDER BY u.name ASC`
    )
    .all(userId, userId, userId, userId, userId, userId, userId);

  const conversations = users.map((peer) => {
    const lastMsg = db
      .prepare(
        `SELECT content, created_at, sender_id, type, file_name, location_label
         FROM direct_messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         ORDER BY id DESC LIMIT 1`
      )
      .get(userId, peer.id, peer.id, userId);

    let lastMessage = lastMsg?.content || null;
    if (lastMsg?.type === 'voice') lastMessage = 'Voice message';
    else if (lastMsg?.type === 'photo') lastMessage = 'Photo';
    else if (lastMsg?.type === 'video') lastMessage = 'Video';
    else if (lastMsg?.type === 'story_share') lastMessage = 'Forwarded story';
    else if (lastMsg?.type === 'file') lastMessage = lastMsg.file_name || 'File';
    else if (lastMsg?.type === 'location') lastMessage = lastMsg.location_label || 'Location';

    return {
      ...peer,
      isFriend: areAcceptedFriends(userId, peer.id),
      last_message: lastMessage,
      last_message_at: lastMsg?.created_at || null,
      last_sender_id: lastMsg?.sender_id || null,
    };
  });

  conversations.sort((a, b) => {
    if (a.last_message_at && b.last_message_at) {
      return b.last_message_at.localeCompare(a.last_message_at);
    }
    if (a.last_message_at) return -1;
    if (b.last_message_at) return 1;
    return a.name.localeCompare(b.name);
  });

  res.json({ conversations });
});

// Get 1-on-1 message history + whether user can send more messages
router.get('/:friendId', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const targetId = Number(req.params.friendId);

  const { isFriend, sentCount, canSend } = getDmSendState(userId, targetId);

  const messages = db
    .prepare(
      `SELECT dm.*, u.name AS sender_name, u.avatar_color AS sender_color, u.avatar_url AS sender_avatar
       FROM direct_messages dm
       JOIN users u ON u.id = dm.sender_id
       WHERE (dm.sender_id = ? AND dm.receiver_id = ?) OR (dm.sender_id = ? AND dm.receiver_id = ?)
       ORDER BY dm.id ASC
       LIMIT 200`
    )
    .all(userId, targetId, targetId, userId);

  res.json({
    messages,
    isFriend,
    canSend,
    sentCount,
    chatBgUrl: getConversationSettings(userId, targetId)?.chat_bg_url || '',
  });
});

// Send a photo, file, voice note, or location in a direct conversation
router.post('/:friendId/attachments', authenticateToken, uploadDmAttachment.single('file'), (req, res) => {
  const userId = req.user.id;
  const targetId = Number(req.params.friendId);
  if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === userId) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: 'A valid conversation partner is required' });
  }
  if (!db.prepare('SELECT id FROM users WHERE id = ?').get(targetId)) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(404).json({ error: 'User not found' });
  }

  const { isFriend, sentCount, canSend } = getDmSendState(userId, targetId);
  if (!canSend) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(403).json({
      error: 'You can only send 1 intro message until they accept your friend request.',
    });
  }

  const type = String(req.body.type || '');
  if (!['voice', 'photo', 'video', 'file', 'location'].includes(type)) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(400).json({ error: 'Unsupported attachment type' });
  }
  if (type === 'voice' && req.user.subscription_tier !== 'pro') {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(403).json({
      error: 'Voice messages are a CircleSpace Pro feature. Upgrade to unlock!',
      upgradeRequired: true,
    });
  }

  let content = '';
  let fileUrl = '';
  let fileName = '';
  let locationLat = null;
  let locationLng = null;
  let locationLabel = '';
  let durationSec = 0;

  if (type === 'location') {
    if (req.file) {
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Location messages cannot include a file' });
    }
    const lat = Number(req.body.lat);
    const lng = Number(req.body.lng);
    if (
      req.body.lat === undefined ||
      req.body.lng === undefined ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return res.status(400).json({ error: 'Valid latitude and longitude are required' });
    }
    locationLat = lat;
    locationLng = lng;
    locationLabel = String(req.body.label || 'Shared Live Location').trim();
    content = locationLabel;
  } else {
    if (!req.file) {
      return res.status(400).json({ error: 'Attachment file is required' });
    }
    if (type === 'voice' && req.file.size > 15 * 1024 * 1024) {
      fs.unlinkSync(req.file.path);
      return res.status(413).json({ error: 'Voice messages must be 15 MB or smaller' });
    }

    fileUrl = `/uploads/dm/${req.file.filename}`;
    fileName = req.file.originalname || 'Attachment';
    if (type === 'voice') {
      content = fileUrl;
      durationSec = Number(req.body.durationSec);
      if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > 3600) {
        fs.unlinkSync(req.file.path);
        return res.status(400).json({ error: 'Valid voice message duration is required' });
      }
    } else {
      content = fileName;
    }
  }

  const result = db
    .prepare(
      `INSERT INTO direct_messages
       (sender_id, receiver_id, content, type, duration_sec, file_url, file_name, location_lat, location_lng, location_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      targetId,
      content,
      type,
      durationSec,
      fileUrl,
      fileName,
      locationLat,
      locationLng,
      locationLabel
    );

  const message = getSavedDmMessage(result.lastInsertRowid);
  emitDmMessage(req, userId, targetId, message);
  res.status(201).json({ message, isFriend, canSend: isFriend, sentCount: sentCount + 1 });
});

// Set or reset the shared wallpaper for a direct conversation
router.post('/:friendId/chat-bg', authenticateToken, uploadDmWallpaper.single('bg'), (req, res) => {
  const userId = req.user.id;
  const targetId = Number(req.params.friendId);
  if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === userId) {
    return res.status(400).json({ error: 'A valid conversation partner is required' });
  }
  if (!db.prepare('SELECT id FROM users WHERE id = ?').get(targetId)) {
    return res.status(404).json({ error: 'User not found' });
  }
  if (!hasConversationAccess(userId, targetId)) {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(403).json({ error: 'You do not have access to this conversation' });
  }
  if (!req.file) {
    return res.status(400).json({ error: 'Background photo is required' });
  }

  const chatBgUrl = `/uploads/dm/${req.file.filename}`;
  db.prepare(
    `INSERT INTO dm_conversation_settings (user_low_id, user_high_id, chat_bg_url)
     VALUES (?, ?, ?)
     ON CONFLICT(user_low_id, user_high_id) DO UPDATE SET chat_bg_url = excluded.chat_bg_url`
  ).run(Math.min(userId, targetId), Math.max(userId, targetId), chatBgUrl);

  const io = req.app.get('io');
  if (io) io.to(getDmRoomId(userId, targetId)).emit('dm_background_updated', { chatBgUrl });
  res.json({ chatBgUrl });
});

router.delete('/:friendId/chat-bg', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const targetId = Number(req.params.friendId);
  if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === userId) {
    return res.status(400).json({ error: 'A valid conversation partner is required' });
  }
  if (!hasConversationAccess(userId, targetId)) {
    return res.status(403).json({ error: 'You do not have access to this conversation' });
  }

  db.prepare(
    `INSERT INTO dm_conversation_settings (user_low_id, user_high_id, chat_bg_url)
     VALUES (?, ?, '')
     ON CONFLICT(user_low_id, user_high_id) DO UPDATE SET chat_bg_url = ''`
  ).run(Math.min(userId, targetId), Math.max(userId, targetId));

  const io = req.app.get('io');
  if (io) io.to(getDmRoomId(userId, targetId)).emit('dm_background_updated', { chatBgUrl: '' });
  res.json({ chatBgUrl: '' });
});

// Send a direct message (1-time intro allowed before friendship, unlimited after!)
router.post('/:friendId', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const targetId = Number(req.params.friendId);
  const content = (req.body.content || '').trim();

  if (!content) {
    return res.status(400).json({ error: 'Message cannot be empty' });
  }

  const isFriend = areAcceptedFriends(userId, targetId);
  if (!isFriend) {
    const sentCount = db
      .prepare('SELECT COUNT(*) AS c FROM direct_messages WHERE sender_id = ? AND receiver_id = ?')
      .get(userId, targetId).c;

    if (sentCount >= 1) {
      return res.status(403).json({
        error: 'You can only send 1 intro message until they accept your friend request.',
      });
    }
  }

  const result = db
    .prepare('INSERT INTO direct_messages (sender_id, receiver_id, content) VALUES (?, ?, ?)')
    .run(userId, targetId, content);

  const savedMsg = db
    .prepare(
      `SELECT dm.*, u.name AS sender_name, u.avatar_color AS sender_color, u.avatar_url AS sender_avatar
       FROM direct_messages dm
       JOIN users u ON u.id = dm.sender_id
       WHERE dm.id = ?`
    )
    .get(result.lastInsertRowid);

  const io = req.app.get('io');
  if (io) {
    io.to(getDmRoomId(userId, targetId)).emit('receive_dm', savedMsg);
  }

  res.status(201).json({ message: savedMsg, isFriend });
});

export default router;
