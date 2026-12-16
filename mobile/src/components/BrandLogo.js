// HINGLISH SUMMARY (FE-A): Login aur Home screen par apna cosmic FriendSpace circular app icon aur staggered designer logo ("Friend___" upar Cinzel me + neeche Pacifico me "Space") yahan banta hai.

/**
 * @file BrandLogo.js
 * @description Brand identity components for FriendSpace: the two-line typographic wordmark and the rounded app-icon badge.
 *
 * Layer / Owner: Mobile UI Component (`src/components`)
 * Key Symbols:
 *   - `BrandWordmark` (named export) — Stacked "Friend — / Space" wordmark using Cinzel + Pacifico fonts with theme accent colors.
 *   - `BrandLogo` (default export) — Rounded-square app icon badge wrapping `assets/icon.png` with proportional shadow/radius scaling.
 *
 * Data / Render Flow:
 *   1. `BrandWordmark` pulls `theme` from `useTheme()` and computes compact (header) vs. full (auth/splash) typography metrics.
 *   2. An invisible spacer duplicates the width of `"Friend"` + accent bar on the second row so `"Space"` aligns cleanly below the bar.
 *   3. `BrandLogo` scales `iconSize` (88% of `size`) and `radius` (24% of `size`) to render a crisp squircle-like icon container.
 */
import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { useTheme } from '../context/ThemeContext';

/**
 * Renders the stylized two-line "FriendSpace" typographic wordmark.
 * @param {object} props
 * @param {boolean} [props.compact=false] - Uses smaller sizing suitable for navigation bars when true.
 * @returns {JSX.Element}
 */
export function BrandWordmark({ compact = false }) {
  // Pull active theme palette for ink and accent colors
  const { theme } = useTheme();
  // Scale typography and accent rule thickness based on compact vs. hero mode
  const topSize = compact ? 15 : 24;
  const bottomSize = compact ? 15 : 24;
  const lineWidth = compact ? 18 : 34;
  const friendsStyle = [
    styles.friendsWord,
    {
      fontSize: topSize,
      lineHeight: topSize + 4,
      color: theme.ink,
    },
  ];

  return (
    <View style={styles.wordmarkWrap}>
      {/* Top row: "Friend" in display serif followed by horizontal accent dash */}
      <View style={styles.topWordRow}>
        <Text style={friendsStyle}>Friend</Text>
        <View
          style={[
            styles.accentBar,
            {
              width: lineWidth,
              height: compact ? 2 : 3,
              backgroundColor: theme.accent,
              marginBottom: compact ? 3 : 5,
            },
          ]}
        />
      </View>
      {/* Bottom row: hidden spacer mirrors row-1 width so "Space" sits indented under the accent bar */}
      <View style={[styles.bottomWordRow, { marginTop: compact ? -2 : -3 }]}>
        <View style={styles.indentSpacer} pointerEvents="none" accessible={false}>
          <Text style={[friendsStyle, styles.hiddenText]}>Friend</Text>
          <View style={{ width: lineWidth + 2 }} />
        </View>
        <Text
          style={[
            styles.spaceWord,
            {
              fontSize: bottomSize,
              lineHeight: bottomSize + 6,
              color: theme.accent,
            },
          ]}
        >
          Space
        </Text>
      </View>
    </View>
  );
}

/**
 * Renders the FriendSpace app icon inside a proportionally rounded elevated badge.
 * @param {object} props
 * @param {number} [props.size=64] - Outer square wrapper dimension in density-independent pixels.
 * @returns {JSX.Element}
 */
export default function BrandLogo({ size = 64 }) {
  // Derive corner radius and inner icon dimensions proportionally from requested badge size
  const radius = Math.round(size * 0.24);
  const iconSize = Math.round(size * 0.88);

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      {/* Elevated rounded container clipping the bundled app icon */}
      <View
        style={[
          styles.badgeFront,
          {
            width: iconSize,
            height: iconSize,
            borderRadius: radius,
            overflow: 'hidden',
          },
        ]}
      >
        <Image
          source={require('../../assets/icon.png')}
          style={{ width: iconSize, height: iconSize }}
          resizeMode="cover"
        />
      </View>
    </View>
  );
}

/**
 * Typography, alignment, and badge shadow styles for `BrandWordmark` and `BrandLogo`.
 */
const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', position: 'relative' },
  circleLeft: {
    position: 'absolute',
    left: 2,
    top: 4,
    borderWidth: 2,
  },
  badgeShadow: {
    position: 'absolute',
    transform: [{ translateX: 4 }, { translateY: 4 }],
    opacity: 0.22,
  },
  badgeFront: {
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 6,
  },
  wordmarkWrap: {
    alignSelf: 'flex-start',
    justifyContent: 'center',
  },
  topWordRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    alignSelf: 'flex-start',
    gap: 2,
  },
  bottomWordRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    alignSelf: 'flex-start',
  },
  indentSpacer: {
    flexDirection: 'row',
    opacity: 0,
  },
  hiddenText: {
    opacity: 0,
  },
  friendsWord: {
    fontFamily: 'Cinzel_800ExtraBold',
    letterSpacing: 0.4,
    paddingRight: 2,
  },
  accentBar: {
    borderRadius: 2,
  },
  spaceWord: {
    fontFamily: 'Pacifico_400Regular',
    letterSpacing: 0.3,
    paddingRight: 12,
  },
  sparkDot: {
    position: 'absolute',
    right: 6,
    top: 4,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#fff',
  },
});
