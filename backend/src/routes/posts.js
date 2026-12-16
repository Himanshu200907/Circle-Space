// HINGLISH SUMMARY (BE-A): Ye backend ki sabse badi file hai jo Home Feed Posts aur 24-Hour Stories dono ki saari APIs handle karti hai (10-photo upload, Partial Delete, Collaborators, Comments/GIFs).
// Stories me 24h auto-expiry, Public Comment vs Private DM Reply, Seen+Liked viewers list, @mentions notifications aur shared story link privacy check (/stories/resolve) yahin hota hai.

/**
 * @fileoverview Personal Posts, Multi-Media Uploads, Threaded Comments, Notifications & 24h Stories Routes
 *
 * Purpose:
 *   Exposes all `/api/posts/*` endpoints covering the personal social feed, multi-media post
 *   creation, collaborator invites, threaded post comments with likes & `@mention` notifications,
 *   partial media deletion from carousel posts, 24-hour expiring Stories (public & Close Friends),
 *   story mentions/reposts, reactions/replies, audio track uploads, and DM/Group sharing.
 *
 * Layer / Owner:
 *   Route Controller Layer (`/api/posts`) — mounted in `server.js`.
 *
 * Key Routes & Symbols:
 *   - Multer Storage: `uploadPersonal` (`uploads/personal/`, 60 MB), `uploadAudio` (`uploads/audio/`, 30 MB).
 *   - Feed & Notifications: `GET /feed`, `GET /notifications`, `POST /notifications/read`, `GET /me`.
 *   - Posts & Collabs: `POST /`, `POST /:postId/collab-respond`, `PATCH /:postId/comments-toggle`,
 *     `POST /:postId/like`, `DELETE /:postId`, `PATCH /:postId/media`, `GET /:postId/view`, `POST /:postId/share`.
 *   - Comments: `GET /:postId/comments`, `POST /:postId/comments`, `POST /comments/:commentId/like`,
 *     `DELETE /:postId/comments/:commentId`.
 *   - Stories & Audio: `GET /stories/feed`, `POST /stories`, `DELETE /stories/:storyId`,
 *     `PATCH /stories/:storyId/comments-toggle`, `POST /stories/:storyId/mentions`, `POST /audio`,
 *     `POST /stories/:storyId/view`, `GET /stories/:storyId/views`, `POST /stories/:storyId/react`,
 *     `POST /stories/:storyId/reply`, `GET/POST/DELETE /stories/:storyId/comments`,
 *     `GET /stories/resolve`, `GET /stories/:storyId`, `POST /stories/:storyId/share`.
 *
 * Step-by-Step Media & Privacy Rules:
 *   1. File cleanup (`removeUploadedFile`) checks whether any post or story still references a file
 *      before unlinking from disk (safe for reposted stories sharing the original `image_url`).
 *   2. Close Friends stories (`is_private = 1`) are restricted to `story_recipients` rows.
 *   3. `GET /:postId/view` and `inspectStoryAccess` enforce account privacy (`is_public`) and friendship.
 */

import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { getDmRoomId, areAcceptedFriends } from './dm.js';
import { ensureGroupMember } from './groups.js';

// =========================================================================
// MULTER STORAGE CONFIGURATION (PERSONAL MEDIA & AUDIO TRACKS)
// =========================================================================
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const postsDir = path.join(__dirname, '..', '..', 'uploads', 'personal');
const audioDir = path.join(__dirname, '..', '..', 'uploads', 'audio');
fs.mkdirSync(postsDir, { recursive: true });
fs.mkdirSync(audioDir, { recursive: true });

/** Multer middleware for personal post & story photos/videos (up to 60 MB). */
const uploadPersonal = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, postsDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '.jpg';
      cb(null, `post_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 60 * 1024 * 1024 },
});

/** Multer middleware for custom user-uploaded audio/song tracks (up to 30 MB). */
const uploadAudio = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, audioDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '.mp3';
      cb(null, `song_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 30 * 1024 * 1024 },
});

const router = express.Router();

// =========================================================================
// MEDIA FILE CLEANUP & PARSING HELPERS
// =========================================================================

/**
 * Safely deletes an uploaded file from disk only if no other `stories` or `personal_posts`
 * row still references its `/uploads/...` URL (prevents breaking reposted stories).
 *
 * @param {string} mediaUrl
 */
function removeUploadedFile(mediaUrl) {
  if (!mediaUrl || !mediaUrl.startsWith('/uploads/')) return;
  try {
    const stillUsedStory = db
      .prepare('SELECT 1 FROM stories WHERE image_url = ? LIMIT 1')
      .get(mediaUrl);
    const stillUsedPost = db
      .prepare('SELECT 1 FROM personal_posts WHERE image_url = ? LIMIT 1')
      .get(mediaUrl);
    if (stillUsedStory || stillUsedPost) return;
  } catch {
    // proceed with cleanup if check fails
  }
  const targetPath = path.join(__dirname, '..', '..', mediaUrl);
  if (fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // ignore cleanup error
    }
  }
}

/**
 * Infers `'video'` vs `'image'` from a Multer file's MIME type or filename extension.
 *
 * @param {Express.Multer.File|undefined} file
 * @returns {'video'|'image'}
 */
function detectFileMediaType(file) {
  if (file?.mimetype?.startsWith('video/')) return 'video';
  const name = file?.originalname || '';
  if (/\.(mp4|mov|m4v|webm|3gp)$/i.test(name)) return 'video';
  return 'image';
}

/**
 * Resolves media type for a request, honoring explicit `req.body.mediaType === 'video'`
 * or falling back to uploaded file inspection.
 *
 * @param {import('express').Request} req
 * @returns {'video'|'image'}
 */
function detectMediaType(req) {
  if (req.body?.mediaType === 'video') return 'video';
  return detectFileMediaType(req.file);
}

/**
 * Parses `media_items_json` from a `personal_posts` row into a normalized array of
 * `{ url, mediaType }` objects, falling back to single `image_url` for legacy rows.
 *
 * @param {object} row
 * @returns {Array<{ url: string, mediaType: string }>}
 */
function parseMediaItems(row) {
  if (row?.media_items_json) {
    try {
      const parsed = JSON.parse(row.media_items_json);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through
    }
  }
  if (row?.image_url) {
    return [{ url: row.image_url, mediaType: row.media_type || 'image' }];
  }
  return [];
}

/**
 * Attaches parsed `media_items` array onto a `personal_posts` DB row for API responses.
 *
 * @param {object} row
 * @returns {object}
 */
function formatPostRow(row) {
  return { ...row, media_items: parseMediaItems(row) };
}

/**
 * Extracts a single uploaded image/video from either `req.file` (Multer) or `req.body.base64`
 * and returns its relative `/uploads/personal/...` URL.
 *
 * @param {import('express').Request} req
 * @param {string} prefix - Filename prefix (e.g. `'story'`).
 * @returns {string|null}
 */
function saveImageFromReq(req, prefix) {
  if (req.file) {
    return `/uploads/personal/${req.file.filename}`;
  }
  if (req.body?.base64) {
    const raw = req.body.base64.replace(/^data:image\/\w+;base64,/, '');
    const filename = `${prefix}_${Date.now()}_${Math.round(Math.random() * 1e6)}.jpg`;
    fs.writeFileSync(path.join(postsDir, filename), Buffer.from(raw, 'base64'));
    return `/uploads/personal/${filename}`;
  }
  return null;
}

// =========================================================================
// HOME FEED, NOTIFICATIONS & OWN CONTENT
// =========================================================================

/**
 * GET /api/posts/feed
 * Returns up to 60 latest personal posts visible to the caller (public users, self,
 * accepted collaborations, and accepted friends of author or accepted collaborator),
 * plus any pending collaboration invites awaiting the caller's response.
 */
// Home Feed: personal posts from me, accepted friends, collaborators, and public accounts
router.get('/feed', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const rows = db
    .prepare(
      `SELECT p.*, u.name AS creator_name, u.username AS creator_username,
              u.avatar_color AS creator_color, u.avatar_url AS creator_avatar,
              cu.id AS collab_user_id, cu.name AS collab_name, cu.username AS collab_username,
              cu.avatar_color AS collab_color, cu.avatar_url AS collab_avatar,
              (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS likes_count,
              (SELECT COUNT(*) FROM post_comments WHERE post_id = p.id) AS comments_count,
              EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = ?) AS liked_by_me
       FROM personal_posts p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN users cu ON cu.id = p.collaborator_id AND p.collab_status = 'accepted'
       WHERE u.is_public = 1
          OR p.user_id = ?
          OR (p.collaborator_id = ? AND p.collab_status = 'accepted')
          OR p.user_id IN (
            SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
            FROM friendships
            WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
          )
          OR (
            p.collab_status = 'accepted'
            AND p.collaborator_id IN (
              SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
              FROM friendships
              WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
            )
          )
       ORDER BY p.id DESC
       LIMIT 60`
    )
    .all(userId, userId, userId, userId, userId, userId, userId, userId, userId);

  const pendingCollabs = db
    .prepare(
      `SELECT p.*, u.name AS creator_name, u.username AS creator_username,
              u.avatar_color AS creator_color, u.avatar_url AS creator_avatar
       FROM personal_posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.collaborator_id = ? AND p.collab_status = 'pending'
       ORDER BY p.id DESC`
    )
    .all(userId)
    .map(formatPostRow);

  res.json({ posts: rows.map(formatPostRow), pendingCollabs });
});

/**
 * Scans comment text for `@username` mentions and inserts deduplicated rows into
 * `tag_notifications` for any mentioned user other than the commenter (`actorId`).
 *
 * @param {number} actorId
 * @param {string} kind - `'post_comment_tag'` or `'story_comment_tag'`.
 * @param {number} refId - Post ID or Story ID.
 * @param {string} text
 */
// Parse @username mentions inside a comment and record tag_notifications
function recordCommentTagNotifications(actorId, kind, refId, text) {
  const matches = String(text || '').match(/@([a-zA-Z0-9_.-]+)/g);
  if (!matches) return;
  const seen = new Set();
  for (const raw of matches) {
    const uname = raw.slice(1).toLowerCase();
    if (seen.has(uname)) continue;
    seen.add(uname);
    const target = db.prepare('SELECT id FROM users WHERE LOWER(username) = ?').get(uname);
    if (target && target.id !== actorId) {
      db.prepare(
        'INSERT INTO tag_notifications (target_user_id, actor_id, kind, ref_id, text) VALUES (?, ?, ?, ?, ?)'
      ).run(target.id, actorId, kind, refId, String(text || '').slice(0, 160));
    }
  }
}

/**
 * GET /api/posts/notifications
 * Aggregates incoming follow requests, unexpired story mentions, `@tag` comment notifications,
 * and pending post collaboration invites, returning a combined `unreadCount`.
 */
// Unified in-app Notifications feed (Follow Requests, Story Mentions, Post/Story Comment @tags, Collab Invites)
router.get('/notifications', authenticateToken, (req, res) => {
  const userId = req.user.id;

  const followRequests = db
    .prepare(
      `SELECT f.id AS friendship_id, f.created_at, u.id AS user_id, u.name, u.username, u.avatar_color, u.avatar_url
       FROM friendships f
       JOIN users u ON u.id = f.requester_id
       WHERE f.addressee_id = ? AND f.status = 'pending'
       ORDER BY f.id DESC`
    )
    .all(userId);

  const storyMentions = db
    .prepare(
      `SELECT sm.id, sm.story_id, sm.created_at, s.image_url, s.media_type,
              u.id AS user_id, u.name, u.username, u.avatar_color, u.avatar_url
       FROM story_mentions sm
       JOIN stories s ON s.id = sm.story_id
       JOIN users u ON u.id = s.user_id
       WHERE sm.mentioned_user_id = ? AND s.user_id != ? AND datetime(s.expires_at) > datetime('now')
       ORDER BY sm.id DESC`
    )
    .all(userId, userId);

  const commentTags = db
    .prepare(
      `SELECT tn.*, u.name AS actor_name, u.username AS actor_username,
              u.avatar_color AS actor_color, u.avatar_url AS actor_avatar
       FROM tag_notifications tn
       JOIN users u ON u.id = tn.actor_id
       WHERE tn.target_user_id = ?
       ORDER BY tn.id DESC LIMIT 30`
    )
    .all(userId);

  const collabInvites = db
    .prepare(
      `SELECT p.id AS post_id, p.image_url, p.caption, p.created_at,
              u.id AS user_id, u.name, u.username, u.avatar_color, u.avatar_url
       FROM personal_posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.collaborator_id = ? AND p.collab_status = 'pending'
       ORDER BY p.id DESC`
    )
    .all(userId);

  const unreadTags = commentTags.filter((t) => !t.is_read).length;
  const unreadCount = followRequests.length + storyMentions.length + collabInvites.length + unreadTags;

  res.json({
    followRequests,
    storyMentions,
    commentTags,
    collabInvites,
    unreadCount,
  });
});

/**
 * POST /api/posts/notifications/read
 * Marks all unread `@tag` comment notifications for the authenticated user as read.
 */
router.post('/notifications/read', authenticateToken, (req, res) => {
  db.prepare('UPDATE tag_notifications SET is_read = 1 WHERE target_user_id = ? AND is_read = 0').run(
    req.user.id
  );
  res.json({ ok: true });
});

/**
 * GET /api/posts/me
 * Fetches all personal posts authored by or accepted-collaborated with the current user,
 * alongside their currently active (unexpired) 24-hour stories.
 */
// Get current user's personal posts (including accepted collaborations) & active 24h stories
router.get('/me', authenticateToken, (req, res) => {
  const posts = db
    .prepare(
      `SELECT p.*,
              u.name AS creator_name, u.username AS creator_username,
              u.avatar_color AS creator_color, u.avatar_url AS creator_avatar,
              cu.id AS collab_user_id, cu.name AS collab_name, cu.username AS collab_username,
              cu.avatar_color AS collab_color, cu.avatar_url AS collab_avatar,
              (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS likes_count,
              (SELECT COUNT(*) FROM post_comments WHERE post_id = p.id) AS comments_count
       FROM personal_posts p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN users cu ON cu.id = p.collaborator_id AND p.collab_status = 'accepted'
       WHERE p.user_id = ? OR (p.collaborator_id = ? AND p.collab_status = 'accepted')
       ORDER BY p.id DESC`
    )
    .all(req.user.id, req.user.id)
    .map(formatPostRow);

  const stories = db
    .prepare(
      `SELECT s.*,
              (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id AND sv.viewer_id != s.user_id) AS views_count,
              (SELECT COUNT(*) FROM story_replies sr WHERE sr.story_id = s.id) AS replies_count,
              (SELECT COUNT(*) FROM story_comments sc WHERE sc.story_id = s.id) AS comments_count
       FROM stories s
       WHERE s.user_id = ? AND datetime(s.expires_at) > datetime('now')
       ORDER BY s.id ASC`
    )
    .all(req.user.id);

  res.json({ posts, stories });
});

// =========================================================================
// PERSONAL POST CREATION, COLLABORATION & MODERATION
// =========================================================================

/**
 * POST /api/posts
 * Creates a personal post supporting single or multi-item media (up to 10 multipart files
 * or base64 items), optional filter, blog mode, trimmed audio track metadata, media transforms,
 * comment lock flag, and an optional friend collaborator invite.
 */
// Create a personal profile post (supports multiple photos/videos + song segment)
router.post(
  '/',
  authenticateToken,
  uploadPersonal.fields([
    { name: 'photo', maxCount: 1 },
    { name: 'media', maxCount: 10 },
  ]),
  (req, res) => {
    const mediaItems = [];
    const uploadedFiles = [
      ...(req.files?.photo || []),
      ...(req.files?.media || []),
    ];

    for (const f of uploadedFiles) {
      mediaItems.push({
        url: `/uploads/personal/${f.filename}`,
        mediaType: detectFileMediaType(f),
      });
    }

    // Fallback: decode base64 media payloads when uploaded via JSON/web clients
    if (Array.isArray(req.body?.mediaItems)) {
      for (const item of req.body.mediaItems) {
        if (item?.base64) {
          const raw = item.base64.replace(/^data:image\/\w+;base64,/, '');
          const filename = `post_${Date.now()}_${Math.round(Math.random() * 1e6)}.jpg`;
          fs.writeFileSync(path.join(postsDir, filename), Buffer.from(raw, 'base64'));
          mediaItems.push({ url: `/uploads/personal/${filename}`, mediaType: 'image' });
        }
      }
    } else if (req.body?.base64 && mediaItems.length === 0) {
      const raw = req.body.base64.replace(/^data:image\/\w+;base64,/, '');
      const filename = `post_${Date.now()}_${Math.round(Math.random() * 1e6)}.jpg`;
      fs.writeFileSync(path.join(postsDir, filename), Buffer.from(raw, 'base64'));
      mediaItems.push({ url: `/uploads/personal/${filename}`, mediaType: 'image' });
    }

    // Store first item in top-level image_url/media_type for backwards compatibility + full array in JSON
    const imageUrl = mediaItems[0]?.url || '';
    const mediaType = mediaItems[0]?.mediaType || 'image';
    const mediaItemsJson = mediaItems.length > 0 ? JSON.stringify(mediaItems) : '';
    const caption = (req.body.caption || '').trim();
    const filter = (req.body.filter || 'original').trim();
    const postType = req.body.postType === 'blog' ? 'blog' : 'photo';
    const song = (req.body.song || '').trim().slice(0, 80);
    const songPreviewUrl = (req.body.songPreviewUrl || '').trim().slice(0, 400);
    // Clamp audio preview segment bounds
    const songStartSec = Math.max(0, Math.min(1800, Number(req.body.songStartSec) || 0));
    const songDurationSec = Math.max(5, Math.min(300, Number(req.body.songDurationSec) || 15));
    const mediaTransform =
      typeof req.body.mediaTransform === 'string'
        ? req.body.mediaTransform.slice(0, 4000)
        : req.body.mediaTransform
        ? JSON.stringify(req.body.mediaTransform).slice(0, 4000)
        : '';

    const commentsDisabled =
      req.body.commentsDisabled === true ||
      req.body.commentsDisabled === 'true' ||
      req.body.commentsDisabled === '1' ||
      req.body.commentsDisabled === 1
        ? 1
        : 0;

    // Security check: collaborator must be a different user AND an accepted friend
    let collaboratorId = Number(req.body.collaboratorId) || null;
    let collabStatus = 'none';
    if (collaboratorId) {
      if (collaboratorId === req.user.id || !areAcceptedFriends(req.user.id, collaboratorId)) {
        return res.status(400).json({ error: 'Collaborator must be an accepted friend' });
      }
      collabStatus = 'pending';
    }

    if (!imageUrl && !caption) {
      return res.status(400).json({ error: 'Please add a photo/video or write a caption' });
    }

    const result = db
      .prepare(
        `INSERT INTO personal_posts
         (user_id, image_url, media_type, media_items_json, caption, filter, post_type, song, song_preview_url, song_start_sec, song_duration_sec, media_transform, comments_disabled, collaborator_id, collab_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user.id,
        imageUrl,
        mediaType,
        mediaItemsJson,
        caption,
        filter,
        postType,
        song,
        songPreviewUrl,
        songStartSec,
        songDurationSec,
        mediaTransform,
        commentsDisabled,
        collaboratorId,
        collabStatus
      );

    const post = db.prepare('SELECT * FROM personal_posts WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ post: formatPostRow(post) });
  }
);

/**
 * POST /api/posts/:postId/collab-respond
 * Allows an invited friend (`collaborator_id`) to accept or decline a pending post collaboration.
 */
// Accept or decline a collaboration invite on a post
router.post('/:postId/collab-respond', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const { action } = req.body;
  if (!['accept', 'decline'].includes(action)) {
    return res.status(400).json({ error: 'action must be accept or decline' });
  }

  const post = db.prepare('SELECT * FROM personal_posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.collaborator_id !== req.user.id || post.collab_status !== 'pending') {
    return res.status(403).json({ error: 'No pending collaboration invite for you on this post' });
  }

  const newStatus = action === 'accept' ? 'accepted' : 'declined';
  db.prepare('UPDATE personal_posts SET collab_status = ? WHERE id = ?').run(newStatus, postId);
  res.json({ message: action === 'accept' ? 'Collaboration accepted!' : 'Collaboration declined', collab_status: newStatus });
});

/**
 * PATCH /api/posts/:postId/comments-toggle
 * Toggles `comments_disabled` on a post; permitted for the post owner or an accepted collaborator.
 */
// Toggle comments off/on on own (or accepted collab) post
router.patch('/:postId/comments-toggle', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const post = db.prepare('SELECT * FROM personal_posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  const isOwner = post.user_id === req.user.id;
  const isCollab = post.collaborator_id === req.user.id && post.collab_status === 'accepted';
  if (!isOwner && !isCollab) return res.status(403).json({ error: 'Not allowed' });

  const next = post.comments_disabled ? 0 : 1;
  db.prepare('UPDATE personal_posts SET comments_disabled = ? WHERE id = ?').run(next, postId);
  res.json({ comments_disabled: next });
});

// =========================================================================
// POST COMMENTS (WITH GIFS, THREADED REPLIES, LIKES & AUTHOR BADGES)
// =========================================================================

/**
 * Enriches a `post_comments` row with total likes, whether the viewer liked it,
 * whether the comment author is the post creator/collaborator (`is_author`), whether the
 * post author liked the comment (`liked_by_author`), and `reply_to_username` for threaded replies.
 *
 * @param {object} c - Raw comment row.
 * @param {number} viewerId
 * @param {object} post - Parent post row (`user_id`, `collaborator_id`, `collab_status`).
 * @returns {object}
 */
// Helper to enrich post comment rows with likes, author badge, author like, & reply target
function formatPostCommentRow(c, viewerId, post) {
  const authorIds = [post.user_id];
  if (post.collab_status === 'accepted' && post.collaborator_id) {
    authorIds.push(post.collaborator_id);
  }
  const likesCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM post_comment_likes WHERE comment_id = ?')
    .get(c.id).cnt;
  const likedByMe = db
    .prepare('SELECT 1 FROM post_comment_likes WHERE comment_id = ? AND user_id = ?')
    .get(c.id, viewerId)
    ? 1
    : 0;
  const placeholders = authorIds.map(() => '?').join(',');
  const likedByAuthor = db
    .prepare(`SELECT 1 FROM post_comment_likes WHERE comment_id = ? AND user_id IN (${placeholders}) LIMIT 1`)
    .get(c.id, ...authorIds)
    ? 1
    : 0;
  let replyToUsername = '';
  if (c.parent_comment_id) {
    const parentRow = db
      .prepare(
        `SELECT u.username FROM post_comments pc
         JOIN users u ON u.id = pc.user_id
         WHERE pc.id = ?`
      )
      .get(c.parent_comment_id);
    if (parentRow) replyToUsername = parentRow.username;
  }
  return {
    ...c,
    likes_count: likesCount,
    liked_by_me: likedByMe,
    is_author: authorIds.includes(c.user_id) ? 1 : 0,
    liked_by_author: likedByAuthor,
    reply_to_username: replyToUsername,
  };
}

/**
 * GET /api/posts/:postId/comments
 * Lists all comments on a post in chronological order with like/author enrichment.
 */
// Post public comments
router.get('/:postId/comments', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const post = db
    .prepare('SELECT id, user_id, collaborator_id, collab_status, comments_disabled FROM personal_posts WHERE id = ?')
    .get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const comments = db
    .prepare(
      `SELECT c.id, c.post_id, c.user_id, c.text, c.gif_url, c.parent_comment_id, c.created_at,
              u.name, u.username, u.avatar_color, u.avatar_url
       FROM post_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ?
       ORDER BY c.id ASC`
    )
    .all(postId)
    .map((c) => formatPostCommentRow(c, req.user.id, post));

  res.json({ comments, comments_disabled: post.comments_disabled || 0 });
});

/**
 * POST /api/posts/:postId/comments
 * Adds a comment (text and/or validated GIF URL, optionally replying to `parentCommentId`),
 * blocks commenting if `comments_disabled === 1`, and triggers `@mention` notifications.
 */
router.post('/:postId/comments', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const text = (req.body?.text || '').trim().slice(0, 300);
  const rawGifUrl = String(req.body?.gifUrl || '').trim().slice(0, 500);
  // Allow only http(s) or local /uploads/ GIF URLs
  const gifUrl =
    rawGifUrl && (rawGifUrl.startsWith('https://') || rawGifUrl.startsWith('http://') || rawGifUrl.startsWith('/uploads/'))
      ? rawGifUrl
      : '';
  let parentCommentId = Number(req.body?.parentCommentId) || null;

  if (!text && !gifUrl) {
    return res.status(400).json({ error: 'Comment text or GIF is required' });
  }

  const post = db
    .prepare('SELECT id, user_id, collaborator_id, collab_status, comments_disabled FROM personal_posts WHERE id = ?')
    .get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.comments_disabled === 1) {
    return res.status(403).json({ error: 'Comments are turned off for this post' });
  }

  // Ensure parent_comment_id actually belongs to the same post
  if (parentCommentId) {
    const validParent = db
      .prepare('SELECT id FROM post_comments WHERE id = ? AND post_id = ?')
      .get(parentCommentId, postId);
    if (!validParent) parentCommentId = null;
  }

  const result = db
    .prepare('INSERT INTO post_comments (post_id, user_id, text, gif_url, parent_comment_id) VALUES (?, ?, ?, ?, ?)')
    .run(postId, req.user.id, text, gifUrl, parentCommentId);

  if (text) {
    recordCommentTagNotifications(req.user.id, 'post_comment_tag', postId, text);
  }

  const rawComment = db
    .prepare(
      `SELECT c.id, c.post_id, c.user_id, c.text, c.gif_url, c.parent_comment_id, c.created_at,
              u.name, u.username, u.avatar_color, u.avatar_url
       FROM post_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = ?`
    )
    .get(result.lastInsertRowid);

  res.status(201).json({ comment: formatPostCommentRow(rawComment, req.user.id, post) });
});

/**
 * POST /api/posts/comments/:commentId/like
 * Toggles a like on a post comment and recalculates `likesCount` and `likedByAuthor`.
 */
// Like / unlike a comment (highlights "Liked by author" when post creator likes!)
router.post('/comments/:commentId/like', authenticateToken, (req, res) => {
  const commentId = Number(req.params.commentId);
  const cRow = db
    .prepare(
      `SELECT c.id, c.post_id, p.user_id AS post_owner_id, p.collaborator_id, p.collab_status
       FROM post_comments c
       JOIN personal_posts p ON p.id = c.post_id
       WHERE c.id = ?`
    )
    .get(commentId);
  if (!cRow) return res.status(404).json({ error: 'Comment not found' });

  const existing = db
    .prepare('SELECT id FROM post_comment_likes WHERE comment_id = ? AND user_id = ?')
    .get(commentId, req.user.id);
  let liked;
  if (existing) {
    db.prepare('DELETE FROM post_comment_likes WHERE id = ?').run(existing.id);
    liked = false;
  } else {
    db.prepare('INSERT INTO post_comment_likes (comment_id, user_id) VALUES (?, ?)').run(commentId, req.user.id);
    liked = true;
  }

  const likesCount = db
    .prepare('SELECT COUNT(*) AS cnt FROM post_comment_likes WHERE comment_id = ?')
    .get(commentId).cnt;
  const authorIds = [cRow.post_owner_id];
  if (cRow.collab_status === 'accepted' && cRow.collaborator_id) authorIds.push(cRow.collaborator_id);
  const placeholders = authorIds.map(() => '?').join(',');
  const likedByAuthor = db
    .prepare(`SELECT 1 FROM post_comment_likes WHERE comment_id = ? AND user_id IN (${placeholders}) LIMIT 1`)
    .get(commentId, ...authorIds)
    ? 1
    : 0;

  res.json({ liked, likesCount, likedByAuthor });
});

/**
 * DELETE /api/posts/:postId/comments/:commentId
 * Deletes a comment; permitted for the comment author, post owner, or accepted collaborator.
 */
router.delete('/:postId/comments/:commentId', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const commentId = Number(req.params.commentId);
  const post = db.prepare('SELECT id, user_id, collaborator_id, collab_status FROM personal_posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const comment = db.prepare('SELECT id, user_id FROM post_comments WHERE id = ? AND post_id = ?').get(commentId, postId);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });

  const isPostMod = post.user_id === req.user.id || (post.collaborator_id === req.user.id && post.collab_status === 'accepted');
  if (comment.user_id !== req.user.id && !isPostMod) {
    return res.status(403).json({ error: 'Not allowed to delete this comment' });
  }

  db.prepare('DELETE FROM post_comments WHERE id = ?').run(commentId);
  res.json({ message: 'Comment deleted' });
});

// =========================================================================
// POST LIKES, DELETION, PARTIAL MEDIA REMOVAL, VIEWING & SHARING
// =========================================================================

/**
 * POST /api/posts/:postId/like
 * Toggles the authenticated user's like on a personal post.
 */
// Toggle like on a personal post
router.post('/:postId/like', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const existing = db
    .prepare('SELECT id FROM post_likes WHERE post_id = ? AND user_id = ?')
    .get(postId, req.user.id);

  if (existing) {
    db.prepare('DELETE FROM post_likes WHERE id = ?').run(existing.id);
    return res.json({ liked: false });
  }

  db.prepare('INSERT INTO post_likes (post_id, user_id) VALUES (?, ?)').run(postId, req.user.id);
  res.json({ liked: true });
});

/**
 * DELETE /api/posts/:postId
 * Permanently deletes a post owned by the caller and unlinks any unreferenced media files.
 */
// Delete own personal post
router.delete('/:postId', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const post = db.prepare('SELECT * FROM personal_posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });

  const items = parseMediaItems(post);
  db.prepare('DELETE FROM personal_posts WHERE id = ?').run(postId);
  removeUploadedFile(post.image_url);
  for (const item of items) {
    removeUploadedFile(item.url);
  }
  res.json({ message: 'Post deleted' });
});

/**
 * PATCH /api/posts/:postId/media
 * Removes one or more specific photos/videos (by `removeIndices` or `removeUrls`) from a
 * multi-media carousel post. If zero media items remain, deletes the entire post cleanly.
 */
// Delete 1 or multiple particular photos/videos from a multi-media post without deleting the rest
router.patch('/:postId/media', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const post = db.prepare('SELECT * FROM personal_posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });

  const currentItems = parseMediaItems(post);
  if (currentItems.length === 0) {
    return res.status(400).json({ error: 'Post has no media items to delete' });
  }

  const removeIndices = new Set(
    Array.isArray(req.body?.removeIndices) ? req.body.removeIndices.map(Number) : []
  );
  const removeUrls = new Set(
    Array.isArray(req.body?.removeUrls) ? req.body.removeUrls.map(String) : []
  );

  if (removeIndices.size === 0 && removeUrls.size === 0) {
    return res.status(400).json({ error: 'Select at least 1 photo/video to delete' });
  }

  const remaining = [];
  const removed = [];
  currentItems.forEach((item, idx) => {
    if (removeIndices.has(idx) || removeUrls.has(item.url)) {
      removed.push(item);
    } else {
      remaining.push(item);
    }
  });

  if (removed.length === 0) {
    return res.status(400).json({ error: 'No matching items found to remove' });
  }

  // If every item was removed, delete the parent post row as well
  if (remaining.length === 0) {
    db.prepare('DELETE FROM personal_posts WHERE id = ?').run(postId);
    removeUploadedFile(post.image_url);
    for (const item of removed) removeUploadedFile(item.url);
    return res.json({ deletedPost: true, message: 'All photos removed; post deleted.' });
  }

  // Promote the new first remaining item to cover image_url / media_type
  const nextImageUrl = remaining[0].url;
  const nextMediaType = remaining[0].mediaType || 'image';
  const nextJson = JSON.stringify(remaining);

  db.prepare(
    'UPDATE personal_posts SET image_url = ?, media_type = ?, media_items_json = ? WHERE id = ?'
  ).run(nextImageUrl, nextMediaType, nextJson, postId);

  for (const item of removed) {
    removeUploadedFile(item.url);
  }

  const updatedRow = db
    .prepare(
      `SELECT p.*, u.name AS creator_name, u.username AS creator_username,
              u.avatar_color AS creator_color, u.avatar_url AS creator_avatar,
              cu.id AS collab_user_id, cu.name AS collab_name, cu.username AS collab_username,
              cu.avatar_color AS collab_color, cu.avatar_url AS collab_avatar,
              (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS likes_count,
              (SELECT COUNT(*) FROM post_comments WHERE post_id = p.id) AS comments_count,
              EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = ?) AS liked_by_me
       FROM personal_posts p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN users cu ON cu.id = p.collaborator_id AND p.collab_status = 'accepted'
       WHERE p.id = ?`
    )
    .get(req.user.id, postId);

  res.json({
    deletedPost: false,
    removedCount: removed.length,
    post: formatPostRow(updatedRow),
  });
});

/**
 * GET /api/posts/:postId/view
 * Fetches a single post (e.g. opened from a shared DM/group card or tag notification) while
 * enforcing private-account access control (`owner_is_public`, owner/collab, or accepted friend).
 */
// View a shared or single post with strict public vs private account enforcement
router.get('/:postId/view', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const viewerId = req.user.id;
  const row = db
    .prepare(
      `SELECT p.*, u.name AS creator_name, u.username AS creator_username,
              u.avatar_color AS creator_color, u.avatar_url AS creator_avatar,
              u.is_public AS owner_is_public,
              cu.id AS collab_user_id, cu.name AS collab_name, cu.username AS collab_username,
              cu.avatar_color AS collab_color, cu.avatar_url AS collab_avatar,
              (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS likes_count,
              (SELECT COUNT(*) FROM post_comments WHERE post_id = p.id) AS comments_count,
              EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = ?) AS liked_by_me
       FROM personal_posts p
       JOIN users u ON u.id = p.user_id
       LEFT JOIN users cu ON cu.id = p.collaborator_id AND p.collab_status = 'accepted'
       WHERE p.id = ?`
    )
    .get(viewerId, postId);

  if (!row) {
    return res.status(404).json({ error: 'This post is no longer available.' });
  }

  const isOwnerOrCollab =
    row.user_id === viewerId || (row.collaborator_id === viewerId && row.collab_status === 'accepted');
  const isFriend = areAcceptedFriends(viewerId, row.user_id);

  // Privacy check: private account posts require friendship or ownership
  if (!row.owner_is_public && !isOwnerOrCollab && !isFriend) {
    return res.status(403).json({
      privateAccount: true,
      ownerId: row.user_id,
      ownerUsername: row.creator_username,
      ownerName: row.creator_name,
      error: `This account is private. Follow @${row.creator_username} to view this post.`,
    });
  }

  res.json({ post: formatPostRow(row) });
});

/**
 * POST /api/posts/:postId/share
 * Forwards a personal post (`media_kind = 'post_share'`) into a DM with an accepted friend
 * or into a Group Chat, emitting a real-time Socket.IO message event.
 */
// Share / forward any post to a DM or Group Chat
router.post('/:postId/share', authenticateToken, (req, res) => {
  const postId = Number(req.params.postId);
  const { targetType, targetId, note = '' } = req.body;
  const tid = Number(targetId);

  if (!['dm', 'group'].includes(targetType) || !tid) {
    return res.status(400).json({ error: 'Valid targetType (dm/group) and targetId are required' });
  }

  const post = db
    .prepare(
      `SELECT p.*, u.username AS owner_username, u.name AS owner_name, u.is_public AS owner_is_public
       FROM personal_posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.id = ?`
    )
    .get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found' });

  const cleanNote = String(note || '').trim().slice(0, 140);
  const label = cleanNote
    ? `Shared @${post.owner_username}'s post: ${cleanNote}`
    : `Shared @${post.owner_username}'s post`;
  const thumbUrl = post.image_url || '';
  const fileName = thumbUrl ? path.basename(thumbUrl) : 'post.jpg';

  if (targetType === 'dm') {
    if (!areAcceptedFriends(req.user.id, tid) && tid !== req.user.id) {
      return res.status(403).json({ error: 'You can only share posts with accepted friends' });
    }
    const result = db
      .prepare(
        `INSERT INTO direct_messages
         (sender_id, receiver_id, type, content, file_url, file_name, media_kind, shared_post_id, shared_story_owner_id, shared_story_owner_username)
         VALUES (?, ?, 'post_share', ?, ?, ?, 'post_share', ?, ?, ?)`
      )
      .run(req.user.id, tid, label, thumbUrl, fileName, post.id, post.user_id, post.owner_username);

    const savedMsg = db
      .prepare(
        `SELECT dm.*, u.name AS sender_name, u.avatar_color AS sender_color, u.avatar_url AS sender_avatar
         FROM direct_messages dm
         JOIN users u ON u.id = dm.sender_id
         WHERE dm.id = ?`
      )
      .get(result.lastInsertRowid);

    const io = req.app.get('io');
    if (io) io.to(getDmRoomId(req.user.id, tid)).emit('receive_dm', savedMsg);
    return res.status(201).json({ message: 'Post shared to DM!', dm: savedMsg });
  }

  if (!ensureGroupMember(tid, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const result = db
    .prepare(
      `INSERT INTO messages
       (group_id, sender_id, type, content, file_url, file_name, media_kind, shared_post_id, shared_story_owner_id, shared_story_owner_username)
       VALUES (?, ?, 'text', ?, ?, ?, 'post_share', ?, ?, ?)`
    )
    .run(tid, req.user.id, label, thumbUrl, fileName, post.id, post.user_id, post.owner_username);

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
  if (io) io.to(`group_${tid}`).emit('receive_message', savedMsg);
  return res.status(201).json({ message: 'Post shared to group!', groupMessage: savedMsg });
});

// =========================================================================
// 24-HOUR STORIES (FEED, CREATE, REPOST, MENTIONS, AUDIO, VIEWS, REACTIONS, REPLIES, COMMENTS)
// =========================================================================

/**
 * DELETE /api/posts/stories/:storyId
 * Deletes a story owned by the caller and cleans up its media file if unreferenced.
 */
// Delete own story
router.delete('/stories/:storyId', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });
  if (story.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });

  db.prepare('DELETE FROM stories WHERE id = ?').run(storyId);
  removeUploadedFile(story.image_url);
  res.json({ message: 'Story deleted' });
});

/**
 * GET /api/posts/stories/feed
 * Groups active (unexpired) stories by owner:
 * - Own stories always included.
 * - Friend public stories (`is_private = 0`) included for accepted friends.
 * - Close Friends stories (`is_private = 1`) included ONLY if caller is in `story_recipients`.
 * Also returns active `mentionedStories` where the caller was `@mentioned`.
 */
// List active stories (Public stories visible to friends, Close Friends stories visible ONLY to selected recipients!)
router.get('/stories/feed', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const rows = db
    .prepare(
      `SELECT s.*, u.name, u.username, u.avatar_color, u.avatar_url,
              (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id AND sv.viewer_id != s.user_id) AS views_count,
              (SELECT COUNT(*) FROM story_replies sr WHERE sr.story_id = s.id) AS replies_count,
              (SELECT COUNT(*) FROM story_comments sc WHERE sc.story_id = s.id) AS comments_count,
              (SELECT emoji FROM story_reactions sr WHERE sr.story_id = s.id AND sr.user_id = ?) AS my_reaction
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE datetime(s.expires_at) > datetime('now')
         AND (
           s.user_id = ?
           OR (
             s.is_private = 0
             AND s.user_id IN (
               SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
               FROM friendships
               WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
             )
           )
           OR (
             s.is_private = 1
             AND EXISTS (
               SELECT 1 FROM story_recipients sr WHERE sr.story_id = s.id AND sr.user_id = ?
             )
           )
         )
       ORDER BY s.id DESC`
    )
    .all(userId, userId, userId, userId, userId, userId);

  // Group stories by author and unshift so each author's items play oldest-to-newest
  const byUser = new Map();
  for (const row of rows) {
    if (!byUser.has(row.user_id)) {
      byUser.set(row.user_id, {
        userId: row.user_id,
        name: row.name,
        username: row.username,
        avatar_color: row.avatar_color,
        avatar_url: row.avatar_url,
        hasPrivateStory: false,
        items: [],
      });
    }
    const entry = byUser.get(row.user_id);
    if (row.is_private === 1) entry.hasPrivateStory = true;
    entry.items.unshift({
      id: row.id,
      image_url: row.image_url,
      media_type: row.media_type || 'image',
      caption: row.caption,
      filter: row.filter,
      is_private: row.is_private,
      song: row.song,
      song_preview_url: row.song_preview_url,
      song_start_sec: row.song_start_sec || 0,
      song_duration_sec: row.song_duration_sec || 15,
      media_transform: row.media_transform || '',
      comments_disabled: row.comments_disabled || 0,
      mentions_json: row.mentions_json || '',
      reposted_from_story_id: row.reposted_from_story_id || null,
      reposted_from_username: row.reposted_from_username || '',
      views_count: row.views_count || 0,
      replies_count: row.replies_count || 0,
      comments_count: row.comments_count || 0,
      my_reaction: row.my_reaction || '',
      created_at: row.created_at,
      expires_at: row.expires_at,
    });
  }

  const mentionedStories = db
    .prepare(
      `SELECT s.*, u.name, u.username, u.avatar_color, u.avatar_url
       FROM story_mentions sm
       JOIN stories s ON s.id = sm.story_id
       JOIN users u ON u.id = s.user_id
       WHERE sm.mentioned_user_id = ? AND s.user_id != ? AND datetime(s.expires_at) > datetime('now')
       ORDER BY sm.id DESC`
    )
    .all(userId, userId);

  res.json({ storyUsers: Array.from(byUser.values()), mentionedStories });
});

/**
 * POST /api/posts/stories
 * Publishes a 24-hour story (photo or video) or reposts a mentioned story (`repostStoryId`),
 * attaching optional Close Friends recipients (`story_recipients`), `@mentions` (which also
 * auto-deliver a `story_share` DM to mentioned accepted friends), music segment, and transform.
 */
// Post a story (Public or Close Friends / Private, supports Photo & Video, mentions, repost edits & comments_disabled)
router.post('/stories', authenticateToken, uploadPersonal.single('photo'), (req, res) => {
  let imageUrl = saveImageFromReq(req, 'story');
  let mediaType = detectMediaType(req);
  let repostedFromStoryId = null;
  let repostedFromUsername = '';

  // Support reposting a story the user was mentioned in (reuses source media if none re-uploaded)
  const reqRepostId = Number(req.body.repostStoryId) || 0;
  if (reqRepostId > 0) {
    const srcStory = db
      .prepare(
        `SELECT s.*, u.username AS owner_username
         FROM stories s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = ?`
      )
      .get(reqRepostId);
    if (!srcStory) {
      return res.status(404).json({ error: 'Original mentioned story not found' });
    }
    repostedFromStoryId = srcStory.id;
    repostedFromUsername = srcStory.owner_username;
    if (!imageUrl) {
      imageUrl = srcStory.image_url;
      mediaType = srcStory.media_type || 'image';
    }
  }

  if (!imageUrl) {
    return res.status(400).json({ error: 'Photo or video is required for story' });
  }
  const caption = (req.body.caption || '').trim();
  const filter = (req.body.filter || 'original').trim();
  const rawPriv = req.body.isPrivate;
  const isPrivate = rawPriv === true || rawPriv === 'true' || rawPriv === '1' || rawPriv === 1 ? 1 : 0;
  const commentsDisabled =
    req.body.commentsDisabled === true ||
    req.body.commentsDisabled === 'true' ||
    req.body.commentsDisabled === '1' ||
    req.body.commentsDisabled === 1
      ? 1
      : 0;
  // Parse recipientIds whether sent as JSON array, JSON string, or comma-separated string
  let recipientIds = [];
  if (Array.isArray(req.body.recipientIds)) {
    recipientIds = req.body.recipientIds.map(Number).filter(Boolean);
  } else if (typeof req.body.recipientIds === 'string' && req.body.recipientIds.trim()) {
    try {
      const parsed = JSON.parse(req.body.recipientIds);
      if (Array.isArray(parsed)) recipientIds = parsed.map(Number).filter(Boolean);
    } catch {
      recipientIds = req.body.recipientIds.split(',').map(Number).filter(Boolean);
    }
  }
  const song = (req.body.song || '').trim().slice(0, 80);
  const songPreviewUrl = (req.body.songPreviewUrl || '').trim().slice(0, 400);
  const songStartSec = Math.max(0, Math.min(1800, Number(req.body.songStartSec) || 0));
  const songDurationSec = Math.max(5, Math.min(300, Number(req.body.songDurationSec) || 15));
  const mediaTransform =
    typeof req.body.mediaTransform === 'string'
      ? req.body.mediaTransform.slice(0, 3000)
      : req.body.mediaTransform
      ? JSON.stringify(req.body.mediaTransform).slice(0, 3000)
      : '';

  // Validate and deduplicate tagged user mentions against the users table
  let parsedMentions = [];
  if (Array.isArray(req.body.mentions)) {
    parsedMentions = req.body.mentions;
  } else if (typeof req.body.mentions === 'string' && req.body.mentions.trim()) {
    try {
      const parsed = JSON.parse(req.body.mentions);
      if (Array.isArray(parsed)) parsedMentions = parsed;
    } catch {
      parsedMentions = [];
    }
  }
  const validMentions = [];
  const seenMentionIds = new Set();
  for (const m of parsedMentions) {
    const uid = Number(m?.id || m?.userId);
    if (!uid || uid === req.user.id || seenMentionIds.has(uid)) continue;
    const uRow = db.prepare('SELECT id, username, name FROM users WHERE id = ?').get(uid);
    if (uRow) {
      seenMentionIds.add(uid);
      validMentions.push({
        id: uRow.id,
        username: uRow.username,
        name: uRow.name,
        x: Number(m?.x) || 0,
        y: Number(m?.y) || 0,
      });
    }
  }
  const mentionsJson = validMentions.length > 0 ? JSON.stringify(validMentions).slice(0, 2000) : '';

  const result = db
    .prepare(
      `INSERT INTO stories
       (user_id, image_url, media_type, caption, filter, is_private, song, song_preview_url, song_start_sec, song_duration_sec, media_transform, comments_disabled, mentions_json, reposted_from_story_id, reposted_from_username, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+24 hours'))`
    )
    .run(
      req.user.id,
      imageUrl,
      mediaType,
      caption,
      filter,
      isPrivate,
      song,
      songPreviewUrl,
      songStartSec,
      songDurationSec,
      mediaTransform,
      commentsDisabled,
      mentionsJson,
      repostedFromStoryId,
      repostedFromUsername
    );

  const storyId = result.lastInsertRowid;
  if (isPrivate && recipientIds.length > 0) {
    const insertRec = db.prepare('INSERT OR IGNORE INTO story_recipients (story_id, user_id) VALUES (?, ?)');
    for (const rid of recipientIds) {
      insertRec.run(storyId, rid);
    }
  }

  // Record story_mentions rows and push real-time DM notifications to mentioned friends
  if (validMentions.length > 0) {
    const insertMention = db.prepare(
      'INSERT OR IGNORE INTO story_mentions (story_id, mentioned_user_id) VALUES (?, ?)'
    );
    const ownerUsername = req.user.username || 'friend';
    for (const m of validMentions) {
      insertMention.run(storyId, m.id);
      if (areAcceptedFriends(req.user.id, m.id)) {
        const label = `Shared @${ownerUsername}'s story (Mentioned you @${m.username})`;
        const dmRes = db
          .prepare(
            `INSERT INTO direct_messages
             (sender_id, receiver_id, type, content, file_url, file_name, shared_story_id, shared_story_owner_id, shared_story_owner_username)
             VALUES (?, ?, 'story_share', ?, ?, ?, ?, ?, ?)`
          )
          .run(
            req.user.id,
            m.id,
            label,
            imageUrl,
            path.basename(imageUrl || 'story.jpg'),
            storyId,
            req.user.id,
            ownerUsername
          );
        const savedDm = db
          .prepare(
            `SELECT dm.*, u.name AS sender_name, u.avatar_color AS sender_color, u.avatar_url AS sender_avatar
             FROM direct_messages dm
             JOIN users u ON u.id = dm.sender_id
             WHERE dm.id = ?`
          )
          .get(dmRes.lastInsertRowid);
        const io = req.app.get('io');
        if (io) io.to(getDmRoomId(req.user.id, m.id)).emit('receive_dm', savedDm);
      }
    }
  }

  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(storyId);
  res.status(201).json({ story });
});

/**
 * PATCH /api/posts/stories/:storyId/comments-toggle
 * Toggles `comments_disabled` on the owner's story.
 */
// Toggle comments off/on on own story
router.patch('/stories/:storyId/comments-toggle', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const story = db.prepare('SELECT id, user_id, comments_disabled FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });
  if (story.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });

  const next = story.comments_disabled ? 0 : 1;
  db.prepare('UPDATE stories SET comments_disabled = ? WHERE id = ?').run(next, storyId);
  res.json({ comments_disabled: next });
});

/**
 * POST /api/posts/stories/:storyId/mentions
 * Adds hidden post-publish mentions (`hidden: true`) to an already-live story and notifies
 * newly mentioned friends via DM without rendering visible `@` chips on the story canvas.
 */
// Post-publish hidden mentions (story owner adds mentions AFTER posting, without showing @name on story screen!)
router.post('/stories/:storyId/mentions', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });
  if (story.user_id !== req.user.id) return res.status(403).json({ error: 'Not allowed' });

  const userIds = Array.isArray(req.body?.userIds)
    ? [...new Set(req.body.userIds.map(Number).filter((id) => id && id !== req.user.id))]
    : [];
  if (!userIds.length) {
    return res.status(400).json({ error: 'Select at least 1 friend to mention' });
  }

  let existing = [];
  if (story.mentions_json) {
    try {
      const parsed = JSON.parse(story.mentions_json);
      if (Array.isArray(parsed)) existing = parsed;
    } catch {}
  }
  const existingSet = new Set(existing.map((m) => Number(m.id)));
  const insertMention = db.prepare(
    'INSERT OR IGNORE INTO story_mentions (story_id, mentioned_user_id) VALUES (?, ?)'
  );
  const ownerUsername = req.user.username || 'friend';
  let added = 0;

  for (const uid of userIds) {
    const uRow = db.prepare('SELECT id, username, name FROM users WHERE id = ?').get(uid);
    if (!uRow) continue;
    insertMention.run(storyId, uid);
    if (!existingSet.has(uid)) {
      existingSet.add(uid);
      existing.push({ id: uRow.id, username: uRow.username, name: uRow.name, hidden: true });
      added++;
      if (areAcceptedFriends(req.user.id, uid)) {
        const label = `Shared @${ownerUsername}'s story (Mentioned you @${uRow.username})`;
        const dmRes = db
          .prepare(
            `INSERT INTO direct_messages
             (sender_id, receiver_id, type, content, file_url, file_name, shared_story_id, shared_story_owner_id, shared_story_owner_username)
             VALUES (?, ?, 'story_share', ?, ?, ?, ?, ?, ?)`
          )
          .run(
            req.user.id,
            uid,
            label,
            story.image_url,
            path.basename(story.image_url || 'story.jpg'),
            storyId,
            req.user.id,
            ownerUsername
          );
        const savedDm = db
          .prepare(
            `SELECT dm.*, u.name AS sender_name, u.avatar_color AS sender_color, u.avatar_url AS sender_avatar
             FROM direct_messages dm
             JOIN users u ON u.id = dm.sender_id
             WHERE dm.id = ?`
          )
          .get(dmRes.lastInsertRowid);
        const io = req.app.get('io');
        if (io) io.to(getDmRoomId(req.user.id, uid)).emit('receive_dm', savedDm);
      }
    }
  }

  db.prepare('UPDATE stories SET mentions_json = ? WHERE id = ?').run(
    JSON.stringify(existing).slice(0, 2000),
    storyId
  );

  res.json({ message: added ? `Mentioned ${added} friend(s) secretly!` : 'Already mentioned', mentions: existing });
});

/**
 * POST /api/posts/audio
 * Uploads a custom device audio file via `uploadAudio` Multer middleware and returns its `/uploads/audio/...` URL.
 */
// Upload a full audio/song file from user's device for custom Story/Post music
router.post('/audio', authenticateToken, uploadAudio.single('audio'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Audio file is required' });
  }
  const audioUrl = `/uploads/audio/${req.file.filename}`;
  res.status(201).json({ audioUrl, fileName: req.file.originalname || 'Track' });
});

/**
 * POST /api/posts/stories/:storyId/view
 * Records a unique view in `story_views` (ignoring self-views by the story owner) and returns
 * the updated non-owner view count.
 */
// Record a story view (ignores self-views so owner view counts stay accurate)
router.post('/stories/:storyId/view', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const story = db.prepare('SELECT id, user_id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  if (story.user_id !== req.user.id) {
    db.prepare('INSERT OR IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)').run(
      storyId,
      req.user.id
    );
  }

  const viewsCount = db
    .prepare('SELECT COUNT(*) AS c FROM story_views WHERE story_id = ? AND viewer_id != ?')
    .get(storyId, story.user_id).c;
  res.json({ viewsCount });
});

/**
 * GET /api/posts/stories/:storyId/views
 * Owner-only endpoint returning the list of viewers (with any emoji reactions) and direct replies.
 */
// Get story viewers list, emoji reactions, and replies (owner only)
router.get('/stories/:storyId/views', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const story = db.prepare('SELECT id, user_id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });
  if (story.user_id !== req.user.id) return res.status(403).json({ error: 'Only story owner can view seen list' });

  const viewers = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.avatar_color, u.avatar_url, sv.viewed_at,
              sr.emoji AS reaction_emoji
       FROM story_views sv
       JOIN users u ON u.id = sv.viewer_id
       LEFT JOIN story_reactions sr ON sr.story_id = sv.story_id AND sr.user_id = sv.viewer_id
       WHERE sv.story_id = ? AND sv.viewer_id != ?
       ORDER BY sv.id DESC`
    )
    .all(storyId, req.user.id);

  const replies = db
    .prepare(
      `SELECT r.id, r.text, r.created_at, u.id AS user_id, u.name, u.username, u.avatar_color, u.avatar_url
       FROM story_replies r
       JOIN users u ON u.id = r.user_id
       WHERE r.story_id = ?
       ORDER BY r.id DESC`
    )
    .all(storyId);

  res.json({ viewsCount: viewers.length, viewers, repliesCount: replies.length, replies });
});

/**
 * Inserts a direct message from a story reaction or reply and pushes it live over Socket.IO
 * to the 1-on-1 DM room between `senderId` and `receiverId`.
 *
 * @param {import('express').Request} req
 * @param {number} senderId
 * @param {number} receiverId
 * @param {string} content
 * @returns {object} Saved direct message row.
 */
// Helper to push story reaction/reply into DM chat cleanly
function dispatchStoryDm(req, senderId, receiverId, content) {
  const result = db
    .prepare('INSERT INTO direct_messages (sender_id, receiver_id, content) VALUES (?, ?, ?)')
    .run(senderId, receiverId, content);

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
    io.to(getDmRoomId(senderId, receiverId)).emit('receive_dm', savedMsg);
  }
  return savedMsg;
}

/**
 * POST /api/posts/stories/:storyId/react
 * Upserts (or toggles off when `toggle: true` with matching emoji) the viewer's emoji
 * reaction on a story, auto-records a story view, and notifies the story owner via DM.
 */
// React / Like a story with an emoji (supports toggle on/off and auto-records story view)
router.post('/stories/:storyId/react', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const emoji = (req.body?.emoji || '❤️').trim().slice(0, 12);
  const toggle = Boolean(req.body?.toggle);
  const story = db.prepare('SELECT id, user_id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  if (story.user_id !== req.user.id) {
    db.prepare('INSERT OR IGNORE INTO story_views (story_id, viewer_id) VALUES (?, ?)').run(
      storyId,
      req.user.id
    );
  }

  const existing = db
    .prepare('SELECT id, emoji FROM story_reactions WHERE story_id = ? AND user_id = ?')
    .get(storyId, req.user.id);

  if (toggle && existing && existing.emoji === emoji) {
    db.prepare('DELETE FROM story_reactions WHERE id = ?').run(existing.id);
    return res.json({ emoji: '', liked: false, message: 'Like removed' });
  }

  db.prepare(
    `INSERT INTO story_reactions (story_id, user_id, emoji)
     VALUES (?, ?, ?)
     ON CONFLICT(story_id, user_id) DO UPDATE SET emoji = excluded.emoji, created_at = datetime('now')`
  ).run(storyId, req.user.id, emoji);

  if (story.user_id !== req.user.id) {
    dispatchStoryDm(req, req.user.id, story.user_id, `Reacted ${emoji} to your story`);
  }

  res.json({ emoji, liked: true, message: 'Reaction sent!' });
});

/**
 * POST /api/posts/stories/:storyId/reply
 * Saves a private story reply to `story_replies` and delivers it to the story owner's DM thread.
 */
// Reply to a story with text (saves to story_replies + sends directly to owner's DM)
router.post('/stories/:storyId/reply', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const text = (req.body?.text || '').trim();
  if (!text) return res.status(400).json({ error: 'Reply text is required' });

  const story = db.prepare('SELECT id, user_id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });
  if (story.user_id === req.user.id) {
    return res.status(400).json({ error: 'You cannot reply to your own story' });
  }

  db.prepare('INSERT INTO story_replies (story_id, user_id, text) VALUES (?, ?, ?)').run(
    storyId,
    req.user.id,
    text
  );

  const savedMsg = dispatchStoryDm(req, req.user.id, story.user_id, `Replied to your story: ${text}`);
  res.status(201).json({ message: 'Reply sent!', dm: savedMsg });
});

/**
 * GET /api/posts/stories/:storyId/comments
 * Lists public comments on a story in chronological order.
 */
// Public story comments (visible to everyone who can view the story, like IG story comments)
router.get('/stories/:storyId/comments', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const story = db.prepare('SELECT id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  const comments = db
    .prepare(
      `SELECT c.id, c.story_id, c.user_id, c.text, c.created_at,
              u.name, u.username, u.avatar_color, u.avatar_url
       FROM story_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.story_id = ?
       ORDER BY c.id ASC`
    )
    .all(storyId);

  res.json({ comments });
});

/**
 * POST /api/posts/stories/:storyId/comments
 * Adds a public comment to a story (if `comments_disabled === 0`) and records `@mention` notifications.
 */
router.post('/stories/:storyId/comments', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const text = (req.body?.text || '').trim().slice(0, 280);
  if (!text) return res.status(400).json({ error: 'Comment text is required' });

  const story = db.prepare('SELECT id, comments_disabled FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });
  if (story.comments_disabled === 1) {
    return res.status(403).json({ error: 'Comments are turned off for this story' });
  }

  const result = db
    .prepare('INSERT INTO story_comments (story_id, user_id, text) VALUES (?, ?, ?)')
    .run(storyId, req.user.id, text);

  recordCommentTagNotifications(req.user.id, 'story_comment_tag', storyId, text);

  const comment = db
    .prepare(
      `SELECT c.id, c.story_id, c.user_id, c.text, c.created_at,
              u.name, u.username, u.avatar_color, u.avatar_url
       FROM story_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = ?`
    )
    .get(result.lastInsertRowid);

  res.status(201).json({ comment });
});

/**
 * DELETE /api/posts/stories/:storyId/comments/:commentId
 * Deletes a story comment; permitted for either the comment author or the story owner.
 */
router.delete('/stories/:storyId/comments/:commentId', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const commentId = Number(req.params.commentId);
  const story = db.prepare('SELECT id, user_id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  const comment = db
    .prepare('SELECT id, user_id FROM story_comments WHERE id = ? AND story_id = ?')
    .get(commentId, storyId);
  if (!comment) return res.status(404).json({ error: 'Comment not found' });

  if (comment.user_id !== req.user.id && story.user_id !== req.user.id) {
    return res.status(403).json({ error: 'Not allowed to delete this comment' });
  }

  db.prepare('DELETE FROM story_comments WHERE id = ?').run(commentId);
  res.json({ message: 'Comment deleted' });
});

/**
 * Evaluates full access control for a single story opened via share link or notification:
 * 1. Existence check -> 404.
 * 2. Friendship check (`areAcceptedFriends`) -> 403 `notFriend`.
 * 3. Close Friends (`is_private === 1`) recipient list check -> 403 `closeFriendsOnly`.
 * 4. 24-hour expiration check -> 410 `expired`.
 *
 * @param {object|undefined} story
 * @param {number} viewerId
 * @returns {{ status: number, body: object }}
 */
// Helper to check & return a single shared story by row
function inspectStoryAccess(story, viewerId) {
  if (!story) {
    return { status: 404, body: { error: 'Story not found or was deleted.' } };
  }

  if (story.user_id !== viewerId) {
    if (!areAcceptedFriends(viewerId, story.user_id)) {
      return {
        status: 403,
        body: {
          error: `You can't see this story because you didn't follow @${story.username} (User ID: ${story.user_id}).`,
          notFriend: true,
          ownerId: story.user_id,
          ownerUsername: story.username,
          ownerName: story.name,
        },
      };
    }

    if (story.is_private === 1) {
      const allowed = db
        .prepare('SELECT 1 FROM story_recipients WHERE story_id = ? AND user_id = ?')
        .get(story.id, viewerId);
      if (!allowed) {
        return {
          status: 403,
          body: {
            error: `This is a Close Friends story by @${story.username}.`,
            closeFriendsOnly: true,
            ownerId: story.user_id,
            ownerUsername: story.username,
            ownerName: story.name,
          },
        };
      }
    }
  }

  const activeCheck = db
    .prepare("SELECT 1 AS ok FROM stories WHERE id = ? AND datetime(expires_at) > datetime('now')")
    .get(story.id);
  if (!activeCheck) {
    return { status: 410, body: { error: 'This story has expired after 24 hours.', expired: true } };
  }

  return {
    status: 200,
    body: {
      story,
      storyUser: {
        userId: story.user_id,
        name: story.name,
        username: story.username,
        avatar_color: story.avatar_color,
        avatar_url: story.avatar_url,
        items: [story],
      },
    },
  };
}

/**
 * GET /api/posts/stories/resolve?ownerUsername=...&fileUrl=...
 * Fallback resolver for older forwarded story messages that lack `shared_story_id`,
 * enforcing the same friend/Close-Friends/expiration checks via `inspectStoryAccess`.
 */
// Resolve a shared story by legacy fileUrl/ownerUsername (fallback for older forwarded messages)
router.get('/stories/resolve', authenticateToken, (req, res) => {
  const viewerId = req.user.id;
  const ownerUsername = String(req.query.ownerUsername || '').trim();
  const fileUrl = String(req.query.fileUrl || '').trim();

  let story = null;
  if (fileUrl) {
    story = db
      .prepare(
        `SELECT s.*, u.name, u.username, u.avatar_color, u.avatar_url,
                (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id AND sv.viewer_id != s.user_id) AS views_count,
                (SELECT COUNT(*) FROM story_replies sr WHERE sr.story_id = s.id) AS replies_count,
                (SELECT COUNT(*) FROM story_comments sc WHERE sc.story_id = s.id) AS comments_count,
                (SELECT emoji FROM story_reactions sr WHERE sr.story_id = s.id AND sr.user_id = ?) AS my_reaction
         FROM stories s
         JOIN users u ON u.id = s.user_id
         WHERE s.image_url = ?
         ORDER BY s.id DESC LIMIT 1`
      )
      .get(viewerId, fileUrl);
  }

  if (!story && ownerUsername) {
    const owner = db
      .prepare('SELECT id, name, username FROM users WHERE LOWER(username) = LOWER(?)')
      .get(ownerUsername);
    if (owner && owner.id !== viewerId && !areAcceptedFriends(viewerId, owner.id)) {
      return res.status(403).json({
        error: `You can't see this story because you didn't follow @${owner.username} (User ID: ${owner.id}).`,
        notFriend: true,
        ownerId: owner.id,
        ownerUsername: owner.username,
        ownerName: owner.name,
      });
    }
    return res.status(404).json({ error: 'This shared story is no longer available.' });
  }

  const checked = inspectStoryAccess(story, viewerId);
  return res.status(checked.status).json(checked.body);
});

/**
 * GET /api/posts/stories/:storyId
 * Fetches a single story by ID with strict privacy, Close Friends, and expiration enforcement.
 */
// Fetch a single forwarded/shared story with strict friend/privacy check
router.get('/stories/:storyId', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  if (!Number.isSafeInteger(storyId) || storyId <= 0) {
    return res.status(400).json({ error: 'Valid storyId is required' });
  }
  const viewerId = req.user.id;
  const story = db
    .prepare(
      `SELECT s.*, u.name, u.username, u.avatar_color, u.avatar_url,
              (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id AND sv.viewer_id != s.user_id) AS views_count,
              (SELECT COUNT(*) FROM story_replies sr WHERE sr.story_id = s.id) AS replies_count,
              (SELECT COUNT(*) FROM story_comments sc WHERE sc.story_id = s.id) AS comments_count,
              (SELECT emoji FROM story_reactions sr WHERE sr.story_id = s.id AND sr.user_id = ?) AS my_reaction
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`
    )
    .get(viewerId, storyId);

  const checked = inspectStoryAccess(story, viewerId);
  return res.status(checked.status).json(checked.body);
});

/**
 * POST /api/posts/stories/:storyId/share
 * Forwards a story (`type = 'story_share'`) into a DM with an accepted friend or into a
 * Group Chat where the caller is a member, broadcasting in real time via Socket.IO.
 */
// Forward / Share a story to a friend (DM) or group chat like Instagram
router.post('/stories/:storyId/share', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const { targetType, targetId, note = '' } = req.body;
  const tid = Number(targetId);

  if (!['dm', 'group'].includes(targetType) || !tid) {
    return res.status(400).json({ error: 'Valid targetType (dm/group) and targetId are required' });
  }

  const story = db
    .prepare(
      `SELECT s.*, u.username AS owner_username, u.name AS owner_name
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ?`
    )
    .get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  const cleanNote = String(note || '').trim().slice(0, 140);
  const label = cleanNote
    ? `Shared @${story.owner_username}'s story: ${cleanNote}`
    : `Shared @${story.owner_username}'s story`;
  const fileName = path.basename(story.image_url || '') || (story.media_type === 'video' ? 'story.mp4' : 'story.jpg');

  if (targetType === 'dm') {
    if (!areAcceptedFriends(req.user.id, tid) && tid !== req.user.id) {
      return res.status(403).json({ error: 'You can only share stories with accepted friends' });
    }
    const result = db
      .prepare(
        `INSERT INTO direct_messages
         (sender_id, receiver_id, type, content, file_url, file_name, shared_story_id, shared_story_owner_id, shared_story_owner_username)
         VALUES (?, ?, 'story_share', ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user.id,
        tid,
        label,
        story.image_url,
        fileName,
        story.id,
        story.user_id,
        story.owner_username
      );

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
      io.to(getDmRoomId(req.user.id, tid)).emit('receive_dm', savedMsg);
    }
    return res.status(201).json({ message: 'Story shared to DM!', dm: savedMsg });
  }

  if (!ensureGroupMember(tid, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const result = db
    .prepare(
      `INSERT INTO messages
       (group_id, sender_id, type, content, file_url, file_name, shared_story_id, shared_story_owner_id, shared_story_owner_username)
       VALUES (?, ?, 'story_share', ?, ?, ?, ?, ?, ?)`
    )
    .run(
      tid,
      req.user.id,
      label,
      story.image_url,
      fileName,
      story.id,
      story.user_id,
      story.owner_username
    );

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
    io.to(`group_${tid}`).emit('receive_message', savedMsg);
  }
  return res.status(201).json({ message: 'Story shared to group!', groupMessage: savedMsg });
});

export default router;
