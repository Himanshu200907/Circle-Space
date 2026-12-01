import express from 'express';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';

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
        `SELECT content, created_at, sender_id
         FROM direct_messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         ORDER BY id DESC LIMIT 1`
      )
      .get(userId, peer.id, peer.id, userId);

    return {
      ...peer,
      isFriend: areAcceptedFriends(userId, peer.id),
      last_message: lastMsg?.content || null,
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

  const isFriend = areAcceptedFriends(userId, targetId);
  const sentCount = db
    .prepare('SELECT COUNT(*) AS c FROM direct_messages WHERE sender_id = ? AND receiver_id = ?')
    .get(userId, targetId).c;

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
    canSend: isFriend || sentCount < 1,
    sentCount,
  });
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
