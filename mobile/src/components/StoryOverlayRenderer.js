import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Platform,
  PanResponder,
} from 'react-native';
import Svg, { Defs, LinearGradient, Stop, Rect } from 'react-native-svg';

const CALLIGRAPHY_FONT = Platform.select({
  ios: 'Snell Roundhand',
  android: 'cursive',
  default: 'cursive',
});

const BRUSH_FONT = Platform.select({
  ios: 'Bradley Hand',
  android: 'casual',
  default: 'sans-serif',
});

const SERIF_FONT = Platform.select({
  ios: 'Georgia',
  android: 'serif',
  default: 'serif',
});

const MONO_FONT = Platform.select({
  ios: 'Courier New',
  android: 'monospace',
  default: 'monospace',
});

export const STORY_TEXT_STYLES = [
  { id: 'classic', label: 'Classic', fontWeight: '700', letterSpacing: 0 },
  {
    id: 'calligraphy',
    label: '✒️ Calligraphy',
    fontFamily: CALLIGRAPHY_FONT,
    fontWeight: '700',
    fontSizeBump: 6,
    letterSpacing: 0.4,
  },
  {
    id: 'royal_script',
    label: '👑 Royal Script',
    fontFamily: CALLIGRAPHY_FONT,
    fontWeight: '700',
    fontSizeBump: 6,
    royal: true,
  },
  {
    id: 'signature',
    label: '✍️ Signature',
    fontFamily: CALLIGRAPHY_FONT,
    fontStyle: 'italic',
    fontWeight: '600',
    fontSizeBump: 5,
    signature: true,
  },
  {
    id: 'brush',
    label: '🖌️ Brush',
    fontFamily: BRUSH_FONT,
    fontWeight: '700',
    fontSizeBump: 3,
    letterSpacing: 0.5,
  },
  {
    id: 'flourish',
    label: '🌸 Flourish',
    fontFamily: CALLIGRAPHY_FONT,
    fontWeight: '700',
    fontSizeBump: 5,
    frosted: true,
  },
  {
    id: 'editorial',
    label: '📰 Vogue Serif',
    fontFamily: SERIF_FONT,
    fontStyle: 'italic',
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  {
    id: 'gothic',
    label: '🖤 Old Ink',
    fontFamily: SERIF_FONT,
    fontWeight: '900',
    letterSpacing: 1.5,
    gothic: true,
  },
  {
    id: 'typewriter',
    label: '⌨️ Typewriter',
    fontFamily: MONO_FONT,
    fontWeight: '700',
    letterSpacing: 0.5,
    paper: true,
  },
  { id: 'neon', label: '⚡ Neon', fontWeight: '800', letterSpacing: 0.8, neon: true },
  {
    id: 'cyber',
    label: '🤖 Cyber',
    fontFamily: MONO_FONT,
    fontWeight: '800',
    letterSpacing: 1.8,
    textTransform: 'uppercase',
    cyber: true,
  },
  { id: 'highlight', label: '🖍️ Marker', fontWeight: '800', letterSpacing: 0.2, boxed: true },
  { id: 'outline', label: '🔲 Glass Box', fontWeight: '800', letterSpacing: 0.8, outline: true },
  { id: 'retro', label: '🎞️ Vintage', fontFamily: SERIF_FONT, fontWeight: '900', retro: true },
  { id: 'comic', label: '💥 Comic Pop', fontWeight: '900', letterSpacing: 1, comic: true },
  {
    id: 'vaporwave',
    label: '🌴 Aesthetic',
    fontWeight: '700',
    fontStyle: 'italic',
    letterSpacing: 4.5,
    textTransform: 'uppercase',
  },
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

export function CustomColorBar({ color, onChangeColor }) {
  const [barWidth, setBarWidth] = useState(260);
  const [hexDraft, setHexDraft] = useState(color || '#FFFFFF');

  React.useEffect(() => {
    setHexDraft(color || '#FFFFFF');
  }, [color]);

  const updateFromTouch = (locationX) => {
    const ratio = Math.max(0, Math.min(1, locationX / Math.max(1, barWidth)));
    // Leftmost 8% = pure white -> pastel, rest = full 360 rainbow
    const picked = ratio < 0.06 ? '#FFFFFF' : ratio > 0.96 ? '#111827' : hslToHex(ratio * 360, 92, 56);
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

export function StoryTextBubble({ overlay, compact = false }) {
  if (!overlay?.text) return null;
  const st = STORY_TEXT_STYLES.find((s) => s.id === overlay.styleId) || STORY_TEXT_STYLES[0];
  const color = overlay.color || '#FFFFFF';
  const boxed = st.boxed || st.retro || st.paper || st.royal || overlay.hasBg;
  const lightInk = isLightHexColor(color);
  const baseFontSize = (compact ? 17 : 24) + (st.fontSizeBump || 0);

  const textStyle = [
    styles.baseText,
    {
      fontSize: baseFontSize,
      fontWeight: st.fontWeight || '700',
      fontStyle: st.fontStyle || 'normal',
      letterSpacing: st.letterSpacing || 0,
      fontFamily: st.fontFamily,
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
        ? 'rgba(30, 27, 75, 0.84)'
        : st.frosted
        ? 'rgba(255, 255, 255, 0.22)'
        : st.cyber
        ? 'rgba(15, 23, 42, 0.84)'
        : boxed
        ? color
        : st.outline || st.gothic
        ? 'rgba(0,0,0,0.42)'
        : 'transparent',
      paddingHorizontal:
        boxed || st.outline || st.frosted || st.cyber || st.gothic ? (compact ? 10 : 15) : 6,
      paddingVertical:
        boxed || st.outline || st.frosted || st.cyber || st.gothic ? (compact ? 4 : 7) : 3,
      borderRadius: st.retro || st.paper ? 6 : boxed || st.outline || st.frosted ? 14 : 0,
      borderWidth: st.outline || st.cyber || st.royal || st.gothic ? 1.8 : 0,
      borderColor: st.royal
        ? '#FDE047'
        : st.outline || st.cyber || st.gothic
        ? color
        : 'transparent',
      textDecorationLine: st.signature ? 'underline' : 'none',
      overflow: 'hidden',
    },
    (st.neon || st.cyber) && {
      textShadowColor: color,
      textShadowOffset: { width: 0, height: 0 },
      textShadowRadius: 14,
    },
    st.comic && {
      textShadowColor: '#000',
      textShadowOffset: { width: 2.5, height: 2.5 },
      textShadowRadius: 1,
    },
  ];

  return <Text style={textStyle}>{overlay.text}</Text>;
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
  if (!overlays.length) return null;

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
            ],
          }}
        >
          <StoryTextBubble overlay={ov} compact />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  postOverlayStage: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  baseText: {
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.65)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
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
    fontFamily: MONO_FONT,
    width: 66,
    paddingVertical: 2,
  },
});
