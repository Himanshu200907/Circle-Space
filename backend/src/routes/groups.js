import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const groupAvatarDir = path.join(__dirname, '..', '..', 'uploads', 'group_avatars');
fs.mkdirSync(groupAvatarDir, { recursive: true });

const uploadGroupAvatar = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, groupAvatarDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '.jpg';
      cb(null, `grp_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const router = express.Router();

const FREE_MAX_GROUPS = 7;
const FREE_MAX_MEMBERS = 10;
const PRO_MAX_MEMBERS = 50;

// Helper to verify group membership
export function ensureGroupMember(groupId, userId) {
  return db
    .prepare('SELECT * FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, userId);
}

function getStreakDateStrings() {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const yest = new Date(now);
  yest.setUTCDate(now.getUTCDate() - 1);
  const yesterday = yest.toISOString().slice(0, 10);
  return { today, yesterday };
}

// Auto-reset streak to 0 if no one in the group was active yesterday or today
export function syncGroupStreakState(groupId) {
  const group = db
    .prepare('SELECT streak_count, last_photo_date FROM groups WHERE id = ?')
    .get(groupId);
  if (!group) return 0;
  const { today, yesterday } = getStreakDateStrings();
  const last = group.last_photo_date || '';
  if ((group.streak_count || 0) > 0 && last !== today && last !== yesterday) {
    db.prepare('UPDATE groups SET streak_count = 0 WHERE id = ?').run(groupId);
    return 0;
  }
  return group.streak_count || 0;
}

// Increment or start group streak on ANY daily group activity (chat, photo, voice, plan, poll)
export function recordGroupDailyActivity(groupId, io = null) {
  const gid = Number(groupId);
  const group = db
    .prepare('SELECT streak_count, last_photo_date FROM groups WHERE id = ?')
    .get(gid);
  if (!group) return 0;
  const { today, yesterday } = getStreakDateStrings();
  const last = group.last_photo_date || '';

  let nextStreak = group.streak_count || 0;
  if (last === today) {
    nextStreak = Math.max(1, nextStreak);
  } else if (last === yesterday) {
    nextStreak = nextStreak + 1;
  } else {
    nextStreak = 1;
  }

  if (nextStreak !== group.streak_count || last !== today) {
    db.prepare('UPDATE groups SET streak_count = ?, last_photo_date = ? WHERE id = ?').run(
      nextStreak,
      today,
      gid
    );
    if (io) {
      io.to(`group_${gid}`).emit('group_streak_updated', {
        groupId: gid,
        streak_count: nextStreak,
      });
    }
  }
  return nextStreak;
}

// Helper to verify two users are accepted friends
function areFriends(userA, userB) {
  const row = db
    .prepare(
      `SELECT id FROM friendships
       WHERE ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
         AND status = 'accepted'`
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

// List all groups current user belongs to
router.get('/', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const groups = db
    .prepare(
      `SELECT g.*, gm.role,
         (SELECT COUNT(*) FROM group_members WHERE group_id = g.id) AS member_count,
         (SELECT COUNT(*) FROM photos WHERE group_id = g.id) AS photo_count,
         (SELECT content FROM messages WHERE group_id = g.id ORDER BY id DESC LIMIT 1) AS last_message,
         (SELECT type FROM messages WHERE group_id = g.id ORDER BY id DESC LIMIT 1) AS last_message_type,
         (SELECT COUNT(*) FROM messages m
          WHERE m.group_id = g.id AND m.sender_id != ?
            AND m.id > COALESCE((SELECT last_read_msg_id FROM group_read_state WHERE user_id = ? AND group_id = g.id), 0)
         ) AS unread_count
       FROM groups g
       JOIN group_members gm ON gm.group_id = g.id
       WHERE gm.user_id = ?
       ORDER BY g.created_at DESC`
    )
    .all(userId, userId, userId)
    .map((g) => ({
      ...g,
      streak_count: syncGroupStreakState(g.id),
    }));

  res.json({ groups });
});

// Create a new isolated group (only accepted friends can be added)
router.post('/', authenticateToken, (req, res) => {
  const { name, description = '', category = 'Friends', memberIds = [] } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Group name is required' });
  }

  if (req.user.subscription_tier === 'free') {
    const createdCount = db
      .prepare('SELECT COUNT(*) AS count FROM groups WHERE created_by = ?')
      .get(req.user.id).count;

    if (createdCount >= FREE_MAX_GROUPS) {
      return res.status(403).json({
        error: `Free plan allows up to ${FREE_MAX_GROUPS} groups. Upgrade to CircleSpace Pro for unlimited groups!`,
        upgradeRequired: true,
      });
    }
  }

  const maxMembers = req.user.subscription_tier === 'pro' ? PRO_MAX_MEMBERS : FREE_MAX_MEMBERS;
  const uniqueFriendIds = [...new Set(memberIds.map(Number))].filter((id) => id !== req.user.id);

  if (uniqueFriendIds.length + 1 > maxMembers) {
    return res.status(403).json({
      error: `Your ${req.user.subscription_tier} plan allows max ${maxMembers} members per group.`,
      upgradeRequired: req.user.subscription_tier === 'free',
    });
  }

  for (const friendId of uniqueFriendIds) {
    if (!areFriends(req.user.id, friendId)) {
      return res.status(400).json({ error: 'You can only add accepted friends to a group' });
    }
  }

  const insertGroup = db
    .prepare('INSERT INTO groups (name, description, category, created_by) VALUES (?, ?, ?, ?)')
    .run(name.trim(), description.trim(), category.trim() || 'Friends', req.user.id);

  const groupId = insertGroup.lastInsertRowid;

  const insertMember = db.prepare('INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)');
  insertMember.run(groupId, req.user.id, 'admin');
  for (const friendId of uniqueFriendIds) {
    insertMember.run(groupId, friendId, 'member');
  }

  syncGroupStreakState(groupId);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.status(201).json({ group });
});

// Get group details & members
router.get('/:groupId', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  const membership = ensureGroupMember(groupId, req.user.id);
  if (!membership) {
    return res.status(403).json({ error: 'You are not a member of this group' });
  }

  syncGroupStreakState(groupId);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  const members = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.avatar_color, u.avatar_url, u.status_text, u.subscription_tier, gm.role, gm.joined_at
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY gm.role ASC, u.name ASC`
    )
    .all(groupId);

  res.json({ group, members, myRole: membership.role });
});

// Edit group name, description, or category (any group member can personalize their space)
router.put('/:groupId', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'You are not a member of this group' });
  }

  const { name, description, category } = req.body;
  const updates = [];
  const params = [];

  if (typeof name === 'string' && name.trim()) {
    updates.push('name = ?');
    params.push(name.trim());
  }
  if (typeof description === 'string') {
    updates.push('description = ?');
    params.push(description.trim());
  }
  if (typeof category === 'string' && category.trim()) {
    updates.push('category = ?');
    params.push(category.trim());
  }

  if (updates.length === 0) {
    return res.status(400).json({ error: 'No fields provided to update' });
  }

  params.push(groupId);
  db.prepare(`UPDATE groups SET ${updates.join(', ')} WHERE id = ?`).run(...params);
  syncGroupStreakState(groupId);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.json({ message: 'Group updated', group });
});

// Upload or change group photo (multipart or base64 JSON)
router.post('/:groupId/avatar', authenticateToken, uploadGroupAvatar.single('avatar'), (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'You are not a member of this group' });
  }

  let avatarUrl = '';
  if (req.file) {
    avatarUrl = `/uploads/group_avatars/${req.file.filename}`;
  } else if (req.body?.base64) {
    const raw = req.body.base64.replace(/^data:image\/\w+;base64,/, '');
    const filename = `grp_${Date.now()}_${Math.round(Math.random() * 1e6)}.jpg`;
    fs.writeFileSync(path.join(groupAvatarDir, filename), Buffer.from(raw, 'base64'));
    avatarUrl = `/uploads/group_avatars/${filename}`;
  } else {
    return res.status(400).json({ error: 'Photo is required' });
  }

  db.prepare('UPDATE groups SET avatar_url = ? WHERE id = ?').run(avatarUrl, groupId);
  syncGroupStreakState(groupId);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.json({ message: 'Group photo updated', group });
});

// Upload or change group chat background wallpaper (from gallery)
router.post('/:groupId/chat-bg', authenticateToken, uploadGroupAvatar.single('bg'), (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'You are not a member of this group' });
  }

  let chatBgUrl = '';
  if (req.file) {
    chatBgUrl = `/uploads/group_avatars/${req.file.filename}`;
  } else if (req.body?.base64) {
    const raw = req.body.base64.replace(/^data:image\/\w+;base64,/, '');
    const filename = `bg_${Date.now()}_${Math.round(Math.random() * 1e6)}.jpg`;
    fs.writeFileSync(path.join(groupAvatarDir, filename), Buffer.from(raw, 'base64'));
    chatBgUrl = `/uploads/group_avatars/${filename}`;
  } else {
    return res.status(400).json({ error: 'Background photo is required' });
  }

  db.prepare('UPDATE groups SET chat_bg_url = ? WHERE id = ?').run(chatBgUrl, groupId);
  syncGroupStreakState(groupId);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.json({ message: 'Chat background updated', group });
});

// Reset group chat background wallpaper
router.delete('/:groupId/chat-bg', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  if (!ensureGroupMember(groupId, req.user.id)) {
    return res.status(403).json({ error: 'You are not a member of this group' });
  }
  db.prepare("UPDATE groups SET chat_bg_url = '' WHERE id = ?").run(groupId);
  syncGroupStreakState(groupId);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.json({ message: 'Chat background reset', group });
});

// Add a friend to an existing group
router.post('/:groupId/members', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  const { friendId } = req.body;

  const membership = ensureGroupMember(groupId, req.user.id);
  if (!membership) {
    return res.status(403).json({ error: 'You are not a member of this group' });
  }

  if (!areFriends(req.user.id, Number(friendId))) {
    return res.status(400).json({ error: 'You can only add accepted friends to this group' });
  }

  const existingMember = ensureGroupMember(groupId, Number(friendId));
  if (existingMember) {
    return res.status(400).json({ error: 'Friend is already in this group' });
  }

  const currentCount = db
    .prepare('SELECT COUNT(*) AS count FROM group_members WHERE group_id = ?')
    .get(groupId).count;
  const maxMembers = req.user.subscription_tier === 'pro' ? PRO_MAX_MEMBERS : FREE_MAX_MEMBERS;

  if (currentCount >= maxMembers) {
    return res.status(403).json({
      error: `Group member limit (${maxMembers}) reached for your plan.`,
      upgradeRequired: req.user.subscription_tier === 'free',
    });
  }

  db.prepare('INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)').run(
    groupId,
    Number(friendId),
    'member'
  );

  res.status(201).json({ message: 'Friend added to group!' });
});

// Promote or change a group member's role (any group admin can make every member an admin)
router.patch('/:groupId/members/:userId/role', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  const targetUserId = Number(req.params.userId);
  const role = req.body?.role === 'member' ? 'member' : 'admin';

  const myMembership = ensureGroupMember(groupId, req.user.id);
  if (!myMembership) {
    return res.status(403).json({ error: 'Not a group member' });
  }
  if (myMembership.role !== 'admin') {
    return res.status(403).json({ error: 'Only group admin can change member roles' });
  }

  const targetMembership = ensureGroupMember(groupId, targetUserId);
  if (!targetMembership) {
    return res.status(404).json({ error: 'Member not found in this group' });
  }

  if (role === 'member' && targetMembership.role === 'admin') {
    const adminCount = db
      .prepare("SELECT COUNT(*) AS cnt FROM group_members WHERE group_id = ? AND role = 'admin'")
      .get(groupId).cnt;
    if (adminCount <= 1) {
      return res.status(400).json({ error: 'Group must have at least one admin' });
    }
  }

  db.prepare('UPDATE group_members SET role = ? WHERE group_id = ? AND user_id = ?').run(
    role,
    groupId,
    targetUserId
  );

  res.json({
    message: role === 'admin' ? 'Member is now a Group Admin' : 'Admin role removed',
    userId: targetUserId,
    role,
  });
});

// Remove member (admin) or leave group (self)
router.delete('/:groupId/members/:userId', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  const targetUserId = Number(req.params.userId);

  const myMembership = ensureGroupMember(groupId, req.user.id);
  if (!myMembership) {
    return res.status(403).json({ error: 'Not a group member' });
  }

  if (targetUserId !== req.user.id && myMembership.role !== 'admin') {
    return res.status(403).json({ error: 'Only group admin can remove other members' });
  }

  db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, targetUserId);
  res.json({ message: targetUserId === req.user.id ? 'Left group' : 'Member removed' });
});

export default router;
