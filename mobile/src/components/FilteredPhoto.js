import React from 'react';
import { View, Image, Text, StyleSheet } from 'react-native';
import Svg, {
  Rect,
  Path,
  Circle,
  Line,
  G,
  Polygon,
  Defs,
  LinearGradient,
  Stop,
} from 'react-native-svg';

export const PHOTO_FILTERS = [
  { id: 'original', label: 'Original', overlay: null, opacity: 0 },
  // Funny & Cool Snapchat-Inspired Lenses
  { id: 'thuglife', label: '🕶️ Deal With It', overlay: '#0F172A', opacity: 0.14, lens: 'thuglife' },
  { id: 'lasereyes', label: '⚡ Laser Eyes', overlay: '#7F1D1D', opacity: 0.16, lens: 'lasereyes' },
  { id: 'clown', label: '🤡 Clown Mode', overlay: '#F59E0B', opacity: 0.1, lens: 'clown' },
  { id: 'devil', label: '😈 Demon Time', overlay: '#DC2626', opacity: 0.18, lens: 'devil' },
  { id: 'angel', label: '😇 Angelic', overlay: '#FEF3C7', opacity: 0.18, lens: 'angel' },
  { id: 'crylaugh', label: '😭 Bro What', overlay: '#0EA5E9', opacity: 0.12, lens: 'crylaugh' },
  { id: 'alien', label: '👽 Area 51', overlay: '#10B981', opacity: 0.16, lens: 'alien' },
  { id: 'wanted', label: '🤠 Wanted', overlay: '#78350F', opacity: 0.28, lens: 'wanted' },
  { id: 'mainchar', label: '⭐ Main Char', overlay: '#F43F5E', opacity: 0.1, lens: 'mainchar' },
  { id: 'butterfly', label: '🦋 Fairy Aura', overlay: '#A855F7', opacity: 0.14, lens: 'butterfly' },
  // Aesthetic Camcorder & Film Filters
  { id: 'y2k', label: '💿 Y2K Cam', overlay: '#06B6D4', opacity: 0.14, lens: 'y2k' },
  { id: 'vhs', label: '📼 90s VHS', overlay: '#312E81', opacity: 0.2, lens: 'vhs' },
  { id: 'cyberpunk', label: '🌆 Cyberpunk', overlay: '#EC4899', opacity: 0.18, lens: 'cyberpunk' },
  { id: 'golden', label: '✨ Golden Hour', overlay: '#F59E0B', opacity: 0.24 },
  { id: 'dreamy', label: '🌸 Soft Dream', overlay: '#FB7185', opacity: 0.16 },
  { id: 'noir', label: '🎬 Noir B&W', overlay: '#0F172A', opacity: 0.44 },
];

// Map legacy filter IDs so previously saved posts keep rendering smoothly
const LEGACY_MAP = {
  retro: { overlay: '#D97706', opacity: 0.18 },
  sepia: { overlay: '#78350F', opacity: 0.28 },
  fade: { overlay: '#E5E7EB', opacity: 0.24 },
  rose: { overlay: '#F43F5E', opacity: 0.16 },
  teal: { overlay: '#0F766E', opacity: 0.2 },
  neon: { overlay: '#7C3AED', opacity: 0.2 },
  bw: { overlay: '#111827', opacity: 0.42 },
  bunny: { overlay: '#F472B6', opacity: 0.12, lens: 'butterfly' },
  puppy: { overlay: '#F59E0B', opacity: 0.1, lens: 'clown' },
  hearts: { overlay: '#FB7185', opacity: 0.14, lens: 'mainchar' },
  shades: { overlay: '#0F172A', opacity: 0.14, lens: 'thuglife' },
  crown: { overlay: '#FEF3C7', opacity: 0.16, lens: 'angel' },
};

export function FilterOverlay({ filter = 'original', compact = false }) {
  const f =
    PHOTO_FILTERS.find((item) => item.id === filter) ||
    LEGACY_MAP[filter] ||
    PHOTO_FILTERS[0];
  const lens = f.lens;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {!!f.overlay && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: f.overlay, opacity: f.opacity }]} />
      )}

      {/* Pixel Sunglasses + Gold Chain (Thug Life / Deal With It) */}
      {lens === 'thuglife' && (
        <View style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice">
            <G transform="translate(36, 98)">
              <Rect x="0" y="6" width="128" height="7" fill="#000" />
              <Rect x="10" y="13" width="46" height="22" fill="#000" />
              <Rect x="72" y="13" width="46" height="22" fill="#000" />
              <Rect x="16" y="35" width="34" height="6" fill="#000" />
              <Rect x="78" y="35" width="34" height="6" fill="#000" />
              <Rect x="18" y="17" width="8" height="4" fill="#fff" />
              <Rect x="26" y="21" width="8" height="4" fill="#fff" />
              <Rect x="80" y="17" width="8" height="4" fill="#fff" />
              <Rect x="88" y="21" width="8" height="4" fill="#fff" />
            </G>
            <Path
              d="M46 196 Q100 242 154 196"
              stroke="#FACC15"
              strokeWidth="7"
              strokeDasharray="6 4"
              fill="none"
            />
            <Polygon points="100,218 112,232 100,248 88,232" fill="#FDE047" stroke="#B45309" strokeWidth="2" />
          </Svg>
          {!compact && (
            <View style={[styles.memeBanner, { bottom: '18%', backgroundColor: '#000' }]}>
              <Text style={[styles.memeText, { color: '#FDE047', letterSpacing: 2 }]}>DEAL WITH IT</Text>
            </View>
          )}
        </View>
      )}

      {/* Blazing Laser Eyes */}
      {lens === 'lasereyes' && (
        <View style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 200 300" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="laserGrad" x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity="1" />
                <Stop offset="0.35" stopColor="#EF4444" stopOpacity="0.95" />
                <Stop offset="1" stopColor="#DC2626" stopOpacity="0" />
              </LinearGradient>
            </Defs>
            <Polygon points="72,115 0,210 18,235" fill="url(#laserGrad)" />
            <Polygon points="128,115 200,210 182,235" fill="url(#laserGrad)" />
            <Line x1="72" y1="115" x2="0" y2="220" stroke="#FFF" strokeWidth="3.5" />
            <Line x1="128" y1="115" x2="200" y2="220" stroke="#FFF" strokeWidth="3.5" />
            <Circle cx="72" cy="115" r="11" fill="#EF4444" opacity="0.7" />
            <Circle cx="72" cy="115" r="5" fill="#FFF" />
            <Circle cx="128" cy="115" r="11" fill="#EF4444" opacity="0.7" />
            <Circle cx="128" cy="115" r="5" fill="#FFF" />
          </Svg>
          {!compact && (
            <View style={[styles.memeBanner, { top: '12%', backgroundColor: 'rgba(220,38,38,0.85)' }]}>
              <Text style={styles.memeText}>⚡ LOCKED IN ⚡</Text>
            </View>
          )}
        </View>
      )}

      {/* Funny Rainbow Wig + Shiny Red Clown Nose */}
      {lens === 'clown' && (
        <View style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice">
            <G opacity="0.92">
              <Circle cx="44" cy="70" r="26" fill="#EF4444" />
              <Circle cx="70" cy="48" r="28" fill="#F59E0B" />
              <Circle cx="100" cy="42" r="30" fill="#10B981" />
              <Circle cx="130" cy="48" r="28" fill="#3B82F6" />
              <Circle cx="156" cy="70" r="26" fill="#A855F7" />
            </G>
            <Circle cx="100" cy="146" r="16" fill="#DC2626" />
            <Circle cx="94" cy="140" r="4.5" fill="#FFF" opacity="0.85" />
          </Svg>
          {!compact && (
            <View style={[styles.memeBanner, { bottom: '18%', backgroundColor: 'rgba(239,68,68,0.88)' }]}>
              <Text style={styles.memeText}>🎪 CERTIFIED CLOWN 🤡</Text>
            </View>
          )}
        </View>
      )}

      {/* Glowing Demon Horns */}
      {lens === 'devil' && (
        <View style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice">
            <Path d="M68 82 Q44 38 36 18 Q58 44 82 64 Z" fill="#EF4444" stroke="#FCA5A5" strokeWidth="2" />
            <Path d="M132 82 Q156 38 164 18 Q142 44 118 64 Z" fill="#EF4444" stroke="#FCA5A5" strokeWidth="2" />
          </Svg>
          {!compact && (
            <View style={[styles.memeBanner, { top: '12%', backgroundColor: 'rgba(127,29,29,0.88)' }]}>
              <Text style={[styles.memeText, { color: '#FCA5A5' }]}>😈 DEMON TIME</Text>
            </View>
          )}
        </View>
      )}

      {/* Glowing Golden Halo + Angel Wings */}
      {lens === 'angel' && (
        <View style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice">
            <Path
              d="M52 54 A48 12 0 1 0 148 54 A48 12 0 1 0 52 54 Z"
              stroke="#FDE047"
              strokeWidth="6"
              fill="none"
            />
            <Path d="M24 140 Q4 110 18 88 Q42 114 48 148 Z" fill="rgba(255,255,255,0.82)" />
            <Path d="M176 140 Q196 110 182 88 Q158 114 152 148 Z" fill="rgba(255,255,255,0.82)" />
          </Svg>
          {!compact && (
            <View style={[styles.memeBanner, { bottom: '18%', backgroundColor: 'rgba(254,243,199,0.9)' }]}>
              <Text style={[styles.memeText, { color: '#92400E' }]}>😇 PURE ANGEL VIBES ✨</Text>
            </View>
          )}
        </View>
      )}

      {/* Dramatic Anime Tears / Crying Laughing */}
      {lens === 'crylaugh' && (
        <View style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice">
            <Path d="M62 122 C44 148, 38 190, 52 215 C64 195, 72 152, 68 122 Z" fill="#38BDF8" opacity="0.88" />
            <Path d="M138 122 C156 148, 162 190, 148 215 C136 195, 128 152, 132 122 Z" fill="#38BDF8" opacity="0.88" />
            <Circle cx="53" cy="202" r="4" fill="#FFF" opacity="0.85" />
            <Circle cx="147" cy="202" r="4" fill="#FFF" opacity="0.85" />
          </Svg>
          {!compact && (
            <View style={[styles.memeBanner, { bottom: '18%', backgroundColor: 'rgba(2,132,199,0.88)' }]}>
              <Text style={styles.memeText}>BRO WHAT?! 😭😂</Text>
            </View>
          )}
        </View>
      )}

      {/* Area 51 UFO Abduction */}
      {lens === 'alien' && (
        <View style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice">
            <Polygon points="84,56 116,56 168,260 32,260" fill="#4ADE80" opacity="0.22" />
            <Path d="M74 48 A26 16 0 0 1 126 48 Z" fill="#86EFAC" />
            <Path d="M56 50 Q100 66 144 50 Q100 38 56 50 Z" fill="#94A3B8" stroke="#22C55E" strokeWidth="2" />
            <Circle cx="76" cy="51" r="2.5" fill="#FDE047" />
            <Circle cx="100" cy="54" r="2.5" fill="#FDE047" />
            <Circle cx="124" cy="51" r="2.5" fill="#FDE047" />
          </Svg>
          {!compact && (
            <View style={[styles.memeBanner, { top: '23%', backgroundColor: 'rgba(6,78,59,0.85)' }]}>
              <Text style={[styles.memeText, { color: '#4ADE80' }]}>👽 ABDUCTING NOW...</Text>
            </View>
          )}
        </View>
      )}

      {/* Western Wanted Frame */}
      {lens === 'wanted' && (
        <View style={[StyleSheet.absoluteFill, styles.wantedFrame]}>
          {!compact && (
            <>
              <Text style={styles.wantedTitle}>WANTED</Text>
              <View style={{ flex: 1 }} />
              <View style={[styles.memeBanner, { bottom: '16%', backgroundColor: '#78350F' }]}>
                <Text style={[styles.memeText, { color: '#FDE68A' }]}>REWARD ₹10,00,000</Text>
              </View>
            </>
          )}
        </View>
      )}

      {/* Anime Speedlines + Rosy Blush (Main Character) */}
      {lens === 'mainchar' && (
        <View style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 200 300" preserveAspectRatio="none">
            <Line x1="0" y1="0" x2="55" y2="75" stroke="#FFF" strokeWidth="2" opacity="0.55" />
            <Line x1="200" y1="0" x2="145" y2="75" stroke="#FFF" strokeWidth="2" opacity="0.55" />
            <Line x1="0" y1="300" x2="55" y2="215" stroke="#FFF" strokeWidth="2" opacity="0.55" />
            <Line x1="200" y1="300" x2="145" y2="215" stroke="#FFF" strokeWidth="2" opacity="0.55" />
            <Circle cx="56" cy="146" r="14" fill="#FB7185" opacity="0.45" />
            <Circle cx="144" cy="146" r="14" fill="#FB7185" opacity="0.45" />
          </Svg>
          {!compact && (
            <View style={[styles.memeBanner, { bottom: '18%', backgroundColor: 'rgba(244,63,94,0.88)' }]}>
              <Text style={styles.memeText}>★ MAIN CHARACTER ★</Text>
            </View>
          )}
        </View>
      )}

      {/* Iridescent Butterfly Fairy Crown */}
      {lens === 'butterfly' && (
        <View style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" viewBox="0 0 200 300" preserveAspectRatio="xMidYMid slice">
            <G transform="translate(36, 46) rotate(-14)">
              <Path d="M16 14 C2 2, 0 22, 14 20 Z" fill="#E879F9" opacity="0.9" />
              <Path d="M18 14 C32 2, 34 22, 20 20 Z" fill="#C084FC" opacity="0.9" />
            </G>
            <G transform="translate(132, 40) rotate(16)">
              <Path d="M16 14 C2 2, 0 22, 14 20 Z" fill="#60A5FA" opacity="0.9" />
              <Path d="M18 14 C32 2, 34 22, 20 20 Z" fill="#F472B6" opacity="0.9" />
            </G>
            <G transform="translate(84, 24)">
              <Path d="M16 14 C2 2, 0 22, 14 20 Z" fill="#FDE047" opacity="0.95" />
              <Path d="M18 14 C32 2, 34 22, 20 20 Z" fill="#F472B6" opacity="0.95" />
            </G>
          </Svg>
        </View>
      )}

      {/* Y2K DigiCam HUD */}
      {lens === 'y2k' && !compact && (
        <View style={[StyleSheet.absoluteFill, styles.camHud]}>
          <View style={styles.hudTop}>
            <Text style={styles.recText}>● REC 1080P</Text>
            <Text style={styles.recDate}>05·12·26</Text>
          </View>
        </View>
      )}

      {/* 90s VHS Play HUD */}
      {lens === 'vhs' && !compact && (
        <View style={[StyleSheet.absoluteFill, styles.camHud]}>
          <View style={styles.hudTop}>
            <Text style={[styles.recText, { color: '#22C55E', fontFamily: 'monospace' }]}>▶ PLAY</Text>
            <Text style={[styles.recDate, { fontFamily: 'monospace' }]}>SP 00:04:20</Text>
          </View>
        </View>
      )}

      {/* Cyberpunk HUD */}
      {lens === 'cyberpunk' && !compact && (
        <View style={[StyleSheet.absoluteFill, styles.cyberFrame]}>
          <Text style={styles.cyberLabel}>SYS.2077 // NEURAL CAM</Text>
        </View>
      )}
    </View>
  );
}

export default function FilteredPhoto({ uri, filter = 'original', style, resizeMode = 'cover' }) {
  return (
    <View style={[styles.wrap, style]}>
      <Image source={{ uri }} style={styles.img} resizeMode={resizeMode} />
      <FilterOverlay filter={filter} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden', position: 'relative' },
  img: { width: '100%', height: '100%' },
  memeBanner: {
    position: 'absolute',
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 10,
  },
  memeText: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 1,
  },
  wantedFrame: {
    borderWidth: 6,
    borderColor: '#78350F',
    paddingTop: '14%',
    alignItems: 'center',
  },
  wantedTitle: {
    color: '#451A03',
    backgroundColor: 'rgba(253,230,138,0.88)',
    paddingHorizontal: 18,
    paddingVertical: 4,
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 4,
    fontFamily: 'serif',
  },
  camHud: {
    padding: 14,
    justifyContent: 'flex-start',
  },
  hudTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 48,
  },
  recText: {
    color: '#EF4444',
    fontSize: 12,
    fontWeight: '800',
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  recDate: {
    color: '#FDE047',
    fontSize: 12,
    fontWeight: '800',
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  cyberFrame: {
    borderWidth: 2,
    borderColor: 'rgba(34,211,238,0.6)',
    paddingTop: 64,
    paddingLeft: 14,
  },
  cyberLabel: {
    color: '#22D3EE',
    fontSize: 10,
    fontWeight: '800',
    fontFamily: 'monospace',
    letterSpacing: 1.5,
  },
});
