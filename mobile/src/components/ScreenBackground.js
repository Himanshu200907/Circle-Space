// HINGLISH SUMMARY (FE-A): Har screen ke peeche jo soft glowing background orbs dikhte hain aur active theme ke hisab se color badalte hain, wo is component se bante hain.

/**
 * @file ScreenBackground.js
 * @description Decorative theme-aware backdrop container shared across primary FriendSpace screens.
 *
 * Layer / Owner: Mobile UI Component (`src/components`)
 * Key Symbols:
 *   - `ScreenBackground` (default export) — Full-screen wrapper rendering non-interactive ambient orbs and ring accents behind `children`.
 *
 * Data / Render Flow:
 *   1. Reads active palette tokens (`bg`, `patternOrb1`, `patternOrb2`) from `ThemeContext` via `useTheme()`.
 *   2. Renders an absolute-positioned `pointerEvents="none"` backdrop layer with soft geometric shapes so touch events pass straight through.
 *   3. Mounts screen `children` above the decorative layer using optional custom `style` overrides.
 */
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';

/**
 * Full-screen layout wrapper that paints subtle theme-tinted geometric shapes behind screen content.
 * @param {object} props
 * @param {React.ReactNode} props.children - Foreground screen tree rendered over the decorative backdrop.
 * @param {object|Array} [props.style] - Optional container style overrides (e.g., padding or alignment).
 * @returns {JSX.Element}
 */
export default function ScreenBackground({ children, style }) {
  // Subscribe to current light/dark/custom theme colors
  const { theme } = useTheme();

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }, style]}>
      {/* Subtle organic background detailing so screens feel textured and warm; pointerEvents="none" ensures touches never get intercepted */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {/* Top-right translucent accent orb */}
        <View style={[styles.orbTopRight, { backgroundColor: theme.patternOrb1 }]} />
        {/* Bottom-left secondary balancing orb */}
        <View style={[styles.orbBottomLeft, { backgroundColor: theme.patternOrb2 }]} />
        {/* Hollow decorative ring accent near upper-right edge */}
        <View style={[styles.ringTop, { borderColor: theme.patternOrb1 }]} />
      </View>
      {/* Foreground screen content */}
      {children}
    </View>
  );
}

/**
 * Positioning and shape geometry for the ambient orbs and ring overlay.
 */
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
