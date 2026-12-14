import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';

export function BrandWordmark({ compact = false }) {
  const { theme } = useTheme();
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
