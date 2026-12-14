import React, { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';

export function BrandWordmark({ compact = false }) {
  const { theme } = useTheme();
  const topSize = compact ? 19 : 32;
  const bottomSize = compact ? 22 : 36;
  const lineWidth = compact ? 26 : 56;
  const [topWidth, setTopWidth] = useState(compact ? 86 : 162);

  return (
    <View style={styles.wordmarkWrap}>
      <View
        style={styles.topWordRow}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          if (w > 0 && w !== topWidth) setTopWidth(w);
        }}
      >
        <Text
          style={[
            styles.friendsWord,
            {
              fontSize: topSize,
              lineHeight: topSize + 4,
              color: theme.ink,
            },
          ]}
        >
          Friends
        </Text>
        <View
          style={[
            styles.accentBar,
            {
              width: lineWidth,
              height: compact ? 2.5 : 3.5,
              backgroundColor: theme.accent,
              marginTop: compact ? 10 : 16,
            },
          ]}
        />
      </View>
      <Text
        style={[
          styles.spaceWord,
          {
            fontSize: bottomSize,
            lineHeight: bottomSize + 4,
            color: theme.accent,
            marginLeft: Math.max(0, topWidth - 4),
            marginTop: compact ? -6 : -8,
          },
        ]}
      >
        Space
      </Text>
    </View>
  );
}

export default function BrandLogo({ size = 64 }) {
  const { theme } = useTheme();
  const inner = Math.round(size * 0.56);

  return (
    <View style={[styles.wrap, { width: size + 16, height: size }]}>
      {/* Back depth ring (left circle) */}
      <View
        style={[
          styles.circleLeft,
          {
            width: inner,
            height: inner,
            borderRadius: inner / 2,
            backgroundColor: theme.accentSoft,
            borderColor: theme.accent,
          },
        ]}
      />
      {/* Front 3D card badge */}
      <View
        style={[
          styles.badgeShadow,
          {
            width: size * 0.78,
            height: size * 0.78,
            borderRadius: size * 0.24,
            backgroundColor: theme.primary,
          },
        ]}
      />
      <View
        style={[
          styles.badgeFront,
          {
            width: size * 0.78,
            height: size * 0.78,
            borderRadius: size * 0.24,
            backgroundColor: theme.accent,
          },
        ]}
      >
        <Ionicons name="aperture" size={Math.round(size * 0.42)} color="#fff" />
      </View>
      {/* Sparkle dot */}
      <View style={[styles.sparkDot, { backgroundColor: '#FBBF24' }]} />
    </View>
  );
}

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
    justifyContent: 'center',
  },
  topWordRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  friendsWord: {
    fontFamily: 'PlayfairDisplay_700Bold_Italic',
    letterSpacing: -0.4,
  },
  accentBar: {
    borderRadius: 4,
  },
  spaceWord: {
    fontFamily: 'DancingScript_700Bold',
    letterSpacing: 0.4,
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
