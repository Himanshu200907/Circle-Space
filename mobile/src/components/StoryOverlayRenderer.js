import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  Platform,
  PanResponder,
  Image,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg';

const MONO_SYS = Platform.select({
  ios: 'Courier New',
  android: 'monospace',
  default: 'monospace',
});

// 20 Microsoft Word & Instagram inspired distinct styles.
// Custom Google Font styles intentionally omit conflicting fontWeight/fontStyle on Android so the real typeface always renders.
export const STORY_TEXT_STYLES = [
  { id: 'classic', label: 'Classic', fontWeight: '700', letterSpacing: 0 },
  { id: 'calligraphy', label: 'Calligraphy', fontFamily: 'GreatVibes_400Regular', fontSizeBump: 10 },
  { id: 'cursive', label: 'Cursive', fontFamily: 'DancingScript_700Bold', fontSizeBump: 6 },
  { id: 'signature', label: 'Signature', fontFamily: 'Sacramento_400Regular', fontSizeBump: 10, signature: true },
  { id: 'brush', label: 'Brush', fontFamily: 'Pacifico_400Regular', fontSizeBump: 4 },
  { id: 'retro_script', label: 'Retro Script', fontFamily: 'Lobster_400Regular', fontSizeBump: 5 },
  { id: 'handwriting', label: 'Handwriting', fontFamily: 'Caveat_700Bold', fontSizeBump: 7 },
  { id: 'doodle', label: 'Journal Pen', fontFamily: 'IndieFlower_400Regular', fontSizeBump: 5 },
  { id: 'italian', label: 'Italian Serif', fontFamily: 'PlayfairDisplay_700Bold_Italic', fontSizeBump: 3 },
  { id: 'times_bold', label: 'Editorial', fontFamily: 'PlayfairDisplay_900Black', fontSizeBump: 3 },
  { id: 'roman', label: 'Roman Gold', fontFamily: 'Cinzel_800ExtraBold', fontSizeBump: 1, letterSpacing: 1.5, textTransform: 'uppercase', royal: true },
  { id: 'bold', label: 'Impact Bold', fontFamily: 'Anton_400Regular', fontSizeBump: 4, letterSpacing: 1, textTransform: 'uppercase' },
  { id: 'poster', label: 'Poster', fontFamily: 'BebasNeue_400Regular', fontSizeBump: 7, letterSpacing: 2, textTransform: 'uppercase' },
  { id: 'comic_poster', label: 'Comic Pop', fontFamily: 'Bangers_400Regular', fontSizeBump: 6, letterSpacing: 1.5, comic: true },
  { id: 'groovy', label: 'Groovy 80s', fontFamily: 'Righteous_400Regular', fontSizeBump: 3, retro: true },
  { id: 'futuristic', label: 'Sci-Fi', fontFamily: 'Orbitron_800ExtraBold', fontSizeBump: 1, letterSpacing: 1.5, textTransform: 'uppercase', neon: true },
  { id: 'typewriter', label: 'Typewriter', fontFamily: 'SpaceMono_700Bold', letterSpacing: 0.4, paper: true },
  { id: 'pixel', label: 'Arcade 8-Bit', fontFamily: 'PressStart2P_400Regular', fontSizeBump: -5, letterSpacing: 1, cyber: true },
  { id: 'neon', label: 'Neon Glow', fontWeight: '800', letterSpacing: 1, neon: true },
  { id: 'highlight', label: 'Highlight Box', fontWeight: '800', letterSpacing: 0.3, boxed: true },
];

export const STORY_TEXT_COLORS = [
  '#FFFFFF',
  '#111827',
  '#EF4444',
  '#FB7185',
  '#F97316',
  '#F59E0B',
  '#FDE047',
  '#84CC16',
  '#10B981',
  '#14B8A6',
  '#06B6D4',
  '#38BDF8',
  '#3B82F6',
  '#6366F1',
  '#8B5CF6',
  '#D946EF',
  '#EC4899',
  '#FDF2F8',
];

export function isLightHexColor(hex = '#FFFFFF') {
  const clean = String(hex).replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  return (r * 299 + g * 587 + b * 114) / 1000 > 165;
}

function hslToHex(h, s, l) {
  const s1 = s / 100;
  const l1 = l / 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s1 * Math.min(l1, 1 - l1);
  const f = (n) =>
    Math.round(255 * (l1 - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))))
      .toString(16)
      .padStart(2, '0');
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

export function getOverlayTextStyle(styleId, color = '#FFFFFF', compact = false, hasBg = false) {
  const st = STORY_TEXT_STYLES.find((s) => s.id === styleId) || STORY_TEXT_STYLES[0];
  const boxed = st.boxed || st.retro || st.paper || st.royal || hasBg;
  const lightInk = isLightHexColor(color);
  const baseFontSize = Math.max(13, (compact ? 17 : 25) + (st.fontSizeBump || 0));

  const styleObj = {
    fontSize: baseFontSize,
    letterSpacing: st.letterSpacing || 0,
    textTransform: st.textTransform,
    color: st.retro
      ? '#78350F'
      : st.paper
      ? '#111827'
      : st.royal
      ? '#FEF3C7'
      : boxed
      ? lightInk
        ? '#111827'
        : '#FFFFFF'
      : color,
    backgroundColor: st.retro
      ? 'rgba(253, 230, 138, 0.94)'
      : st.paper
      ? 'rgba(255, 255, 255, 0.93)'
      : st.royal
      ? 'rgba(30, 27, 75, 0.85)'
      : st.cyber
      ? 'rgba(15, 23, 42, 0.86)'
      : boxed
      ? color
      : 'transparent',
    paddingHorizontal: boxed || st.cyber ? (compact ? 10 : 15) : 6,
    paddingVertical: boxed || st.cyber ? (compact ? 4 : 7) : 3,
    borderRadius: st.retro || st.paper ? 6 : boxed || st.cyber ? 12 : 0,
    borderWidth: st.cyber || st.royal ? 1.8 : 0,
    borderColor: st.royal ? '#FDE047' : st.cyber ? color : 'transparent',
    textDecorationLine: st.signature ? 'underline' : 'none',
    overflow: 'hidden',
    textAlign: 'center',
    textShadowColor: st.neon ? color : st.comic ? '#000' : 'rgba(0,0,0,0.65)',
    textShadowOffset: st.neon
      ? { width: 0, height: 0 }
      : st.comic
      ? { width: 2.5, height: 2.5 }
      : { width: 0, height: 1 },
    textShadowRadius: st.neon ? 14 : st.comic ? 1 : 4,
  };

  if (st.fontFamily) {
    styleObj.fontFamily = st.fontFamily;
  } else {
    if (st.fontWeight) styleObj.fontWeight = st.fontWeight;
    if (st.fontStyle) styleObj.fontStyle = st.fontStyle;
  }

  return styleObj;
}

export function CustomColorBar({ color, onChangeColor }) {
  const [barWidth, setBarWidth] = useState(260);
  const [hexDraft, setHexDraft] = useState(color || '#FFFFFF');

  React.useEffect(() => {
    setHexDraft(color || '#FFFFFF');
  }, [color]);

  const updateFromTouch = (locationX) => {
    const ratio = Math.max(0, Math.min(1, locationX / Math.max(1, barWidth)));
    const picked =
      ratio < 0.06 ? '#FFFFFF' : ratio > 0.96 ? '#111827' : hslToHex(ratio * 360, 92, 56);
    onChangeColor(picked);
  };

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => updateFromTouch(e.nativeEvent.locationX),
    onPanResponderMove: (e) => updateFromTouch(e.nativeEvent.locationX),
  });

  return (
    <View style={pickerStyles.wrap}>
      <View
        style={pickerStyles.barBox}
        onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}
        {...pan.panHandlers}
      >
        <Svg width="100%" height="26" style={{ borderRadius: 13 }}>
          <Defs>
            <LinearGradient id="rainbowGrad" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0%" stopColor="#FFFFFF" />
              <Stop offset="12%" stopColor="#FF0000" />
              <Stop offset="28%" stopColor="#FFFF00" />
              <Stop offset="45%" stopColor="#00FF00" />
              <Stop offset="62%" stopColor="#00FFFF" />
              <Stop offset="78%" stopColor="#0000FF" />
              <Stop offset="92%" stopColor="#FF00FF" />
              <Stop offset="100%" stopColor="#111827" />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height="26" rx="13" fill="url(#rainbowGrad)" />
        </Svg>
      </View>

      <View style={pickerStyles.hexRow}>
        <View style={[pickerStyles.previewDot, { backgroundColor: color }]} />
        <TextInput
          style={pickerStyles.hexInput}
          value={hexDraft}
          maxLength={7}
          autoCapitalize="characters"
          placeholder="#FF4D8D"
          placeholderTextColor="rgba(255,255,255,0.45)"
          onChangeText={(txt) => {
            const formatted = txt.startsWith('#') ? txt : `#${txt}`;
            setHexDraft(formatted);
            if (/^#[0-9A-Fa-f]{6}$/.test(formatted)) {
              onChangeColor(formatted.toUpperCase());
            }
          }}
        />
      </View>
    </View>
  );
}

export function StoryMusicSticker({ musicSticker, compact = false }) {
  if (!musicSticker || musicSticker.cardStyle === 'music_only') return null;

  const isCard = musicSticker.cardStyle === 'card';
  const title = musicSticker.title || 'Song';
  const artist = musicSticker.artist || 'Artist';
  const artwork = musicSticker.artwork || '';

  if (isCard) {
    const boxSize = compact ? 76 : 112;
    return (
      <View style={[musicStyles.squareCard, { width: boxSize + 18 }]}>
        {artwork ? (
          <Image source={{ uri: artwork }} style={{ width: boxSize, height: boxSize, borderRadius: 12 }} />
        ) : (
          <View style={[musicStyles.artFallback, { width: boxSize, height: boxSize, borderRadius: 12 }]}>
            <Ionicons name="musical-notes" size={compact ? 24 : 34} color="#fff" />
          </View>
        )}
        <Text style={[musicStyles.cardTitle, compact && { fontSize: 11 }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[musicStyles.cardArtist, compact && { fontSize: 9.5 }]} numberOfLines={1}>
          {artist}
        </Text>
      </View>
    );
  }

  return (
    <View style={[musicStyles.pillCard, compact && { width: 175, padding: 6 }]}>
      {artwork ? (
        <Image
          source={{ uri: artwork }}
          style={{ width: compact ? 30 : 40, height: compact ? 30 : 40, borderRadius: 8 }}
        />
      ) : (
        <View
          style={[
            musicStyles.artFallback,
            { width: compact ? 30 : 40, height: compact ? 30 : 40, borderRadius: 8 },
          ]}
        >
          <Ionicons name="musical-notes" size={compact ? 14 : 18} color="#fff" />
        </View>
      )}
      <View style={{ flex: 1 }}>
        <Text style={[musicStyles.pillTitle, compact && { fontSize: 11 }]} numberOfLines={1}>
          {title}
        </Text>
        <Text style={[musicStyles.pillArtist, compact && { fontSize: 9.5 }]} numberOfLines={1}>
          {artist}
        </Text>
      </View>
    </View>
  );
}

export function StoryTextBubble({ overlay, compact = false }) {
  if (!overlay?.text) return null;
  const styleObj = getOverlayTextStyle(overlay.styleId, overlay.color || '#FFFFFF', compact, overlay.hasBg);
  return <Text style={styleObj}>{overlay.text}</Text>;
}

export function PostTextOverlays({ mediaTransform }) {
  if (!mediaTransform) return null;
  let parsed = null;
  try {
    parsed = typeof mediaTransform === 'string' ? JSON.parse(mediaTransform) : mediaTransform;
  } catch {
    return null;
  }
  const overlays = Array.isArray(parsed?.textOverlays) ? parsed.textOverlays : [];
  const musicSticker = parsed?.musicSticker || null;
  if (!overlays.length && (!musicSticker || musicSticker.cardStyle === 'music_only')) return null;

  return (
    <View pointerEvents="none" style={styles.postOverlayStage}>
      {overlays.map((ov, idx) => (
        <View
          key={ov.id || idx}
          style={{
            position: 'absolute',
            transform: [
              { translateX: (ov.x || 0) * 0.85 },
              { translateY: (ov.y || 0) * 0.55 },
              { scale: Math.min(1.6, ov.scale || 1) },
              { rotate: `${Number(ov.rotation || 0)}deg` },
            ],
          }}
        >
          <StoryTextBubble overlay={ov} compact />
        </View>
      ))}
      {musicSticker && musicSticker.cardStyle !== 'music_only' && (
        <View
          style={{
            position: 'absolute',
            transform: [
              { translateX: (musicSticker.x || 0) * 0.85 },
              { translateY: (musicSticker.y || 0) * 0.55 },
              { scale: Math.min(1.4, musicSticker.scale || 1) },
              { rotate: `${Number(musicSticker.rotation || 0)}deg` },
            ],
          }}
        >
          <StoryMusicSticker musicSticker={musicSticker} compact />
        </View>
      )}
    </View>
  );
}

const musicStyles = StyleSheet.create({
  squareCard: {
    alignItems: 'center',
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    padding: 9,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  artFallback: {
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    color: '#fff',
    fontSize: 13,
    fontWeight: '800',
    marginTop: 6,
    textAlign: 'center',
  },
  cardArtist: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11,
    textAlign: 'center',
  },
  pillCard: {
    width: 220,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: 'rgba(255,255,255,0.94)',
    padding: 8,
    borderRadius: 14,
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  pillTitle: { color: '#0F172A', fontSize: 13, fontWeight: '800' },
  pillArtist: { color: '#475569', fontSize: 11, fontWeight: '600' },
});

const styles = StyleSheet.create({
  postOverlayStage: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});

const pickerStyles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 6,
  },
  barBox: {
    flex: 1,
    height: 26,
    borderRadius: 13,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.45)',
  },
  hexRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  previewDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  hexInput: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    fontFamily: MONO_SYS,
    width: 66,
    paddingVertical: 2,
  },
});
