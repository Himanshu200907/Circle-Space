// HINGLISH SUMMARY (BE-B): Ye file Friend Groups manage karti hai — naya Group Circle banana, DP/wallpaper lagana, members add/remove karna aur Multi-Admin roles (admin banana/hatana).
// Yahin recordGroupDailyActivity() chalta hai jo roz ki group activity dekh kar Daily Streak (+1) badhata hai ya din miss hone par streak reset karta hai.

/**
 * @fileoverview Group spaces, membership, multi-admin role management, and daily streak routes.
 *
 * Layer / Owner : Backend Express Router (`/api/groups`), mounted in `backend/src/index.js`.
 * Storage       : SQLite (`groups`, `group_members`, `group_read_state`, `messages`, `photos`,
 *                 `friendships`, `users`) and Multer disk storage under `backend/uploads/group_avatars/`.
 *
 * Key Exports   : `router` (default), `ensureGroupMember`, `syncGroupStreakState`,
 *                 `recordGroupDailyActivity` (shared across `chat.js`, `photos.js`, `plans.js`, `polls.js`).
 *
 * Data Flow:
 *  1. `GET /` returns every group the user belongs to along with unread message counts and
 *     lazily synchronized daily streak counters.
 *  2. `POST /` enforces Free/Pro plan limits (`FREE_MAX_GROUPS`, `FREE_MAX_MEMBERS`, `PRO_MAX_MEMBERS`),
 *     ensures all invited members are accepted friends, and sets the creator's role to `'admin'`.
 *  3. Any group member can customize group metadata/avatar/chat wallpaper or invite friends;
 *     only admins can promote/demote roles (`PATCH /:groupId/members/:userId/role`) while
 *     preserving at least 1 admin, or kick other members (`DELETE /:groupId/members/:userId`).
 */

import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';

// ============================================================================
// Upload Storage & Plan Tier Constants
// ============================================================================

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const groupAvatarDir = path.join(__dirname, '..', '..', 'uploads', 'group_avatars');
// Create the group avatar/wallpaper upload directory on module load if missing
fs.mkdirSync(groupAvatarDir, { recursive: true });

// Multer configuration for group avatars and chat background wallpapers (10 MB limit)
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

// Subscription quota limits enforced during group creation and member invitations
const FREE_MAX_GROUPS = 7;
const FREE_MAX_MEMBERS = 10;
const PRO_MAX_MEMBERS = 50;

// ============================================================================
// Membership, Friendship & Daily Streak Helpers
// ============================================================================

/**
 * Verifies whether `userId` is currently a member of `groupId`.
 * Returns the `group_members` row (including `role`) so callers can also check `'admin'` privileges.
 *
 * @param {number} groupId - Target group ID.
 * @param {number} userId - User ID to check.
 * @returns {object|undefined} Membership row if member, otherwise `undefined`.
 */
// Helper to verify group membership
export function ensureGroupMember(groupId, userId) {
  return db
    .prepare('SELECT * FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, userId);
}

/**
 * Computes UTC `YYYY-MM-DD` date strings for today and yesterday.
 * Used consistently across streak checks so daily resets are timezone-independent.
 *
 * @returns {{ today: string, yesterday: string }} ISO calendar date strings.
 */
function getStreakDateStrings() {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const yest = new Date(now);
  yest.setUTCDate(now.getUTCDate() - 1);
  const yesterday = yest.toISOString().slice(0, 10);
  return { today, yesterday };
}

/**
 * Lazily synchronizes a group's streak counter on read/update.
 * If `streak_count > 0` and the last recorded activity date is older than yesterday,
 * resets `streak_count` back to `0` in SQLite.
 *
 * @param {number} groupId - Target group ID.
 * @returns {number} Current synchronized streak count.
 */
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

/**
 * Records daily group engagement (chat message, photo, voice note, plan, or poll) and updates streak:
 * - Same day (`last === today`): maintains at least 1 without double-incrementing.
 * - Consecutive day (`last === yesterday`): increments `streak_count` by 1.
 * - Gap / first activity: restarts `streak_count` at 1.
 * Broadcasts `group_streak_updated` via Socket.IO whenever the persisted streak/date changes.
 *
 * @param {number} groupId - Target group ID.
 * @param {import('socket.io').Server|null} [io=null] - Optional Socket.IO server instance.
 * @returns {number} Updated streak count.
 */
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

/**
 * Checks whether two users have an `'accepted'` friendship row in `friendships`.
 *
 * @param {number} userA - First user ID.
 * @param {number} userB - Second user ID.
 * @returns {boolean} True if accepted friends.
 */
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

// ============================================================================
// Group Listing, Creation & Details Routes
// ============================================================================

/**
 * GET /api/groups
 * Lists all groups the authenticated user belongs to, enriched with member count, photo count,
 * latest message preview, unread count (via `group_read_state`), and synced daily streak.
 */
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
         -- Count incoming messages newer than this user's last_read_msg_id cursor (excluding own messages)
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
      // Lazily expire stale streaks before returning group cards to the client
      streak_count: syncGroupStreakState(g.id),
    }));

  res.json({ groups });
});

/**
 * POST /api/groups
 * Creates a new private group space. Enforces Free plan group cap (7), Free/Pro member caps
 * (10 / 50), and requires every invited `memberIds` user to be an accepted friend.
 */
// Create a new isolated group (only accepted friends can be added)
router.post('/', authenticateToken, (req, res) => {
  const { name, description = '', category = 'Friends', memberIds = [] } = req.body;

  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Group name is required' });
  }

  // Enforce Free-tier limit on number of groups created by this user
  if (req.user.subscription_tier === 'free') {
    const createdCount = db
      .prepare('SELECT COUNT(*) AS count FROM groups WHERE created_by = ?')
      .get(req.user.id).count;

    if (createdCount >= FREE_MAX_GROUPS) {
      return res.status(403).json({
        error: `Free plan allows up to ${FREE_MAX_GROUPS} groups. Upgrade to FriendSpace Pro for unlimited groups!`,
        upgradeRequired: true,
      });
    }
  }

  const maxMembers = req.user.subscription_tier === 'pro' ? PRO_MAX_MEMBERS : FREE_MAX_MEMBERS;
  const uniqueFriendIds = [...new Set(memberIds.map(Number))].filter((id) => id !== req.user.id);

  // +1 accounts for the group creator who is automatically inserted as admin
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

  // Creator starts as 'admin'; initial invited friends start as 'member'
  const insertMember = db.prepare('INSERT INTO group_members (group_id, user_id, role) VALUES (?, ?, ?)');
  insertMember.run(groupId, req.user.id, 'admin');
  for (const friendId of uniqueFriendIds) {
    insertMember.run(groupId, friendId, 'member');
  }

  syncGroupStreakState(groupId);
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  res.status(201).json({ group });
});

/**
 * GET /api/groups/:groupId
 * Returns group metadata, ordered member roster (admins first, then alphabetical), and caller's role.
 */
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

// ============================================================================
// Group Customization Routes (Metadata, Avatar & Chat Wallpaper)
// ============================================================================

/**
 * PUT /api/groups/:groupId
 * Updates group `name`, `description`, and/or `category`. Any group member may personalize.
 */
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

/**
 * POST /api/groups/:groupId/avatar
 * Updates the group's display avatar from either multipart file upload or base64 JSON payload.
 */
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
    // Support Expo Web / JSON fallback where image data is sent as a base64 data URI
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

/**
 * POST /api/groups/:groupId/chat-bg
 * Sets a custom group chat background wallpaper (supports multipart or base64 JSON).
 */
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

/**
 * DELETE /api/groups/:groupId/chat-bg
 * Clears the group's custom chat wallpaper back to default.
 */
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

// ============================================================================
// Membership & Multi-Admin Role Management Routes
// ============================================================================

/**
 * POST /api/groups/:groupId/members
 * Adds an accepted friend to an existing group while respecting the caller's plan member limit.
 */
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

/**
 * PATCH /api/groups/:groupId/members/:userId/role
 * Promotes a member to `'admin'` or demotes an admin back to `'member'`.
 * Multi-admin invariant: blocks demoting the last remaining `'admin'` in the group.
 */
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

  // Multi-admin check: prevent demoting the sole remaining admin so the group is never leaderless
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

/**
 * DELETE /api/groups/:groupId/members/:userId
 * Removes a member from the group (requires `'admin'` role) or allows self-leave (`targetUserId === req.user.id`).
 */
// Remove member (admin) or leave group (self)
router.delete('/:groupId/members/:userId', authenticateToken, (req, res) => {
  const groupId = Number(req.params.groupId);
  const targetUserId = Number(req.params.userId);

  const myMembership = ensureGroupMember(groupId, req.user.id);
  if (!myMembership) {
    return res.status(403).json({ error: 'Not a group member' });
  }

  // Members may remove themselves; kicking any other member requires group admin privileges
  if (targetUserId !== req.user.id && myMembership.role !== 'admin') {
    return res.status(403).json({ error: 'Only group admin can remove other members' });
  }

  db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, targetUserId);
  res.json({ message: targetUserId === req.user.id ? 'Left group' : 'Member removed' });
});

export default router;
