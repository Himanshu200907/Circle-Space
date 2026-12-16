// HINGLISH SUMMARY (FE-B): Chat aur comments me bheje gaye Custom Photo Stickers (circle/polaroid/badge frames) aur animated GIFs ko sahi design me render karne ka component.

/**
 * @file StickerBubble.js
 * @description Renders GIFs, FriendSpace preset stickers, and custom photo stickers inside chat bubbles.
 * @layer Mobile UI Component (mobile/src/components)
 *
 * Key Exports:
 * - `parseStickerData(item)`: Safely parses serialized JSON metadata (`sticker_json`) attached to sticker messages.
 * - `isGifOrStickerMessage(item)`: Predicate determining if a chat message should render as a sticker/GIF bubble.
 * - `CustomStickerGraphic`: Renders a custom photo sticker with selectable frame styles, caption pill, and corner emoji badge,
 *   or renders a colored preset emoji card (`kind === 'preset'`).
 * - `StickerBubble` (default): Top-level chat message renderer switching between custom/preset stickers and animated GIFs.
 *
 * Data Flow:
 * Chat message item -> `StickerBubble` checks `media_kind`/`type` -> delegates sticker payloads to `CustomStickerGraphic`
 * or resolves GIF URL via `resolveMediaUrl` with graceful image-error fallback.
 */
import React, { useState } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { resolveMediaUrl } from '../api';

/**
 * Safely parses `item.sticker_json` into a sticker descriptor object.
 * Silently returns null on malformed JSON so legacy/corrupt messages never crash the chat list.
 * @param {object} item - Chat message record.
 * @returns {object|null}
 */
export function parseStickerData(item) {
  if (!item) return null;
  if (item.sticker_json) {
    try {
      return JSON.parse(item.sticker_json);
    } catch {}
  }
  return null;
}

/**
 * Checks whether a chat message represents a GIF or custom/preset sticker.
 * Supports both `media_kind` (newer server schema) and `type` (legacy/optimistic payload).
 * @param {object} item - Chat message record.
 * @returns {boolean}
 */
export function isGifOrStickerMessage(item) {
  const kind = item?.media_kind || item?.type;
  return kind === 'gif' || kind === 'sticker';
}

/**
 * Renders either a built-in preset emoji card or a user-created photo sticker
 * with configurable frame outline (`circle`, `rounded`, `polaroid`, `pop_pink`, `pop_gold`, `none`),
 * bottom caption pill, and top-right emoji badge.
 * @param {object} props
 * @param {object} props.sticker - Sticker payload (supports both snake_case server fields and camelCase draft fields).
 * @param {number} [props.size=132] - Square dimension in dp.
 */
export function CustomStickerGraphic({ sticker, size = 132 }) {
  // Normalize snake_case (persisted DB) and camelCase (in-modal creator preview) property names
  const frame = sticker?.frame_style || sticker?.frameStyle || 'circle';
  const imgUrl = sticker?.image_url || sticker?.url || '';
  const overlayText = sticker?.overlay_text || sticker?.overlayText || '';
  const badgeEmoji = sticker?.badge_emoji || sticker?.badgeEmoji || '';

  // Built-in FriendSpace preset sticker card (solid color background + big emoji + bold title)
  if (sticker?.kind === 'preset') {
    return (
      <View
        style={[
          styles.presetCard,
          {
            width: size,
            height: size * 0.72,
            backgroundColor: sticker.bg || '#6366F1',
          },
        ]}
      >
        <Text style={{ fontSize: Math.max(24, size * 0.3) }}>{sticker.emoji || '😎'}</Text>
        <Text
          style={{
            color: sticker.textColor || '#fff',
            fontWeight: '900',
            fontSize: Math.max(11, size * 0.11),
            letterSpacing: 0.4,
            textAlign: 'center',
          }}
          numberOfLines={1}
        >
          {sticker.title || 'STICKER'}
        </Text>
      </View>
    );
  }

  // Compute border radius, color, and thickness based on chosen frame style
  let borderRadius = 18;
  let borderColor = '#FFFFFF';
  let borderWidth = 4;
  if (frame === 'circle') borderRadius = size / 2;
  else if (frame === 'rounded') borderRadius = 24;
  else if (frame === 'polaroid') {
    borderRadius = 10;
    borderColor = '#FFFFFF';
    borderWidth = 5;
  } else if (frame === 'pop_pink') {
    borderRadius = 24;
    borderColor = '#EC4899';
    borderWidth = 4;
  } else if (frame === 'pop_gold') {
    borderRadius = 24;
    borderColor = '#FACC15';
    borderWidth = 4;
  } else if (frame === 'none') {
    borderWidth = 0;
    borderRadius = 14;
  }

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      {/* Framed photo container with optional caption overlay */}
      <View
        style={[
          styles.imgBox,
          {
            width: size,
            height: size,
            borderRadius,
            borderColor,
            borderWidth,
            backgroundColor: frame === 'polaroid' ? '#fff' : '#0F172A',
          },
        ]}
      >
        {!!imgUrl && (
          <Image
            source={{ uri: resolveMediaUrl(imgUrl) }}
            style={{ width: '100%', height: '100%', borderRadius: Math.max(4, borderRadius - borderWidth) }}
            resizeMode="cover"
          />
        )}
        {/* Optional bottom meme/caption pill */}
        {!!overlayText && (
          <View style={styles.textPill}>
            <Text style={styles.overlayTxt} numberOfLines={1}>
              {overlayText}
            </Text>
          </View>
        )}
      </View>
      {/* Optional floating corner reaction emoji badge */}
      {!!badgeEmoji && (
        <View style={styles.badge}>
          <Text style={{ fontSize: Math.max(16, size * 0.19) }}>{badgeEmoji}</Text>
        </View>
      )}
    </View>
  );
}

/**
 * Displays a sticker or animated GIF message inside DirectChatScreen and GroupDetailScreen.
 * @param {object} props
 * @param {object} [props.item] - Chat message object from backend/Socket.IO.
 * @param {string} [props.gifUrl] - Direct GIF URL override when rendering standalone GIF previews.
 * @param {number} [props.size=150] - Target display width in dp.
 */
export default function StickerBubble({ item, gifUrl, size = 150 }) {
  // Tracks broken/offline GIF loads to display a clean fallback placeholder
  const [imgFailed, setImgFailed] = useState(false);
  const kind = gifUrl ? 'gif' : item?.media_kind || item?.type;

  // Render custom or preset sticker using parsed JSON metadata (or fallback from file_url)
  if (kind === 'sticker') {
    const sticker = parseStickerData(item) || {
      image_url: item?.file_url,
      title: item?.file_name || item?.content,
      frame_style: 'circle',
    };
    return <CustomStickerGraphic sticker={sticker} size={Math.min(136, size)} />;
  }

  // Resolve GIF source URL (supports relative server paths and remote CDN URLs)
  const finalUrl = gifUrl || item?.file_url || '';
  const resolved = resolveMediaUrl(finalUrl);

  return (
    <View style={[styles.gifWrap, { width: size, height: Math.round(size * 0.78) }]}>
      {/* Animated GIF image or graceful fallback card */}
      {resolved && !imgFailed ? (
        <Image
          source={{ uri: resolved }}
          style={styles.gifImg}
          resizeMode="cover"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <View style={styles.gifFallback}>
          <Text style={{ fontSize: 34 }}>🎞️</Text>
          <Text style={styles.gifFallbackTxt} numberOfLines={1}>
            {item?.content || 'GIF'}
          </Text>
        </View>
      )}
      {/* Top-left GIF indicator badge */}
      <View style={styles.gifTag}>
        <Text style={styles.gifTagText}>GIF</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  imgBox: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  textPill: {
    position: 'absolute',
    bottom: 6,
    left: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.72)',
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    alignItems: 'center',
  },
  overlayTxt: { color: '#fff', fontWeight: '900', fontSize: 11, letterSpacing: 0.4 },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 16,
    paddingHorizontal: 4,
    paddingVertical: 1,
    elevation: 5,
  },
  presetCard: {
    borderRadius: 20,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    elevation: 4,
  },
  gifWrap: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    position: 'relative',
  },
  gifImg: { width: '100%', height: '100%' },
  gifFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 8 },
  gifFallbackTxt: { color: '#CBD5E1', fontSize: 11, fontWeight: '700' },
  gifTag: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(15,23,42,0.72)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  gifTagText: { color: '#FDE047', fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
});
