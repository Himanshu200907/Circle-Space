import React from 'react';
import { View, Image, StyleSheet } from 'react-native';

export const PHOTO_FILTERS = [
  { id: 'original', label: 'Original', overlay: null, opacity: 0 },
  { id: 'retro', label: 'Retro Warm', overlay: '#D97706', opacity: 0.16 },
  { id: 'golden', label: 'Golden Hour', overlay: '#F59E0B', opacity: 0.22 },
  { id: 'fade', label: 'Fade Film', overlay: '#E5E7EB', opacity: 0.22 },
  { id: 'teal', label: 'Cool Teal', overlay: '#0F766E', opacity: 0.18 },
  { id: 'bw', label: 'Classic Mono', overlay: '#1F2937', opacity: 0.38 },
];

export default function FilteredPhoto({ uri, filter = 'original', style, resizeMode = 'cover' }) {
  const f = PHOTO_FILTERS.find((item) => item.id === filter) || PHOTO_FILTERS[0];

  return (
    <View style={[styles.wrap, style]}>
      <Image source={{ uri }} style={styles.img} resizeMode={resizeMode} />
      {f.overlay && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: f.overlay, opacity: f.opacity }]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { overflow: 'hidden' },
  img: { width: '100%', height: '100%' },
});
