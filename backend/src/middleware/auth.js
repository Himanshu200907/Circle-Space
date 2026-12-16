// HINGLISH SUMMARY (BE-A): Ye backend ka Security Guard (Middleware) hai — har private API par pahunchne se pehle JWT (digital ID card) verify karta hai.
// Ye token ke userId aur email dono ko database se match karta hai taaki bina login ya galat/purane token se koi kisi dusre ka account na khol sake (warna 401 error deta hai).

/**
 * @fileoverview JWT Authentication Middleware & User Account Utility Helpers
 *
 * Purpose:
 *   Provides Bearer JWT verification middleware (`authenticateToken`) to protect REST
 *   endpoints, defines the safe public projection of `users` columns (excluding `password_hash`),
 *   and supplies helper functions for generating friend invite codes and default avatar colors.
 *
 * Layer / Owner:
 *   Security / Middleware Layer — used by all protected Express routers and auth routes.
 *
 * Key Symbols:
 *   - `JWT_SECRET`: Signing/verification secret (reads `process.env.JWT_SECRET` with dev fallback).
 *   - `USER_PUBLIC_COLS`: Explicit SQL column whitelist preventing password hash leakage.
 *   - `authenticateToken(req, res, next)`: Express middleware validating JWT & live DB user.
 *   - `generateInviteCode()`: Generates an unambiguous 8-character alphanumeric friend code.
 *   - `pickAvatarColor()`: Picks a random vibrant hex color for newly registered users.
 *
 * Step-by-Step Authentication Flow:
 *   1. Extract `Authorization: Bearer <token>` header from incoming HTTP request.
 *   2. Verify JWT signature and expiration via `jwt.verify(token, JWT_SECRET)`.
 *   3. Query `users` by `payload.userId` and verify `payload.email` still matches the DB row
 *      (protects against stale tokens if a database was reset or row IDs were reused).
 *   4. Attach sanitized `req.user` object and invoke `next()`, or return HTTP 401.
 */

import jwt from 'jsonwebtoken';
import db from '../db.js';

/** Secret key used to sign and verify 30-day session JWTs. */
export const JWT_SECRET = process.env.JWT_SECRET || 'circlespace-dev-secret-key-2026';

/** Safe column list for `users` queries so `password_hash` is never returned to clients. */
export const USER_PUBLIC_COLS =
  'id, name, username, email, avatar_color, avatar_url, bio, birthday, status_text, profile_song, profile_song_preview, is_public, auth_provider, invite_code, subscription_tier, created_at';

/**
 * Express authentication middleware that verifies the Bearer JWT token and loads the
 * corresponding user record onto `req.user`.
 *
 * @param {import('express').Request} req - Express request (expects `Authorization: Bearer ...`).
 * @param {import('express').Response} res - Express response (returns 401 on missing/invalid session).
 * @param {import('express').NextFunction} next - Proceeds to route handler when authenticated.
 */
export function authenticateToken(req, res, next) {
  // Parse Bearer token from Authorization header
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    // Verify JWT cryptographic signature and expiry
    const payload = jwt.verify(token, JWT_SECRET);
    // Fetch live user profile using public-only columns
    const user = db
      .prepare(`SELECT ${USER_PUBLIC_COLS} FROM users WHERE id = ?`)
      .get(payload.userId);

    // Security check: ensure user still exists and email matches token claim (guards against DB reset)
    if (!user || !payload.email || user.email !== payload.email) {
      return res.status(401).json({ error: 'Session expired. Please sign in again.' });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

/**
 * Generates an 8-character uppercase friend invite code using an unambiguous alphabet
 * (excludes visually confusing characters like `0`, `O`, `1`, `I`).
 *
 * @returns {string} 8-character invite code (e.g. `K7M9P2X4`).
 */
export function generateInviteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

/** Curated palette of accessible, high-contrast avatar background colors. */
const AVATAR_COLORS = [
  '#6366F1', '#EC4899', '#10B981', '#F59E0B',
  '#3B82F6', '#8B5CF6', '#EF4444', '#14B8A6',
];

/**
 * Randomly selects a default avatar background hex color for new user accounts.
 *
 * @returns {string} Hex color string from `AVATAR_COLORS`.
 */
export function pickAvatarColor() {
  return AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)];
}
