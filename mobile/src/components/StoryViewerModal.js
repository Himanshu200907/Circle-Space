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

function timeLeftLabel(expiresAt) {
  if (!expiresAt) return 'Story';
  const exp = new Date(expiresAt.replace(' ', 'T') + (expiresAt.includes('Z') ? '' : 'Z')).getTime();
  const hrs = Math.max(1, Math.round((exp - Date.now()) / 3600000));
  return `${hrs}h left`;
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
  const [paused, setPaused] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletedIds, setDeletedIds] = useState([]);

  const progressAnim = useRef(new Animated.Value(0)).current;
  const progressValueRef = useRef(0);
  const holdTimerRef = useRef(null);
  const wasHeldRef = useRef(false);
  const playerRef = useRef(null);

  const items = (storyUser?.items || []).filter((item) => !deletedIds.includes(item.id));
  const safeIndex = Math.min(index, Math.max(0, items.length - 1));
  const current = items[safeIndex];
  const isVideo = current?.media_type === 'video';
  const isOwner = Boolean(user?.id && storyUser?.userId === user.id);

  const closeViewer = useCallback(() => {
    progressAnim.stopAnimation();
    progressAnim.setValue(0);
    progressValueRef.current = 0;
    setPaused(false);
    setIndex(0);
    onClose();
  }, [onClose, progressAnim]);

  const handleNext = useCallback(() => {
    progressAnim.stopAnimation();
    progressAnim.setValue(0);
    progressValueRef.current = 0;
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

  // Reset progress when story item changes
  useEffect(() => {
    if (!visible) {
      setIndex(0);
      setPaused(false);
      setDeletedIds([]);
      progressAnim.setValue(0);
      progressValueRef.current = 0;
      return;
    }
    progressAnim.stopAnimation();
    progressAnim.setValue(0);
    progressValueRef.current = 0;
  }, [visible, safeIndex, storyUser?.userId, progressAnim]);

  // Photo story auto-advance timer (5s like Instagram, pauses smoothly on hold)
  useEffect(() => {
    if (!visible || !current || isVideo) return undefined;

    if (paused) {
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
  }, [visible, current?.id, isVideo, paused, handleNext, progressAnim]);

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
        if (!paused) player.play();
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
      if (paused) playerRef.current.pause();
      else playerRef.current.play();
    } catch {
      // ignore
    }
  }, [paused]);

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
      setPaused(true);
    }, 180);
  }

  function handleTouchEnd(e) {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (wasHeldRef.current) {
      setPaused(false);
      wasHeldRef.current = false;
      return;
    }
    const x = e?.nativeEvent?.locationX ?? SCREEN_WIDTH;
    if (x < SCREEN_WIDTH * 0.3) {
      handlePrev();
    } else {
      handleNext();
    }
  }

  function confirmDeleteStory() {
    if (!current || deleting) return;
    setPaused(true);
    Alert.alert('Delete Story', 'Are you sure you want to delete this story?', [
      {
        text: 'Cancel',
        style: 'cancel',
        onPress: () => setPaused(false),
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
            if (items.length <= 1) {
              closeViewer();
            } else {
              setIndex((prev) => Math.max(0, Math.min(prev, items.length - 2)));
              setPaused(false);
            }
          } catch (err) {
            Alert.alert('Delete Error', err.message);
            setPaused(false);
          } finally {
            setDeleting(false);
          }
        },
      },
    ]);
  }

  if (!storyUser || !items.length || !current) return null;

  return (
    <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={closeViewer}>
      <View style={styles.container}>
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
                {paused ? ' • Paused' : ''}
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

        <Pressable
          style={styles.photoWrap}
          onPressIn={handleTouchStart}
          onPressOut={handleTouchEnd}
        >
          {isVideo ? (
            <StoryVideoContent
              uri={resolveMediaUrl(current.image_url)}
              paused={paused}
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
        </Pressable>

        {!!current.caption && (
          <View style={styles.captionBox}>
            <Text style={styles.captionText}>{current.caption}</Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000', paddingTop: 44, paddingBottom: 28 },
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
  photoWrap: { flex: 1, justifyContent: 'center' },
  photo: { width: '100%', height: '100%' },
  videoLoader: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  captionBox: {
    marginHorizontal: 20,
    marginTop: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  captionText: { color: '#fff', fontSize: 14, textAlign: 'center' },
});
