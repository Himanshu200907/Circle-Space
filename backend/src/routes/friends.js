// HINGLISH SUMMARY (BE-A): Ye file Social Graph aur Privacy chalati hai — Friends Search, Mutual-sorted Suggestions, Public Follow vs Private Friend Request, aur QR Invite Code.
// Yahin canViewContent check hota hai taaki Private account ki posts aur stories sirf accepted friends ko dikhein, aur kisi bhi profile ko DM/Group me share kiya ja sake.

/**
 * @fileoverview Social Graph, Friendships, Follows, Profile Inspection & Profile Sharing Routes
 *
 * Purpose:
 *   Manages FriendSpace's hybrid social model combining Instagram-style public one-way
 *   follows (`user_follows`), private follow requests (`friendships` pending/accepted),
 *   mutual friend discovery/suggestions, QR/invite-code connecting, privacy-gated profile
 *   inspection, and sharing profiles into DM or Group Chats.
 *
 * Layer / Owner:
 *   Route Controller Layer (`/api/friends`) — mounted in `server.js`.
 *
 * Key Routes & Symbols:
 *   - `GET /`: Lists accepted friends plus incoming & outgoing pending requests.
 *   - `GET /search`, `GET /suggestions`: Ranked user search & mutual-friend suggestions.
 *   - `GET /user/:userId`, `GET /user/:userId/connections`: Privacy-gated profile & follower lists.
 *   - `POST /request`, `POST /respond`, `DELETE /:targetUserId`: Follow/friend lifecycle.
 *   - `POST /invite/:code`, `GET /by-username/:username`: Invite link & QR code lookups.
 *   - `POST /user/:targetUserId/share`: Forwards a profile card to DM or Group Chat via Socket.IO.
 *   - Helpers: `countVisibleStories`, `getDirectionalCounts`, `getPairRelation`.
 *
 * Step-by-Step Social Graph Rules:
 *   - Public account follow (`is_public = 1`): Immediately inserts into `user_follows`. If the
 *     target already followed the caller, upgrades the pair into an accepted mutual `friendships` row.
 *   - Private account follow (`is_public = 0`): Inserts a `pending` row in `friendships` requiring
 *     explicit `accept`/`reject` via `/respond`.
 *   - Viewing private profiles (`is_public = 0`) hides `posts`, `stories`, and `connections`
 *     unless `relationStatus === 'friends'` or `'self'`.
 */

import express from 'express';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';
import { ensureGroupMember } from './groups.js';
import { areAcceptedFriends, getDmRoomId } from './dm.js';

const router = express.Router();

// =========================================================================
// FRIEND LISTS & PENDING REQUESTS
// =========================================================================

/**
 * GET /api/friends
 * Returns the caller's accepted mutual friends (sorted alphabetically) alongside
 * incoming and outgoing pending follow/friend requests.
 */
// List accepted friends + incoming & outgoing requests
router.get('/', authenticateToken, (req, res) => {
  const userId = req.user.id;

  // Resolve the "other" user ID dynamically depending on whether caller was requester or addressee
  const friends = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.avatar_color, u.avatar_url, u.bio, u.status_text, u.subscription_tier, f.id AS friendship_id, f.created_at
       FROM friendships f
       JOIN users u ON (CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END) = u.id
       WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'accepted'
       ORDER BY u.name ASC`
    )
    .all(userId, userId, userId);

  const incomingRequests = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.avatar_color, u.avatar_url, f.id AS friendship_id, f.created_at
       FROM friendships f
       JOIN users u ON f.requester_id = u.id
       WHERE f.addressee_id = ? AND f.status = 'pending'
       ORDER BY f.created_at DESC`
    )
    .all(userId);

  const outgoingRequests = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.avatar_color, u.avatar_url, f.id AS friendship_id, f.created_at
       FROM friendships f
       JOIN users u ON f.addressee_id = u.id
       WHERE f.requester_id = ? AND f.status = 'pending'
       ORDER BY f.created_at DESC`
    )
    .all(userId);

  res.json({ friends, incomingRequests, outgoingRequests });
});

// =========================================================================
// USER SEARCH, STORY VISIBILITY & SUGGESTIONS
// =========================================================================

/**
 * Counts how many unexpired stories belonging to `targetId` the `viewerId` is allowed to see,
 * respecting account privacy (`isPublic`), friendship status, and Close Friends (`story_recipients`).
 *
 * @param {number} targetId
 * @param {boolean} isPublic
 * @param {string} relationStatus
 * @param {number} viewerId
 * @returns {number}
 */
function countVisibleStories(targetId, isPublic, relationStatus, viewerId) {
  // Private accounts never expose story ring indicators to non-friends
  if (!isPublic && relationStatus !== 'friends' && relationStatus !== 'self') {
    return 0;
  }
  const row = db
    .prepare(
      `SELECT COUNT(*) AS c
       FROM stories s
       WHERE s.user_id = ?
         AND datetime(s.expires_at) > datetime('now')
         AND (
           s.is_private = 0
           OR s.user_id = ?
           OR EXISTS (SELECT 1 FROM story_recipients sr WHERE sr.story_id = s.id AND sr.user_id = ?)
         )`
    )
    .get(targetId, viewerId, viewerId);
  return row?.c || 0;
}

/**
 * GET /api/friends/search?q=...
 * Searches other users by partial `@username`, display name, exact numeric user ID, or
 * exact invite code, ranking exact matches first and attaching live relation & story status.
 */
// Search users by @username, name, numeric user ID, or invite code
router.get('/search', authenticateToken, (req, res) => {
  const rawQuery = (req.query.q || '').trim().toLowerCase();
  // Strip leading @ or # so `@aarav` and `#12` match cleanly
  const cleanQuery = rawQuery.replace(/^[@#]+/, '');
  if (!cleanQuery) {
    return res.json({ users: [] });
  }

  const users = db
    .prepare(
      `SELECT id, name, username, avatar_color, avatar_url, bio, is_public, subscription_tier, invite_code
       FROM users
       WHERE id != ?
         AND (
           LOWER(username) LIKE ?
           OR LOWER(name) LIKE ?
           OR CAST(id AS TEXT) = ?
           OR LOWER(invite_code) = ?
         )
       ORDER BY
         CASE
           WHEN LOWER(username) = ? OR CAST(id AS TEXT) = ? OR LOWER(invite_code) = ? THEN 0
           WHEN LOWER(username) LIKE ? THEN 1
           ELSE 2
         END,
         name ASC
       LIMIT 25`
    )
    .all(
      req.user.id,
      `%${cleanQuery}%`,
      `%${cleanQuery}%`,
      cleanQuery,
      cleanQuery,
      cleanQuery,
      cleanQuery,
      cleanQuery,
      `${cleanQuery}%`
    );

  // Attach full relation status (including user_follows) + active story visibility
  const enriched = users.map((u) => {
    const { relationStatus, friendshipId } = getPairRelation(req.user.id, u.id);
    const visibleStoryCount = countVisibleStories(u.id, Boolean(u.is_public), relationStatus, req.user.id);
    return {
      ...u,
      relationStatus,
      friendshipId,
      hasVisibleStory: visibleStoryCount > 0,
    };
  });

  res.json({ users: enriched });
});

/**
 * GET /api/friends/suggestions
 * Suggests up to 30 users the caller is not yet connected to or following, using batched
 * SQL `IN (...)` queries to compute mutual friend counts/names and active story rings without N+1 queries.
 */
// Suggest non-friends sorted by mutual friends count (batched queries instead of N+1)
router.get('/suggestions', authenticateToken, (req, res) => {
  const userId = req.user.id;

  // Load caller's accepted friend IDs into an in-memory Set for O(1) mutual checks
  const myFriendRows = db
    .prepare(
      `SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS fid
       FROM friendships
       WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'`
    )
    .all(userId, userId, userId);
  const myFriendSet = new Set(myFriendRows.map((r) => Number(r.fid)));

  // Exclude self, accepted/pending friendships, and already-followed public accounts
  const candidates = db
    .prepare(
      `SELECT u.id, u.name, u.username, u.avatar_color, u.avatar_url, u.bio, u.is_public
       FROM users u
       WHERE u.id != ?
         AND u.id NOT IN (
           SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
           FROM friendships
           WHERE (requester_id = ? OR addressee_id = ?) AND status IN ('accepted', 'pending')
         )
         AND u.id NOT IN (
           SELECT following_id FROM user_follows WHERE follower_id = ?
         )
       ORDER BY u.id DESC
       LIMIT 30`
    )
    .all(userId, userId, userId, userId, userId);

  if (!candidates.length) {
    return res.json({ suggestions: [] });
  }

  const candidateIds = candidates.map((c) => c.id);
  const placeholders = candidateIds.map(() => '?').join(',');

  // Batch fetch mutual friends across all candidates
  const mutualByCandidate = new Map();
  if (myFriendSet.size > 0) {
    const friendIds = Array.from(myFriendSet);
    const friendPlaceholders = friendIds.map(() => '?').join(',');
    const mutualRows = db
      .prepare(
        `SELECT f.requester_id, f.addressee_id, u1.name AS req_name, u2.name AS addr_name
         FROM friendships f
         JOIN users u1 ON u1.id = f.requester_id
         JOIN users u2 ON u2.id = f.addressee_id
         WHERE f.status = 'accepted'
           AND (
             (f.requester_id IN (${placeholders}) AND f.addressee_id IN (${friendPlaceholders}))
             OR (f.addressee_id IN (${placeholders}) AND f.requester_id IN (${friendPlaceholders}))
           )`
      )
      .all(...candidateIds, ...friendIds, ...candidateIds, ...friendIds);

    const candidateSet = new Set(candidateIds);
    for (const r of mutualRows) {
      if (candidateSet.has(r.requester_id) && myFriendSet.has(r.addressee_id)) {
        if (!mutualByCandidate.has(r.requester_id)) mutualByCandidate.set(r.requester_id, []);
        mutualByCandidate.get(r.requester_id).push(r.addr_name);
      }
      if (candidateSet.has(r.addressee_id) && myFriendSet.has(r.requester_id)) {
        if (!mutualByCandidate.has(r.addressee_id)) mutualByCandidate.set(r.addressee_id, []);
        mutualByCandidate.get(r.addressee_id).push(r.req_name);
      }
    }
  }

  // Batch fetch which public candidates currently have active stories
  const storyOwners = new Set(
    db
      .prepare(
        `SELECT DISTINCT user_id
         FROM stories
         WHERE user_id IN (${placeholders})
           AND is_private = 0
           AND datetime(expires_at) > datetime('now')`
      )
      .all(...candidateIds)
      .map((r) => Number(r.user_id))
  );

  const suggestions = candidates.map((c) => {
    const mutualNames = mutualByCandidate.get(c.id) || [];
    return {
      ...c,
      relationStatus: 'none',
      hasVisibleStory: Boolean(c.is_public) && storyOwners.has(c.id),
      mutual_count: mutualNames.length,
      mutual_names: mutualNames.slice(0, 3),
    };
  });

  // Prioritize candidates with the most mutual friends, then newest user IDs
  suggestions.sort((a, b) => b.mutual_count - a.mutual_count || b.id - a.id);
  res.json({ suggestions });
});

// =========================================================================
// RELATIONSHIP STATE & PROFILE INSPECTION
// =========================================================================

/**
 * Computes deduplicated `followersCount` and `followingCount` for a user by unioning
 * mutual accepted `friendships` with directional `user_follows` rows.
 *
 * @param {number} userId
 * @returns {{ followersCount: number, followingCount: number }}
 */
function getDirectionalCounts(userId) {
  const followersCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM (
         SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS uid
         FROM friendships
         WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
         UNION
         SELECT follower_id AS uid FROM user_follows WHERE following_id = ?
       )`
    )
    .get(userId, userId, userId, userId).c;
  const followingCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM (
         SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS uid
         FROM friendships
         WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
         UNION
         SELECT following_id AS uid FROM user_follows WHERE follower_id = ?
       )`
    )
    .get(userId, userId, userId, userId).c;
  return { followersCount, followingCount };
}

/**
 * Resolves the exact relationship state between `viewerId` and `targetId`.
 *
 * @param {number} viewerId
 * @param {number} targetId
 * @returns {{ relationStatus: 'self'|'friends'|'sent'|'received'|'following'|'follows_you'|'none', friendshipId: number|null }}
 */
function getPairRelation(viewerId, targetId) {
  if (viewerId === targetId) return { relationStatus: 'self', friendshipId: null };
  const rel = db
    .prepare(
      `SELECT id, requester_id, addressee_id, status FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`
    )
    .get(viewerId, targetId, targetId, viewerId);

  if (rel) {
    if (rel.status === 'accepted') return { relationStatus: 'friends', friendshipId: rel.id };
    if (rel.status === 'pending') {
      return {
        relationStatus: rel.requester_id === viewerId ? 'sent' : 'received',
        friendshipId: rel.id,
      };
    }
  }

  // Fallback to one-way follow graph (`user_follows`) when no active friendship row exists
  const iFollow = db
    .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
    .get(viewerId, targetId);
  const followsMe = db
    .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
    .get(targetId, viewerId);

  if (iFollow && followsMe) return { relationStatus: 'friends', friendshipId: rel?.id || null };
  if (iFollow) return { relationStatus: 'following', friendshipId: rel?.id || null };
  if (followsMe) return { relationStatus: 'follows_you', friendshipId: rel?.id || null };
  return { relationStatus: 'none', friendshipId: rel?.id || null };
}

/**
 * GET /api/friends/user/:userId
 * Loads a target user's profile, relation status, stats, mutual friends, and DM icebreaker count.
 * Privacy gate: `posts` and `stories` are returned ONLY if the account is public or the caller
 * is an accepted friend (or viewing their own profile).
 */
// Inspect a specific user's public profile + privacy-gated posts/stories + 1-time DM status
router.get('/user/:userId', authenticateToken, (req, res) => {
  const targetId = Number(req.params.userId);
  const target = db
    .prepare(
      `SELECT id, name, username, avatar_color, avatar_url, bio, profile_song, is_public, subscription_tier, created_at
       FROM users WHERE id = ?`
    )
    .get(targetId);

  if (!target) {
    return res.status(404).json({ error: 'User not found' });
  }

  const { relationStatus, friendshipId } = getPairRelation(req.user.id, targetId);

  // Enforce private account content gate
  const canViewContent =
    Boolean(target.is_public) || relationStatus === 'friends' || relationStatus === 'self';
  const posts = canViewContent
    ? db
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
        .all(targetId, targetId)
        .map((row) => {
          let mediaItems = [];
          if (row.media_items_json) {
            try {
              const parsed = JSON.parse(row.media_items_json);
              if (Array.isArray(parsed)) mediaItems = parsed;
            } catch {}
          }
          if (!mediaItems.length && row.image_url) {
            mediaItems = [{ url: row.image_url, mediaType: row.media_type || 'image' }];
          }
          return { ...row, media_items: mediaItems };
        })
    : [];
  const stories = canViewContent
    ? db
        .prepare(
          `SELECT s.*,
                  (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id AND sv.viewer_id != s.user_id) AS views_count,
                  (SELECT COUNT(*) FROM story_replies sr WHERE sr.story_id = s.id) AS replies_count,
                  (SELECT COUNT(*) FROM story_comments sc WHERE sc.story_id = s.id) AS comments_count,
                  (SELECT emoji FROM story_reactions sr WHERE sr.story_id = s.id AND sr.user_id = ?) AS my_reaction
           FROM stories s
           WHERE s.user_id = ?
             AND datetime(s.expires_at) > datetime('now')
             AND (
               s.is_private = 0
               OR s.user_id = ?
               OR EXISTS (SELECT 1 FROM story_recipients sr WHERE sr.story_id = s.id AND sr.user_id = ?)
             )
           ORDER BY s.id ASC`
        )
        .all(req.user.id, targetId, req.user.id, req.user.id)
    : [];

  // Used by client to show whether the 1-time non-friend DM icebreaker has already been spent
  const dmSentCount = db
    .prepare('SELECT COUNT(*) AS c FROM direct_messages WHERE sender_id = ? AND receiver_id = ?')
    .get(req.user.id, targetId).c;

  const friendsCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM friendships
       WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'`
    )
    .get(targetId, targetId).c;

  const postsCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM personal_posts
       WHERE user_id = ? OR (collaborator_id = ? AND collab_status = 'accepted')`
    )
    .get(targetId, targetId).c;

  let mutualFriendsCount = 0;
  let mutualFriendNames = [];
  if (targetId !== req.user.id) {
    const myRows = db
      .prepare(
        `SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS fid
         FROM friendships
         WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'`
      )
      .all(req.user.id, req.user.id, req.user.id);
    const mySet = new Set(myRows.map((r) => Number(r.fid)));
    const theirRows = db
      .prepare(
        `SELECT CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END AS fid, u.name
         FROM friendships f
         JOIN users u ON u.id = (CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END)
         WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'accepted'`
      )
      .all(targetId, targetId, targetId, targetId);
    const mutuals = theirRows.filter((r) => mySet.has(Number(r.fid)));
    mutualFriendsCount = mutuals.length;
    mutualFriendNames = mutuals.slice(0, 3).map((m) => m.name);
  }

  const { followersCount, followingCount } = getDirectionalCounts(targetId);

  res.json({
    user: {
      ...target,
      relationStatus,
      friendshipId,
      canViewContent,
      posts,
      stories,
      dmSentCount,
      friendsCount,
      followersCount,
      followingCount,
      postsCount,
      mutualFriendsCount,
      mutualFriendNames,
    },
  });
});

/**
 * GET /api/friends/user/:userId/connections
 * Lists a profile's genuine followers & following (plus pending requests when viewing self).
 * Enforces private-account visibility rules so strangers cannot scrape private follower lists.
 */
// List genuine followers & following (plus pending requests for own profile)
router.get('/user/:userId/connections', authenticateToken, (req, res) => {
  const targetId = Number(req.params.userId);
  const viewerId = req.user.id;
  const target = db.prepare('SELECT id, name, username, is_public FROM users WHERE id = ?').get(targetId);
  if (!target) {
    return res.status(404).json({ error: 'User not found' });
  }

  const isSelf = targetId === viewerId;
  const canView = isSelf || Boolean(target.is_public) || areAcceptedFriends(viewerId, targetId);
  if (!canView) {
    return res.json({
      canView: false,
      followers: [],
      following: [],
      pendingIncoming: [],
      pendingOutgoing: [],
    });
  }

  const followerRows = db
    .prepare(
      `SELECT DISTINCT u.id, u.name, u.username, u.avatar_color, u.avatar_url, u.bio, u.is_public
       FROM users u
       WHERE u.id IN (
         SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
         FROM friendships
         WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
         UNION
         SELECT follower_id FROM user_follows WHERE following_id = ?
       )
       ORDER BY u.name ASC`
    )
    .all(targetId, targetId, targetId, targetId);

  const followingRows = db
    .prepare(
      `SELECT DISTINCT u.id, u.name, u.username, u.avatar_color, u.avatar_url, u.bio, u.is_public
       FROM users u
       WHERE u.id IN (
         SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END
         FROM friendships
         WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
         UNION
         SELECT following_id FROM user_follows WHERE follower_id = ?
       )
       ORDER BY u.name ASC`
    )
    .all(targetId, targetId, targetId, targetId);

  const attachRelation = (list) =>
    list.map((u) => {
      if (u.id === viewerId) return { ...u, relationStatus: 'self', viewerFriendshipId: null };
      const { relationStatus, friendshipId } = getPairRelation(viewerId, u.id);
      return { ...u, relationStatus, viewerFriendshipId: friendshipId };
    });

  // Pending follow requests are strictly private to the account owner
  const pendingIncoming = isSelf
    ? db
        .prepare(
          `SELECT u.id, u.name, u.username, u.avatar_color, u.avatar_url, u.bio, u.is_public, f.id AS friendship_id
           FROM friendships f
           JOIN users u ON f.requester_id = u.id
           WHERE f.addressee_id = ? AND f.status = 'pending'
           ORDER BY f.id DESC`
        )
        .all(viewerId)
    : [];

  const pendingOutgoing = isSelf
    ? db
        .prepare(
          `SELECT u.id, u.name, u.username, u.avatar_color, u.avatar_url, u.bio, u.is_public, f.id AS friendship_id
           FROM friendships f
           JOIN users u ON f.addressee_id = u.id
           WHERE f.requester_id = ? AND f.status = 'pending'
           ORDER BY f.id DESC`
        )
        .all(viewerId)
    : [];

  res.json({
    canView: true,
    followers: attachRelation(followerRows),
    following: attachRelation(followingRows),
    pendingIncoming,
    pendingOutgoing,
  });
});

// =========================================================================
// UNFOLLOW, REMOVE FOLLOWER, PROFILE SHARE & FOLLOW/FRIEND ACTIONS
// =========================================================================

/**
 * DELETE /api/friends/:targetUserId?mode=unfollow|remove_follower
 * Removes a connection cleanly:
 * - If a mutual `accepted` friendship exists, downgrades it to a single-direction `user_follows`
 *   row preserving the other user's follow (depending on `mode`).
 * - Otherwise cancels a pending request or deletes the directional `user_follows` row.
 */
// Unfriend / Unfollow OR cancel an outgoing pending request
router.delete('/:targetUserId', authenticateToken, (req, res) => {
  const targetUserId = Number(req.params.targetUserId);
  const viewerId = req.user.id;
  const mode = String(req.query.mode || 'unfollow');
  if (!targetUserId || targetUserId === viewerId) {
    return res.status(400).json({ error: 'Invalid target user' });
  }

  const rel = db
    .prepare(
      `SELECT * FROM friendships
       WHERE ((requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?))
         AND status IN ('accepted', 'pending')`
    )
    .get(viewerId, targetUserId, targetUserId, viewerId);

  if (rel) {
    if (rel.status === 'accepted') {
      // Break mutual friendship and preserve the non-removed side as a one-way follow
      db.prepare('DELETE FROM friendships WHERE id = ?').run(rel.id);
      if (mode === 'remove_follower') {
        db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(targetUserId, viewerId);
        db.prepare('INSERT OR IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(
          viewerId,
          targetUserId
        );
      } else {
        db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(viewerId, targetUserId);
        db.prepare('INSERT OR IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(
          targetUserId,
          viewerId
        );
      }
      return res.json({ message: 'Updated connection' });
    }

    // Pending request: simply delete the row
    db.prepare('DELETE FROM friendships WHERE id = ?').run(rel.id);
    return res.json({ message: 'Removed connection' });
  }

  const followDelete =
    mode === 'remove_follower'
      ? db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(targetUserId, viewerId)
      : db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(viewerId, targetUserId);

  if (followDelete.changes === 0) {
    return res.status(404).json({ error: 'No active connection found' });
  }
  res.json({ message: 'Removed connection' });
});

/**
 * POST /api/friends/user/:targetUserId/share
 * Shares any user's profile card (`media_kind = 'profile_share'`) into a DM with an
 * accepted friend or into a Group Chat where the caller is a member, and emits Socket.IO event.
 */
// Share ANY user's profile (public OR private, without even following!) to DM or Group Chat
router.post('/user/:targetUserId/share', authenticateToken, (req, res) => {
  const targetUserId = Number(req.params.targetUserId);
  const { targetType, targetId, note = '' } = req.body;
  const tid = Number(targetId);

  if (!['dm', 'group'].includes(targetType) || !tid) {
    return res.status(400).json({ error: 'Valid targetType (dm/group) and targetId are required' });
  }

  const targetUser = db
    .prepare('SELECT id, name, username, avatar_url, avatar_color, is_public FROM users WHERE id = ?')
    .get(targetUserId);
  if (!targetUser) {
    return res.status(404).json({ error: 'Profile not found' });
  }

  const cleanNote = String(note || '').trim().slice(0, 140);
  const label = cleanNote
    ? `Shared @${targetUser.username}'s profile: ${cleanNote}`
    : `Shared @${targetUser.username}'s profile (${targetUser.name})`;
  const avatarUrl = targetUser.avatar_url || '';

  if (targetType === 'dm') {
    if (!areAcceptedFriends(req.user.id, tid) && tid !== req.user.id) {
      return res.status(403).json({ error: 'You can only share into chats with friends' });
    }
    const result = db
      .prepare(
        `INSERT INTO direct_messages
         (sender_id, receiver_id, type, content, file_url, file_name, media_kind, shared_profile_id, shared_profile_username)
         VALUES (?, ?, 'profile_share', ?, ?, ?, 'profile_share', ?, ?)`
      )
      .run(req.user.id, tid, label, avatarUrl, targetUser.name, targetUser.id, targetUser.username);

    const savedMsg = db
      .prepare(
        `SELECT dm.*, u.name AS sender_name, u.avatar_color AS sender_color, u.avatar_url AS sender_avatar
         FROM direct_messages dm
         JOIN users u ON u.id = dm.sender_id
         WHERE dm.id = ?`
      )
      .get(result.lastInsertRowid);

    // Broadcast profile share to the 1-on-1 DM Socket.IO room
    const io = req.app.get('io');
    if (io) io.to(getDmRoomId(req.user.id, tid)).emit('receive_dm', savedMsg);
    return res.status(201).json({ message: 'Profile shared to DM!', dm: savedMsg });
  }

  // Group share: enforce membership before posting
  if (!ensureGroupMember(tid, req.user.id)) {
    return res.status(403).json({ error: 'Not a member of this group' });
  }

  const result = db
    .prepare(
      `INSERT INTO messages
       (group_id, sender_id, type, content, file_url, file_name, media_kind, shared_profile_id, shared_profile_username)
       VALUES (?, ?, 'text', ?, ?, ?, 'profile_share', ?, ?)`
    )
    .run(tid, req.user.id, label, avatarUrl, targetUser.name, targetUser.id, targetUser.username);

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
  return res.status(201).json({ message: 'Profile shared to group!', groupMessage: savedMsg });
});

/**
 * POST /api/friends/request
 * Initiates a follow or friend request:
 * - Public target (`is_public = 1`): immediately records a follow in `user_follows`, or promotes
 *   to an accepted mutual `friendships` row if the target already follows the caller.
 * - Private target (`is_public = 0`): creates/updates a `pending` `friendships` request.
 */
// Follow / Send a friend request in-app (Public accounts follow immediately; Private send pending request)
router.post('/request', authenticateToken, (req, res) => {
  const { targetUserId } = req.body;
  const userId = req.user.id;

  if (!targetUserId || Number(targetUserId) === userId) {
    return res.status(400).json({ error: 'Invalid target user' });
  }

  const targetUser = db.prepare('SELECT id, name, username, is_public FROM users WHERE id = ?').get(targetUserId);
  if (!targetUser) {
    return res.status(404).json({ error: 'User not found' });
  }

  const existing = db
    .prepare(
      `SELECT * FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`
    )
    .get(userId, targetUserId, targetUserId, userId);

  if (existing) {
    if (existing.status === 'accepted') {
      return res.status(400).json({ error: 'You are already following each other' });
    }
    if (existing.status === 'pending') {
      return res.status(400).json({ error: 'Follow request already pending' });
    }
  }

  const alreadyFollowing = db
    .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
    .get(userId, targetUserId);
  if (alreadyFollowing) {
    return res.status(400).json({ error: 'You are already following this user' });
  }

  if (Number(targetUser.is_public) === 1) {
    // Check if target already follows caller -> upgrade to mutual friendship
    const targetFollowsMe = db
      .prepare('SELECT 1 FROM user_follows WHERE follower_id = ? AND following_id = ?')
      .get(targetUserId, userId);

    if (targetFollowsMe) {
      db.prepare('DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?').run(targetUserId, userId);
      if (existing) {
        db.prepare('UPDATE friendships SET status = ? WHERE id = ?').run('accepted', existing.id);
      } else {
        db.prepare('INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, ?)').run(
          targetUserId,
          userId,
          'accepted'
        );
      }
      return res.status(201).json({
        message: `You and ${targetUser.name} now follow each other!`,
        relationStatus: 'friends',
      });
    }

    db.prepare('INSERT OR IGNORE INTO user_follows (follower_id, following_id) VALUES (?, ?)').run(
      userId,
      targetUserId
    );
    return res.status(201).json({
      message: `Following ${targetUser.name}`,
      relationStatus: 'following',
    });
  }

  // Private profile: create or re-open a pending request row
  if (existing) {
    db.prepare('UPDATE friendships SET requester_id = ?, addressee_id = ?, status = ? WHERE id = ?').run(
      userId,
      targetUserId,
      'pending',
      existing.id
    );
  } else {
    db.prepare('INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, ?)').run(
      userId,
      targetUserId,
      'pending'
    );
  }

  res.status(201).json({
    message: `Follow request sent to ${targetUser.name}`,
    relationStatus: 'pending',
  });
});

/**
 * POST /api/friends/respond
 * Accepts or rejects a pending incoming friend request (only callable by `addressee_id`).
 */
// Accept or reject an incoming friend request
router.post('/respond', authenticateToken, (req, res) => {
  const { friendshipId, action } = req.body;
  if (!['accept', 'reject'].includes(action)) {
    return res.status(400).json({ error: 'Action must be accept or reject' });
  }

  // Security check: ensure caller is the addressee of the pending request
  const friendship = db
    .prepare('SELECT * FROM friendships WHERE id = ? AND addressee_id = ? AND status = ?')
    .get(friendshipId, req.user.id, 'pending');

  if (!friendship) {
    return res.status(404).json({ error: 'Pending friend request not found' });
  }

  const newStatus = action === 'accept' ? 'accepted' : 'rejected';
  db.prepare('UPDATE friendships SET status = ? WHERE id = ?').run(newStatus, friendshipId);

  res.json({ message: action === 'accept' ? 'Friend request accepted!' : 'Friend request rejected' });
});

/**
 * POST /api/friends/invite/:code
 * Instantly creates or upgrades a mutual `accepted` friendship using another user's unique invite code.
 */
// Connect with a friend directly using their Invite Code / Link
router.post('/invite/:code', authenticateToken, (req, res) => {
  const code = (req.params.code || '').trim().toUpperCase();
  const inviter = db
    .prepare('SELECT id, name, username, avatar_color FROM users WHERE invite_code = ?')
    .get(code);

  if (!inviter) {
    return res.status(404).json({ error: 'Invalid invite code' });
  }

  if (inviter.id === req.user.id) {
    return res.status(400).json({ error: 'You cannot use your own invite link' });
  }

  const existing = db
    .prepare(
      `SELECT * FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`
    )
    .get(req.user.id, inviter.id, inviter.id, req.user.id);

  if (existing) {
    if (existing.status === 'accepted') {
      return res.json({ message: `You and ${inviter.name} are already friends!`, friend: inviter });
    }
    db.prepare('UPDATE friendships SET status = ? WHERE id = ?').run('accepted', existing.id);
    return res.json({ message: `Connected with ${inviter.name}!`, friend: inviter });
  }

  db.prepare('INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, ?)').run(
    inviter.id,
    req.user.id,
    'accepted'
  );

  res.status(201).json({ message: `You are now friends with ${inviter.name}!`, friend: inviter });
});

/**
 * GET /api/friends/by-username/:username
 * Exact-match username lookup used after scanning a friend's QR code to resolve their user ID.
 */
// Lookup user by exact username (used when scanning a friend's QR code)
router.get('/by-username/:username', authenticateToken, (req, res) => {
  const uname = (req.params.username || '').trim().toLowerCase();
  const row = db
    .prepare('SELECT id, name, username, avatar_color, avatar_url FROM users WHERE username = ?')
    .get(uname);

  if (!row) {
    return res.status(404).json({ error: 'User not found' });
  }
  res.json({ user: row });
});

export default router;
