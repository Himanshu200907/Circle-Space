import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, '..', 'circlespace.db');

const db = new DatabaseSync(dbPath);

// Enable foreign keys and WAL mode for better concurrency
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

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
`);

// Safe incremental migrations for existing databases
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

for (const sql of migrations) {
  try {
    db.exec(sql);
  } catch {
    // Column already exists
  }
}

export default db;
