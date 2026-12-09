import React, { useState } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { resolveMediaUrl } from '../api';

export function parseStickerData(item) {
  if (!item) return null;
  if (item.sticker_json) {
    try {
      return JSON.parse(item.sticker_json);
    } catch {}
  }
  return null;
}

export function isGifOrStickerMessage(item) {
  const kind = item?.media_kind || item?.type;
  return kind === 'gif' || kind === 'sticker';
}

export function CustomStickerGraphic({ sticker, size = 132 }) {
  const frame = sticker?.frame_style || sticker?.frameStyle || 'circle';
  const imgUrl = sticker?.image_url || sticker?.url || '';
  const overlayText = sticker?.overlay_text || sticker?.overlayText || '';
  const badgeEmoji = sticker?.badge_emoji || sticker?.badgeEmoji || '';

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
        {!!overlayText && (
          <View style={styles.textPill}>
            <Text style={styles.overlayTxt} numberOfLines={1}>
              {overlayText}
            </Text>
          </View>
        )}
      </View>
      {!!badgeEmoji && (
        <View style={styles.badge}>
          <Text style={{ fontSize: Math.max(16, size * 0.19) }}>{badgeEmoji}</Text>
        </View>
      )}
    </View>
  );
}

export default function StickerBubble({ item, gifUrl, size = 150 }) {
  const [imgFailed, setImgFailed] = useState(false);
  const kind = gifUrl ? 'gif' : item?.media_kind || item?.type;

  if (kind === 'sticker') {
    const sticker = parseStickerData(item) || {
      image_url: item?.file_url,
      title: item?.file_name || item?.content,
      frame_style: 'circle',
    };
    return <CustomStickerGraphic sticker={sticker} size={Math.min(136, size)} />;
  }

  const finalUrl = gifUrl || item?.file_url || '';
  const resolved = resolveMediaUrl(finalUrl);

  return (
    <View style={[styles.gifWrap, { width: size, height: Math.round(size * 0.78) }]}>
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
