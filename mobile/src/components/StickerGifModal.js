// HINGLISH SUMMARY (FE-B): DMs, Groups aur Post Comments ke liye Stickers & GIFs picker — isme live GIF search aur built-in Custom Photo Sticker Creator (photo + frame + text + emoji) milta hai.

/**
 * @file StickerGifModal.js
 * @description Bottom-sheet picker for searching/sending GIFs, browsing FriendSpace & friends' sticker packs,
 * and creating custom photo stickers from the user's gallery or camera.
 * @layer Mobile UI Component (mobile/src/components)
 *
 * Key Symbols & API Calls:
 * - `StickerGifModal` (default): Dual-tab modal (`GIFs` | `Stickers`) plus an embedded Custom Sticker Maker view.
 * - `loadGifs(q)`: Calls `GET /api/gifs/search?q=...` with category presets or live search input.
 * - `loadStickers()`: Calls `GET /api/stickers` returning `{ myStickers, friendsStickers, packs }`.
 * - `saveCustomSticker()`: Uploads square-cropped photo (`base64` JSON or `FormData` multipart) to `POST /api/stickers`.
 * - `deleteMySticker(stickerId)`: Confirms and calls `DELETE /api/stickers/:id`.
 *
 * User Flow:
 * Open sheet -> browse/search GIFs or switch to Stickers -> tap any GIF/sticker to send immediately in chat,
 * or tap "+ Create Custom Sticker" -> pick/snap friend's photo -> choose frame, caption, and corner emoji -> save & share.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { apiFetch } from '../api';
import { useTheme } from '../context/ThemeContext';
import { CustomStickerGraphic } from './StickerBubble';

// Preset quick-filter chips for the GIF search tab
const GIF_CATEGORIES = [
  { label: 'Trending', query: '' },
  { label: '😂 Laugh', query: 'laugh' },
  { label: '❤️ Love', query: 'love' },
  { label: '🔥 Lit', query: 'fire' },
  { label: '🥳 Party', query: 'party' },
  { label: '😭 Cry', query: 'cry' },
  { label: '😎 Cool', query: 'cool' },
  { label: '💃 Dance', query: 'dance' },
];

// Supported outline shapes/borders for user-created custom stickers
const FRAME_STYLES = [
  { id: 'circle', label: 'Circle' },
  { id: 'rounded', label: 'Cutout' },
  { id: 'polaroid', label: 'White Frame' },
  { id: 'pop_pink', label: 'Pink Pop' },
  { id: 'pop_gold', label: 'Gold Meme' },
];

// Optional corner reaction badges for custom stickers
const BADGE_EMOJIS = ['', '😂', '🔥', '👑', '❤️', '💀', '✨', '🥺'];

/**
 * Modal sheet for selecting GIFs, FriendSpace stickers, or building custom photo stickers.
 * @param {object} props
 * @param {boolean} props.visible - Controls modal visibility.
 * @param {Function} props.onClose - Closes the modal.
 * @param {Function} [props.onSelectGif] - Invoked with selected GIF object `{ id, url, title, emoji }`.
 * @param {Function} [props.onSelectSticker] - Invoked with selected sticker object.
 * @param {boolean} [props.gifOnly=false] - Hides the Stickers tab (e.g. for Story/Comment GIF-only pickers).
 * @param {string} props.token - JWT auth token.
 */
export default function StickerGifModal({
  visible,
  onClose,
  onSelectGif,
  onSelectSticker,
  gifOnly = false,
  token,
}) {
  const { theme } = useTheme();
  // Active tab & GIF search state
  const [tab, setTab] = useState('gifs'); // 'gifs' | 'stickers'
  const [gifQuery, setGifQuery] = useState('');
  const [gifs, setGifs] = useState([]);
  const [gifsLoading, setGifsLoading] = useState(false);

  // Loaded sticker collections (`myStickers`, shared `friendsStickers`, and built-in `packs`)
  const [stickersData, setStickersData] = useState({ myStickers: [], friendsStickers: [], packs: [] });
  const [stickersLoading, setStickersLoading] = useState(false);

  // Custom Sticker Maker view
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [pickedPhoto, setPickedPhoto] = useState(null);
  const [frameStyle, setFrameStyle] = useState('circle');
  const [overlayText, setOverlayText] = useState('');
  const [badgeEmoji, setBadgeEmoji] = useState('😂');
  const [savingSticker, setSavingSticker] = useState(false);

  /**
   * Fetches trending or query-matched GIFs from the backend GIF proxy endpoint.
   */
  const loadGifs = useCallback(
    async (q = '') => {
      if (!token) return;
      try {
        setGifsLoading(true);
        const data = await apiFetch(`/api/gifs/search?q=${encodeURIComponent(q)}`, { token });
        setGifs(data.gifs || []);
      } catch {
        // ignore search error
      } finally {
        setGifsLoading(false);
      }
    },
    [token]
  );

  /**
   * Fetches custom & built-in sticker packs unless `gifOnly` mode is active.
   */
  const loadStickers = useCallback(async () => {
    if (!token || gifOnly) return;
    try {
      setStickersLoading(true);
      const data = await apiFetch('/api/stickers', { token });
      setStickersData({
        myStickers: data.myStickers || [],
        friendsStickers: data.friendsStickers || [],
        packs: data.packs || [],
      });
    } catch {
      // ignore
    } finally {
      setStickersLoading(false);
    }
  }, [token, gifOnly]);

  // Reset creator sub-view on close and refresh GIFs/stickers whenever the modal opens
  useEffect(() => {
    if (!visible) {
      setCreatorOpen(false);
      return;
    }
    if (gifOnly) setTab('gifs');
    loadGifs('');
    if (!gifOnly) loadStickers();
  }, [visible, gifOnly, loadGifs, loadStickers]);

  /**
   * Launches camera or photo library with a forced 1:1 square crop to source a custom sticker image.
   */
  async function pickFriendPhotoForSticker(fromCamera) {
    try {
      const fn = fromCamera
        ? ImagePicker.launchCameraAsync
        : ImagePicker.launchImageLibraryAsync;
      if (fromCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('Permission Needed', 'Camera permission is needed.');
          return;
        }
      }
      const res = await fn({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.7,
        base64: true,
      });
      if (!res.canceled && res.assets?.[0]) {
        setPickedPhoto(res.assets[0]);
      }
    } catch (err) {
      Alert.alert('Photo Error', err.message);
    }
  }

  /**
   * Uploads the customized sticker (preferring base64 JSON, falling back to multipart FormData)
   * and marks `isShared: true` so accepted friends can also use it in chat.
   */
  async function saveCustomSticker() {
    if (!pickedPhoto?.base64 && !pickedPhoto?.uri) {
      Alert.alert('Choose Photo', "Select or snap your friend's photo first!");
      return;
    }
    try {
      setSavingSticker(true);
      let data;
      if (pickedPhoto.base64) {
        data = await apiFetch('/api/stickers', {
          method: 'POST',
          token,
          body: {
            base64: pickedPhoto.base64,
            title: overlayText.trim() || 'Friend Sticker',
            frameStyle,
            overlayText: overlayText.trim(),
            badgeEmoji,
            isShared: true,
          },
        });
      } else {
        const form = new FormData();
        form.append('title', overlayText.trim() || 'Friend Sticker');
        form.append('frameStyle', frameStyle);
        form.append('overlayText', overlayText.trim());
        form.append('badgeEmoji', badgeEmoji);
        form.append('isShared', 'true');
        form.append('image', {
          uri: pickedPhoto.uri,
          name: `sticker_${Date.now()}.jpg`,
          type: 'image/jpeg',
        });
        data = await apiFetch('/api/stickers', {
          method: 'POST',
          token,
          body: form,
          isFormData: true,
        });
      }

      setPickedPhoto(null);
      setOverlayText('');
      setCreatorOpen(false);
      await loadStickers();
      if (data?.sticker && onSelectSticker) {
        Alert.alert('Sticker Created!', 'Tap your new sticker to send it anytime — friends can use it too!');
      }
    } catch (err) {
      Alert.alert('Sticker Error', err.message);
    } finally {
      setSavingSticker(false);
    }
  }

  /**
   * Prompts for confirmation before deleting one of the current user's custom stickers.
   */
  async function deleteMySticker(stickerId) {
    Alert.alert('Delete Sticker', 'Remove this custom sticker?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiFetch(`/api/stickers/${stickerId}`, { method: 'DELETE', token });
            loadStickers();
          } catch (err) {
            Alert.alert('Error', err.message);
          }
        },
      },
    ]);
  }

  const effectiveTab = gifOnly ? 'gifs' : tab;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <SafeAreaView edges={['bottom']} style={[styles.sheet, { backgroundColor: theme.surface }]}>
          {/* Top Modal Header: Tab Switcher (GIFs / Stickers) or Creator Back Bar */}
          <View style={[styles.header, { borderBottomColor: theme.border }]}>
            {!gifOnly && !creatorOpen ? (
              <View style={[styles.tabToggle, { backgroundColor: theme.surfaceMuted }]}>
                <TouchableOpacity
                  style={[styles.tabBtn, effectiveTab === 'gifs' && { backgroundColor: theme.accent }]}
                  onPress={() => setTab('gifs')}
                >
                  <Text style={[styles.tabText, { color: effectiveTab === 'gifs' ? '#fff' : theme.inkSoft }]}>
                    GIFs
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.tabBtn, effectiveTab === 'stickers' && { backgroundColor: theme.accent }]}
                  onPress={() => setTab('stickers')}
                >
                  <Text style={[styles.tabText, { color: effectiveTab === 'stickers' ? '#fff' : theme.inkSoft }]}>
                    Stickers
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '900' }}>
                {creatorOpen ? '✨ Create Friend Sticker' : '🎞️ Pick a GIF'}
              </Text>
            )}

            <TouchableOpacity
              onPress={() => (creatorOpen ? setCreatorOpen(false) : onClose())}
              style={{ padding: 6 }}
            >
              <Ionicons name={creatorOpen ? 'arrow-back' : 'close'} size={22} color={theme.ink} />
            </TouchableOpacity>
          </View>

          {/* Body: Custom Sticker Creator OR GIF Search Grid OR Sticker Packs */}
          {creatorOpen ? (
            /* Custom Sticker Maker Form */
            <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
              <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                Pick a photo of your friend (square crop), add funny caption & emoji, and make your own sticker!
              </Text>

              {/* Live Sticker Preview */}
              <View style={{ alignItems: 'center', marginVertical: 4 }}>
                {pickedPhoto ? (
                  <CustomStickerGraphic
                    sticker={{
                      image_url: pickedPhoto.uri,
                      frame_style: frameStyle,
                      overlay_text: overlayText,
                      badge_emoji: badgeEmoji,
                    }}
                    size={140}
                  />
                ) : (
                  <View style={[styles.pickPlaceholder, { borderColor: theme.border, backgroundColor: theme.surfaceMuted }]}>
                    <Ionicons name="person-circle-outline" size={44} color={theme.placeholder} />
                    <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700' }}>
                      Preview appears here
                    </Text>
                  </View>
                )}
              </View>

              {/* Gallery / Camera Source Buttons */}
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  style={[styles.photoPickBtn, { borderColor: theme.border, backgroundColor: theme.surfaceMuted }]}
                  onPress={() => pickFriendPhotoForSticker(false)}
                >
                  <Ionicons name="images-outline" size={18} color={theme.ink} />
                  <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 13 }}>From Gallery</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.photoPickBtn, { borderColor: theme.border, backgroundColor: theme.surfaceMuted }]}
                  onPress={() => pickFriendPhotoForSticker(true)}
                >
                  <Ionicons name="camera-outline" size={18} color={theme.ink} />
                  <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 13 }}>Snap Photo</Text>
                </TouchableOpacity>
              </View>

              {/* Frame Shape Selector */}
              <View>
                <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '800', marginBottom: 6 }}>
                  Sticker Shape / Outline
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {FRAME_STYLES.map((f) => {
                    const active = frameStyle === f.id;
                    return (
                      <TouchableOpacity
                        key={f.id}
                        onPress={() => setFrameStyle(f.id)}
                        style={[
                          styles.chip,
                          {
                            backgroundColor: active ? theme.accent : theme.surfaceMuted,
                            borderColor: active ? theme.accent : theme.border,
                          },
                        ]}
                      >
                        <Text style={{ color: active ? '#fff' : theme.inkSoft, fontSize: 12, fontWeight: '700' }}>
                          {f.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Optional Overlay Text Caption */}
              <TextInput
                style={[styles.searchInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="Funny caption on sticker (e.g. KYA SCENE?)..."
                placeholderTextColor={theme.placeholder}
                value={overlayText}
                onChangeText={setOverlayText}
                maxLength={28}
              />

              {/* Corner Emoji Badge Picker */}
              <View>
                <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '800', marginBottom: 6 }}>
                  Corner Emoji
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {BADGE_EMOJIS.map((em) => {
                    const active = badgeEmoji === em;
                    return (
                      <TouchableOpacity
                        key={em || 'none'}
                        onPress={() => setBadgeEmoji(em)}
                        style={[
                          styles.emojiChip,
                          {
                            backgroundColor: active ? theme.accent : theme.surfaceMuted,
                            borderColor: active ? theme.accent : theme.border,
                          },
                        ]}
                      >
                        <Text style={{ fontSize: 16, color: active ? '#fff' : theme.ink }}>
                          {em || 'None'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>

              {/* Save Custom Sticker CTA */}
              <TouchableOpacity
                onPress={saveCustomSticker}
                disabled={savingSticker}
                style={[styles.saveStickerBtn, { backgroundColor: theme.accent }, savingSticker && { opacity: 0.6 }]}
              >
                <Ionicons name="sparkles" size={18} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '900', fontSize: 15 }}>
                  {savingSticker ? 'Saving Sticker...' : 'Save Custom Sticker'}
                </Text>
              </TouchableOpacity>
            </ScrollView>
          ) : effectiveTab === 'gifs' ? (
            /* GIF Search & Category Grid */
            <View style={{ flex: 1 }}>
              <View style={{ paddingHorizontal: 14, paddingTop: 10, gap: 8 }}>
                <View style={[styles.searchRow, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
                  <Ionicons name="search" size={16} color={theme.placeholder} />
                  <TextInput
                    style={{ flex: 1, color: theme.ink, fontSize: 14, paddingVertical: 8 }}
                    placeholder="Search GIFs (laugh, love, party, dance)..."
                    placeholderTextColor={theme.placeholder}
                    value={gifQuery}
                    onChangeText={(txt) => {
                      setGifQuery(txt);
                      loadGifs(txt);
                    }}
                  />
                </View>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {GIF_CATEGORIES.map((c) => (
                    <TouchableOpacity
                      key={c.label}
                      onPress={() => {
                        setGifQuery(c.query);
                        loadGifs(c.query);
                      }}
                      style={[
                        styles.chip,
                        {
                          backgroundColor: gifQuery === c.query ? theme.accent : theme.surfaceMuted,
                          borderColor: theme.border,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: gifQuery === c.query ? '#fff' : theme.inkSoft,
                          fontSize: 11,
                          fontWeight: '700',
                        }}
                      >
                        {c.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>

              {gifsLoading ? (
                <ActivityIndicator size="small" color={theme.accent} style={{ marginTop: 28 }} />
              ) : (
                <ScrollView contentContainerStyle={styles.gridWrap}>
                  {gifs.map((g) => (
                    <TouchableOpacity
                      key={g.id}
                      style={[styles.gifCell, { backgroundColor: theme.surfaceMuted }]}
                      onPress={() => {
                        onSelectGif?.(g);
                        onClose();
                      }}
                    >
                      <Image source={{ uri: g.url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                      <View style={styles.gifOverlayLabel}>
                        <Text style={{ color: '#fff', fontSize: 9.5, fontWeight: '800' }} numberOfLines={1}>
                          {g.emoji ? `${g.emoji} ` : ''}
                          {g.title}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </View>
          ) : (
            /* Stickers Tab: Custom Creator CTA + My Stickers + Friends' Stickers + Built-in Pack */
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 14 }}>
              <TouchableOpacity
                style={[styles.createCta, { backgroundColor: theme.accent }]}
                onPress={() => setCreatorOpen(true)}
              >
                <Ionicons name="sparkles" size={18} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '900', fontSize: 14 }}>
                  + Create Custom Sticker (From Friend's Photo)
                </Text>
              </TouchableOpacity>

              {stickersLoading && <ActivityIndicator size="small" color={theme.accent} />}

              {stickersData.myStickers.length > 0 && (
                <View>
                  <Text style={[styles.sectionTitle, { color: theme.ink }]}>My Custom Stickers (Hold to delete)</Text>
                  <View style={styles.stickerGrid}>
                    {stickersData.myStickers.map((s) => (
                      <TouchableOpacity
                        key={s.id}
                        style={styles.stickerCell}
                        onPress={() => {
                          onSelectSticker?.(s);
                          onClose();
                        }}
                        onLongPress={() => deleteMySticker(s.id)}
                      >
                        <CustomStickerGraphic sticker={s} size={96} />
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {stickersData.friendsStickers.length > 0 && (
                <View>
                  <Text style={[styles.sectionTitle, { color: theme.ink }]}>Friends' Stickers</Text>
                  <View style={styles.stickerGrid}>
                    {stickersData.friendsStickers.map((s) => (
                      <TouchableOpacity
                        key={s.id}
                        style={styles.stickerCell}
                        onPress={() => {
                          onSelectSticker?.(s);
                          onClose();
                        }}
                      >
                        <CustomStickerGraphic sticker={s} size={96} />
                        <Text style={{ color: theme.textMuted, fontSize: 10, marginTop: 2 }} numberOfLines={1}>
                          by @{s.creator_username}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              <View>
                <Text style={[styles.sectionTitle, { color: theme.ink }]}>FriendSpace Sticker Pack</Text>
                <View style={styles.stickerGrid}>
                  {stickersData.packs.map((p) => (
                    <TouchableOpacity
                      key={p.id}
                      style={styles.stickerCell}
                      onPress={() => {
                        onSelectSticker?.(p);
                        onClose();
                      }}
                    >
                      <CustomStickerGraphic sticker={p} size={96} />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            </ScrollView>
          )}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end' },
  sheet: { height: '74%', borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  tabToggle: { flexDirection: 'row', padding: 3, borderRadius: 14, gap: 4 },
  tabBtn: { paddingHorizontal: 18, paddingVertical: 7, borderRadius: 11 },
  tabText: { fontSize: 13, fontWeight: '800' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  searchInput: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1 },
  emojiChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, borderWidth: 1 },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap', padding: 10, gap: 8 },
  gifCell: { width: '31.5%', aspectRatio: 1, borderRadius: 12, overflow: 'hidden', position: 'relative' },
  gifOverlayLabel: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 5,
    paddingVertical: 3,
  },
  createCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 14,
  },
  sectionTitle: { fontSize: 13, fontWeight: '800', marginBottom: 8 },
  stickerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stickerCell: { alignItems: 'center' },
  pickPlaceholder: {
    width: 140,
    height: 140,
    borderRadius: 70,
    borderWidth: 2,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  photoPickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  saveStickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 14,
  },
});
