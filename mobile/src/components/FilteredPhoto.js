// HINGLISH SUMMARY (FE-B): Is file me 14 Snapchat-inspired camera filters (Sunlit Glow, Soft Beauty, Day Stamp, 35mm Kodak, DigiCam 05, Retro Cam, etc.) ka rendering code hai.
// Shared component hone ki wajah se Camera me jo filter dikhta hai bilkul wahi Feed, Stories aur Group Photos me bhi dikhta hai.

/**
 * @file FilteredPhoto.js
 * @description Non-destructive SVG color-grading and lens-stamp renderer for photos across feeds, stories, and previews.
 *
 * Layer / Owner: Mobile Media / Creative Lenses (`src/components`)
 * Key Symbols:
 *   - `PHOTO_FILTERS` — Exported array of 14 lens presets (Original, Sunlit Glow, Soft Beauty, Day Stamp, White Doodles, 35mm Kodak, DigiCam 05, Retro Cam, B&W Film, etc.).
 *   - `getGradientSpec` — Maps lens IDs (including legacy aliases like `golden`, `dreamy`, `retro`, `bw`) to SVG gradient stops, vignette opacity, and HUD stamp types.
 *   - `FilterOverlay` — Renders `react-native-svg` linear/radial color grading, vignette, and optional decorative stamps (`weekday`, `doodle`, `y2k`, `vhs`).
 *   - `FilteredPhoto` (default export) — Composite `<Image>` + `<FilterOverlay>` wrapper preserving aspect ratio and touch pass-through.
 *
 * Data / Render Flow:
 *   1. Posts and stories store only a lightweight `filter` string ID in SQLite rather than mutating uploaded image bytes.
 *   2. At render time, `FilteredPhoto` draws the source image and stacks `FilterOverlay` (`pointerEvents="none"`) above it.
 *   3. `compact={true}` suppresses text/doodle HUD stamps on small thumbnails so only color grading shows.
 */
import React from 'react';
import { View, Image, Text, StyleSheet } from 'react-native';
import Svg, {
  Rect,
  Path,
  Circle,
  Defs,
  LinearGradient,
  RadialGradient,
  Stop,
} from 'react-native-svg';

// Ordered filter list rendered in post/story editor lens carousels
export const PHOTO_FILTERS = [
  { id: 'original', label: 'Original', lens: null },
  // Natural Snapchat-Inspired Aesthetic, Film & Color-Grading Lenses
  { id: 'sunlit', label: '☀️ Sunlit Glow', lens: 'sunlit' },
  { id: 'peachskin', label: '🍑 Soft Beauty', lens: 'peachskin' },
  { id: 'weekday', label: '✍️ Day Stamp', lens: 'weekday' },
  { id: 'doodle', label: '🤍 White Doodles', lens: 'doodle' },
  { id: 'sunset', label: '🌅 Sunset Haze', lens: 'sunset' },
  { id: 'kodak', label: '🎞️ 35mm Kodak', lens: 'kodak' },
  { id: 'moody', label: '🌑 Dark Moody', lens: 'moody' },
  { id: 'paris', label: '🥐 Paris Matte', lens: 'paris' },
  { id: 'midnight', label: '🌃 Blue Hour', lens: 'midnight' },
  { id: 'dior', label: '💎 Studio Crisp', lens: 'dior' },
  { id: 'y2k', label: '💿 DigiCam 05', lens: 'y2k' },
  { id: 'vhs', label: '📼 Retro Cam', lens: 'vhs' },
  { id: 'noir', label: '🎬 B&W Film', lens: 'noir' },
];

// Weekday lookup matching `Date.prototype.getDay()` indices (0 = Sunday)
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * Resolves SVG gradient colors, opacities, radial vs. linear mode, vignette strength, and HUD stamp type for a lens ID.
 * @param {string} lens - Filter identifier (supports current and legacy lens names).
 * @returns {object|null} Gradient/stamp specification or `null` for `'original'`.
 */
function getGradientSpec(lens) {
  switch (lens) {
    case 'sunlit':
    case 'golden':
      return {
        c1: '#FDE68A',
        o1: 0.34,
        c2: '#F59E0B',
        o2: 0.14,
        radial: true,
        vignette: 0.14,
      };
    case 'peachskin':
    case 'dreamy':
    case 'rose':
      return {
        c1: '#FDBA74',
        o1: 0.22,
        c2: '#FDA4AF',
        o2: 0.14,
        radial: true,
        vignette: 0.1,
      };
    case 'weekday':
      return {
        c1: '#FEF3C7',
        o1: 0.18,
        c2: '#78350F',
        o2: 0.16,
        vignette: 0.2,
        stamp: 'weekday',
      };
    case 'doodle':
      return {
        c1: '#FFF1F2',
        o1: 0.12,
        c2: '#F59E0B',
        o2: 0.1,
        vignette: 0.14,
        stamp: 'doodle',
      };
    case 'sunset':
      return {
        c1: '#FB7185',
        o1: 0.24,
        c2: '#F59E0B',
        o2: 0.22,
        vignette: 0.18,
      };
    case 'kodak':
    case 'retro':
    case 'sepia':
      return {
        c1: '#D97706',
        o1: 0.24,
        c2: '#451A03',
        o2: 0.22,
        vignette: 0.28,
        warmGrain: true,
      };
    case 'moody':
      return {
        c1: '#1E293B',
        o1: 0.28,
        c2: '#0F172A',
        o2: 0.34,
        vignette: 0.38,
      };
    case 'paris':
    case 'fade':
      return {
        c1: '#F8FAFC',
        o1: 0.22,
        c2: '#CBD5E1',
        o2: 0.18,
        vignette: 0.12,
      };
    case 'midnight':
    case 'teal':
      return {
        c1: '#0EA5E9',
        o1: 0.22,
        c2: '#1E1B4B',
        o2: 0.26,
        vignette: 0.24,
      };
    case 'dior':
      return {
        c1: '#E0F2FE',
        o1: 0.12,
        c2: '#334155',
        o2: 0.18,
        vignette: 0.22,
      };
    case 'y2k':
      return {
        c1: '#22D3EE',
        o1: 0.14,
        c2: '#EC4899',
        o2: 0.14,
        vignette: 0.2,
        stamp: 'y2k',
      };
    case 'vhs':
      return {
        c1: '#312E81',
        o1: 0.18,
        c2: '#0F172A',
        o2: 0.24,
        vignette: 0.32,
        stamp: 'vhs',
      };
    case 'noir':
    case 'bw':
      return {
        c1: '#111827',
        o1: 0.42,
        c2: '#000000',
        o2: 0.5,
        vignette: 0.38,
      };
    default:
      return null;
  }
}

/**
 * Absolute-positioned SVG color wash, vignette, and optional lens stamp layer.
 * @param {object} props
 * @param {string} [props.filter='original'] - Filter preset ID.
 * @param {boolean} [props.compact=false] - Hides text/vector stamps when rendering small preview thumbnails.
 * @returns {JSX.Element|null}
 */
export function FilterOverlay({ filter = 'original', compact = false }) {
  const spec = getGradientSpec(filter);
  if (!spec) return null;
  // Format live date/day strings for `weekday`, `y2k`, and `vhs` camera HUD stamps
  const now = new Date();
  const dayName = WEEKDAYS[now.getDay()];
  const dateLabel = `${String(now.getDate()).padStart(2, '0')} · ${String(now.getMonth() + 1).padStart(2, '0')} · ${String(now.getFullYear()).slice(-2)}`;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {/* Smooth Natural Gradient Color Grading + Edge Vignette */}
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} preserveAspectRatio="none">
        <Defs>
          {spec.radial ? (
            <RadialGradient id="lensGrad" cx="35%" cy="25%" r="78%">
              <Stop offset="0%" stopColor={spec.c1} stopOpacity={spec.o1} />
              <Stop offset="100%" stopColor={spec.c2} stopOpacity={spec.o2} />
            </RadialGradient>
          ) : (
            <LinearGradient id="lensGrad" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0%" stopColor={spec.c1} stopOpacity={spec.o1} />
              <Stop offset="100%" stopColor={spec.c2} stopOpacity={spec.o2} />
            </LinearGradient>
          )}
          <RadialGradient id="vignetteGrad" cx="50%" cy="50%" r="70%">
            <Stop offset="45%" stopColor="#000000" stopOpacity="0" />
            <Stop offset="100%" stopColor="#000000" stopOpacity={spec.vignette || 0.2} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#lensGrad)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#vignetteGrad)" />
      </Svg>

      {/* Handwritten Snapchat-style Weekday Overlay (like card #2 in screenshot) */}
      {spec.stamp === 'weekday' && !compact && (
        <View style={styles.dayOverlay}>
          <Text style={styles.dayScript}>{dayName}</Text>
          <Text style={styles.dayDate}>{dateLabel}</Text>
        </View>
      )}

      {/* Subtle White Line-Art Doodles (clouds, tiny heart, sparkle - like card #10 in screenshot) */}
      {spec.stamp === 'doodle' && !compact && (
        <Svg width="100%" height="100%" viewBox="0 0 200 320" style={StyleSheet.absoluteFill}>
          <Path
            d="M28 52 C28 45, 36 45, 36 52 C36 45, 44 45, 44 52 C44 60, 36 64, 36 64 C36 64, 28 60, 28 52 Z"
            stroke="rgba(255,255,255,0.85)"
            strokeWidth="1.6"
            fill="none"
          />
          <Path
            d="M142 94 Q146 84 156 88 Q162 80 170 88 Q178 90 174 98 Q162 102 142 94 Z"
            stroke="rgba(255,255,255,0.8)"
            strokeWidth="1.5"
            fill="none"
          />
          <Path
            d="M32 246 Q38 236 48 240 Q56 232 64 240 Q72 242 66 250 Q48 254 32 246 Z"
            stroke="rgba(255,255,255,0.8)"
            strokeWidth="1.5"
            fill="none"
          />
          <Path
            d="M158 228 L161 236 L169 239 L161 242 L158 250 L155 242 L147 239 L155 236 Z"
            stroke="rgba(255,255,255,0.88)"
            strokeWidth="1.3"
            fill="none"
          />
          <Circle cx="152" cy="54" r="2" fill="rgba(255,255,255,0.85)" />
        </Svg>
      )}

      {/* Minimal DigiCam Date HUD */}
      {spec.stamp === 'y2k' && !compact && (
        <View style={styles.hudCorner}>
          <Text style={styles.hudOrange}>{dateLabel}</Text>
        </View>
      )}

      {/* Retro Camcorder HUD */}
      {spec.stamp === 'vhs' && !compact && (
        <View style={styles.hudTop}>
          <Text style={styles.vhsBadge}>▶ PLAY · SP</Text>
          <Text style={styles.vhsBadge}>{dateLabel}</Text>
        </View>
      )}
    </View>
  );
}

/**
 * Renders an image with a non-destructive SVG filter overlay stacked on top.
 * @param {object} props
 * @param {string} props.uri - Image URI passed to React Native `<Image>`.
 * @param {string} [props.filter='original'] - Lens preset ID from `PHOTO_FILTERS`.
 * @param {object|Array} [props.style] - Container dimensions and border radius styles.
 * @param {'cover'|'contain'|'stretch'|'center'} [props.resizeMode='cover'] - Image resize mode.
 * @returns {JSX.Element}
 */
export default function FilteredPhoto({ uri, filter = 'original', style, resizeMode = 'cover' }) {
  return (
    <View style={[styles.wrap, style]}>
      <Image source={{ uri }} style={styles.img} resizeMode={resizeMode} />
      <FilterOverlay filter={filter} />
    </View>
  );
}

/**
 * Container clipping and HUD stamp typography styles.
 */
const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', position: 'relative' },
  img: { width: '100%', height: '100%' },
  dayOverlay: {
    position: 'absolute',
    bottom: '22%',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  dayScript: {
    color: '#fff',
    fontSize: 40,
    fontFamily: 'GreatVibes_400Regular',
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  dayDate: {
    color: 'rgba(255,255,255,0.88)',
    fontSize: 11,
    letterSpacing: 3,
    fontWeight: '700',
    marginTop: 2,
  },
  hudCorner: {
    position: 'absolute',
    bottom: 24,
    right: 18,
  },
  hudOrange: {
    color: '#FB923C',
    fontFamily: 'monospace',
    fontSize: 13,
    fontWeight: '800',
    textShadowColor: 'rgba(251,146,60,0.7)',
    textShadowRadius: 6,
  },
  hudTop: {
    position: 'absolute',
    top: 56,
    left: 16,
    right: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  vhsBadge: {
    color: '#E2E8F0',
    fontFamily: 'monospace',
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.38)',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
});
