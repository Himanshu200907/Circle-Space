import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Dimensions,
  Pressable,
  Alert,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  ScrollView,
  Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { VideoView, useVideoPlayer } from 'expo-video';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';
import FilteredPhoto from './FilteredPhoto';

const PHOTO_DURATION_MS = 5000;
const SCREEN_WIDTH = Dimensions.get('window').width;
const STORY_REACTIONS = ['❤️', '😂', '😮', '🔥', '👏'];

function timeLeftLabel(expiresAt) {
  if (!expiresAt) return 'Story';
  const exp = new Date(expiresAt.replace(' ', 'T') + (expiresAt.includes('Z') ? '' : 'Z')).getTime();
  const hrs = Math.max(1, Math.round((exp - Date.now()) / 3600000));
  return `${hrs}h left`;
}

function formatViewedTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function StoryVideoContent({ uri, paused, onProgress, onFinish }) {
  const [loading, setLoading] = useState(true);
  const finishCalledRef = useRef(false);

  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.08;
    p.play();
  });

  useEffect(() => {
    finishCalledRef.current = false;
    setLoading(true);
  }, [uri]);

  useEffect(() => {
    if (!player) return;
    try {
      if (paused) player.pause();
      else player.play();
    } catch {
      // ignore if player already released
    }
  }, [player, paused]);

  useEffect(() => {
    if (!player) return undefined;
    const statusSub = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') setLoading(false);
    });
    const timeSub = player.addListener('timeUpdate', ({ currentTime }) => {
      const dur = player.duration || 0;
      if (dur > 0) {
        setLoading(false);
        onProgress(Math.min(1, currentTime / dur));
      }
    });
    const endSub = player.addListener('playToEnd', () => {
      if (!finishCalledRef.current) {
        finishCalledRef.current = true;
        onProgress(1);
        onFinish();
      }
    });
    return () => {
      statusSub.remove();
      timeSub.remove();
      endSub.remove();
    };
  }, [player, onProgress, onFinish]);

  return (
    <View style={styles.photo}>
      <VideoView
        player={player}
        style={styles.photo}
        contentFit="contain"
        nativeControls={false}
      />
      {loading && (
        <View style={styles.videoLoader}>
          <ActivityIndicator size="large" color="#fff" />
        </View>
      )}
    </View>
  );
}

export default function StoryViewerModal({
  storyUser,
  storyUsers,
  onSelectUser,
  visible,
  onClose,
  onDeleted,
}) {
  const { user, token } = useAuth();
  const [index, setIndex] = useState(0);
  const [holdPaused, setHoldPaused] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletedIds, setDeletedIds] = useState([]);

  // Views & Reactions & Replies state
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [viewers, setViewers] = useState([]);
  const [viewsCountOverride, setViewsCountOverride] = useState({});
  const [reactionOverride, setReactionOverride] = useState({});
  const [replyText, setReplyText] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const progressAnim = useRef(new Animated.Value(0)).current;
  const progressValueRef = useRef(0);
  const holdTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const wasHeldRef = useRef(false);
  const recordedViewsRef = useRef(new Set());
  const playerRef = useRef(null);

  const items = (storyUser?.items || []).filter((item) => !deletedIds.includes(item.id));
  const safeIndex = Math.min(index, Math.max(0, items.length - 1));
  const current = items[safeIndex];
  const isVideo = current?.media_type === 'video';
  const isOwner = Boolean(user?.id && storyUser?.userId === user.id);
  const effectivePaused = holdPaused || viewersOpen || replyFocused || deleteConfirmOpen;

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 1800);
  }, []);

  const closeViewer = useCallback(() => {
    progressAnim.stopAnimation();
    progressAnim.setValue(0);
    progressValueRef.current = 0;
    setHoldPaused(false);
    setViewersOpen(false);
    setDeleteConfirmOpen(false);
    setReplyFocused(false);
    setReplyText('');
    setIndex(0);
    onClose();
  }, [onClose, progressAnim]);

  const handleNext = useCallback(() => {
    progressAnim.stopAnimation();
    progressAnim.setValue(0);
    progressValueRef.current = 0;
    setReplyText('');
    setReplyFocused(false);
    if (safeIndex + 1 < items.length) {
      setIndex(safeIndex + 1);
      return;
    }
    if (Array.isArray(storyUsers) && onSelectUser && storyUser) {
      const userPos = storyUsers.findIndex((su) => su.userId === storyUser.userId);
      if (userPos >= 0 && userPos + 1 < storyUsers.length) {
        setIndex(0);
        onSelectUser(storyUsers[userPos + 1]);
        return;
      }
    }
    closeViewer();
  }, [safeIndex, items.length, storyUsers, onSelectUser, storyUser, closeViewer, progressAnim]);

  const handlePrev = useCallback(() => {
    progressAnim.stopAnimation();
    progressAnim.setValue(0);
    progressValueRef.current = 0;
    setReplyText('');
    setReplyFocused(false);
    if (safeIndex > 0) {
      setIndex(safeIndex - 1);
      return;
    }
    if (Array.isArray(storyUsers) && onSelectUser && storyUser) {
      const userPos = storyUsers.findIndex((su) => su.userId === storyUser.userId);
      if (userPos > 0) {
        const prevUser = storyUsers[userPos - 1];
        setIndex(Math.max(0, (prevUser.items?.length || 1) - 1));
        onSelectUser(prevUser);
        return;
      }
    }
    progressAnim.setValue(0);
    progressValueRef.current = 0;
  }, [safeIndex, storyUsers, onSelectUser, storyUser, progressAnim]);

  // Reset progress when modal opens/closes or active item changes
  useEffect(() => {
    if (!visible) {
      setIndex(0);
      setHoldPaused(false);
      setViewersOpen(false);
      setDeleteConfirmOpen(false);
      setDeletedIds([]);
      setReplyText('');
      setReplyFocused(false);
      setToastMsg('');
      recordedViewsRef.current.clear();
      progressAnim.setValue(0);
      progressValueRef.current = 0;
      return;
    }
    progressAnim.stopAnimation();
    progressAnim.setValue(0);
    progressValueRef.current = 0;
  }, [visible, safeIndex, storyUser?.userId, progressAnim]);

  // Record view automatically when viewing a friend's story
  useEffect(() => {
    if (!visible || !current?.id || isOwner || !token) return;
    if (recordedViewsRef.current.has(current.id)) return;
    recordedViewsRef.current.add(current.id);
    apiFetch(`/api/posts/stories/${current.id}/view`, {
      method: 'POST',
      token,
    })
      .then((res) => {
        if (typeof res?.viewsCount === 'number') {
          setViewsCountOverride((prev) => ({ ...prev, [current.id]: res.viewsCount }));
        }
      })
      .catch(() => {});
  }, [visible, current?.id, isOwner, token]);

  // Photo story auto-advance timer (5s like Instagram, pauses cleanly on hold/drawer/reply)
  useEffect(() => {
    if (!visible || !current || isVideo) return undefined;

    if (effectivePaused) {
      progressAnim.stopAnimation((val) => {
        progressValueRef.current = val;
      });
      return undefined;
    }

    const startVal = progressValueRef.current;
    progressAnim.setValue(startVal);
    const remainingMs = Math.max(120, Math.round((1 - startVal) * PHOTO_DURATION_MS));

    const anim = Animated.timing(progressAnim, {
      toValue: 1,
      duration: remainingMs,
      useNativeDriver: false,
    });

    anim.start(({ finished }) => {
      if (finished) {
        handleNext();
      }
    });

    return () => {
      anim.stop();
    };
  }, [visible, current?.id, isVideo, effectivePaused, handleNext, progressAnim]);

  // Optional background song audio playback (for photo stories with music)
  useEffect(() => {
    if (playerRef.current) {
      playerRef.current.remove();
      playerRef.current = null;
    }
    if (!visible || !current?.song_preview_url || isVideo) return undefined;

    (async () => {
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        const player = createAudioPlayer(current.song_preview_url);
        playerRef.current = player;
        if (!effectivePaused) player.play();
      } catch {
        // ignore audio preview fail
      }
    })();

    return () => {
      if (playerRef.current) {
        playerRef.current.remove();
        playerRef.current = null;
      }
    };
  }, [visible, current?.id, current?.song_preview_url, isVideo]);

  useEffect(() => {
    if (!playerRef.current) return;
    try {
      if (effectivePaused) playerRef.current.pause();
      else playerRef.current.play();
    } catch {
      // ignore
    }
  }, [effectivePaused]);

  const handleVideoProgress = useCallback(
    (ratio) => {
      progressValueRef.current = ratio;
      progressAnim.setValue(ratio);
    },
    [progressAnim]
  );

  function handleTouchStart() {
    wasHeldRef.current = false;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      wasHeldRef.current = true;
      setHoldPaused(true);
    }, 150);
  }

  function handleTouchEnd(e) {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (wasHeldRef.current) {
      setHoldPaused(false);
      wasHeldRef.current = false;
      return;
    }
    if (replyFocused) {
      Keyboard.dismiss();
      return;
    }
    const x = e?.nativeEvent?.locationX ?? SCREEN_WIDTH;
    if (x < SCREEN_WIDTH * 0.3) {
      handlePrev();
    } else {
      handleNext();
    }
  }

  async function openViewersSheet() {
    if (!current || !isOwner) return;
    setViewersOpen(true);
    setViewersLoading(true);
    try {
      const data = await apiFetch(`/api/posts/stories/${current.id}/views`, { token });
      setViewers(data.viewers || []);
      if (typeof data.viewsCount === 'number') {
        setViewsCountOverride((prev) => ({ ...prev, [current.id]: data.viewsCount }));
      }
    } catch (err) {
      Alert.alert('Views Error', err.message);
    } finally {
      setViewersLoading(false);
    }
  }

  async function sendReaction(emoji) {
    if (!current) return;
    setReactionOverride((prev) => ({ ...prev, [current.id]: emoji }));
    showToast(`Reacted ${emoji}`);
    try {
      await apiFetch(`/api/posts/stories/${current.id}/react`, {
        method: 'POST',
        token,
        body: { emoji },
      });
    } catch (err) {
      Alert.alert('Reaction Error', err.message);
    }
  }

  async function sendReply() {
    const clean = replyText.trim();
    if (!clean || !current || sendingReply) return;
    try {
      setSendingReply(true);
      await apiFetch(`/api/posts/stories/${current.id}/reply`, {
        method: 'POST',
        token,
        body: { text: clean },
      });
      setReplyText('');
      Keyboard.dismiss();
      setReplyFocused(false);
      showToast('Reply sent!');
    } catch (err) {
      Alert.alert('Reply Error', err.message);
    } finally {
      setSendingReply(false);
    }
  }

  function confirmDeleteStory() {
    if (!current || deleting) return;
    setDeleteConfirmOpen(true);
    Alert.alert('Delete Story', 'Are you sure you want to delete this story?', [
      {
        text: 'Cancel',
        style: 'cancel',
        onPress: () => setDeleteConfirmOpen(false),
      },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            setDeleting(true);
            await apiFetch(`/api/posts/stories/${current.id}`, {
              method: 'DELETE',
              token,
            });
            setDeletedIds((prev) => [...prev, current.id]);
            onDeleted?.(current.id);
            setDeleteConfirmOpen(false);
            if (items.length <= 1) {
              closeViewer();
            } else {
              setIndex((prev) => Math.max(0, Math.min(prev, items.length - 2)));
            }
          } catch (err) {
            Alert.alert('Delete Error', err.message);
            setDeleteConfirmOpen(false);
          } finally {
            setDeleting(false);
          }
        },
      },
    ]);
  }

  if (!storyUser || !items.length || !current) return null;

  const displayedViewsCount =
    viewsCountOverride[current.id] !== undefined
      ? viewsCountOverride[current.id]
      : current.views_count || 0;
  const activeReaction =
    reactionOverride[current.id] !== undefined
      ? reactionOverride[current.id]
      : current.my_reaction || '';

  return (
    <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={closeViewer}>
      <KeyboardAvoidingView style={styles.container} behavior="padding">
        {/* Animated Instagram-Style Progress Bars */}
        <View style={styles.progressRow}>
          {items.map((item, idx) => {
            if (idx < safeIndex) {
              return (
                <View key={item.id} style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: '100%' }]} />
                </View>
              );
            }
            if (idx > safeIndex) {
              return <View key={item.id} style={styles.progressTrack} />;
            }
            const widthInterp = progressAnim.interpolate({
              inputRange: [0, 1],
              outputRange: ['0%', '100%'],
            });
            return (
              <View key={item.id} style={styles.progressTrack}>
                <Animated.View style={[styles.progressFill, { width: widthInterp }]} />
              </View>
            );
          })}
        </View>

        <View style={styles.topBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            <Avatar
              name={storyUser.name}
              avatarUrl={storyUser.avatar_url}
              color={storyUser.avatar_color}
              size={36}
            />
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={styles.name} numberOfLines={1}>{storyUser.name}</Text>
                {current.is_private === 1 && (
                  <View style={styles.cfPill}>
                    <Text style={styles.cfText}>CLOSE FRIENDS</Text>
                  </View>
                )}
              </View>
              <Text style={styles.time}>
                @{storyUser.username} • {timeLeftLabel(current.expires_at)}
                {effectivePaused ? ' • Paused' : ''}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {isOwner && (
              <TouchableOpacity
                onPress={confirmDeleteStory}
                disabled={deleting}
                style={styles.topIconBtn}
              >
                <Ionicons name="trash-outline" size={21} color="#F87171" />
              </TouchableOpacity>
            )}
            <TouchableOpacity onPress={closeViewer} style={styles.topIconBtn}>
              <Ionicons name="close" size={26} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>

        {!!current.song && (
          <View style={styles.songBar}>
            <Ionicons name="musical-notes" size={14} color="#fff" />
            <Text style={styles.songBarText} numberOfLines={1}>
              {current.song}
            </Text>
          </View>
        )}

        {/* Media + Transparent Touch Overlay ABOVE VideoView so Android hold-to-pause ALWAYS catches touches */}
        <View style={styles.photoWrap}>
          {isVideo ? (
            <StoryVideoContent
              uri={resolveMediaUrl(current.image_url)}
              paused={effectivePaused}
              onProgress={handleVideoProgress}
              onFinish={handleNext}
            />
          ) : (
            <FilteredPhoto
              uri={resolveMediaUrl(current.image_url)}
              filter={current.filter || 'original'}
              style={styles.photo}
              resizeMode="contain"
            />
          )}

          <Pressable
            style={styles.touchOverlay}
            onPressIn={handleTouchStart}
            onPressOut={handleTouchEnd}
          />

          {!!toastMsg && (
            <View style={styles.toastPill}>
              <Text style={styles.toastText}>{toastMsg}</Text>
            </View>
          )}
        </View>

        {!!current.caption && (
          <View style={styles.captionBox}>
            <Text style={styles.captionText}>{current.caption}</Text>
          </View>
        )}

        {/* Footer: Views Count for Story Owner OR Emoji Reactions + Reply for Friends */}
        {isOwner ? (
          <View style={styles.ownerFooter}>
            <TouchableOpacity style={styles.viewsBtn} onPress={openViewersSheet}>
              <Ionicons name="eye-outline" size={18} color="#fff" />
              <Text style={styles.viewsBtnText}>
                Seen by {displayedViewsCount}
              </Text>
              <Ionicons name="chevron-up" size={16} color="rgba(255,255,255,0.75)" />
            </TouchableOpacity>
          </View>
        ) : (
          <View style={styles.viewerFooter}>
            <View style={styles.reactionRow}>
              {STORY_REACTIONS.map((emoji) => {
                const chosen = activeReaction === emoji;
                return (
                  <TouchableOpacity
                    key={emoji}
                    onPress={() => sendReaction(emoji)}
                    style={[styles.emojiChip, chosen && styles.emojiChipActive]}
                  >
                    <Text style={{ fontSize: 20 }}>{emoji}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.replyRow}>
              <TextInput
                style={styles.replyInput}
                placeholder={`Reply to ${storyUser.name.split(' ')[0]}...`}
                placeholderTextColor="rgba(255,255,255,0.6)"
                value={replyText}
                onChangeText={setReplyText}
                onFocus={() => setReplyFocused(true)}
                onBlur={() => setReplyFocused(false)}
              />
              <TouchableOpacity
                style={[styles.replySendBtn, !replyText.trim() && { opacity: 0.45 }]}
                onPress={sendReply}
                disabled={!replyText.trim() || sendingReply}
              >
                <Ionicons name="paper-plane" size={17} color="#fff" />
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* Story Viewers Bottom Sheet Modal */}
        <Modal
          visible={viewersOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setViewersOpen(false)}
        >
          <View style={styles.sheetBackdrop}>
            <View style={styles.sheetCard}>
              <View style={styles.sheetHeader}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Ionicons name="eye" size={19} color="#fff" />
                  <Text style={styles.sheetTitle}>Story Viewers ({viewers.length})</Text>
                </View>
                <TouchableOpacity onPress={() => setViewersOpen(false)} style={{ padding: 4 }}>
                  <Ionicons name="close" size={22} color="#fff" />
                </TouchableOpacity>
              </View>

              {viewersLoading ? (
                <ActivityIndicator size="small" color="#fff" style={{ marginVertical: 24 }} />
              ) : viewers.length === 0 ? (
                <Text style={styles.emptyViewers}>No one has viewed this story yet.</Text>
              ) : (
                <ScrollView style={{ maxHeight: 320 }}>
                  {viewers.map((v) => (
                    <View key={v.id} style={styles.viewerRow}>
                      <Avatar
                        name={v.name}
                        avatarUrl={v.avatar_url}
                        color={v.avatar_color}
                        size={38}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.viewerName}>{v.name}</Text>
                        <Text style={styles.viewerSub}>
                          @{v.username} • {formatViewedTime(v.viewed_at)}
                        </Text>
                      </View>
                      {!!v.reaction_emoji && (
                        <Text style={{ fontSize: 20 }}>{v.reaction_emoji}</Text>
                      )}
                    </View>
                  ))}
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000', paddingTop: 44, paddingBottom: 18 },
  progressRow: { flexDirection: 'row', gap: 4, paddingHorizontal: 14, marginBottom: 12 },
  progressTrack: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.28)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: '#fff', borderRadius: 2 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    marginBottom: 8,
    zIndex: 10,
  },
  topIconBtn: { padding: 6 },
  name: { color: '#fff', fontSize: 14, fontWeight: '700' },
  cfPill: { backgroundColor: '#16A34A', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  cfText: { color: '#fff', fontSize: 9, fontWeight: '800' },
  time: { color: 'rgba(255,255,255,0.72)', fontSize: 11 },
  songBar: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginHorizontal: 14,
    marginBottom: 8,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  songBarText: { color: '#fff', fontSize: 12, fontWeight: '600', maxWidth: 240 },
  photoWrap: { flex: 1, justifyContent: 'center', position: 'relative' },
  photo: { width: '100%', height: '100%' },
  touchOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 5, backgroundColor: 'transparent' },
  videoLoader: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  toastPill: {
    position: 'absolute',
    alignSelf: 'center',
    bottom: 18,
    zIndex: 8,
    backgroundColor: 'rgba(17,24,39,0.88)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  toastText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  captionBox: {
    marginHorizontal: 20,
    marginTop: 8,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  captionText: { color: '#fff', fontSize: 14, textAlign: 'center' },
  ownerFooter: { paddingHorizontal: 16, paddingTop: 10, alignItems: 'flex-start' },
  viewsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
  },
  viewsBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  viewerFooter: { paddingHorizontal: 14, paddingTop: 10, gap: 10 },
  reactionRow: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' },
  emojiChip: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  emojiChipActive: { backgroundColor: 'rgba(59,130,246,0.45)', borderWidth: 1.5, borderColor: '#60A5FA' },
  replyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  replyInput: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    backgroundColor: 'rgba(255,255,255,0.1)',
    color: '#fff',
    paddingHorizontal: 16,
    fontSize: 14,
  },
  replySendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#3B82F6',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheetCard: {
    backgroundColor: '#141720',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    borderTopWidth: 1,
    borderColor: '#272C3A',
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  sheetTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  emptyViewers: { color: '#94A3B8', fontSize: 13, textAlign: 'center', paddingVertical: 22 },
  viewerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  viewerName: { color: '#fff', fontSize: 14, fontWeight: '700' },
  viewerSub: { color: '#94A3B8', fontSize: 12, marginTop: 1 },
});
