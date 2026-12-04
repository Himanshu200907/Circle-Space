import React from 'react';
import { Text, StyleSheet } from 'react-native';

export const STORY_TEXT_STYLES = [
  { id: 'classic', label: 'Classic', fontWeight: '700', letterSpacing: 0 },
  { id: 'modern', label: 'Modern', fontWeight: '900', letterSpacing: 1.4, textTransform: 'uppercase' },
  { id: 'typewriter', label: 'Typewriter', fontFamily: 'monospace', fontWeight: '600', letterSpacing: 0.5 },
  { id: 'neon', label: 'Neon', fontWeight: '800', letterSpacing: 0.6, neon: true },
  { id: 'highlight', label: 'Highlight', fontWeight: '800', letterSpacing: 0.2, boxed: true },
  { id: 'italic', label: 'Editorial', fontWeight: '600', fontStyle: 'italic', fontFamily: 'serif', letterSpacing: 0.4 },
  { id: 'outline', label: 'Outline', fontWeight: '800', letterSpacing: 0.8, outline: true },
  { id: 'retro', label: 'Retro', fontWeight: '900', fontFamily: 'serif', retro: true },
  { id: 'comic', label: 'Pop', fontWeight: '900', letterSpacing: 1, comic: true },
  { id: 'minimal', label: 'Minimal', fontWeight: '400', letterSpacing: 3, textTransform: 'uppercase' },
];

export const STORY_TEXT_COLORS = [
  '#FFFFFF',
  '#111827',
  '#EF4444',
  '#F59E0B',
  '#10B981',
  '#06B6D4',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
  '#FDE047',
];

export function StoryTextBubble({ overlay }) {
  if (!overlay?.text) return null;
  const st = STORY_TEXT_STYLES.find((s) => s.id === overlay.styleId) || STORY_TEXT_STYLES[0];
  const color = overlay.color || '#FFFFFF';
  const boxed = st.boxed || st.retro || overlay.hasBg;
  const isLightInk = ['#FFFFFF', '#F59E0B', '#10B981', '#06B6D4', '#FDE047'].includes(color);

  const textStyle = [
    styles.baseText,
    {
      fontWeight: st.fontWeight || '700',
      fontStyle: st.fontStyle || 'normal',
      letterSpacing: st.letterSpacing || 0,
      fontFamily: st.fontFamily,
      textTransform: st.textTransform,
      color: boxed ? (isLightInk ? '#111827' : '#FFFFFF') : color,
      backgroundColor: st.retro
        ? 'rgba(253, 230, 138, 0.94)'
        : boxed
        ? color
        : st.outline
        ? 'rgba(0,0,0,0.35)'
        : 'transparent',
      paddingHorizontal: boxed || st.outline ? 14 : 6,
      paddingVertical: boxed || st.outline ? 7 : 3,
      borderRadius: st.retro ? 6 : boxed || st.outline ? 12 : 0,
      borderWidth: st.outline ? 2 : 0,
      borderColor: st.outline ? color : 'transparent',
      overflow: 'hidden',
    },
    st.retro && { color: '#78350F' },
    st.neon && {
      textShadowColor: color,
      textShadowOffset: { width: 0, height: 0 },
      textShadowRadius: 14,
    },
    st.comic && {
      textShadowColor: '#000',
      textShadowOffset: { width: 2, height: 2 },
      textShadowRadius: 1,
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
