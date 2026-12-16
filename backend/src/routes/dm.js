// HINGLISH SUMMARY (BE-B): Is file me 1-on-1 Private DM (Direct Message) chat ki saari APIs hain — chat history lana, text/voice/multi-gallery media bhejna aur DM wallpaper set karna.
// Messages tab par jo unread badge number dikhta hai (/unread-summary), wo bhi yahin last_read_msg_id cursor se calculate hota hai.

/**
 * @fileoverview Direct Messaging (1-on-1 private chat) routes and real-time helpers.
 *
 * Layer / Owner : Backend Express Router (`/api/dm`), mounted in `backend/src/index.js`.
 * Storage       : SQLite (`direct_messages`, `dm_read_state`, `dm_conversation_settings`,
 *                 `friendships`, `users`; plus unread aggregation across `messages`,
 *                 `group_members`, `group_read_state`, `groups`) and Multer disk storage
 *                 under `backend/uploads/dm/`.
 *
 * Key Exports   : `router` (default), `getDmRoomId`, `areAcceptedFriends`.
 *
 * Data Flow:
 *  1. Clients poll or refresh `GET /unread-summary` and `GET /conversations` for badge counts
 *     and thread previews using monotonic `last_read_msg_id` cursors.
 *  2. Opening a thread (`GET /:friendId`) returns up to 200 chronological messages, send
 *     eligibility (`canSend`), shared wallpaper, and advances the caller's read cursor.
 *  3. Sending text (`POST /:friendId`), GIFs/stickers (`POST /:friendId/media-item`), or
 *     files/voice/location (`POST /:friendId/attachments`) enforces the "1 intro message until
 *     friendship is accepted" anti-spam rule and broadcasts via Socket.IO.
 *  4. Participants with conversation access can customize or clear the shared wallpaper
 *     (`POST` / `DELETE /:friendId/chat-bg`) keyed by sorted `(user_low_id, user_high_id)`.
 */

import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';

// ============================================================================
// Upload Storage & Multer Configuration
// ============================================================================

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dmUploadDir = path.join(__dirname, '..', '..', 'uploads', 'dm');
// Ensure the DM upload folder exists at startup before Multer receives files
fs.mkdirSync(dmUploadDir, { recursive: true });

/**
 * Creates a Multer disk-storage middleware instance for DM uploads.
 * Sanitizes the original file extension and enforces the provided byte limit.
 *
 * @param {number} fileSizeLimit - Maximum allowed upload size in bytes.
 * @returns {import('multer').Multer} Configured Multer middleware.
 */
function createDmUploader(fileSizeLimit) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, dmUploadDir),
      filename: (_req, file, cb) => {
        // Strip unsafe characters from extension to prevent path-traversal or weird filenames
        const ext = path.extname(file.originalname || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
        cb(null, `dm_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
      },
    }),
    limits: { fileSize: fileSizeLimit },
  });
}

// 50 MB cap for general DM attachments (photos, videos, docs); 10 MB cap for chat wallpapers
const uploadDmAttachment = createDmUploader(50 * 1024 * 1024);
const uploadDmWallpaper = createDmUploader(10 * 1024 * 1024);

const router = express.Router();

// ============================================================================
// Conversation, Friendship & Socket.IO Helpers
// ============================================================================

/**
 * Computes the canonical Socket.IO room name for any pair of users.
 * Sorting the numeric IDs guarantees both participants join the identical room (`dm_low_high`).
 *
 * @param {number|string} userA - First user ID.
 * @param {number|string} userB - Second user ID.
 * @returns {string} Deterministic room identifier.
 */
export function getDmRoomId(userA, userB) {
  const a = Number(userA);
  const b = Number(userB);
  return a < b ? `dm_${a}_${b}` : `dm_${b}_${a}`;
}

/**
 * Checks whether two users share an `'accepted'` friendship row in either direction.
 *
 * @param {number} userA - First user ID.
 * @param {number} userB - Second user ID.
 * @returns {boolean} True if users are accepted friends.
 */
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

/**
 * Evaluates whether `userId` may send another DM to `targetId`.
 * Non-friends are allowed exactly 1 intro message (`sentCount < 1`); accepted friends are unlimited.
 *
 * @param {number} userId - Sender user ID.
 * @param {number} targetId - Recipient user ID.
 * @returns {{ isFriend: boolean, sentCount: number, canSend: boolean }} Send eligibility state.
 */
function getDmSendState(userId, targetId) {
  const isFriend = areAcceptedFriends(userId, targetId);
  const sentCount = db
    .prepare('SELECT COUNT(*) AS c FROM direct_messages WHERE sender_id = ? AND receiver_id = ?')
    .get(userId, targetId).c;
  return { isFriend, sentCount, canSend: isFriend || sentCount < 1 };
}

/**
 * Verifies whether `userId` is permitted to view/customize settings for a DM with `targetId`.
 * Access is granted if they are accepted friends OR have at least one existing DM message between them.
 *
 * @param {number} userId - Current authenticated user ID.
 * @param {number} targetId - Conversation partner ID.
 * @returns {boolean} True if conversation access is allowed.
 */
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

/**
 * Retrieves shared DM conversation settings (currently `chat_bg_url`) using sorted user IDs.
 *
 * @param {number} userId - First participant ID.
 * @param {number} targetId - Second participant ID.
 * @returns {{ chat_bg_url: string } | undefined} Settings row if configured.
 */
function getConversationSettings(userId, targetId) {
  return db
    .prepare(
      'SELECT chat_bg_url FROM dm_conversation_settings WHERE user_low_id = ? AND user_high_id = ?'
    )
    .get(Math.min(userId, targetId), Math.max(userId, targetId));
}

/**
 * Hydrates a saved `direct_messages` row with sender profile fields for API and Socket.IO payloads.
 *
 * @param {number|bigint} messageId - Newly inserted DM row ID.
 * @returns {object|undefined} Enriched direct message object.
 */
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

/**
 * Emits a newly persisted DM to the shared conversation room (`receive_dm`) and sends an
 * in-app notification banner payload (`notify_chat`) to the recipient's personal user room.
 *
 * @param {import('express').Request} req - Express request carrying `app.get('io')`.
 * @param {number} userId - Sender user ID.
 * @param {number} targetId - Recipient user ID.
 * @param {object} message - Hydrated DM record from `getSavedDmMessage`.
 */
function emitDmMessage(req, userId, targetId, message) {
  const io = req.app.get('io');
  if (io) {
    io.to(getDmRoomId(userId, targetId)).emit('receive_dm', message);
    // Notify the recipient even if they are not currently viewing this DM room
    io.to(`user_${targetId}`).emit('notify_chat', {
      kind: 'dm',
      chatId: userId,
      chatName: message?.sender_name || 'Friend',
      senderId: userId,
      senderName: message?.sender_name || 'Friend',
      body:
        message?.media_kind === 'gif' || message?.type === 'gif'
          ? 'Sent a GIF'
          : message?.media_kind === 'sticker' || message?.type === 'sticker'
          ? 'Sent a sticker'
          : message?.media_kind === 'post_share' || message?.type === 'post_share'
          ? 'Shared a post'
          : message?.media_kind === 'profile_share' || message?.type === 'profile_share'
          ? 'Shared a profile'
          : message?.type === 'photo'
          ? 'Sent a photo'
          : message?.type === 'video'
          ? 'Sent a video'
          : message?.type === 'voice'
          ? 'Sent a voice message'
          : message?.content || 'New message',
      messageId: message?.id,
    });
  }
}

// ============================================================================
// Unread Summary & Read-Cursor Routes
// ============================================================================

/**
 * GET /api/dm/unread-summary
 * Returns distinct unread DM peer count + distinct unread group chat count, along with
 * unread peer/group IDs and the latest incoming DM and group message previews.
 */
// Summary of DISTINCT unread DM peers + DISTINCT unread Group chats (1 unread friend + 1 unread group = 2!)
router.get('/unread-summary', authenticateToken, (req, res) => {
  const userId = req.user.id;

  // Unread cursor math: messages received by user whose ID exceeds the stored `last_read_msg_id` (0 if never opened)
  const unreadDmRows = db
    .prepare(
      `SELECT dm.sender_id AS peer_id, COUNT(*) AS cnt, MAX(dm.id) AS max_id
       FROM direct_messages dm
       LEFT JOIN dm_read_state drs ON drs.user_id = ? AND drs.peer_id = dm.sender_id
       WHERE dm.receiver_id = ? AND dm.id > COALESCE(drs.last_read_msg_id, 0)
       GROUP BY dm.sender_id`
    )
    .all(userId, userId);

  // Exclude the user's own sent messages (`m.sender_id != ?`) so self-sent texts never trigger unread badges
  const unreadGroupRows = db
    .prepare(
      `SELECT m.group_id, COUNT(*) AS cnt, MAX(m.id) AS max_id
       FROM messages m
       JOIN group_members gm ON gm.group_id = m.group_id AND gm.user_id = ?
       LEFT JOIN group_read_state grs ON grs.user_id = ? AND grs.group_id = m.group_id
       WHERE m.sender_id != ? AND m.id > COALESCE(grs.last_read_msg_id, 0)
       GROUP BY m.group_id`
    )
    .all(userId, userId, userId);

  const latestDm = db
    .prepare(
      `SELECT dm.id, dm.sender_id, dm.content, dm.type, u.name AS sender_name
       FROM direct_messages dm
       JOIN users u ON u.id = dm.sender_id
       WHERE dm.receiver_id = ?
       ORDER BY dm.id DESC LIMIT 1`
    )
    .get(userId);

  const latestGroup = db
    .prepare(
      `SELECT m.id, m.group_id, m.sender_id, m.content, m.type, u.name AS sender_name, g.name AS group_name
       FROM messages m
       JOIN group_members gm ON gm.group_id = m.group_id AND gm.user_id = ?
       JOIN users u ON u.id = m.sender_id
       JOIN groups g ON g.id = m.group_id
       WHERE m.sender_id != ?
       ORDER BY m.id DESC LIMIT 1`
    )
    .get(userId, userId);

  res.json({
    unreadConversationsCount: unreadDmRows.length + unreadGroupRows.length,
    unreadDmCount: unreadDmRows.length,
    unreadGroupCount: unreadGroupRows.length,
    unreadDmPeerIds: unreadDmRows.map((r) => r.peer_id),
    unreadGroupIds: unreadGroupRows.map((r) => r.group_id),
    latestDm: latestDm || null,
    latestGroup: latestGroup || null,
  });
});

/**
 * POST /api/dm/:friendId/read
 * Marks all incoming direct messages from `:friendId` as read by advancing the
 * monotonic `dm_read_state.last_read_msg_id` cursor up to the peer's latest message ID.
 */
// Mark all incoming DMs from a friend as read
router.post('/:friendId/read', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const peerId = Number(req.params.friendId);
  if (!Number.isSafeInteger(peerId) || peerId <= 0) {
    return res.status(400).json({ error: 'Valid friendId required' });
  }
  const maxRow = db
    .prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM direct_messages WHERE sender_id = ? AND receiver_id = ?')
    .get(peerId, userId);
  const maxId = Number(maxRow?.max_id || 0);
  // Use MAX(...) on conflict so out-of-order requests can never move the read cursor backward
  db.prepare(
    `INSERT INTO dm_read_state (user_id, peer_id, last_read_msg_id)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id, peer_id) DO UPDATE SET last_read_msg_id = MAX(last_read_msg_id, excluded.last_read_msg_id)`
  ).run(userId, peerId, maxId);
  res.json({ last_read_msg_id: maxId });
});

// ============================================================================
// Conversation List & Thread History Routes
// ============================================================================

/**
 * GET /api/dm/conversations
 * Lists all accepted friends plus any non-friend users with existing intro-DM history.
 * Uses batched queries for latest message previews and unread counts, sorted newest-first.
 */
// List all friends + any pending 1-time intro DM conversations (batched queries)
router.get('/conversations', authenticateToken, (req, res) => {
  const userId = req.user.id;

  const friendRows = db
    .prepare(
      `SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS fid
       FROM friendships
       WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'`
    )
    .all(userId, userId, userId);
  const friendSet = new Set(friendRows.map((r) => Number(r.fid)));

  // Union of accepted friends and anyone who has sent/received a DM with the current user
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

  // Batch fetch latest message per peer (avoids N+1 per-friend queries)
  const lastMsgs = db
    .prepare(
      `SELECT dm.content, dm.created_at, dm.sender_id, dm.receiver_id, dm.type, dm.file_name, dm.location_label,
              CASE WHEN dm.sender_id = ? THEN dm.receiver_id ELSE dm.sender_id END AS peer_id
       FROM direct_messages dm
       INNER JOIN (
         SELECT CASE WHEN sender_id = ? THEN receiver_id ELSE sender_id END AS peer_id,
                MAX(id) AS max_id
         FROM direct_messages
         WHERE sender_id = ? OR receiver_id = ?
         GROUP BY peer_id
       ) latest ON latest.max_id = dm.id`
    )
    .all(userId, userId, userId, userId);
  const lastMsgByPeer = new Map(lastMsgs.map((m) => [Number(m.peer_id), m]));

  // Batch fetch unread counts per peer using each conversation's `last_read_msg_id` cursor
  const unreadRows = db
    .prepare(
      `SELECT dm.sender_id AS peer_id, COUNT(*) AS cnt
       FROM direct_messages dm
       LEFT JOIN dm_read_state drs ON drs.user_id = ? AND drs.peer_id = dm.sender_id
       WHERE dm.receiver_id = ? AND dm.id > COALESCE(drs.last_read_msg_id, 0)
       GROUP BY dm.sender_id`
    )
    .all(userId, userId);
  const unreadByPeer = new Map(unreadRows.map((r) => [Number(r.peer_id), Number(r.cnt)]));

  const conversations = users.map((peer) => {
    const lastMsg = lastMsgByPeer.get(Number(peer.id));
    let lastMessage = lastMsg?.content || null;
    // Normalize non-text message types into human-readable conversation list snippets
    if (lastMsg?.type === 'gif') lastMessage = 'GIF';
    else if (lastMsg?.type === 'sticker') lastMessage = 'Sticker';
    else if (lastMsg?.type === 'post_share') lastMessage = 'Shared a post';
    else if (lastMsg?.type === 'profile_share') lastMessage = 'Shared a profile';
    else if (lastMsg?.type === 'voice') lastMessage = 'Voice message';
    else if (lastMsg?.type === 'photo') lastMessage = 'Photo';
    else if (lastMsg?.type === 'video') lastMessage = 'Video';
    else if (lastMsg?.type === 'story_share') lastMessage = 'Forwarded story';
    else if (lastMsg?.type === 'file') lastMessage = lastMsg.file_name || 'File';
    else if (lastMsg?.type === 'location') lastMessage = lastMsg.location_label || 'Location';

    return {
      ...peer,
      isFriend: friendSet.has(Number(peer.id)),
      last_message: lastMessage,
      last_message_at: lastMsg?.created_at || null,
      last_sender_id: lastMsg?.sender_id || null,
      unread_count: unreadByPeer.get(Number(peer.id)) || 0,
    };
  });

  // Sort active threads by most recent timestamp first, then alphabetically for friends without messages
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

/**
 * GET /api/dm/:friendId
 * Fetches up to 200 chronological messages between the caller and `:friendId`,
 * computes `isFriend`/`canSend`/`sentCount`, returns `chatBgUrl`, and marks peer messages read.
 */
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

  // Auto-mark peer's incoming messages as read when conversation is opened
  let maxPeerMsgId = 0;
  for (const m of messages) {
    if (m.sender_id === targetId && m.id > maxPeerMsgId) maxPeerMsgId = m.id;
  }
  if (maxPeerMsgId > 0) {
    db.prepare(
      `INSERT INTO dm_read_state (user_id, peer_id, last_read_msg_id)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id, peer_id) DO UPDATE SET last_read_msg_id = MAX(last_read_msg_id, excluded.last_read_msg_id)`
    ).run(userId, targetId, maxPeerMsgId);
  }

  res.json({
    messages,
    isFriend,
    canSend,
    sentCount,
    chatBgUrl: getConversationSettings(userId, targetId)?.chat_bg_url || '',
  });
});

// ============================================================================
// Rich Attachments, Wallpapers, GIFs/Stickers & Text Messaging Routes
// ============================================================================

/**
 * POST /api/dm/:friendId/attachments
 * Sends a voice note (Pro-only, <=15 MB, 1..3600s), photo, video, file, or live location pin.
 * Cleans up any uploaded temp file on validation/permission rejection and emits Socket.IO events.
 */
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
  // Voice notes in DMs are gated behind the Pro subscription tier
  if (type === 'voice' && req.user.subscription_tier !== 'pro') {
    if (req.file) fs.unlinkSync(req.file.path);
    return res.status(403).json({
      error: 'Voice messages are a FriendSpace Pro feature. Upgrade to unlock!',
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
    // Location pins carry coordinates in JSON/form fields and must not keep an uploaded binary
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
    // Enforce tighter 15 MB ceiling for voice notes even though Multer permits 50 MB for videos/files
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

/**
 * POST /api/dm/:friendId/chat-bg
 * Uploads and sets a shared chat wallpaper for both participants, stored under `(minId, maxId)`.
 * Broadcasts `dm_background_updated` so both clients refresh immediately.
 */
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
  // Key settings symmetrically by (low_id, high_id) so either user updates the same row
  db.prepare(
    `INSERT INTO dm_conversation_settings (user_low_id, user_high_id, chat_bg_url)
     VALUES (?, ?, ?)
     ON CONFLICT(user_low_id, user_high_id) DO UPDATE SET chat_bg_url = excluded.chat_bg_url`
  ).run(Math.min(userId, targetId), Math.max(userId, targetId), chatBgUrl);

  const io = req.app.get('io');
  if (io) io.to(getDmRoomId(userId, targetId)).emit('dm_background_updated', { chatBgUrl });
  res.json({ chatBgUrl });
});

/**
 * DELETE /api/dm/:friendId/chat-bg
 * Resets the shared DM chat wallpaper back to empty string and notifies the room.
 */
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

/**
 * POST /api/dm/:friendId/media-item
 * Sends an animated GIF (by URL) or Sticker (by URL and/or serialized preset `sticker_json`).
 * Respects the 1-intro-message gate for non-friends.
 */
// Send a GIF or Sticker in direct chat
router.post('/:friendId/media-item', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const targetId = Number(req.params.friendId);
  if (!Number.isSafeInteger(targetId) || targetId <= 0 || targetId === userId) {
    return res.status(400).json({ error: 'A valid conversation partner is required' });
  }
  if (!db.prepare('SELECT id FROM users WHERE id = ?').get(targetId)) {
    return res.status(404).json({ error: 'User not found' });
  }

  const { isFriend, sentCount, canSend } = getDmSendState(userId, targetId);
  if (!canSend) {
    return res.status(403).json({
      error: 'You can only send 1 intro message until they accept your friend request.',
    });
  }

  const kind = req.body?.kind === 'gif' ? 'gif' : req.body?.kind === 'sticker' ? 'sticker' : '';
  if (!kind) {
    return res.status(400).json({ error: 'Valid kind (gif or sticker) is required' });
  }

  // Bound field lengths to keep payloads safe for SQLite and Socket.IO broadcasts
  const url = String(req.body?.url || '').trim().slice(0, 500);
  const title = String(req.body?.title || (kind === 'gif' ? 'GIF' : 'Sticker')).trim().slice(0, 80);
  const stickerJson = req.body?.sticker ? JSON.stringify(req.body.sticker).slice(0, 2000) : '';

  if (kind === 'gif' && !url) {
    return res.status(400).json({ error: 'GIF url is required' });
  }
  // Preset text/emoji stickers may have `stickerJson` without a raster `url`
  if (kind === 'sticker' && !url && !stickerJson) {
    return res.status(400).json({ error: 'Sticker payload is required' });
  }

  const result = db
    .prepare(
      `INSERT INTO direct_messages
       (sender_id, receiver_id, content, type, file_url, file_name, media_kind, sticker_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(userId, targetId, title, kind, url, title, kind, stickerJson);

  const message = getSavedDmMessage(result.lastInsertRowid);
  emitDmMessage(req, userId, targetId, message);
  res.status(201).json({ message, isFriend, canSend: isFriend, sentCount: sentCount + 1 });
});

/**
 * POST /api/dm/:friendId
 * Sends a plain-text direct message. Allows 1 intro message before friendship is accepted,
 * then unlimited messaging once `friendships.status = 'accepted'`.
 */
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
