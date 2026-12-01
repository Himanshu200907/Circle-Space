import express from 'express';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';

const router = express.Router();

export function getDmRoomId(userA, userB) {
  const a = Number(userA);
  const b = Number(userB);
  return a < b ? `dm_${a}_${b}` : `dm_${b}_${a}`;
}

function areAcceptedFriends(userA, userB) {
  const row = db
    .prepare(
      `SELECT id FROM friendships
       WHERE ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
         AND status = 'accepted'`
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

// List all friends as DM conversations with last message preview
router.get('/conversations', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const friends = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.avatar_color, u.avatar_url, u.status_text, u.subscription_tier
       FROM friendships f
       JOIN users u ON (CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END) = u.id
       WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'accepted'
       ORDER BY u.name ASC`
    )
    .all(userId, userId, userId);

  const conversations = friends.map((friend) => {
    const lastMsg = db
      .prepare(
        `SELECT content, created_at, sender_id
         FROM direct_messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         ORDER BY id DESC LIMIT 1`
      )
      .get(userId, friend.id, friend.id, userId);

    return {
      ...friend,
      last_message: lastMsg?.content || null,
      last_message_at: lastMsg?.created_at || null,
      last_sender_id: lastMsg?.sender_id || null,
    };
  });

  // Sort conversations with most recent message first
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

// Get 1-on-1 message history with a friend
router.get('/:friendId', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const friendId = Number(req.params.friendId);

  if (!areAcceptedFriends(userId, friendId)) {
    return res.status(403).json({ error: 'You can only direct message accepted friends' });
  }

  const messages = db
    .prepare(
      `SELECT dm.*, u.name AS sender_name, u.avatar_color AS sender_color, u.avatar_url AS sender_avatar
       FROM direct_messages dm
       JOIN users u ON u.id = dm.sender_id
       WHERE (dm.sender_id = ? AND dm.receiver_id = ?) OR (dm.sender_id = ? AND dm.receiver_id = ?)
       ORDER BY dm.id ASC
       LIMIT 200`
    )
    .all(userId, friendId, friendId, userId);

  res.json({ messages });
});

// Send a direct message (HTTP fallback + broadcasts on socket)
router.post('/:friendId', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const friendId = Number(req.params.friendId);
  const content = (req.body.content || '').trim();

  if (!content) {
    return res.status(400).json({ error: 'Message cannot be empty' });
  }
  if (!areAcceptedFriends(userId, friendId)) {
    return res.status(403).json({ error: 'You can only direct message accepted friends' });
  }

  const result = db
    .prepare('INSERT INTO direct_messages (sender_id, receiver_id, content) VALUES (?, ?, ?)')
    .run(userId, friendId, content);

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
    io.to(getDmRoomId(userId, friendId)).emit('receive_dm', savedMsg);
  }

  res.status(201).json({ message: savedMsg });
});

export default router;
