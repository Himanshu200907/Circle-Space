import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';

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

import db from './db.js';
import { JWT_SECRET } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import friendRoutes from './routes/friends.js';
import groupRoutes, { ensureGroupMember } from './routes/groups.js';
import chatRoutes from './routes/chat.js';
import photoRoutes from './routes/photos.js';
import planRoutes from './routes/plans.js';
import pollRoutes from './routes/polls.js';
import postRoutes from './routes/posts.js';
import dmRoutes, { areAcceptedFriends, getDmRoomId } from './routes/dm.js';

const PORT = process.env.PORT || 4000;

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'DELETE'],
  },
});

app.set('io', io);

app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true, limit: '25mb' }));
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

const downloadsDir = path.join(__dirname, '..', 'downloads');
fs.mkdirSync(downloadsDir, { recursive: true });
app.use('/downloads', express.static(downloadsDir));

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'CircleSpace API', time: new Date().toISOString() });
});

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
    appName: 'CircleSpace',
    version: '1.0.0',
    apkAvailable: Boolean(apkFile),
    apkFilename: apkFile,
    apkUrl: apkFile ? `/downloads/${encodeURIComponent(apkFile)}` : null,
    apkSizeMb,
    expoUrl: `exp://${cleanHost === 'localhost' || cleanHost === '127.0.0.1' ? lanIp : cleanHost}:8081`,
    lanIp,
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/friends', friendRoutes);
app.use('/api/groups', groupRoutes);
app.use('/api/groups', chatRoutes);
app.use('/api/groups', photoRoutes);
app.use('/api/groups', planRoutes);
app.use('/api/groups', pollRoutes);
app.use('/api/posts', postRoutes);
app.use('/api/dm', dmRoutes);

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
  socket.join(`user_${socket.user.id}`);

  socket.on('join_group', (groupId) => {
    const membership = ensureGroupMember(Number(groupId), socket.user.id);
    if (membership) {
      socket.join(`group_${groupId}`);
    }
  });

  socket.on('leave_group', (groupId) => {
    socket.leave(`group_${groupId}`);
  });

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

  // 1-on-1 Direct Message rooms
  socket.on('join_dm', (friendId) => {
    socket.join(getDmRoomId(socket.user.id, friendId));
  });

  socket.on('leave_dm', (friendId) => {
    socket.leave(getDmRoomId(socket.user.id, friendId));
  });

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
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`CircleSpace backend running on http://0.0.0.0:${PORT}`);
});
