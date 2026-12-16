// HINGLISH SUMMARY (DB-A + DB-B): Ye poore app ka akela SQLite database engine hai (Node 24 built-in node:sqlite) — yahin 29 tables, WAL mode, Foreign Keys (ON DELETE CASCADE) aur 15 fast search indexes bante hain.
// Agar cloud database khali ho (jaise Render redeploy par), to seedDemoNpcs() function automatically 8 demo public/private accounts, stories, posts aur mutual friendships bhar deta hai.

/**
 * @fileoverview SQLite Database Initialization, Schema Definition, Migrations, Indexes & Demo Seeding
 *
 * Purpose:
 *   Configures the embedded `node:sqlite` (`DatabaseSync`) instance backed by `circlespace.db`,
 *   enforces relational integrity (foreign keys) and write concurrency (WAL mode), creates all
 *   core relational tables, applies idempotent column migrations, builds query indexes, and
 *   seeds demo NPC accounts when the database is empty.
 *
 * Layer / Owner:
 *   Data Access Layer (Backend Persistence) — imported across all route modules and `server.js`.
 *
 * Key Tables & Symbols:
 *   - Core Identity & Social Graph: `users`, `friendships`, `user_follows`
 *   - Groups & Real-time Collaboration: `groups`, `group_members`, `messages`, `photos`,
 *     `photo_reactions`, `plans`, `plan_rsvps`, `polls`, `poll_votes`, `group_read_state`
 *   - Direct Messaging: `direct_messages`, `dm_conversation_settings`, `dm_read_state`
 *   - Personal Feed, Stories & Notifications: `personal_posts`, `post_likes`, `post_comments`,
 *     `post_comment_likes`, `stories`, `story_recipients`, `story_views`, `story_reactions`,
 *     `story_replies`, `story_comments`, `story_mentions`, `tag_notifications`, `stickers`
 *   - Exported Symbols: `seedDemoNpcs(targetDb)`, default export `db` (`DatabaseSync`)
 *
 * Step-by-Step Initialization Flow:
 *   1. Resolve `__dirname` and open/create `circlespace.db` via `DatabaseSync`.
 *   2. Enable `PRAGMA foreign_keys = ON` (cascade deletes) and `PRAGMA journal_mode = WAL`.
 *   3. Execute `CREATE TABLE IF NOT EXISTS` DDL for all 27 application tables.
 *   4. Run incremental `ALTER TABLE ... ADD COLUMN` migrations inside a try/catch loop.
 *   5. Create B-tree performance indexes (`CREATE INDEX IF NOT EXISTS`) on hot lookup columns.
 *   6. Invoke `seedDemoNpcs(db)` once on startup if `users` table has 0 rows.
 */

import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolve ESM directory path and open the persistent SQLite database file
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, '..', 'circlespace.db');

const db = new DatabaseSync(dbPath);

// Enable foreign keys and WAL mode for better concurrency
// - foreign_keys = ON ensures ON DELETE CASCADE automatically cleans up child rows
// - journal_mode = WAL allows concurrent reads while writes are occurring
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

/**
 * Core Schema Initialization (27 tables across 4 domains):
 *   1. Identity & Social Graph: `users`, `friendships`, `user_follows`
 *      - Friendships support directional pending requests and mutual accepted friendships.
 *      - `user_follows` stores one-way public-account follows.
 *   2. Private Group Spaces: `groups`, `group_members`, `messages`, `photos`, `photo_reactions`,
 *      `plans`, `plan_rsvps`, `polls`, `poll_votes`, `group_read_state`
 *      - `group_members` enforces role-based membership (`admin` / `member`) with UNIQUE(group_id, user_id).
 *      - All child artifacts cascade-delete when a group or user is removed.
 *   3. Direct Messaging: `direct_messages`, `dm_conversation_settings`, `dm_read_state`
 *      - `dm_conversation_settings` normalizes pair order via `(user_low_id, user_high_id)`.
 *   4. Personal Posts, 24h Stories & Stickers: `personal_posts`, `stories`, `post_likes`,
 *      `story_recipients`, `story_views`, `story_reactions`, `story_replies`, `story_comments`,
 *      `story_mentions`, `post_comments`, `tag_notifications`, `stickers`, `post_comment_likes`
 *      - Stories default to 24-hour expiration (`datetime('now', '+24 hours')`).
 *      - `story_recipients` restricts Close Friends (`is_private = 1`) stories to selected viewers.
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    avatar_color TEXT NOT NULL DEFAULT '#6366F1',
    invite_code TEXT NOT NULL UNIQUE,
    subscription_tier TEXT NOT NULL DEFAULT 'free' CHECK(subscription_tier IN ('free', 'pro')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS friendships (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requester_id INTEGER NOT NULL,
    addressee_id INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending', 'accepted', 'rejected')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(requester_id, addressee_id),
    FOREIGN KEY(requester_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(addressee_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Friends',
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS group_members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK(role IN ('admin', 'member')),
    joined_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(group_id, user_id),
    FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL,
    sender_id INTEGER NOT NULL,
    type TEXT NOT NULL DEFAULT 'text' CHECK(type IN ('text', 'voice')),
    content TEXT NOT NULL,
    duration_sec INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE,
    FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL,
    uploaded_by INTEGER NOT NULL,
    image_url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE,
    FOREIGN KEY(uploaded_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS photo_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    photo_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    emoji TEXT NOT NULL DEFAULT '❤️',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(photo_id, user_id, emoji),
    FOREIGN KEY(photo_id) REFERENCES photos(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL,
    created_by INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    event_date TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE,
    FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS plan_rsvps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plan_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('yes', 'no', 'maybe')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(plan_id, user_id),
    FOREIGN KEY(plan_id) REFERENCES plans(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS direct_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    receiver_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(receiver_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS dm_conversation_settings (
    user_low_id INTEGER NOT NULL,
    user_high_id INTEGER NOT NULL,
    chat_bg_url TEXT NOT NULL DEFAULT '',
    PRIMARY KEY(user_low_id, user_high_id),
    FOREIGN KEY(user_low_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(user_high_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS polls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_id INTEGER NOT NULL,
    created_by INTEGER NOT NULL,
    question TEXT NOT NULL,
    options_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE,
    FOREIGN KEY(created_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS poll_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poll_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    option_index INTEGER NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(poll_id, user_id),
    FOREIGN KEY(poll_id) REFERENCES polls(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS personal_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    image_url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    filter TEXT NOT NULL DEFAULT 'original',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS stories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    image_url TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    filter TEXT NOT NULL DEFAULT 'original',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT NOT NULL DEFAULT (datetime('now', '+24 hours')),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS post_likes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(post_id, user_id),
    FOREIGN KEY(post_id) REFERENCES personal_posts(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS story_recipients (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    UNIQUE(story_id, user_id),
    FOREIGN KEY(story_id) REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS story_views (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL,
    viewer_id INTEGER NOT NULL,
    viewed_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(story_id, viewer_id),
    FOREIGN KEY(story_id) REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY(viewer_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS story_reactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    emoji TEXT NOT NULL DEFAULT '❤️',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(story_id, user_id),
    FOREIGN KEY(story_id) REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS story_replies (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(story_id) REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS story_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(story_id) REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS story_mentions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    story_id INTEGER NOT NULL,
    mentioned_user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(story_id, mentioned_user_id),
    FOREIGN KEY(story_id) REFERENCES stories(id) ON DELETE CASCADE,
    FOREIGN KEY(mentioned_user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS post_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(post_id) REFERENCES personal_posts(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS dm_read_state (
    user_id INTEGER NOT NULL,
    peer_id INTEGER NOT NULL,
    last_read_msg_id INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(user_id, peer_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(peer_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS group_read_state (
    user_id INTEGER NOT NULL,
    group_id INTEGER NOT NULL,
    last_read_msg_id INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(user_id, group_id),
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(group_id) REFERENCES groups(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tag_notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_user_id INTEGER NOT NULL,
    actor_id INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'post_comment_tag',
    ref_id INTEGER NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(target_user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(actor_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS stickers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    creator_id INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL DEFAULT '',
    frame_style TEXT NOT NULL DEFAULT 'circle',
    overlay_text TEXT NOT NULL DEFAULT '',
    badge_emoji TEXT NOT NULL DEFAULT '',
    is_shared INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY(creator_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS post_comment_likes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    comment_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(comment_id, user_id),
    FOREIGN KEY(comment_id) REFERENCES post_comments(id) ON DELETE CASCADE,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS user_follows (
    follower_id INTEGER NOT NULL,
    following_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY(follower_id, following_id),
    FOREIGN KEY(follower_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(following_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

// =========================================================================
// INCREMENTAL SCHEMA MIGRATIONS (IDEMPOTENT COLUMN ADDITIONS)
// =========================================================================
// Safe incremental migrations for existing databases:
//   - Profile enhancements: avatar_url, bio, birthday, status_text, auth_provider, is_public, profile_song*
//   - Group streaks & themes: avatar_url, streak_count, last_photo_date, chat_bg_url
//   - Rich media, audio trim & transform metadata on stories/posts: media_type, song_*, media_items_json, media_transform
//   - Shared items, locations, stickers & threaded comments in DMs/group chats/posts
const migrations = [
  "ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN birthday TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN status_text TEXT NOT NULL DEFAULT 'Active'",
  "ALTER TABLE groups ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE groups ADD COLUMN streak_count INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE groups ADD COLUMN last_photo_date TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE photos ADD COLUMN filter TEXT NOT NULL DEFAULT 'original'",
  "ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'email'",
  "ALTER TABLE groups ADD COLUMN chat_bg_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE plans ADD COLUMN event_timestamp TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE plans ADD COLUMN alarm_enabled INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE users ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE users ADD COLUMN profile_song TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE personal_posts ADD COLUMN post_type TEXT NOT NULL DEFAULT 'photo'",
  "ALTER TABLE personal_posts ADD COLUMN song TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE messages ADD COLUMN file_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE messages ADD COLUMN file_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE stories ADD COLUMN song TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN song_preview_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE personal_posts ADD COLUMN song_preview_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE users ADD COLUMN profile_song_preview TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE messages ADD COLUMN location_lat REAL",
  "ALTER TABLE messages ADD COLUMN location_lng REAL",
  "ALTER TABLE messages ADD COLUMN location_label TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE direct_messages ADD COLUMN type TEXT NOT NULL DEFAULT 'text'",
  "ALTER TABLE direct_messages ADD COLUMN duration_sec INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE direct_messages ADD COLUMN file_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE direct_messages ADD COLUMN file_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE direct_messages ADD COLUMN location_lat REAL",
  "ALTER TABLE direct_messages ADD COLUMN location_lng REAL",
  "ALTER TABLE direct_messages ADD COLUMN location_label TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN media_type TEXT NOT NULL DEFAULT 'image'",
  "ALTER TABLE personal_posts ADD COLUMN media_type TEXT NOT NULL DEFAULT 'image'",
  "ALTER TABLE stories ADD COLUMN song_start_sec INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE stories ADD COLUMN song_duration_sec INTEGER NOT NULL DEFAULT 15",
  "ALTER TABLE stories ADD COLUMN media_transform TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE personal_posts ADD COLUMN song_start_sec INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE personal_posts ADD COLUMN song_duration_sec INTEGER NOT NULL DEFAULT 15",
  "ALTER TABLE personal_posts ADD COLUMN media_items_json TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE personal_posts ADD COLUMN media_transform TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE direct_messages ADD COLUMN shared_story_id INTEGER",
  "ALTER TABLE direct_messages ADD COLUMN shared_story_owner_id INTEGER",
  "ALTER TABLE direct_messages ADD COLUMN shared_story_owner_username TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE messages ADD COLUMN shared_story_id INTEGER",
  "ALTER TABLE messages ADD COLUMN shared_story_owner_id INTEGER",
  "ALTER TABLE messages ADD COLUMN shared_story_owner_username TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN comments_disabled INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE stories ADD COLUMN mentions_json TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE stories ADD COLUMN reposted_from_story_id INTEGER",
  "ALTER TABLE stories ADD COLUMN reposted_from_username TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE personal_posts ADD COLUMN comments_disabled INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE personal_posts ADD COLUMN collaborator_id INTEGER",
  "ALTER TABLE personal_posts ADD COLUMN collab_status TEXT NOT NULL DEFAULT 'none'",
  "ALTER TABLE messages ADD COLUMN media_kind TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE messages ADD COLUMN sticker_json TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE direct_messages ADD COLUMN media_kind TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE direct_messages ADD COLUMN sticker_json TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE post_comments ADD COLUMN gif_url TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE post_comments ADD COLUMN parent_comment_id INTEGER",
  "ALTER TABLE messages ADD COLUMN shared_post_id INTEGER",
  "ALTER TABLE messages ADD COLUMN shared_profile_id INTEGER",
  "ALTER TABLE messages ADD COLUMN shared_profile_username TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE direct_messages ADD COLUMN shared_post_id INTEGER",
  "ALTER TABLE direct_messages ADD COLUMN shared_profile_id INTEGER",
  "ALTER TABLE direct_messages ADD COLUMN shared_profile_username TEXT NOT NULL DEFAULT ''",
];

/**
 * Apply each migration sequentially. SQLite throws an error if a column already exists;
 * catching and ignoring that error makes startup migrations safely idempotent across restarts.
 */
for (const sql of migrations) {
  try {
    db.exec(sql);
  } catch {
    // Column already exists
  }
}

// =========================================================================
// PERFORMANCE INDEXES FOR HOT QUERIES
// =========================================================================
// Performance indexes for hot queries (feed, stories, search, DMs, group chat, unread badges)
// Composite & descending indexes accelerate friend lookups, paginated chat history,
// active story expiration filtering, collaboration checks, and unread tag notifications.
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_friendships_req_status ON friendships(requester_id, status);
  CREATE INDEX IF NOT EXISTS idx_friendships_addr_status ON friendships(addressee_id, status);
  CREATE INDEX IF NOT EXISTS idx_user_follows_follower ON user_follows(follower_id);
  CREATE INDEX IF NOT EXISTS idx_user_follows_following ON user_follows(following_id);
  CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);
  CREATE INDEX IF NOT EXISTS idx_messages_group_id ON messages(group_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_dm_pair ON direct_messages(sender_id, receiver_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_dm_receiver_id ON direct_messages(receiver_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_posts_user_id ON personal_posts(user_id, id DESC);
  CREATE INDEX IF NOT EXISTS idx_posts_collab ON personal_posts(collaborator_id, collab_status);
  CREATE INDEX IF NOT EXISTS idx_stories_user_expires ON stories(user_id, expires_at);
  CREATE INDEX IF NOT EXISTS idx_story_recipients_user ON story_recipients(user_id, story_id);
  CREATE INDEX IF NOT EXISTS idx_post_likes_post ON post_likes(post_id);
  CREATE INDEX IF NOT EXISTS idx_post_comments_post ON post_comments(post_id);
  CREATE INDEX IF NOT EXISTS idx_tag_notif_target ON tag_notifications(target_user_id, is_read);
`);

/**
 * Seeds initial demo NPC accounts, sample stories, sample personal posts, and initial
 * accepted friendships into an empty database so first-time evaluation has realistic
 * public & private profiles, discoverable suggestions, and live feed content.
 *
 * @param {DatabaseSync} [targetDb=db] - SQLite database instance to seed.
 * @returns {boolean} `true` if demo NPCs were inserted; `false` if users already existed.
 */
export function seedDemoNpcs(targetDb = db) {
  // Guard: only seed when the users table is completely empty
  const existingUsers = targetDb.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (existingUsers > 0) return false;

  // Mix of public (isPublic: 1) and private (isPublic: 0) demo profiles for testing privacy gates
  const npcs = [
    {
      name: 'Aarav',
      username: 'aarav_space',
      email: 'aarav@friendspace.demo',
      color: '#6366F1',
      avatar: 'https://images.pexels.com/photos/220453/pexels-photo-220453.jpeg?auto=compress&cs=tinysrgb&w=500',
      bio: 'Coffee, road trips & late-night playlists',
      isPublic: 1,
      invite: 'FS-AARAV1',
      storyImg: 'https://images.pexels.com/photos/36729902/pexels-photo-36729902.jpeg?auto=compress&cs=tinysrgb&w=940',
      storyCaption: 'Rooftop golden hour with the crew',
      postImg: 'https://images.pexels.com/photos/36729902/pexels-photo-36729902.jpeg?auto=compress&cs=tinysrgb&w=940',
      postCaption: 'Weekend views that hit different.',
    },
    {
      name: 'Riya',
      username: 'riya_private',
      email: 'riya@friendspace.demo',
      color: '#EC4899',
      avatar: 'https://images.pexels.com/photos/774909/pexels-photo-774909.jpeg?auto=compress&cs=tinysrgb&w=500',
      bio: 'Private circle only · film & books',
      isPublic: 0,
      invite: 'FS-RIYA02',
      storyImg: 'https://images.pexels.com/photos/417074/pexels-photo-417074.jpeg?auto=compress&cs=tinysrgb&w=940',
      storyCaption: 'Quiet mountain morning',
      postImg: 'https://images.pexels.com/photos/417074/pexels-photo-417074.jpeg?auto=compress&cs=tinysrgb&w=940',
      postCaption: 'Fresh air and offline peace.',
    },
    {
      name: 'Ananya',
      username: 'ananya_vibes',
      email: 'ananya@friendspace.demo',
      color: '#F59E0B',
      avatar: 'https://images.pexels.com/photos/1108099/pexels-photo-1108099.jpeg?auto=compress&cs=tinysrgb&w=500',
      bio: 'Dog lover & sunset chaser',
      isPublic: 1,
      invite: 'FS-ANANYA',
      storyImg: 'https://images.pexels.com/photos/1108099/pexels-photo-1108099.jpeg?auto=compress&cs=tinysrgb&w=940',
      storyCaption: 'Best boy in town',
      postImg: 'https://images.pexels.com/photos/1108099/pexels-photo-1108099.jpeg?auto=compress&cs=tinysrgb&w=940',
      postCaption: 'Puppy energy all week!',
    },
    {
      name: 'Sara',
      username: 'sara_captures',
      email: 'sara@friendspace.demo',
      color: '#10B981',
      avatar: 'https://images.pexels.com/photos/45201/kitty-cat-kitten-pet-45201.jpeg?auto=compress&cs=tinysrgb&w=500',
      bio: 'Cats, Polaroids & coastal walks',
      isPublic: 1,
      invite: 'FS-SARA04',
      storyImg: 'https://images.pexels.com/photos/1072841/pexels-photo-1072841.jpeg?auto=compress&cs=tinysrgb&w=940',
      storyCaption: 'Barefoot beach hour',
      postImg: 'https://images.pexels.com/photos/1072841/pexels-photo-1072841.jpeg?auto=compress&cs=tinysrgb&w=940',
      postCaption: 'Salt air & golden skies.',
    },
    {
      name: 'Neha',
      username: 'neha_locked',
      email: 'neha@friendspace.demo',
      color: '#8B5CF6',
      avatar: 'https://images.pexels.com/photos/3225517/pexels-photo-3225517.jpeg?auto=compress&cs=tinysrgb&w=500',
      bio: 'Close friends only',
      isPublic: 0,
      invite: 'FS-NEHA05',
      storyImg: 'https://images.pexels.com/photos/3225517/pexels-photo-3225517.jpeg?auto=compress&cs=tinysrgb&w=940',
      storyCaption: 'Forest trails',
      postImg: '',
      postCaption: '',
    },
    {
      name: 'Rohan',
      username: 'rohan_live',
      email: 'rohan@friendspace.demo',
      color: '#3B82F6',
      avatar: 'https://images.pexels.com/photos/1072841/pexels-photo-1072841.jpeg?auto=compress&cs=tinysrgb&w=500',
      bio: 'Live music & midnight drives',
      isPublic: 1,
      invite: 'FS-ROHAN6',
      storyImg: 'https://images.pexels.com/photos/5193526/pexels-photo-5193526.jpeg?auto=compress&cs=tinysrgb&w=940',
      storyCaption: 'Front row forever',
      postImg: 'https://images.pexels.com/photos/5193526/pexels-photo-5193526.jpeg?auto=compress&cs=tinysrgb&w=940',
      postCaption: 'One more song always!',
    },
    {
      name: 'Zoya',
      username: 'zoya_journal',
      email: 'zoya@friendspace.demo',
      color: '#EF4444',
      avatar: 'https://images.pexels.com/photos/1239291/pexels-photo-1239291.jpeg?auto=compress&cs=tinysrgb&w=500',
      bio: 'Private diary · photography',
      isPublic: 0,
      invite: 'FS-ZOYA07',
      storyImg: 'https://images.pexels.com/photos/34819897/pexels-photo-34819897.jpeg?auto=compress&cs=tinysrgb&w=940',
      storyCaption: 'Sunset silhouettes',
      postImg: '',
      postCaption: '',
    },
    {
      name: 'Dev',
      username: 'dev_hills',
      email: 'dev@friendspace.demo',
      color: '#0D9488',
      avatar: 'https://images.pexels.com/photos/417074/pexels-photo-417074.jpeg?auto=compress&cs=tinysrgb&w=500',
      bio: 'Mountain treks & acoustic jams',
      isPublic: 0,
      invite: 'FS-DEV008',
      storyImg: '',
      storyCaption: '',
      postImg: '',
      postCaption: '',
    },
  ];

  // Precompile parameterized statements for fast batch insertion of demo records
  const insertUser = targetDb.prepare(
    `INSERT INTO users (name, username, email, password_hash, avatar_color, avatar_url, bio, is_public, invite_code)
     VALUES (?, ?, ?, 'demo_npc_locked', ?, ?, ?, ?, ?)`
  );
  const insertStory = targetDb.prepare(
    `INSERT INTO stories (user_id, image_url, media_type, caption, filter, is_private, expires_at)
     VALUES (?, ?, 'image', ?, 'original', 0, datetime('now', '+72 hours'))`
  );
  const insertPost = targetDb.prepare(
    `INSERT INTO personal_posts (user_id, image_url, media_type, caption, filter, post_type)
     VALUES (?, ?, 'image', ?, 'original', 'photo')`
  );

  // Insert each NPC user along with their optional starter story and personal post
  const createdIds = [];
  for (const n of npcs) {
    const res = insertUser.run(n.name, n.username, n.email, n.color, n.avatar, n.bio, n.isPublic, n.invite);
    const uid = Number(res.lastInsertRowid);
    createdIds.push(uid);
    if (n.storyImg) insertStory.run(uid, n.storyImg, n.storyCaption);
    if (n.postImg) insertPost.run(uid, n.postImg, n.postCaption);
  }

  // Connect a couple of NPCs with each other so profile follower/following & mutual counts look alive
  const insertFriend = targetDb.prepare(
    `INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'accepted')`
  );
  if (createdIds.length >= 6) {
    insertFriend.run(createdIds[0], createdIds[1]);
    insertFriend.run(createdIds[0], createdIds[2]);
    insertFriend.run(createdIds[2], createdIds[3]);
    insertFriend.run(createdIds[3], createdIds[5]);
  }
  return true;
}

// Run demo seed check immediately when db.js is first imported
seedDemoNpcs(db);

export default db;
