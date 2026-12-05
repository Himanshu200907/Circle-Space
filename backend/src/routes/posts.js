import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { getDmRoomId, areAcceptedFriends } from './dm.js';
import { ensureGroupMember } from './groups.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const postsDir = path.join(__dirname, '..', '..', 'uploads', 'personal');
const audioDir = path.join(__dirname, '..', '..', 'uploads', 'audio');
fs.mkdirSync(postsDir, { recursive: true });
fs.mkdirSync(audioDir, { recursive: true });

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

function removeUploadedFile(mediaUrl) {
  if (!mediaUrl || !mediaUrl.startsWith('/uploads/')) return;
  const targetPath = path.join(__dirname, '..', '..', mediaUrl);
  if (fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // ignore cleanup error
    }
  }
}

function detectFileMediaType(file) {
  if (file?.mimetype?.startsWith('video/')) return 'video';
  const name = file?.originalname || '';
  if (/\.(mp4|mov|m4v|webm|3gp)$/i.test(name)) return 'video';
  return 'image';
}

function detectMediaType(req) {
  if (req.body?.mediaType === 'video') return 'video';
  return detectFileMediaType(req.file);
}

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

function formatPostRow(row) {
  return { ...row, media_items: parseMediaItems(row) };
}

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

// Home Feed: personal posts from me, accepted friends, and public accounts
router.get('/feed', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const rows = db
    .prepare(
      `SELECT p.*, u.name AS creator_name, u.username AS creator_username,
              u.avatar_color AS creator_color, u.avatar_url AS creator_avatar,
              (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS likes_count,
              EXISTS(SELECT 1 FROM post_likes WHERE post_id = p.id AND user_id = ?) AS liked_by_me
       FROM personal_posts p
       JOIN users u ON u.id = p.user_id
       WHERE u.is_public = 1
          OR p.user_id = ?
          OR p.user_id IN (
            SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
            FROM friendships
            WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
          )
       ORDER BY p.id DESC
       LIMIT 60`
    )
    .all(userId, userId, userId, userId, userId);

  res.json({ posts: rows.map(formatPostRow) });
});

// Get current user's personal posts & active 24h stories
router.get('/me', authenticateToken, (req, res) => {
  const posts = db
    .prepare(
      `SELECT p.*,
         (SELECT COUNT(*) FROM post_likes WHERE post_id = p.id) AS likes_count
       FROM personal_posts p WHERE p.user_id = ? ORDER BY p.id DESC`
    )
    .all(req.user.id)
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

    const imageUrl = mediaItems[0]?.url || '';
    const mediaType = mediaItems[0]?.mediaType || 'image';
    const mediaItemsJson = mediaItems.length > 0 ? JSON.stringify(mediaItems) : '';
    const caption = (req.body.caption || '').trim();
    const filter = (req.body.filter || 'original').trim();
    const postType = req.body.postType === 'blog' ? 'blog' : 'photo';
    const song = (req.body.song || '').trim().slice(0, 80);
    const songPreviewUrl = (req.body.songPreviewUrl || '').trim().slice(0, 400);
    const songStartSec = Math.max(0, Math.min(1800, Number(req.body.songStartSec) || 0));
    const songDurationSec = Math.max(5, Math.min(90, Number(req.body.songDurationSec) || 15));
    const mediaTransform =
      typeof req.body.mediaTransform === 'string'
        ? req.body.mediaTransform.slice(0, 4000)
        : req.body.mediaTransform
        ? JSON.stringify(req.body.mediaTransform).slice(0, 4000)
        : '';

    if (!imageUrl && !caption) {
      return res.status(400).json({ error: 'Please add a photo/video or write a caption' });
    }

    const result = db
      .prepare(
        `INSERT INTO personal_posts
         (user_id, image_url, media_type, media_items_json, caption, filter, post_type, song, song_preview_url, song_start_sec, song_duration_sec, media_transform)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        mediaTransform
      );

    const post = db.prepare('SELECT * FROM personal_posts WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json({ post: formatPostRow(post) });
  }
);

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
      views_count: row.views_count || 0,
      replies_count: row.replies_count || 0,
      comments_count: row.comments_count || 0,
      my_reaction: row.my_reaction || '',
      created_at: row.created_at,
      expires_at: row.expires_at,
    });
  }

  res.json({ storyUsers: Array.from(byUser.values()) });
});

// Post a story (Public or Close Friends / Private, supports Photo & Video + optional song)
router.post('/stories', authenticateToken, uploadPersonal.single('photo'), (req, res) => {
  const imageUrl = saveImageFromReq(req, 'story');
  if (!imageUrl) {
    return res.status(400).json({ error: 'Photo or video is required for story' });
  }
  const mediaType = detectMediaType(req);
  const caption = (req.body.caption || '').trim();
  const filter = (req.body.filter || 'original').trim();
  const rawPriv = req.body.isPrivate;
  const isPrivate = rawPriv === true || rawPriv === 'true' || rawPriv === '1' || rawPriv === 1 ? 1 : 0;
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
  const songDurationSec = Math.max(5, Math.min(90, Number(req.body.songDurationSec) || 15));
  const mediaTransform =
    typeof req.body.mediaTransform === 'string'
      ? req.body.mediaTransform.slice(0, 2000)
      : req.body.mediaTransform
      ? JSON.stringify(req.body.mediaTransform).slice(0, 2000)
      : '';

  const result = db
    .prepare(
      `INSERT INTO stories (user_id, image_url, media_type, caption, filter, is_private, song, song_preview_url, song_start_sec, song_duration_sec, media_transform, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+24 hours'))`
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
      mediaTransform
    );

  const storyId = result.lastInsertRowid;
  if (isPrivate && recipientIds.length > 0) {
    const insertRec = db.prepare('INSERT OR IGNORE INTO story_recipients (story_id, user_id) VALUES (?, ?)');
    for (const rid of recipientIds) {
      insertRec.run(storyId, rid);
    }
  }

  const story = db.prepare('SELECT * FROM stories WHERE id = ?').get(storyId);
  res.status(201).json({ story });
});

// Upload a full audio/song file from user's device for custom Story/Post music
router.post('/audio', authenticateToken, uploadAudio.single('audio'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Audio file is required' });
  }
  const audioUrl = `/uploads/audio/${req.file.filename}`;
  res.status(201).json({ audioUrl, fileName: req.file.originalname || 'Track' });
});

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

// React to a story with an emoji (records reaction + notifies owner in DM)
router.post('/stories/:storyId/react', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const emoji = (req.body?.emoji || '❤️').trim().slice(0, 12);
  const story = db.prepare('SELECT id, user_id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  db.prepare(
    `INSERT INTO story_reactions (story_id, user_id, emoji)
     VALUES (?, ?, ?)
     ON CONFLICT(story_id, user_id) DO UPDATE SET emoji = excluded.emoji, created_at = datetime('now')`
  ).run(storyId, req.user.id, emoji);

  if (story.user_id !== req.user.id) {
    dispatchStoryDm(req, req.user.id, story.user_id, `Reacted ${emoji} to your story`);
  }

  res.json({ emoji, message: 'Reaction sent!' });
});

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

router.post('/stories/:storyId/comments', authenticateToken, (req, res) => {
  const storyId = Number(req.params.storyId);
  const text = (req.body?.text || '').trim().slice(0, 280);
  if (!text) return res.status(400).json({ error: 'Comment text is required' });

  const story = db.prepare('SELECT id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found' });

  const result = db
    .prepare('INSERT INTO story_comments (story_id, user_id, text) VALUES (?, ?, ?)')
    .run(storyId, req.user.id, text);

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
