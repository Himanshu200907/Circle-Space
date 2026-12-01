import React from 'react';
import { View, Text, Image } from 'react-native';
import { resolveMediaUrl } from '../api';

export default function Avatar({ name = '?', avatarUrl, color = '#0F766E', size = 40, borderRadius }) {
  const radius = borderRadius ?? size / 2;
  const fullUrl = avatarUrl ? resolveMediaUrl(avatarUrl) : null;

  if (fullUrl) {
    return (
      <Image
        source={{ uri: fullUrl }}
        style={{ width: size, height: size, borderRadius: radius, backgroundColor: '#E5E7EB' }}
      />
    );
  }

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        backgroundColor: color,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: '#fff', fontWeight: '700', fontSize: Math.round(size * 0.4) }}>
        {(name?.[0] || '?').toUpperCase()}
      </Text>
    </View>
  );
}
