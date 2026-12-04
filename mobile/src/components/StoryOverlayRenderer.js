import React from 'react';
import { Text, StyleSheet } from 'react-native';

export const STORY_TEXT_STYLES = [
  { id: 'classic', label: 'Classic', fontWeight: '700', letterSpacing: 0 },
  { id: 'modern', label: 'Modern', fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' },
  { id: 'typewriter', label: 'Typewriter', fontFamily: 'monospace', fontWeight: '600', letterSpacing: 0.4 },
  { id: 'neon', label: 'Neon', fontWeight: '800', letterSpacing: 0.5, neon: true },
  { id: 'boxed', label: 'Highlight', fontWeight: '800', letterSpacing: 0.2, boxed: true },
];

export const STORY_TEXT_COLORS = [
  '#FFFFFF',
  '#111827',
  '#EF4444',
  '#F59E0B',
  '#10B981',
  '#3B82F6',
  '#A855F7',
  '#EC4899',
];

export function StoryTextBubble({ overlay }) {
  if (!overlay?.text) return null;
  const st = STORY_TEXT_STYLES.find((s) => s.id === overlay.styleId) || STORY_TEXT_STYLES[0];
  const color = overlay.color || '#FFFFFF';
  const boxed = st.boxed || overlay.hasBg;
  const isLightInk = ['#FFFFFF', '#F59E0B', '#10B981'].includes(color);

  const textStyle = [
    styles.baseText,
    {
      fontWeight: st.fontWeight || '700',
      letterSpacing: st.letterSpacing || 0,
      fontFamily: st.fontFamily,
      textTransform: st.textTransform,
      color: boxed ? (isLightInk ? '#111827' : '#FFFFFF') : color,
      backgroundColor: boxed ? color : 'transparent',
      paddingHorizontal: boxed ? 14 : 6,
      paddingVertical: boxed ? 7 : 3,
      borderRadius: boxed ? 12 : 0,
      overflow: 'hidden',
    },
    st.neon && {
      textShadowColor: color,
      textShadowOffset: { width: 0, height: 0 },
      textShadowRadius: 12,
    },
  ];

  return <Text style={textStyle}>{overlay.text}</Text>;
}

const styles = StyleSheet.create({
  baseText: {
    fontSize: 24,
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.65)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
});
