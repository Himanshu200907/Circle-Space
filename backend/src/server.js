// HINGLISH SUMMARY (BE-A + BE-B): Ye poore backend server ka main gate hai — Express APIs, /uploads photos/videos, /downloads APK aur UptimeRobot /api/health yahin se start hote hain.
// Iske neeche wale part me Socket.IO real-time server chalta hai jo live 1-on-1 DMs, Group Chats aur "Dive Into Old Memories" multiplayer game ko sabke phone par ek saath sync rakhta hai.

/**
 * @fileoverview FriendSpace Backend Entry Point — Express REST Server, Static Assets,
 *               Socket.IO Real-Time Messaging & "Dive into Old Memories" Live Game Engine
 *
 * Purpose:
 *   Bootstraps environment configuration (`.env`), mounts all Express API routers and static
 *   media/APK/web-dist directories, attaches Socket.IO onto the shared HTTP server,
 *   authenticates WebSocket connections via JWT, and orchestrates real-time rooms for
 *   Group Chats, 1-on-1 Direct Messages, and the host-controlled "Dive into Old Memories" game.
 *
 * Layer / Owner:
 *   Application Entry & Transport Layer (`backend/src/server.js`).
 *
 * Key Symbols, Routes & Socket Events:
 *   - HTTP Utility Routes: `GET /api/health`, `GET /api/app-download/info`,
 *     `GET /api/groups/:groupId/memory-game`.
 *   - Mounted Routers: `/api/auth`, `/api/friends`, `/api/groups` (groups, chat, photos,
 *     plans, polls), `/api/posts`, `/api/dm`, `/api` (stickers).
 *   - Socket.IO Rooms: `user_<userId>` (push notifications), `group_<groupId>` (group chat),
 *     `dm_<low>_<high>` (1-on-1 DMs), `memory_game_<groupId>` (synchronized memory game).
 *   - Memory Game Socket Handlers: `memory_game_start`, `memory_game_join`,
 *     `memory_game_set_range`, `memory_game_roll`, `memory_game_chat`, `memory_game_voice`,
 *     `memory_game_react`, `memory_game_transfer_host`, `memory_game_leave`, `memory_game_end`.
 *
 * Step-by-Step Startup & Real-Time Flow:
 *   1. Parse `../.env` without overriding existing process env vars (zero external dotenv dependency).
 *   2. Configure Express middleware (`trust proxy`, CORS, 25 MB JSON/urlencoded, `/uploads`, `/downloads`).
 *   3. Register REST routers and optional production `../web/dist` SPA fallback.
 *   4. Authenticate every Socket.IO handshake using `socket.handshake.auth.token` + `JWT_SECRET`.
 *   5. Join each connected socket to `user_<id>` and handle group/DM/memory-game room events.
 *   6. Listen on `0.0.0.0:${PORT}` so LAN mobile devices and Expo Go can reach the backend.
 */

import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';

// =========================================================================
// ENVIRONMENT BOOTSTRAP (ZERO-DEPENDENCY .env LOADER)
// =========================================================================
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(__dirname, '..', '.env');
if (fs.existsSync(envPath)) {
  for (const rawLine of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx > 0) {
      const key = line.slice(0, eqIdx).trim();
      const val = line.slice(eqIdx + 1).trim();
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

// Import DB & route modules after .env is loaded so JWT_SECRET and OAuth env vars are populated
import db from './db.js';
import { JWT_SECRET } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import friendRoutes from './routes/friends.js';
import groupRoutes, { ensureGroupMember, recordGroupDailyActivity } from './routes/groups.js';
import chatRoutes from './routes/chat.js';
import photoRoutes, { getAllGroupMemories } from './routes/photos.js';
import planRoutes from './routes/plans.js';
import pollRoutes from './routes/polls.js';
import postRoutes from './routes/posts.js';
import dmRoutes, { areAcceptedFriends, getDmRoomId } from './routes/dm.js';
import stickerRoutes from './routes/stickers.js';

const PORT = process.env.PORT || 4000;

// =========================================================================
// EXPRESS + HTTP + SOCKET.IO SERVER SETUP & STATIC ASSETS
// =========================================================================
const app = express();
// Trust reverse proxy headers (Render/Nginx) so req.protocol & OAuth callbacks resolve HTTPS properly
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'DELETE'],
  },
});

// Expose Socket.IO instance to REST route handlers via `req.app.get('io')`
app.set('io', io);

app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));
// Serve uploaded media (avatars, personal posts, group photos, voice/audio) with 7-day cache
app.use(
  '/uploads',
  express.static(path.join(__dirname, '..', 'uploads'), {
    maxAge: '7d',
    etag: true,
  })
);

// Serve built Android APK installer downloads with Android package MIME headers
const downloadsDir = path.join(__dirname, '..', 'downloads');
fs.mkdirSync(downloadsDir, { recursive: true });
app.use(
  '/downloads',
  express.static(downloadsDir, {
    setHeaders: (res, filePath) => {
      if (filePath.toLowerCase().endsWith('.apk')) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath)}"`);
      }
    },
  })
);

/**
 * Discovers the first non-internal IPv4 LAN address for Expo Go / local device discovery.
 *
 * @returns {string} LAN IPv4 address or `'localhost'` fallback.
 */
function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

// =========================================================================
// HEALTH CHECK, APK DOWNLOAD INFO & REST ROUTER MOUNTING
// =========================================================================

/**
 * GET /api/health
 * Lightweight readiness probe used by mobile cold-start checks and deployment monitors.
 */
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'FriendSpace API', time: new Date().toISOString() });
});

/**
 * GET /api/app-download/info
 * Reports Android APK availability/size in `downloads/` alongside dynamic LAN Expo URL.
 */
app.get('/api/app-download/info', (req, res) => {
  const files = fs.existsSync(downloadsDir) ? fs.readdirSync(downloadsDir) : [];
  const apkFile = files.find((f) => f.toLowerCase().endsWith('.apk')) || null;
  let apkSizeMb = null;
  if (apkFile) {
    try {
      const stat = fs.statSync(path.join(downloadsDir, apkFile));
      apkSizeMb = Number((stat.size / (1024 * 1024)).toFixed(1));
    } catch {}
  }
  const lanIp = getLanIp();
  const hostHeader = req.get('host') || `${lanIp}:${PORT}`;
  const cleanHost = hostHeader.split(':')[0] || lanIp;
  res.json({
    appName: 'FriendSpace',
    version: '1.0.0',
    apkAvailable: Boolean(apkFile),
    apkFilename: apkFile,
    apkUrl: apkFile ? `/downloads/${encodeURIComponent(apkFile)}` : null,
    apkSizeMb,
    expoUrl: `exp://${cleanHost === 'localhost' || cleanHost === '127.0.0.1' ? lanIp : cleanHost}:8081`,
    lanIp,
  });
});

// Mount domain REST routers
app.use('/api/auth', authRoutes);
app.use('/api/friends', friendRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/groups', chatRoutes);
app.use('/api/groups', photoRoutes);
app.use('/api/groups', planRoutes);
app.use('/api/groups', pollRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/dm', dmRoutes);
app.use('/api', stickerRoutes);

// =========================================================================
// DIVE INTO OLD MEMORIES — LIVE SYNCHRONIZED GROUP GAME STATE & HELPERS
// =========================================================================
/** In-memory store mapping `groupId` -> active synchronized memory game room state. */
const activeMemoryGames = new Map(); // groupId -> game state
app.set('activeMemoryGames', activeMemoryGames);

/**
 * Parses SQLite UTC timestamp (`YYYY-MM-DD HH:MM:SS`) or ISO string into epoch milliseconds.
 *
 * @param {string} str
 * @returns {number|null}
 */
function parseSqliteDate(str) {
  if (!str) return null;
  const iso = str.includes('T') ? str : str.replace(' ', 'T') + (str.includes('Z') ? '' : 'Z');
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
}

/**
 * Filters a group's photo/memory pool by a date preset (`all`, `this_month`,
 * `last_3_months`, `this_year`, or `custom` `YYYY-MM[-DD]` bounds).
 *
 * @param {Array<object>} memories
 * @param {string} [datePreset='all']
 * @param {string} [dateFrom='']
 * @param {string} [dateTo='']
 * @returns {Array<object>}
 */
function filterMemoriesByRange(memories, datePreset = 'all', dateFrom = '', dateTo = '') {
  if (!memories.length) return [];
  const now = new Date();
  let startMs = null;
  let endMs = null;

  if (datePreset === 'this_month') {
    startMs = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0).getTime();
  } else if (datePreset === 'last_3_months') {
    startMs = new Date(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0).getTime();
  } else if (datePreset === 'this_year') {
    startMs = new Date(now.getFullYear(), 0, 1, 0, 0, 0).getTime();
  } else if (datePreset === 'custom') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateFrom || '').trim())) {
      startMs = new Date(`${dateFrom.trim()}T00:00:00`).getTime();
    } else if (/^\d{4}-\d{2}$/.test(String(dateFrom || '').trim())) {
      startMs = new Date(`${dateFrom.trim()}-01T00:00:00`).getTime();
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(dateTo || '').trim())) {
      endMs = new Date(`${dateTo.trim()}T23:59:59.999`).getTime();
    } else if (/^\d{4}-\d{2}$/.test(String(dateTo || '').trim())) {
      const [y, m] = dateTo.trim().split('-').map(Number);
      endMs = new Date(y, m, 0, 23, 59, 59, 999).getTime();
    }
  }

  return memories.filter((m) => {
    const t = parseSqliteDate(m.created_at);
    if (t === null) return startMs === null && endMs === null;
    if (startMs !== null && t < startMs) return false;
    if (endMs !== null && t > endMs) return false;
    return true;
  });
}

/**
 * Converts internal `activeMemoryGames` state (converting `Map` participants to an array
 * and capping chat history to the last 60 messages) into a JSON-safe broadcast payload.
 *
 * @param {object|undefined} game
 * @returns {object|null}
 */
function serializeMemoryGame(game) {
  if (!game) return null;
  const memKey = game.currentMemory ? String(game.currentMemory.id) : '';
  return {
    groupId: game.groupId,
    groupName: game.groupName,
    hostId: game.hostId,
    hostName: game.hostName,
    hostUsername: game.hostUsername,
    datePreset: game.datePreset,
    dateFrom: game.dateFrom,
    dateTo: game.dateTo,
    matchingCount: game.matchingCount,
    currentMemory: game.currentMemory,
    currentReactions: memKey ? game.reactionsByMemory?.[memKey] || [] : [],
    rollNonce: game.rollNonce || 0,
    participants: Array.from(game.participants.values()),
    chatMessages: game.chatMessages.slice(-60),
  };
}

/**
 * GET /api/groups/:groupId/memory-game
 * Returns the active synchronized Memory Game state for a group (members only), used
 * when opening a group screen to show a live "Join Memory Game" banner.
 */
app.get('/api/groups/:groupId/memory-game', (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const gid = Number(req.params.groupId);
    if (!ensureGroupMember(gid, payload.userId)) {
      return res.status(403).json({ error: 'Not a member of this group' });
    }
    const game = activeMemoryGames.get(gid);
    return res.json({ game: serializeMemoryGame(game) });
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
});

// Optionally serve built web app from ../web/dist so a single backend URL can host both API & Web App
const webDistDir = path.join(__dirname, '..', '..', 'web', 'dist');
if (fs.existsSync(webDistDir)) {
  app.use(express.static(webDistDir));
  app.get(/^\/(?!api|uploads|downloads|socket\.io).*/, (_req, res) => {
    res.sendFile(path.join(webDistDir, 'index.html'));
  });
}

// Global JSON error handler (catches Multer and unexpected errors cleanly)
app.use((err, _req, res, _next) => {
  res.status(err.status || 400).json({ error: err.message || 'Server error' });
});

// =========================================================================
// SOCKET.IO AUTHENTICATION & REAL-TIME ROOMS
// =========================================================================

/**
 * Socket.IO handshake middleware: verifies the client's JWT token (`auth.token`) and
 * attaches `socket.user` before allowing any room joins or real-time events.
 */
// Socket.io real-time chat authentication & room handling
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) {
    return next(new Error('Authentication required'));
  }
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db
      .prepare('SELECT id, name, username, avatar_color, subscription_tier FROM users WHERE id = ?')
      .get(payload.userId);
    if (!user) return next(new Error('User not found'));
    socket.user = user;
    next();
  } catch {
    next(new Error('Invalid token'));
  }
});

io.on('connection', (socket) => {
  // Join personal notification room for incoming chat alerts and live game invites
  socket.join(`user_${socket.user.id}`);

  // -----------------------------------------------------------------------
  // GROUP CHAT ROOMS & MESSAGING
  // -----------------------------------------------------------------------

  /** Join a `group_<groupId>` room only after verifying group membership. */
  socket.on('join_group', (groupId) => {
    const membership = ensureGroupMember(Number(groupId), socket.user.id);
    if (membership) {
      socket.join(`group_${groupId}`);
    }
  });

  /** Leave a `group_<groupId>` Socket.IO room. */
  socket.on('leave_group', (groupId) => {
    socket.leave(`group_${groupId}`);
  });

  /**
   * Persist a text message in `messages`, broadcast `receive_message` to the group room,
   * update daily group streak activity, and send `notify_chat` alerts to other members.
   */
  socket.on('send_message', ({ groupId, content }) => {
    const gid = Number(groupId);
    if (!content || !content.trim()) return;
    if (!ensureGroupMember(gid, socket.user.id)) return;

    const result = db
      .prepare('INSERT INTO messages (group_id, sender_id, type, content) VALUES (?, ?, ?, ?)')
      .run(gid, socket.user.id, 'text', content.trim());

    const savedMsg = db
      .prepare(
        `SELECT m.*, u.name AS sender_name, u.username AS sender_username,
                u.avatar_color AS sender_color, u.subscription_tier AS sender_tier
         FROM messages m
         JOIN users u ON u.id = m.sender_id
         WHERE m.id = ?`
      )
      .get(result.lastInsertRowid);

    io.to(`group_${gid}`).emit('receive_message', savedMsg);
    recordGroupDailyActivity(gid, io);
    const members = db
      .prepare('SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?')
      .all(gid, socket.user.id);
    const grp = db.prepare('SELECT name FROM groups WHERE id = ?').get(gid);
    for (const m of members) {
      io.to(`user_${m.user_id}`).emit('notify_chat', {
        kind: 'group',
        chatId: gid,
        chatName: grp?.name || 'Group Chat',
        senderId: socket.user.id,
        senderName: socket.user.name,
        body: savedMsg.content,
        messageId: savedMsg.id,
      });
    }
  });

  // -----------------------------------------------------------------------
  // 1-ON-1 DIRECT MESSAGE ROOMS & ICEBREAKER ENFORCEMENT
  // -----------------------------------------------------------------------

  // 1-on-1 Direct Message rooms
  /** Join deterministic 1-on-1 DM room (`dm_<lowId>_<highId>`). */
  socket.on('join_dm', (friendId) => {
    socket.join(getDmRoomId(socket.user.id, friendId));
  });

  /** Leave 1-on-1 DM room. */
  socket.on('leave_dm', (friendId) => {
    socket.leave(getDmRoomId(socket.user.id, friendId));
  });

  /**
   * Persist and broadcast a 1-on-1 direct message.
   * Security guard: non-friends are limited to 1 unanswered icebreaker message until accepted.
   */
  socket.on('send_dm', ({ friendId, content }) => {
    const targetId = Number(friendId);
    if (!content || !content.trim() || !targetId) return;

    const isFriend = areAcceptedFriends(socket.user.id, targetId);
    if (!isFriend) {
      const sentCount = db
        .prepare('SELECT COUNT(*) AS c FROM direct_messages WHERE sender_id = ? AND receiver_id = ?')
        .get(socket.user.id, targetId).c;
      if (sentCount >= 1) return;
    }

    const result = db
      .prepare('INSERT INTO direct_messages (sender_id, receiver_id, content) VALUES (?, ?, ?)')
      .run(socket.user.id, targetId, content.trim());

    const savedMsg = db
      .prepare(
        `SELECT dm.*, u.name AS sender_name, u.avatar_color AS sender_color, u.avatar_url AS sender_avatar
         FROM direct_messages dm
         JOIN users u ON u.id = dm.sender_id
         WHERE dm.id = ?`
      )
      .get(result.lastInsertRowid);

    io.to(getDmRoomId(socket.user.id, targetId)).emit('receive_dm', savedMsg);
    io.to(`user_${targetId}`).emit('notify_chat', {
      kind: 'dm',
      chatId: socket.user.id,
      chatName: socket.user.name,
      senderId: socket.user.id,
      senderName: socket.user.name,
      body: savedMsg.content,
      messageId: savedMsg.id,
    });
  });

  // =========================================================================
  // DIVE INTO OLD MEMORIES LIVE GAME SOCKETS
  // =========================================================================

  /**
   * Starts a new synchronized "Dive into Old Memories" session for `groupId`, picks an
   * initial random photo from the requested date range, joins `memory_game_<gid>`, and
   * dispatches `memory_game_invite` to every other member's personal `user_<id>` room.
   */
  socket.on('memory_game_start', ({ groupId, datePreset = 'all', dateFrom = '', dateTo = '' }) => {
    const gid = Number(groupId);
    if (!ensureGroupMember(gid, socket.user.id)) return;
    const grp = db.prepare('SELECT id, name FROM groups WHERE id = ?').get(gid);
    if (!grp) return;

    const allMemories = getAllGroupMemories(gid, socket.user.id);
    const pool = filterMemoriesByRange(allMemories, datePreset, dateFrom, dateTo);
    const participants = new Map();
    participants.set(socket.user.id, {
      id: socket.user.id,
      name: socket.user.name,
      username: socket.user.username,
      avatar_color: socket.user.avatar_color,
    });

    const game = {
      groupId: gid,
      groupName: grp.name,
      hostId: socket.user.id,
      hostName: socket.user.name,
      hostUsername: socket.user.username,
      datePreset,
      dateFrom,
      dateTo,
      matchingCount: pool.length,
      currentMemory: pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null,
      reactionsByMemory: {},
      rollNonce: Date.now(),
      participants,
      chatMessages: [
        {
          id: `sys_${Date.now()}`,
          system: true,
          text: `${socket.user.name} started Dive into Old Memories! 🎲`,
          createdAt: new Date().toISOString(),
        },
      ],
    };
    activeMemoryGames.set(gid, game);
    socket.join(`memory_game_${gid}`);

    const serialized = serializeMemoryGame(game);
    io.to(`memory_game_${gid}`).emit('memory_game_state', serialized);
    io.to(`group_${gid}`).emit('memory_game_state', serialized);

    // Notify EVERY other group member so they get a live popup + phone notification to join!
    const members = db
      .prepare('SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ?')
      .all(gid, socket.user.id);
    for (const m of members) {
      io.to(`user_${m.user_id}`).emit('memory_game_invite', {
        gameName: 'Dive into Old Memories',
        groupId: gid,
        groupName: grp.name,
        hostId: socket.user.id,
        hostName: socket.user.name,
        hostUsername: socket.user.username,
        inviteId: `${gid}_${Date.now()}`,
      });
    }
  });

  /** Joins an active `memory_game_<gid>` room after verifying group membership. */
  socket.on('memory_game_join', ({ groupId }) => {
    const gid = Number(groupId);
    if (!ensureGroupMember(gid, socket.user.id)) return;
    const game = activeMemoryGames.get(gid);
    if (!game) return;

    socket.join(`memory_game_${gid}`);
    if (!game.participants.has(socket.user.id)) {
      game.participants.set(socket.user.id, {
        id: socket.user.id,
        name: socket.user.name,
        username: socket.user.username,
        avatar_color: socket.user.avatar_color,
      });
      game.chatMessages.push({
        id: `sys_${Date.now()}_${socket.user.id}`,
        system: true,
        text: `${socket.user.name} joined the memory room!`,
        createdAt: new Date().toISOString(),
      });
    }
    io.to(`memory_game_${gid}`).emit('memory_game_state', serializeMemoryGame(game));
  });

  /** Host-only: updates the active date filter preset/range and recomputes `matchingCount`. */
  socket.on('memory_game_set_range', ({ groupId, datePreset = 'all', dateFrom = '', dateTo = '' }) => {
    const gid = Number(groupId);
    const game = activeMemoryGames.get(gid);
    if (!game || game.hostId !== socket.user.id) return; // Only Host sets range

    const allMemories = getAllGroupMemories(gid, socket.user.id);
    const pool = filterMemoriesByRange(allMemories, datePreset, dateFrom, dateTo);
    game.datePreset = datePreset;
    game.dateFrom = dateFrom;
    game.dateTo = dateTo;
    game.matchingCount = pool.length;
    if (pool.length === 0) {
      game.currentMemory = null;
    }
    io.to(`memory_game_${gid}`).emit('memory_game_state', serializeMemoryGame(game));
  });

  /**
   * Host-only: rolls the memory dice to pick a random memory from the filtered pool
   * (avoiding immediate repeat when >1 memory matches) and broadcasts `memory_game_rolled`.
   */
  socket.on('memory_game_roll', ({ groupId }) => {
    const gid = Number(groupId);
    const game = activeMemoryGames.get(gid);
    if (!game || game.hostId !== socket.user.id) return; // ONLY first inviter (Host) can roll dice!

    const allMemories = getAllGroupMemories(gid, socket.user.id);
    const pool = filterMemoriesByRange(allMemories, game.datePreset, game.dateFrom, game.dateTo);
    game.matchingCount = pool.length;

    if (pool.length > 0) {
      let candidates = pool;
      if (pool.length > 1 && game.currentMemory) {
        candidates = pool.filter((p) => String(p.id) !== String(game.currentMemory.id));
      }
      game.currentMemory = candidates[Math.floor(Math.random() * candidates.length)];
    } else {
      game.currentMemory = null;
    }
    game.rollNonce = Date.now();

    const serialized = serializeMemoryGame(game);
    io.to(`memory_game_${gid}`).emit('memory_game_rolled', serialized);
    io.to(`memory_game_${gid}`).emit('memory_game_state', serialized);
  });

  /** Sends an ephemeral live text chat message inside the memory game room (capped at 80). */
  socket.on('memory_game_chat', ({ groupId, text }) => {
    const gid = Number(groupId);
    const game = activeMemoryGames.get(gid);
    const clean = String(text || '').trim().slice(0, 280);
    if (!game || !clean || !ensureGroupMember(gid, socket.user.id)) return;

    const msg = {
      id: `chat_${Date.now()}_${Math.round(Math.random() * 1e5)}`,
      senderId: socket.user.id,
      senderName: socket.user.name,
      senderUsername: socket.user.username,
      senderColor: socket.user.avatar_color,
      text: clean,
      createdAt: new Date().toISOString(),
    };
    game.chatMessages.push(msg);
    if (game.chatMessages.length > 80) game.chatMessages.shift();
    io.to(`memory_game_${gid}`).emit('memory_game_chat_msg', msg);
  });

  /** Relays a live push-to-talk base64 voice reaction clip to all other room participants. */
  socket.on('memory_game_voice', ({ groupId, audioBase64, durationSec = 1 }) => {
    const gid = Number(groupId);
    const game = activeMemoryGames.get(gid);
    if (!game || !audioBase64 || !ensureGroupMember(gid, socket.user.id)) return;

    socket.to(`memory_game_${gid}`).emit('memory_game_voice_clip', {
      id: `v_${Date.now()}_${socket.user.id}`,
      senderId: socket.user.id,
      senderName: socket.user.name,
      audioBase64,
      durationSec,
    });
  });

  /** Toggles an emoji reaction on the active memory photo and syncs updated room state. */
  socket.on('memory_game_react', ({ groupId, memoryId, emoji }) => {
    const gid = Number(groupId);
    const game = activeMemoryGames.get(gid);
    if (!game || !ensureGroupMember(gid, socket.user.id)) return;
    const targetId = String(memoryId || game.currentMemory?.id || '');
    const cleanEmoji = String(emoji || '').trim().slice(0, 8);
    if (!targetId || !cleanEmoji) return;

    if (!game.reactionsByMemory) game.reactionsByMemory = {};
    const list = Array.isArray(game.reactionsByMemory[targetId])
      ? game.reactionsByMemory[targetId]
      : [];
    const existingIdx = list.findIndex(
      (r) => Number(r.userId) === Number(socket.user.id) && r.emoji === cleanEmoji
    );
    if (existingIdx >= 0) {
      list.splice(existingIdx, 1);
    } else {
      list.push({
        emoji: cleanEmoji,
        userId: socket.user.id,
        userName: socket.user.name,
      });
    }
    game.reactionsByMemory[targetId] = list;
    io.to(`memory_game_${gid}`).emit('memory_game_state', serializeMemoryGame(game));
  });

  /** Host-only: transfers Host privileges (dice roll & range filter) to another participant. */
  socket.on('memory_game_transfer_host', ({ groupId, targetUserId }) => {
    const gid = Number(groupId);
    const tid = Number(targetUserId);
    const game = activeMemoryGames.get(gid);
    if (!game || game.hostId !== socket.user.id) return;
    const nextHost = game.participants.get(tid);
    if (!nextHost || tid === game.hostId) return;

    game.hostId = nextHost.id;
    game.hostName = nextHost.name;
    game.hostUsername = nextHost.username;
    game.chatMessages.push({
      id: `sys_${Date.now()}_${tid}`,
      system: true,
      text: `${socket.user.name} passed Host adminship to ${nextHost.name} 👑`,
      createdAt: new Date().toISOString(),
    });
    const serialized = serializeMemoryGame(game);
    io.to(`memory_game_${gid}`).emit('memory_game_state', serialized);
    io.to(`group_${gid}`).emit('memory_game_state', serialized);
  });

  /**
   * Removes a leaving participant from the memory game; ends the session if empty, or
   * auto-promotes the next participant to Host if the Host departed.
   */
  socket.on('memory_game_leave', ({ groupId }) => {
    const gid = Number(groupId);
    const game = activeMemoryGames.get(gid);
    if (!game) return;
    socket.leave(`memory_game_${gid}`);
    game.participants.delete(socket.user.id);

    if (game.participants.size === 0) {
      activeMemoryGames.delete(gid);
      io.to(`memory_game_${gid}`).emit('memory_game_ended', { groupId: gid });
      io.to(`group_${gid}`).emit('memory_game_state', null);
      return;
    }

    if (socket.user.id === game.hostId) {
      const nextHost = game.participants.values().next().value;
      if (nextHost) {
        game.hostId = nextHost.id;
        game.hostName = nextHost.name;
        game.hostUsername = nextHost.username;
        game.chatMessages.push({
          id: `sys_${Date.now()}_host`,
          system: true,
          text: `${socket.user.name} left — ${nextHost.name} is now Host 👑`,
          createdAt: new Date().toISOString(),
        });
      }
    } else {
      game.chatMessages.push({
        id: `sys_${Date.now()}_${socket.user.id}`,
        system: true,
        text: `${socket.user.name} left the memory room.`,
        createdAt: new Date().toISOString(),
      });
    }

    const serialized = serializeMemoryGame(game);
    io.to(`memory_game_${gid}`).emit('memory_game_state', serialized);
    io.to(`group_${gid}`).emit('memory_game_state', serialized);
  });

  /** Host-only: terminates the live memory game session for all participants and clears group banner. */
  socket.on('memory_game_end', ({ groupId }) => {
    const gid = Number(groupId);
    const game = activeMemoryGames.get(gid);
    if (!game || game.hostId !== socket.user.id) return;
    activeMemoryGames.delete(gid);
    io.to(`memory_game_${gid}`).emit('memory_game_ended', {
      groupId: gid,
      endedBy: socket.user.name,
    });
    io.to(`group_${gid}`).emit('memory_game_state', null);
  });
});

// Bind to 0.0.0.0 so both localhost and LAN devices (phones/Expo Go) can connect
server.listen(PORT, '0.0.0.0', () => {
  console.log(`FriendSpace backend running on http://0.0.0.0:${PORT}`);
});
