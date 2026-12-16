// HINGLISH SUMMARY (FE-A): Poori app me har jagah dikhne wala gol profile picture component — photo ho to image dikhati hai warna colorful circle me naam ka pehla letter.

/**
 * @file Avatar.js
 * @description Reusable circular (or custom-radius) user avatar component with remote image resolution and monogram fallback.
 *
 * Layer / Owner: Mobile Core UI Component (`src/components`)
 * Key Symbols:
 *   - `Avatar` (default export) — Renders a user's uploaded profile photo via `resolveMediaUrl` or a tinted initial badge when absent.
 *
 * Data / Render Flow:
 *   1. Computes `radius` from explicit `borderRadius` prop or `size / 2` for a true circle.
 *   2. Resolves `avatarUrl` against the backend origin via `resolveMediaUrl`.
 *   3. Renders `<Image>` when a URL exists, or a centered colored `<View>` displaying the uppercase first character of `name`.
 */
import React from 'react';
import { View, Text, Image } from 'react-native';
import { resolveMediaUrl } from '../api';

/**
 * Displays a user's profile picture or colored initial monogram fallback.
 * @param {object} props
 * @param {string} [props.name='?'] - Display name used to derive the fallback initial.
 * @param {string|null} [props.avatarUrl] - Relative or absolute URL of the user's profile image.
 * @param {string} [props.color='#0F766E'] - Background fill color for the initial fallback circle.
 * @param {number} [props.size=40] - Square width and height in pixels.
 * @param {number} [props.borderRadius] - Optional corner radius override (defaults to `size / 2`).
 * @returns {JSX.Element}
 */
export default function Avatar({ name = '?', avatarUrl, color = '#0F766E', size = 40, borderRadius }) {
  // Default to circular geometry unless caller supplies a squircle/square radius
  const radius = borderRadius ?? size / 2;
  // Convert relative server paths (e.g., `/uploads/...`) into full HTTP URLs
  const fullUrl = avatarUrl ? resolveMediaUrl(avatarUrl) : null;

  // Render uploaded profile image when available
  if (fullUrl) {
    return (
      <Image
        source={{ uri: fullUrl }}
        style={{ width: size, height: size, borderRadius: radius, backgroundColor: '#E5E7EB' }}
      />
    );
  }

  // Fallback: solid colored badge with centered uppercase initial scaled to 40% of diameter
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
