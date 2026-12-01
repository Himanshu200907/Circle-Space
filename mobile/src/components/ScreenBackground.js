import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';

export default function ScreenBackground({ children, style }) {
  const { theme } = useTheme();

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }, style]}>
      {/* Subtle organic background detailing so screens feel textured and warm */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View style={[styles.orbTopRight, { backgroundColor: theme.patternOrb1 }]} />
        <View style={[styles.orbBottomLeft, { backgroundColor: theme.patternOrb2 }]} />
        <View style={[styles.ringTop, { borderColor: theme.patternOrb1 }]} />
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  orbTopRight: {
    position: 'absolute',
    top: -70,
    right: -60,
    width: 240,
    height: 240,
    borderRadius: 120,
  },
  orbBottomLeft: {
    position: 'absolute',
    bottom: -90,
    left: -80,
    width: 280,
    height: 280,
    borderRadius: 140,
  },
  ringTop: {
    position: 'absolute',
    top: 120,
    right: -40,
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 2,
  },
});
