// HINGLISH SUMMARY (BE-A): Is file me Login, Signup, Google OAuth, Profile Edit, Avatar DP upload aur Password Change ka saara backend code hai.
// Password bcryptjs se hash (secret code) hota hai, Google token server-side verify hota hai, aur /me API user ke profile ke saath Followers/Following counts bhi bhejti hai.

/**
 * @fileoverview Authentication, Google OAuth 2.0, Profile Management & Subscription Routes
 *
 * Purpose:
 *   Exposes all `/api/auth/*` endpoints for user registration, email/username login,
 *   Google OAuth 2.0 browser & token sign-in, Google onboarding completion, current user
 *   stats (`/me`), profile editing, Multer/base64 avatar upload, password updates, and
 *   simulated subscription tier switching.
 *
 * Layer / Owner:
 *   Route Controller Layer (`/api/auth`) — mounted in `server.js`.
 *
 * Key Routes & Symbols:
 *   - `uploadAvatar`: Multer disk storage middleware saving avatars under `uploads/avatars/`.
 *   - `POST /register`, `POST /login`: Standard bcrypt + 30-day JWT auth.
 *   - `GET /google/config`, `GET /google/start`, `GET /google/callback`, `POST /google`,
 *     `POST /complete-google-signup`: Google OAuth 2.0 flow with deep-link redirect back to app.
 *   - `GET /me`, `PUT /profile`, `POST /avatar`, `POST /password`, `POST /subscription`.
 *
 * Step-by-Step Auth & Profile Flow:
 *   1. Email registration validates username/password rules, hashes via `bcrypt.hash(10)`,
 *      assigns invite code & avatar color, and returns `{ token, user }`.
 *   2. Google OAuth starts via `/google/start` (encoding `appRedirect` in base64url `state`),
 *      exchanges code for access token at `/google/callback`, calls `findOrCreateGoogleUser`,
 *      and redirects back into the mobile app via `circlespace://auth?token=...`.
 *   3. Protected routes run `authenticateToken` before reading/updating `users`.
 */

import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import {
  authenticateToken,
  generateInviteCode,
  pickAvatarColor,
  JWT_SECRET,
  USER_PUBLIC_COLS,
} from '../middleware/auth.js';

// =========================================================================
// MULTER AVATAR UPLOAD CONFIGURATION
// =========================================================================
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const avatarDir = path.join(__dirname, '..', '..', 'uploads', 'avatars');
fs.mkdirSync(avatarDir, { recursive: true });

/** Multer middleware persisting uploaded profile avatars to `uploads/avatars/` (max 10 MB). */
const uploadAvatar = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, avatarDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '.jpg';
      cb(null, `dp_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const router = express.Router();

// =========================================================================
// EMAIL / PASSWORD REGISTRATION & LOGIN
// =========================================================================

/**
 * POST /api/auth/register
 * Registers a new user account with normalized username/email, bcrypt-hashed password,
 * unique friend invite code, random avatar color, and 30-day JWT session token.
 */
// Register a new user
router.post('/register', async (req, res) => {
  try {
    const { name, username, email, password, birthday = '' } = req.body;

    if (!name || !username || !email || !password) {
      return res.status(400).json({ error: 'All fields (name, username, email, password) are required' });
    }

    // Sanitize username to lowercase alphanumeric + underscores; normalize email
    const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
    const cleanEmail = email.trim().toLowerCase();

    if (cleanUsername.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 alphanumeric characters' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    // Prevent duplicate accounts across either username or email
    const existing = db
      .prepare('SELECT id FROM users WHERE username = ? OR email = ?')
      .get(cleanUsername, cleanEmail);

    if (existing) {
      return res.status(409).json({ error: 'Username or email is already taken' });
    }

    // Hash password with cost factor 10 and generate account defaults
    const passwordHash = await bcrypt.hash(password, 10);
    const inviteCode = generateInviteCode();
    const avatarColor = pickAvatarColor();

    const result = db
      .prepare(
        `INSERT INTO users (name, username, email, password_hash, birthday, avatar_color, invite_code)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        name.trim(),
        cleanUsername,
        cleanEmail,
        passwordHash,
        String(birthday || '').trim(),
        avatarColor,
        inviteCode
      );

    // Re-fetch public columns only and sign 30-day JWT
    const user = db.prepare(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = ?`).get(result.lastInsertRowid);
    const token = jwt.sign({ userId: user.id, email: user.email }, JWT_SECRET, { expiresIn: '30d' });

    res.status(201).json({ token, user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/auth/login
 * Authenticates an existing user by email or `@username` + password, issuing a 30-day JWT.
 */
// Login
router.post('/login', async (req, res) => {
  try {
    const { emailOrUsername, password } = req.body;

    if (!emailOrUsername || !password) {
      return res.status(400).json({ error: 'Email/Username and password are required' });
    }

    // Allow users to type `@username` or `email` seamlessly
    const identifier = emailOrUsername.trim().toLowerCase().replace(/^@+/, '');
    const userRow = db
      .prepare('SELECT * FROM users WHERE email = ? OR username = ?')
      .get(identifier, identifier);

    if (!userRow) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Verify password against stored bcrypt digest
    const isMatch = await bcrypt.compare(password, userRow.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign({ userId: userRow.id, email: userRow.email }, JWT_SECRET, { expiresIn: '30d' });
    // Strip password_hash before returning user object
    const { password_hash, ...user } = userRow;

    res.json({ token, user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// GOOGLE OAUTH 2.0 HELPERS & FLOW
// =========================================================================

/**
 * Finds an existing user by verified Google email or provisions a new `auth_provider = 'google'`
 * account with a guaranteed-unique username handle, returning a 30-day JWT and `isNewUser` flag.
 *
 * @param {{ email: string, name?: string, avatarUrl?: string }} profile
 * @returns {Promise<{ token: string, user: object, isNewUser: boolean }>}
 */
async function findOrCreateGoogleUser({ email, name, avatarUrl = '' }) {
  const cleanEmail = email.trim().toLowerCase();
  let userRow = db.prepare('SELECT * FROM users WHERE email = ?').get(cleanEmail);
  let isNewUser = false;

  if (!userRow) {
    isNewUser = true;
    const displayName = (name || cleanEmail.split('@')[0] || 'Friend').trim();
    const baseHandle =
      displayName.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 12) || 'user';
    // Append numeric suffix until generated username is unique
    let uniqueUsername = baseHandle;
    let suffix = 1;
    while (db.prepare('SELECT id FROM users WHERE username = ?').get(uniqueUsername)) {
      uniqueUsername = `${baseHandle}_${suffix++}`;
    }

    // Store an unguessable placeholder bcrypt hash until user sets a password during onboarding
    const randomHash = await bcrypt.hash(`google_${Date.now()}_${Math.random()}`, 10);
    const inviteCode = generateInviteCode();
    const avatarColor = pickAvatarColor();

    const result = db
      .prepare(
        `INSERT INTO users (name, username, email, password_hash, avatar_color, avatar_url, invite_code, auth_provider)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'google')`
      )
      .run(displayName, uniqueUsername, cleanEmail, randomHash, avatarColor, avatarUrl || '', inviteCode);

    userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
  } else if (avatarUrl && !userRow.avatar_url) {
    // Backfill avatar from Google only if user doesn't already have a custom avatar
    db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(avatarUrl, userRow.id);
    userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userRow.id);
  }

  const token = jwt.sign({ userId: userRow.id, email: userRow.email }, JWT_SECRET, { expiresIn: '30d' });
  const { password_hash, ...user } = userRow;
  return { token, user, isNewUser };
}

/**
 * Resolves Google OAuth client credentials and callback URL dynamically from environment
 * variables and incoming proxy/host headers (falls back to `localhost` over HTTP for LAN dev).
 *
 * @param {import('express').Request} req
 * @returns {{ clientId: string, clientSecret: string, callbackUrl: string, callbackNeedsLocalhost: boolean }}
 */
function getGoogleOAuthConfig(req) {
  const clientId = process.env.GOOGLE_CLIENT_ID || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
  const proto = req.get('x-forwarded-proto') || req.protocol || 'http';
  const host = req.get('host') || 'localhost:4000';
  // Google rejects non-localhost plain HTTP callbacks; detect if localhost fallback is needed
  const isHttpsOrLocal = proto === 'https' || host.startsWith('localhost') || host.startsWith('127.0.0.1');
  const port = host.includes(':') ? host.split(':')[1] : '4000';
  const callbackUrl =
    process.env.GOOGLE_CALLBACK_URL ||
    (isHttpsOrLocal
      ? `${proto}://${host}/api/auth/google/callback`
      : `http://localhost:${port}/api/auth/google/callback`);
  return {
    clientId,
    clientSecret,
    callbackUrl,
    callbackNeedsLocalhost: !process.env.GOOGLE_CALLBACK_URL && !isHttpsOrLocal,
  };
}

/**
 * GET /api/auth/google/config
 * Returns whether server-side Google OAuth is configured and the active callback URL.
 */
router.get('/google/config', (req, res) => {
  const { clientId, clientSecret, callbackUrl, callbackNeedsLocalhost } = getGoogleOAuthConfig(req);
  res.json({
    enabled: Boolean(clientId && clientSecret),
    clientId,
    callbackUrl,
    callbackNeedsLocalhost,
  });
});

/**
 * GET /api/auth/google/start
 * Initiates the server-side Google OAuth 2.0 authorization code flow, packing the mobile
 * app's return deep-link (`app_redirect`) and `callbackUrl` into the OAuth `state` parameter.
 */
// Start real Google OAuth 2.0 browser flow
router.get('/google/start', (req, res) => {
  const { clientId, clientSecret, callbackUrl } = getGoogleOAuthConfig(req);
  if (!clientId || !clientSecret) {
    return res.status(503).send('Google OAuth is not configured on the server.');
  }
  const appRedirect = typeof req.query.app_redirect === 'string' ? req.query.app_redirect : '';
  const state = Buffer.from(JSON.stringify({ appRedirect, callbackUrl })).toString('base64url');
  const authUrl =
    `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(callbackUrl)}` +
    `&response_type=code&scope=${encodeURIComponent('openid email profile')}` +
    `&prompt=select_account&state=${encodeURIComponent(state)}`;
  res.redirect(authUrl);
});

/**
 * GET /api/auth/google/callback
 * Handles Google's OAuth 2.0 redirect: exchanges the authorization `code` for an access token,
 * fetches the user's Google profile, provisions/loads the local user, and renders an HTML
 * interstitial that deep-links back into the FriendSpace app with `?token=...`.
 */
// Google OAuth 2.0 callback: exchanges authorization code and redirects back into CircleSpace app
router.get('/google/callback', async (req, res) => {
  try {
    const { code, error, state } = req.query;
    if (error || !code) {
      return res.status(400).send(`Google Sign-In failed: ${error || 'Missing code'}`);
    }

    // Decode base64url OAuth state containing appRedirect & callbackUrl
    let parsedState = {};
    if (typeof state === 'string' && state) {
      try {
        parsedState = JSON.parse(Buffer.from(state, 'base64url').toString('utf8'));
      } catch {
        parsedState = {};
      }
    }

    const { clientId, clientSecret, callbackUrl } = getGoogleOAuthConfig(req);
    const redirectUri = parsedState.callbackUrl || callbackUrl;

    // Exchange authorization code for Google OAuth access token
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });
    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.status(400).send(`Google token error: ${tokenData.error_description || tokenData.error || 'Unknown'}`);
    }

    // Fetch verified email, name, and avatar from Google UserInfo API
    const profileRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const profile = await profileRes.json();
    if (!profile.email) {
      return res.status(400).send('Google account did not return an email address.');
    }

    const { token } = await findOrCreateGoogleUser({
      email: profile.email,
      name: profile.name || '',
      avatarUrl: profile.picture || '',
    });

    // Build deep-link target URL and safely escape for HTML attribute + JS string literal
    const appRedirect = parsedState.appRedirect || 'circlespace://auth';
    const sep = appRedirect.includes('?') ? '&' : '?';
    const targetUrl = `${appRedirect}${sep}token=${encodeURIComponent(token)}`;
    const safeHref = targetUrl.replace(/"/g, '&quot;');
    const safeJs = JSON.stringify(targetUrl);
    return res.send(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Returning to FriendSpace…</title>
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; background: #0f172a; color: #f8fafc; display: grid; place-items: center; min-height: 100vh; padding: 24px; text-align: center; }
    .card { max-width: 360px; background: #1e293b; border-radius: 18px; padding: 26px; border: 1px solid #334155; }
    a { display: inline-block; margin-top: 16px; background: #6366f1; color: #fff; text-decoration: none; font-weight: 700; padding: 12px 22px; border-radius: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <h2>Signed in to FriendSpace!</h2>
    <p style="color:#94a3b8;font-size:14px;">Returning you to the app now…</p>
    <a href="${safeHref}">Open FriendSpace App</a>
  </div>
  <script>
    window.location.replace(${safeJs});
  </script>
</body>
</html>`);
  } catch (err) {
    res.status(500).send(`Google callback error: ${err.message}`);
  }
});

/**
 * POST /api/auth/google
 * Client-assisted Google sign-in endpoint. When `accessToken` is supplied, validates it
 * directly against Google's UserInfo endpoint. When `accessToken` is omitted (demo/mock),
 * strictly blocks signing into an existing email to prevent passwordless account hijacking.
 */
// Continue with Google (verifies Google accessToken when provided; blocks passwordless hijack of existing accounts)
router.post('/google', async (req, res) => {
  try {
    const { email, name, avatarUrl = '', accessToken = '' } = req.body;
    let verifiedEmail = '';
    let verifiedName = name || '';
    let verifiedAvatar = avatarUrl || '';

    if (accessToken) {
      // Security: verify token server-side with Google before trusting email/profile
      const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!userInfoRes.ok) {
        return res.status(401).json({ error: 'Google token verification failed' });
      }
      const profile = await userInfoRes.json();
      if (!profile?.email) {
        return res.status(400).json({ error: 'Google account did not return an email address' });
      }
      verifiedEmail = profile.email.trim().toLowerCase();
      verifiedName = profile.name || verifiedName;
      verifiedAvatar = profile.picture || verifiedAvatar;
    } else {
      if (!email || !email.trim()) {
        return res.status(400).json({ error: 'Google email is required' });
      }
      const cleanEmail = email.trim().toLowerCase();
      // Security check: disallow unverified email claims for already-registered accounts
      const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
      if (existing) {
        return res.status(401).json({
          error: 'Account already exists. Please sign in with your password or verified Google Sign-In.',
        });
      }
      verifiedEmail = cleanEmail;
    }

    const { token, user, isNewUser } = await findOrCreateGoogleUser({
      email: verifiedEmail,
      name: verifiedName,
      avatarUrl: verifiedAvatar,
    });
    res.json({ token, user, isNewUser });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/auth/complete-google-signup
 * Finalizes a newly created Google user's onboarding details (full name, chosen unique
 * username, birthdate, and a real bcrypt password for fallback login).
 */
// Complete Sign Up details (Full Name, Username, Birthdate, Password) after Google auth
router.post('/complete-google-signup', authenticateToken, async (req, res) => {
  try {
    const { name, username, birthday = '', password } = req.body;
    if (!name?.trim() || !username?.trim() || !birthday?.trim() || !password) {
      return res.status(400).json({
        error: 'Full name, username, birthdate, and password are required',
      });
    }
    const cleanUsername = username.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9_]/g, '');
    if (cleanUsername.length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters' });
    }
    if (String(password).length < 4) {
      return res.status(400).json({ error: 'Password must be at least 4 characters' });
    }

    // Ensure desired username isn't already owned by another account
    const taken = db
      .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
      .get(cleanUsername, req.user.id);
    if (taken) {
      return res.status(409).json({ error: 'Username is already taken' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    db.prepare(
      `UPDATE users
       SET name = ?, username = ?, birthday = ?, password_hash = ?
       WHERE id = ?`
    ).run(name.trim(), cleanUsername, birthday.trim(), passwordHash, req.user.id);

    const updated = db.prepare(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = ?`).get(req.user.id);
    res.json({ user: updated });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =========================================================================
// CURRENT USER STATS, PROFILE UPDATES & MEDIA AVATAR UPLOAD
// =========================================================================

/**
 * GET /api/auth/me
 * Returns the authenticated user's public profile along with aggregated social and
 * activity counters (friends, followers, following, groups, photos, and best group streak).
 */
// Get current user profile + quick stats
router.get('/me', authenticateToken, (req, res) => {
  const userId = req.user.id;
  // Count accepted mutual friendships
  const friendsCount = db
    .prepare(
      "SELECT COUNT(*) AS c FROM friendships WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'"
    )
    .get(userId, userId).c;
  // Followers = accepted friends UNION one-way followers from user_follows (deduplicated via UNION)
  const followersCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM (
         SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS uid
         FROM friendships WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
         UNION
         SELECT follower_id AS uid FROM user_follows WHERE following_id = ?
       )`
    )
    .get(userId, userId, userId, userId).c;
  // Following = accepted friends UNION one-way accounts I follow (deduplicated via UNION)
  const followingCount = db
    .prepare(
      `SELECT COUNT(*) AS c FROM (
         SELECT CASE WHEN requester_id = ? THEN addressee_id ELSE requester_id END AS uid
         FROM friendships WHERE (requester_id = ? OR addressee_id = ?) AND status = 'accepted'
         UNION
         SELECT following_id AS uid FROM user_follows WHERE follower_id = ?
       )`
    )
    .get(userId, userId, userId, userId).c;
  const groupsCount = db
    .prepare('SELECT COUNT(*) AS c FROM group_members WHERE user_id = ?')
    .get(userId).c;
  const photosCount = db
    .prepare('SELECT COUNT(*) AS c FROM photos WHERE uploaded_by = ?')
    .get(userId).c;
  // Highest streak across all groups the user belongs to
  const bestStreak = db
    .prepare(
      `SELECT COALESCE(MAX(g.streak_count), 0) AS s
       FROM groups g JOIN group_members gm ON gm.group_id = g.id
       WHERE gm.user_id = ?`
    )
    .get(userId).s;

  res.json({
    user: req.user,
    stats: { friendsCount, followersCount, followingCount, groupsCount, photosCount, bestStreak },
  });
});

/**
 * PUT /api/auth/profile
 * Dynamically builds a parameterized `UPDATE users` query for any provided profile fields
 * (name, unique username, bio, birthday, status text, public/private visibility, profile song).
 */
// Update profile details (name, username, bio, birthday, status_text, is_public)
router.put('/profile', authenticateToken, (req, res) => {
  try {
    const { name, username, bio, birthday, statusText, isPublic, profileSong, profileSongPreview } = req.body;
    const updates = [];
    const params = [];

    if (typeof name === 'string' && name.trim()) {
      updates.push('name = ?');
      params.push(name.trim());
    }

    if (typeof username === 'string' && username.trim()) {
      const cleanUsername = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (cleanUsername.length < 3) {
        return res.status(400).json({ error: 'Username must be at least 3 alphanumeric characters' });
      }
      // Verify new username does not collide with another user
      const conflict = db
        .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
        .get(cleanUsername, req.user.id);
      if (conflict) {
        return res.status(409).json({ error: 'That username is already taken' });
      }
      updates.push('username = ?');
      params.push(cleanUsername);
    }

    if (typeof bio === 'string') {
      updates.push('bio = ?');
      params.push(bio.trim().slice(0, 160));
    }

    if (typeof birthday === 'string') {
      updates.push('birthday = ?');
      params.push(birthday.trim().slice(0, 30));
    }

    if (typeof statusText === 'string') {
      updates.push('status_text = ?');
      params.push(statusText.trim().slice(0, 40) || 'Active');
    }

    if (typeof isPublic === 'boolean' || isPublic === 0 || isPublic === 1) {
      updates.push('is_public = ?');
      params.push(isPublic ? 1 : 0);
    }

    if (typeof profileSong === 'string') {
      updates.push('profile_song = ?');
      params.push(profileSong.trim().slice(0, 80));
    }

    if (typeof profileSongPreview === 'string') {
      updates.push('profile_song_preview = ?');
      params.push(profileSongPreview.trim().slice(0, 400));
    }

    if (updates.length === 0) {
      return res.status(400).json({ error: 'No profile fields provided to update' });
    }

    params.push(req.user.id);
    db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);

    const user = db.prepare(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = ?`).get(req.user.id);
    res.json({ message: 'Profile updated', user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/auth/avatar
 * Updates the user's profile picture from either a multipart `avatar` file (via Multer)
 * or a base64-encoded image string in JSON (used as web/fallback upload path).
 */
// Upload / update profile picture (supports both multipart file and base64 JSON)
router.post('/avatar', authenticateToken, uploadAvatar.single('avatar'), (req, res) => {
  try {
    let avatarUrl = '';

    if (req.file) {
      avatarUrl = `/uploads/avatars/${req.file.filename}`;
    } else if (req.body?.base64) {
      // Strip optional data URI prefix and decode raw base64 bytes to disk
      const raw = req.body.base64.replace(/^data:image\/\w+;base64,/, '');
      const filename = `dp_${Date.now()}_${Math.round(Math.random() * 1e6)}.jpg`;
      fs.writeFileSync(path.join(avatarDir, filename), Buffer.from(raw, 'base64'));
      avatarUrl = `/uploads/avatars/${filename}`;
    } else {
      return res.status(400).json({ error: 'Image is required' });
    }

    db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(avatarUrl, req.user.id);
    const user = db.prepare(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = ?`).get(req.user.id);
    res.json({ message: 'Profile photo updated', user });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/auth/password
 * Changes the authenticated user's password after verifying `currentPassword` with bcrypt.
 */
// Change password
router.post('/password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current and new passwords are required' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    const valid = await bcrypt.compare(currentPassword, row.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, req.user.id);

    res.json({ message: 'Password updated successfully!' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * POST /api/auth/subscription
 * Switches the authenticated user's subscription tier (`free` or `pro`) for demo/evaluation.
 */
// Upgrade or switch subscription plan (Simulated checkout for demo/viva)
router.post('/subscription', authenticateToken, (req, res) => {
  const { tier } = req.body;
  if (!['free', 'pro'].includes(tier)) {
    return res.status(400).json({ error: 'Invalid subscription tier' });
  }

  db.prepare('UPDATE users SET subscription_tier = ? WHERE id = ?').run(tier, req.user.id);

  const updatedUser = db.prepare(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = ?`).get(req.user.id);

  res.json({
    message: tier === 'pro' ? 'Welcome to FriendSpace Pro!' : 'Switched to Free plan.',
    user: updatedUser,
  });
});

export default router;
