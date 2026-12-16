// HINGLISH SUMMARY (BE-B): Is file me Stickers aur GIFs ke liye backend APIs hain — yahan aapko GIF search (Tenor/Giphy + offline fallback library) aur Custom Photo Stickers save/list/delete karne ka saara code milega.

/**
 * @fileoverview Animated GIF search and Custom Sticker Pack routes.
 *
 * Layer / Owner : Backend Express Router, mounted in `backend/src/index.js`.
 * Storage       : SQLite (`stickers`, `friendships`, `users`) and Multer disk storage
 *                 under `backend/uploads/stickers/`.
 *
 * Key Exports   : `router` (default).
 *
 * Data Flow:
 *  1. `GET /gifs/search` queries Giphy (if `GIPHY_API_KEY` set), else Tenor (if `TENOR_API_KEY`
 *     set), else Rappid public endpoint with short abort timeouts, gracefully falling back to
 *     the curated `BUILTIN_GIFS` Noto Emoji animated GIF library on error or empty query.
 *  2. `GET /stickers` returns the caller's custom stickers, shared stickers (`is_shared = 1`)
 *     from accepted friends (limit 60), and the built-in `BUILTIN_STICKER_PACKS` preset badges.
 *  3. `POST /stickers` creates a custom photo sticker (multipart or base64) with frame style,
 *     overlay text, badge emoji, and friend-sharing toggle.
 *  4. `DELETE /stickers/:stickerId` restricts deletion to `creator_id` and removes the file.
 */

import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import db from '../db.js';
import { authenticateToken } from '../middleware/auth.js';

// ============================================================================
// Sticker Upload Storage & Multer Configuration
// ============================================================================

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const stickersDir = path.join(__dirname, '..', '..', 'uploads', 'stickers');
// Ensure custom sticker upload directory exists at startup
fs.mkdirSync(stickersDir, { recursive: true });

// 10 MB upload limit per custom sticker image
const uploadSticker = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, stickersDir),
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '') || '.png';
      cb(null, `stk_${Date.now()}_${Math.round(Math.random() * 1e6)}${ext}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const router = express.Router();

// ============================================================================
// Built-In GIF & Sticker Fallbacks
// ============================================================================

// Curated animated GIF reaction library (Noto Color Emoji animated GIFs + clean keywords)
// Always works offline/online cleanly and combines with live search when available.
const BUILTIN_GIFS = [
  { id: 'gif_lol', title: 'Haha Laughing LOL', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f602/512.gif', emoji: '😂', tags: 'laugh lol haha funny comedy meme rofl' },
  { id: 'gif_rofl', title: 'ROFL Dying', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f923/512.gif', emoji: '🤣', tags: 'rofl lmao dying funny laugh' },
  { id: 'gif_love', title: 'Heart Love', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2764_fe0f/512.gif', emoji: '❤️', tags: 'love heart cute romance pyaar dil' },
  { id: 'gif_heart_eyes', title: 'Heart Eyes Crush', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f60d/512.gif', emoji: '😍', tags: 'crush love wow cute adore' },
  { id: 'gif_fire', title: 'Fire Lit', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/512.gif', emoji: '🔥', tags: 'fire lit hot amazing awesome op' },
  { id: 'gif_party', title: 'Party Celebrate', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f973/512.gif', emoji: '🥳', tags: 'party celebrate birthday congrats cheers' },
  { id: 'gif_popper', title: 'Congrats Confetti', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f389/512.gif', emoji: '🎉', tags: 'congrats celebration party yay' },
  { id: 'gif_cool', title: 'Cool Swag', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f60e/512.gif', emoji: '😎', tags: 'cool swag sunglasses attitude hero' },
  { id: 'gif_mindblown', title: 'Mind Blown', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f92f/512.gif', emoji: '🤯', tags: 'wow shocked mindblown crazy kya' },
  { id: 'gif_scream', title: 'OMG Shocked', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f631/512.gif', emoji: '😱', tags: 'omg shock scared surprise' },
  { id: 'gif_cry', title: 'Sad Crying', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f62d/512.gif', emoji: '😭', tags: 'cry sad emotional miss please' },
  { id: 'gif_plead', title: 'Please Puppy Eyes', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f97a/512.gif', emoji: '🥺', tags: 'please cute sorry puppy' },
  { id: 'gif_kiss', title: 'Flying Kiss', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f618/512.gif', emoji: '😘', tags: 'kiss love muah goodnight' },
  { id: 'gif_hug', title: 'Warm Hug', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f917/512.gif', emoji: '🤗', tags: 'hug love comfort friend' },
  { id: 'gif_clap', title: 'Clapping Bravo', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f44f/512.gif', emoji: '👏', tags: 'clap applause bravo well done' },
  { id: 'gif_dance', title: 'Let Us Dance', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f483/512.gif', emoji: '💃', tags: 'dance vibe music party' },
  { id: 'gif_angry', title: 'Angry Mad', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f621/512.gif', emoji: '😡', tags: 'angry mad gussa rage' },
  { id: 'gif_eyeroll', title: 'Eye Roll Bruh', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f644/512.gif', emoji: '🙄', tags: 'bruh eyeroll whatever sarcasm' },
  { id: 'gif_think', title: 'Thinking Hmm', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f914/512.gif', emoji: '🤔', tags: 'think hmm sus really' },
  { id: 'gif_wink', title: 'Wink Flirt', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f609/512.gif', emoji: '😉', tags: 'wink flirt secret ok' },
  { id: 'gif_salute', title: 'Respect Salute', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1fae1/512.gif', emoji: '🫡', tags: 'salute respect sir boss ok' },
  { id: 'gif_skull', title: 'Dead 💀', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f480/512.gif', emoji: '💀', tags: 'dead skull bruh funny' },
  { id: 'gif_ghost', title: 'Boo Ghost', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f47b/512.gif', emoji: '👻', tags: 'ghost boo prank spooky' },
  { id: 'gif_100', title: '100 Facts', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f4af/512.gif', emoji: '💯', tags: '100 real facts agree' },
  { id: 'gif_rocket', title: 'To The Moon', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f680/512.gif', emoji: '🚀', tags: 'rocket fast moon go' },
  { id: 'gif_wave', title: 'Hello Bye Wave', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f44b/512.gif', emoji: '👋', tags: 'hi hello hey bye wave' },
  { id: 'gif_sleep', title: 'Sleepy Goodnight', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f634/512.gif', emoji: '😴', tags: 'sleep tired goodnight boring gn' },
  { id: 'gif_sparkle', title: 'Sparkle Magic', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/2728/512.gif', emoji: '✨', tags: 'magic sparkle slay shine' },
  { id: 'gif_crown', title: 'King Queen Crown', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f451/512.gif', emoji: '👑', tags: 'king queen boss crown legend' },
  { id: 'gif_popcorn', title: 'Drama Popcorn', url: 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f37f/512.gif', emoji: '🍿', tags: 'drama popcorn movie tea gossip' },
];

// Preset colored reaction sticker badges rendered natively in chat bubbles without image assets
const BUILTIN_STICKER_PACKS = [
  { id: 'pack_bro', kind: 'preset', title: 'KYA SCENE?', emoji: '😎', bg: '#6366F1', textColor: '#FFFFFF' },
  { id: 'pack_op', kind: 'preset', title: 'BHAI OP!', emoji: '🔥', bg: '#EF4444', textColor: '#FFFFFF' },
  { id: 'pack_lol', kind: 'preset', title: 'HAHAHAHA', emoji: '😂', bg: '#F59E0B', textColor: '#111827' },
  { id: 'pack_love', kind: 'preset', title: 'DIL SE ❤️', emoji: '🫶', bg: '#EC4899', textColor: '#FFFFFF' },
  { id: 'pack_chill', kind: 'preset', title: 'FULL CHILL', emoji: '🧊', bg: '#0EA5E9', textColor: '#FFFFFF' },
  { id: 'pack_party', kind: 'preset', title: 'AAJ PARTY!', emoji: '🥳', bg: '#8B5CF6', textColor: '#FFFFFF' },
  { id: 'pack_wait', kind: 'preset', title: 'RUK ZARA', emoji: '✋', bg: '#10B981', textColor: '#FFFFFF' },
  { id: 'pack_dead', kind: 'preset', title: 'KHATAM 💀', emoji: '💀', bg: '#1E293B', textColor: '#FDE047' },
  { id: 'pack_sus', kind: 'preset', title: 'SUS HAI', emoji: '🤨', bg: '#F97316', textColor: '#FFFFFF' },
  { id: 'pack_miss', kind: 'preset', title: 'MISS U 🥺', emoji: '🥺', bg: '#A855F7', textColor: '#FFFFFF' },
  { id: 'pack_legend', kind: 'preset', title: 'LEGEND', emoji: '👑', bg: '#EAB308', textColor: '#111827' },
  { id: 'pack_gm', kind: 'preset', title: 'GOOD MORNING', emoji: '☀️', bg: '#06B6D4', textColor: '#FFFFFF' },
];

// ============================================================================
// GIF Search & Sticker CRUD Routes
// ============================================================================

/**
 * GET /api/gifs/search?q=...
 * Searches animated GIFs using a tiered provider chain:
 *   1. Giphy API (`GIPHY_API_KEY`)
 *   2. Tenor API (`TENOR_API_KEY`)
 *   3. Rappid public GIF search (when a query string is provided)
 * Always merges matching `BUILTIN_GIFS` and falls back to the top 12 curated GIFs if empty.
 */
// Search or browse animated GIFs (combines optional Giphy/Tenor/Rappid live results + reliable curated GIFs)
router.get('/gifs/search', authenticateToken, async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();

  let liveResults = [];
  try {
    const giphyKey = process.env.GIPHY_API_KEY;
    const tenorKey = process.env.TENOR_API_KEY;
    if (giphyKey) {
      const url = q
        ? `https://api.giphy.com/v1/gifs/search?api_key=${encodeURIComponent(giphyKey)}&q=${encodeURIComponent(q)}&limit=20&rating=pg-13`
        : `https://api.giphy.com/v1/gifs/trending?api_key=${encodeURIComponent(giphyKey)}&limit=20&rating=pg-13`;
      // Short timeout prevents slow upstream GIF APIs from stalling the chat picker
      const resp = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (resp.ok) {
        const json = await resp.json();
        liveResults = (json.data || [])
          .map((g) => ({
            id: `giphy_${g.id}`,
            title: g.title || 'GIF',
            url: g.images?.fixed_width?.url || g.images?.downsized?.url || '',
            emoji: '🎞️',
          }))
          .filter((g) => Boolean(g.url));
      }
    } else if (tenorKey) {
      const url = q
        ? `https://tenor.googleapis.com/v2/search?key=${encodeURIComponent(tenorKey)}&q=${encodeURIComponent(q)}&limit=20`
        : `https://tenor.googleapis.com/v2/featured?key=${encodeURIComponent(tenorKey)}&limit=20`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(2500) });
      if (resp.ok) {
        const json = await resp.json();
        liveResults = (json.results || [])
          .map((g) => ({
            id: `tenor_${g.id}`,
            title: g.content_description || 'GIF',
            url: g.media_formats?.tinygif?.url || g.media_formats?.gif?.url || '',
            emoji: '🎞️',
          }))
          .filter((g) => Boolean(g.url));
      }
    } else if (q) {
      // Unkeyed fallback when neither Giphy nor Tenor API keys are configured in environment
      const resp = await fetch(`https://rappid.org/apis/gifs.php?query=${encodeURIComponent(q)}`, {
        signal: AbortSignal.timeout(2000),
      });
      if (resp.ok) {
        const json = await resp.json();
        if (Array.isArray(json?.data)) {
          liveResults = json.data
            .slice(0, 12)
            .map((url, idx) => ({
              id: `rappid_${idx}_${q}`,
              title: q,
              url: typeof url === 'string' ? url : url?.url || '',
              emoji: '🎞️',
            }))
            .filter((g) => g.url.startsWith('http'));
        }
      }
    }
  } catch {
    // Gracefully fall back to curated animated GIF library below
  }

  const filteredBuiltin = q
    ? BUILTIN_GIFS.filter(
        (g) => g.title.toLowerCase().includes(q) || g.tags.toLowerCase().includes(q)
      )
    : BUILTIN_GIFS;

  const gifs = [...liveResults, ...filteredBuiltin];
  // Guarantee non-empty picker results even if a niche query matches zero live or built-in items
  res.json({ gifs: gifs.length > 0 ? gifs : BUILTIN_GIFS.slice(0, 12) });
});

/**
 * GET /api/stickers
 * Returns the caller's custom stickers, shared stickers created by accepted friends (limit 60),
 * and the built-in `BUILTIN_STICKER_PACKS` preset array.
 */
// List user's custom stickers, friends' shared stickers, and built-in packs
router.get('/stickers', authenticateToken, (req, res) => {
  const userId = req.user.id;
  const myStickers = db
    .prepare(
      `SELECT s.*, u.name AS creator_name, u.username AS creator_username
       FROM stickers s
       JOIN users u ON u.id = s.creator_id
       WHERE s.creator_id = ?
       ORDER BY s.id DESC`
    )
    .all(userId);

  // Only expose friend stickers that are both explicitly shared (`is_shared = 1`) and from accepted friends
  const friendsStickers = db
    .prepare(
      `SELECT s.*, u.name AS creator_name, u.username AS creator_username
       FROM stickers s
       JOIN users u ON u.id = s.creator_id
       WHERE s.creator_id != ?
         AND s.is_shared = 1
         AND s.creator_id IN (
           SELECT CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
           FROM friendships f
           WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'accepted'
         )
       ORDER BY s.id DESC
       LIMIT 60`
    )
    .all(userId, userId, userId, userId);

  res.json({
    myStickers,
    friendsStickers,
    packs: BUILTIN_STICKER_PACKS,
  });
});

/**
 * POST /api/stickers
 * Creates a custom sticker from an uploaded image (multipart or base64 JSON) with validated
 * `frameStyle`, bounded `title`/`overlayText`/`badgeEmoji`, and `isShared` visibility flag.
 */
// Create a custom sticker from any photo (e.g. a friend's photo) + frame + overlay text
router.post('/stickers', authenticateToken, uploadSticker.single('image'), (req, res) => {
  let imageUrl = '';
  if (req.file) {
    imageUrl = `/uploads/stickers/${req.file.filename}`;
  } else if (req.body?.base64) {
    // Web/base64 fallback writes decoded PNG bytes directly to uploads/stickers
    const raw = String(req.body.base64).replace(/^data:image\/\w+;base64,/, '');
    const filename = `stk_${Date.now()}_${Math.round(Math.random() * 1e6)}.png`;
    fs.writeFileSync(path.join(stickersDir, filename), Buffer.from(raw, 'base64'));
    imageUrl = `/uploads/stickers/${filename}`;
  }

  if (!imageUrl) {
    return res.status(400).json({ error: 'Sticker photo is required' });
  }

  // Whitelist allowed decorative frames; default to 'circle' if omitted or unknown
  const allowedFrames = ['circle', 'rounded', 'polaroid', 'pop_pink', 'pop_gold', 'none'];
  const frameStyle = allowedFrames.includes(req.body?.frameStyle) ? req.body.frameStyle : 'circle';
  const title = String(req.body?.title || '').trim().slice(0, 40);
  const overlayText = String(req.body?.overlayText || '').trim().slice(0, 32);
  const badgeEmoji = String(req.body?.badgeEmoji || '').trim().slice(0, 8);
  const isShared = req.body?.isShared === false || req.body?.isShared === 'false' || req.body?.isShared === 0 ? 0 : 1;

  const result = db
    .prepare(
      `INSERT INTO stickers (creator_id, title, image_url, frame_style, overlay_text, badge_emoji, is_shared)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.user.id, title, imageUrl, frameStyle, overlayText, badgeEmoji, isShared);

  const sticker = db
    .prepare(
      `SELECT s.*, u.name AS creator_name, u.username AS creator_username
       FROM stickers s
       JOIN users u ON u.id = s.creator_id
       WHERE s.id = ?`
    )
    .get(result.lastInsertRowid);

  res.status(201).json({ sticker });
});

/**
 * DELETE /api/stickers/:stickerId
 * Deletes a custom sticker (creator-only) and removes its local image file from `uploads/stickers/`.
 */
router.delete('/stickers/:stickerId', authenticateToken, (req, res) => {
  const stickerId = Number(req.params.stickerId);
  const sticker = db.prepare('SELECT * FROM stickers WHERE id = ?').get(stickerId);
  if (!sticker) return res.status(404).json({ error: 'Sticker not found' });
  if (sticker.creator_id !== req.user.id) {
    return res.status(403).json({ error: 'Only creator can delete this sticker' });
  }
  db.prepare('DELETE FROM stickers WHERE id = ?').run(stickerId);
  if (sticker.image_url?.startsWith('/uploads/stickers/')) {
    const filePath = path.join(__dirname, '..', '..', sticker.image_url);
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch {}
    }
  }
  res.json({ message: 'Sticker deleted' });
});

export default router;
