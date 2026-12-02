import React from 'react';
import { View, Image, Text, StyleSheet } from 'react-native';

export const PHOTO_FILTERS = [
  { id: 'original', label: 'Original', overlay: null, opacity: 0 },
  { id: 'retro', label: 'Retro Warm', overlay: '#D97706', opacity: 0.18 },
  { id: 'golden', label: 'Golden Hour', overlay: '#F59E0B', opacity: 0.24 },
  { id: 'sepia', label: 'Vintage 90s', overlay: '#78350F', opacity: 0.28 },
  { id: 'fade', label: 'Fade Film', overlay: '#E5E7EB', opacity: 0.24 },
  { id: 'rose', label: 'Rose Glow', overlay: '#F43F5E', opacity: 0.16 },
  { id: 'teal', label: 'Cool Teal', overlay: '#0F766E', opacity: 0.20 },
  { id: 'neon', label: 'Neon Dusk', overlay: '#7C3AED', opacity: 0.20 },
  { id: 'bw', label: 'Classic Mono', overlay: '#111827', opacity: 0.42 },
  // Cute & funny Snapchat-style overlays
  { id: 'bunny', label: '🐰 Bunny', overlay: '#F472B6', opacity: 0.12, sticker: 'bunny' },
  { id: 'puppy', label: '🐶 Puppy', overlay: '#F59E0B', opacity: 0.10, sticker: 'puppy' },
  { id: 'hearts', label: '💖 Hearts', overlay: '#FB7185', opacity: 0.12, sticker: 'hearts' },
  { id: 'shades', label: '😎 Shades', overlay: '#3B82F6', opacity: 0.10, sticker: 'shades' },
  { id: 'crown', label: '👑 Royal', overlay: '#FBBF24', opacity: 0.12, sticker: 'crown' },
];

export function FilterOverlay({ filter = 'original', compact = false }) {
  const f = PHOTO_FILTERS.find((item) => item.id === filter) || PHOTO_FILTERS[0];
  const iconSize = compact ? 18 : 34;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {f.overlay && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: f.overlay, opacity: f.opacity }]} />
      )}

      {f.sticker === 'bunny' && (
        <View style={styles.stickerLayer}>
          <Text style={{ fontSize: iconSize * 1.4 }}>🐰</Text>
          {!compact && <Text style={styles.funnyTag}>✨ cute vibes ✨</Text>}
        </View>
      )}

      {f.sticker === 'puppy' && (
        <View style={styles.stickerLayer}>
          <Text style={{ fontSize: iconSize * 1.4 }}>🐶</Text>
          {!compact && <Text style={styles.funnyTag}>woof woof 🐾</Text>}
        </View>
      )}

      {f.sticker === 'hearts' && (
        <View style={styles.stickerLayer}>
          <Text style={{ fontSize: iconSize }}>💖 💕 💖</Text>
        </View>
      )}

      {f.sticker === 'shades' && (
        <View style={styles.stickerLayer}>
          <Text style={{ fontSize: iconSize * 1.3 }}>😎</Text>
          {!compact && <Text style={styles.funnyTag}>too cool ✨</Text>}
        </View>
      )}

      {f.sticker === 'crown' && (
        <View style={styles.stickerLayer}>
          <Text style={{ fontSize: iconSize * 1.3 }}>👑</Text>
          {!compact && <Text style={styles.funnyTag}>main character ⭐</Text>}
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
  stickerLayer: {
    position: 'absolute',
    top: '10%',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 6,
  },
  funnyTag: {
    backgroundColor: 'rgba(0,0,0,0.45)',
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
    overflow: 'hidden',
  },
});
