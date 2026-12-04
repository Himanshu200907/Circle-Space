import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Dimensions,
  PanResponder,
  Pressable,
  Alert,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  ScrollView,
  Keyboard,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { VideoView, useVideoPlayer } from 'expo-video';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';
import FilteredPhoto from './FilteredPhoto';

const PHOTO_DURATION_MS = 5000;
const { height: SCREEN_HEIGHT } = Dimensions.get('window');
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

function StoryVideoContent({ uri, paused, muted, restartTick, onProgress, onFinish }) {
  const [loading, setLoading] = useState(true);
  const finishCalledRef = useRef(false);

  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.08;
    p.muted = muted;
    p.play();
  });

  useEffect(() => {
    finishCalledRef.current = false;
    setLoading(true);
  }, [uri]);

  useEffect(() => {
    if (!player || restartTick === 0) return;
    try {
      finishCalledRef.current = false;
      player.currentTime = 0;
      if (!paused) player.play();
    } catch {
      // ignore
    }
  }, [player, restartTick]);

  useEffect(() => {
    if (!player) return;
    try {
      player.muted = muted;
      if (paused) player.pause();
      else player.play();
    } catch {
      // ignore if player released
    }
  }, [player, paused, muted]);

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
    <View style={styles.photo} pointerEvents="none">
      <VideoView
        player={player}
        style={styles.photo}
        contentFit="contain"
        surfaceType="textureView"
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
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  const [restartTick, setRestartTick] = useState(0);
  const [holdPaused, setHoldPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletedIds, setDeletedIds] = useState([]);

  // Owner Insights (Seen + Private DM Replies)
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [insightsTab, setInsightsTab] = useState('viewers'); // 'viewers' | 'replies'
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [viewers, setViewers] = useState([]);
  const [dmReplies, setDmReplies] = useState([]);
  const [viewsCountOverride, setViewsCountOverride] = useState({});
  const [repliesCountOverride, setRepliesCountOverride] = useState({});

  // Public Story Comments (visible to everyone)
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsByStory, setCommentsByStory] = useState({});
  const [commentInput, setCommentInput] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // Story Forward / Share to Friends & Groups
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareFriends, setShareFriends] = useState([]);
  const [shareGroups, setShareGroups] = useState([]);
  const [shareSearch, setShareSearch] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [sentTargets, setSentTargets] = useState({});

  // Viewer Quick Reactions + Private DM Reply
  const [reactionOverride, setReactionOverride] = useState({});
  const [replyText, setReplyText] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const dragY = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  const progressValueRef = useRef(0);
  const holdingRef = useRef(false);
  const toastTimerRef = useRef(null);
  const recordedViewsRef = useRef(new Set());
  const playerRef = useRef(null);

  const items = (storyUser?.items || []).filter((item) => !deletedIds.includes(item.id));
  const safeIndex = Math.min(index, Math.max(0, items.length - 1));
  const current = items[safeIndex];
  const isVideo = current?.media_type === 'video';
  const isOwner = Boolean(user?.id && storyUser?.userId === user.id);
  const effectivePaused =
    holdPaused ||
    menuOpen ||
    insightsOpen ||
    commentsOpen ||
    shareOpen ||
    replyFocused ||
    deleteConfirmOpen;

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 1800);
  }, []);

  const closeViewer = useCallback(() => {
    progressAnim.stopAnimation();
    progressAnim.setValue(0);
    progressValueRef.current = 0;
    dragY.setValue(0);
    holdingRef.current = false;
    setHoldPaused(false);
    setMenuOpen(false);
    setInsightsOpen(false);
    setCommentsOpen(false);
    setShareOpen(false);
    setDeleteConfirmOpen(false);
    setReplyFocused(false);
    setReplyText('');
    setCommentInput('');
    setIndex(0);
    onClose();
  }, [onClose, progressAnim, dragY]);

  const switchToNextUser = useCallback(() => {
    if (Array.isArray(storyUsers) && onSelectUser && storyUser) {
      const userPos = storyUsers.findIndex((su) => su.userId === storyUser.userId);
      if (userPos >= 0 && userPos + 1 < storyUsers.length) {
        setIndex(0);
        onSelectUser(storyUsers[userPos + 1]);
        return true;
      }
    }
    return false;
  }, [storyUsers, onSelectUser, storyUser]);

  const switchToPrevUser = useCallback(() => {
    if (Array.isArray(storyUsers) && onSelectUser && storyUser) {
      const userPos = storyUsers.findIndex((su) => su.userId === storyUser.userId);
      if (userPos > 0) {
        const prevUser = storyUsers[userPos - 1];
        setIndex(Math.max(0, (prevUser.items?.length || 1) - 1));
        onSelectUser(prevUser);
        return true;
      }
    }
    return false;
  }, [storyUsers, onSelectUser, storyUser]);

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
    if (!switchToNextUser()) {
      closeViewer();
    }
  }, [safeIndex, items.length, switchToNextUser, closeViewer, progressAnim]);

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
    if (!switchToPrevUser()) {
      setRestartTick((t) => t + 1);
    }
  }, [safeIndex, switchToPrevUser, progressAnim]);

  // Keep fresh refs for PanResponder drag/swipe gestures
  const nextUserRef = useRef(() => {
    if (!switchToNextUser()) closeViewer();
  });
  const prevUserRef = useRef(() => {
    if (!switchToPrevUser()) setRestartTick((t) => t + 1);
  });
  const closeViewerRef = useRef(closeViewer);

  nextUserRef.current = () => {
    if (!switchToNextUser()) closeViewer();
  };
  prevUserRef.current = () => {
    if (!switchToPrevUser()) setRestartTick((t) => t + 1);
  };
  closeViewerRef.current = closeViewer;

  // PanResponder captures ONLY swipes (move > 12px) so taps & holds go directly to Pressable zones!
  const swipePanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (_evt, g) =>
          Math.abs(g.dy) > 12 || Math.abs(g.dx) > 18,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_evt, g) => {
          if (g.dy > 8 && Math.abs(g.dy) > Math.abs(g.dx)) {
            setHoldPaused(true);
            dragY.setValue(g.dy);
          }
        },
        onPanResponderRelease: (_evt, g) => {
          // Swipe Down -> Dismiss Story like Instagram
          if (g.dy > 85 || (g.dy > 40 && g.vy > 0.55)) {
            Animated.timing(dragY, {
              toValue: SCREEN_HEIGHT,
              duration: 180,
              useNativeDriver: true,
            }).start(() => {
              dragY.setValue(0);
              closeViewerRef.current();
            });
            return;
          }

          if (g.dy > 0) {
            Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
          }

          setHoldPaused(false);
          holdingRef.current = false;

          // Swipe Left / Right -> Switch User Story Ring
          if (Math.abs(g.dx) > 50 && Math.abs(g.dx) > Math.abs(g.dy)) {
            if (g.dx < 0) nextUserRef.current();
            else prevUserRef.current();
          }
        },
        onPanResponderTerminate: () => {
          setHoldPaused(false);
          holdingRef.current = false;
          Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        },
      }),
    [dragY]
  );

  // Reset state when modal opens/closes or active item changes
  useEffect(() => {
    if (!visible) {
      setIndex(0);
      setRestartTick(0);
      holdingRef.current = false;
      setHoldPaused(false);
      setMenuOpen(false);
      setInsightsOpen(false);
      setCommentsOpen(false);
      setShareOpen(false);
      setDeleteConfirmOpen(false);
      setDeletedIds([]);
      setReplyText('');
      setCommentInput('');
      setShareSearch('');
      setShareNote('');
      setSentTargets({});
      setReplyFocused(false);
      setToastMsg('');
      dragY.setValue(0);
      recordedViewsRef.current.clear();
      progressAnim.setValue(0);
      progressValueRef.current = 0;
      return;
    }
    progressAnim.stopAnimation();
    progressAnim.setValue(0);
    progressValueRef.current = 0;
  }, [visible, safeIndex, storyUser?.userId, restartTick, progressAnim, dragY]);

  // Load public comments for active story
  const loadStoryComments = useCallback(
    async (storyId) => {
      if (!storyId || !token) return;
      try {
        const data = await apiFetch(`/api/posts/stories/${storyId}/comments`, { token });
        setCommentsByStory((prev) => ({ ...prev, [storyId]: data.comments || [] }));
      } catch {
        // ignore fetch fail
      }
    },
    [token]
  );

  useEffect(() => {
    if (visible && current?.id) {
      loadStoryComments(current.id);
    }
  }, [visible, current?.id, loadStoryComments]);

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

  // Photo story auto-advance timer (5s like Instagram)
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
  }, [visible, current?.id, restartTick, isVideo, effectivePaused, handleNext, progressAnim]);

  // Optional background song playback (for photo stories with music)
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
        player.muted = muted;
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
      playerRef.current.muted = muted;
      if (effectivePaused) playerRef.current.pause();
      else playerRef.current.play();
    } catch {
      // ignore
    }
  }, [effectivePaused, muted]);

  const handleVideoProgress = useCallback(
    (ratio) => {
      progressValueRef.current = ratio;
      progressAnim.setValue(ratio);
    },
    [progressAnim]
  );

  function handleZoneTap(direction) {
    if (holdingRef.current) return;
    if (replyFocused) {
      Keyboard.dismiss();
      return;
    }
    if (direction === 'prev') handlePrev();
    else handleNext();
  }

  function handleZoneLongPress() {
    holdingRef.current = true;
    setHoldPaused(true);
  }

  function handleZonePressOut() {
    if (holdingRef.current) {
      setHoldPaused(false);
      setTimeout(() => {
        holdingRef.current = false;
      }, 80);
    }
  }

  async function openInsightsSheet(initialTab = 'viewers') {
    if (!current || !isOwner) return;
    setMenuOpen(false);
    setInsightsTab(initialTab);
    setInsightsOpen(true);
    setInsightsLoading(true);
    try {
      const data = await apiFetch(`/api/posts/stories/${current.id}/views`, { token });
      setViewers(data.viewers || []);
      setDmReplies(data.replies || []);
      if (typeof data.viewsCount === 'number') {
        setViewsCountOverride((prev) => ({ ...prev, [current.id]: data.viewsCount }));
      }
      if (typeof data.repliesCount === 'number') {
        setRepliesCountOverride((prev) => ({ ...prev, [current.id]: data.repliesCount }));
      }
    } catch (err) {
      Alert.alert('Story Insights Error', err.message);
    } finally {
      setInsightsLoading(false);
    }
  }

  async function openCommentsSheet() {
    if (!current) return;
    setMenuOpen(false);
    setCommentsOpen(true);
    setCommentsLoading(true);
    await loadStoryComments(current.id);
    setCommentsLoading(false);
  }

  async function openShareSheet() {
    if (!current) return;
    setMenuOpen(false);
    setSentTargets({});
    setShareNote('');
    setShareSearch('');
    setShareOpen(true);
    setShareLoading(true);
    try {
      const [frData, grpData] = await Promise.all([
        apiFetch('/api/friends', { token }),
        apiFetch('/api/groups', { token }),
      ]);
      setShareFriends(frData.friends || []);
      setShareGroups(grpData.groups || []);
    } catch (err) {
      Alert.alert('Load Error', err.message);
    } finally {
      setShareLoading(false);
    }
  }

  async function sendShareTarget(targetType, targetId, labelName) {
    if (!current) return;
    const key = `${targetType}_${targetId}`;
    if (sentTargets[key]) return;
    setSentTargets((prev) => ({ ...prev, [key]: 'sending' }));
    try {
      await apiFetch(`/api/posts/stories/${current.id}/share`, {
        method: 'POST',
        token,
        body: { targetType, targetId, note: shareNote },
      });
      setSentTargets((prev) => ({ ...prev, [key]: 'sent' }));
      showToast(`Shared to ${labelName}!`);
    } catch (err) {
      setSentTargets((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      Alert.alert('Share Error', err.message);
    }
  }

  async function submitPublicComment() {
    const clean = commentInput.trim();
    if (!clean || !current || postingComment) return;
    try {
      setPostingComment(true);
      const res = await apiFetch(`/api/posts/stories/${current.id}/comments`, {
        method: 'POST',
        token,
        body: { text: clean },
      });
      if (res.comment) {
        setCommentsByStory((prev) => ({
          ...prev,
          [current.id]: [...(prev[current.id] || []), res.comment],
        }));
      }
      setCommentInput('');
    } catch (err) {
      Alert.alert('Comment Error', err.message);
    } finally {
      setPostingComment(false);
    }
  }

  async function deletePublicComment(commentId) {
    if (!current) return;
    try {
      await apiFetch(`/api/posts/stories/${current.id}/comments/${commentId}`, {
        method: 'DELETE',
        token,
      });
      setCommentsByStory((prev) => ({
        ...prev,
        [current.id]: (prev[current.id] || []).filter((c) => c.id !== commentId),
      }));
    } catch (err) {
      Alert.alert('Delete Error', err.message);
    }
  }

  async function sendReaction(emoji) {
    if (!current) return;
    setReactionOverride((prev) => ({ ...prev, [current.id]: emoji }));
    showToast(`Reacted ${emoji} (sent to DM)`);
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

  async function sendPrivateDmReply() {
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
      showToast('Private DM reply sent!');
    } catch (err) {
      Alert.alert('Reply Error', err.message);
    } finally {
      setSendingReply(false);
    }
  }

  function confirmDeleteStory() {
    if (!current || deleting) return;
    setMenuOpen(false);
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
  const displayedDmRepliesCount =
    repliesCountOverride[current.id] !== undefined
      ? repliesCountOverride[current.id]
      : current.replies_count || 0;
  const currentComments = commentsByStory[current.id] || [];
  const displayedCommentsCount =
    commentsByStory[current.id] !== undefined ? currentComments.length : current.comments_count || 0;
  const activeReaction =
    reactionOverride[current.id] !== undefined
      ? reactionOverride[current.id]
      : current.my_reaction || '';

  const q = shareSearch.trim().toLowerCase();
  const filteredShareFriends = shareFriends.filter(
    (f) => !q || f.name.toLowerCase().includes(q) || f.username.toLowerCase().includes(q)
  );
  const filteredShareGroups = shareGroups.filter(
    (g) => !q || g.name.toLowerCase().includes(q)
  );

  return (
    <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={closeViewer}>
      <KeyboardAvoidingView style={styles.rootBg} behavior="padding">
        <Animated.View
          {...swipePanResponder.panHandlers}
          style={[
            styles.container,
            {
              paddingTop: Math.max(insets.top, 14) + 6,
              paddingBottom: Math.max(insets.bottom, 16),
              transform: [{ translateY: dragY }],
            },
          ]}
        >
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

          {/* Clean Top Bar: User Info + Sound Toggle + 3-Dot Menu ONLY */}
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

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {(isVideo || !!current.song_preview_url) && (
                <TouchableOpacity onPress={() => setMuted((m) => !m)} style={styles.topIconBtn}>
                  <Ionicons
                    name={muted ? 'volume-mute' : 'volume-high'}
                    size={20}
                    color="#fff"
                  />
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => setMenuOpen(true)} style={styles.topIconBtn}>
                <Ionicons name="ellipsis-vertical" size={22} color="#fff" />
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

          {/* Media + Explicit Left (33%) & Right (67%) Pressable Tap/Hold Zones */}
          <View style={styles.photoWrap}>
            {isVideo ? (
              <StoryVideoContent
                uri={resolveMediaUrl(current.image_url)}
                paused={effectivePaused}
                muted={muted}
                restartTick={restartTick}
                onProgress={handleVideoProgress}
                onFinish={handleNext}
              />
            ) : (
              <View style={styles.photo} pointerEvents="none">
                <FilteredPhoto
                  uri={resolveMediaUrl(current.image_url)}
                  filter={current.filter || 'original'}
                  style={styles.photo}
                  resizeMode="contain"
                />
              </View>
            )}

            <View style={styles.tapZonesRow}>
              <Pressable
                style={styles.leftTapZone}
                onPress={() => handleZoneTap('prev')}
                onLongPress={handleZoneLongPress}
                delayLongPress={320}
                onPressOut={handleZonePressOut}
              />
              <Pressable
                style={styles.rightTapZone}
                onPress={() => handleZoneTap('next')}
                onLongPress={handleZoneLongPress}
                delayLongPress={320}
                onPressOut={handleZonePressOut}
              />
            </View>

            {/* Floating Instagram-style Public Story Comments Preview */}
            {currentComments.length > 0 && (
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={openCommentsSheet}
                style={styles.floatingCommentsWrap}
              >
                {currentComments.slice(-2).map((c) => (
                  <View key={c.id} style={styles.floatingCommentBubble}>
                    <Avatar name={c.name} avatarUrl={c.avatar_url} color={c.avatar_color} size={20} />
                    <Text style={styles.floatingCommentText} numberOfLines={1}>
                      <Text style={{ fontWeight: '800' }}>{c.username} </Text>
                      {c.text}
                    </Text>
                  </View>
                ))}
              </TouchableOpacity>
            )}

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

          {/* Footer: Owner Insights + Share OR Viewer Reactions + Public Comments + Private DM + Share */}
          {isOwner ? (
            <View style={styles.ownerFooter}>
              <TouchableOpacity style={styles.viewsBtn} onPress={() => openInsightsSheet('viewers')}>
                <Ionicons name="eye-outline" size={16} color="#fff" />
                <Text style={styles.viewsBtnText}>Seen ({displayedViewsCount})</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.viewsBtn} onPress={() => openInsightsSheet('replies')}>
                <Ionicons name="mail-outline" size={15} color="#fff" />
                <Text style={styles.viewsBtnText}>DM ({displayedDmRepliesCount})</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.viewsBtn} onPress={openCommentsSheet}>
                <Ionicons name="chatbubble-ellipses-outline" size={15} color="#fff" />
                <Text style={styles.viewsBtnText}>({displayedCommentsCount})</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.viewsBtn, { marginLeft: 'auto' }]} onPress={openShareSheet}>
                <Ionicons name="paper-plane-outline" size={16} color="#fff" />
                <Text style={styles.viewsBtnText}>Share</Text>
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
                      <Text style={{ fontSize: 18 }}>{emoji}</Text>
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity onPress={openCommentsSheet} style={styles.commentCountPill}>
                  <Ionicons name="chatbubble-ellipses-outline" size={15} color="#fff" />
                  <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>
                    {displayedCommentsCount}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={openShareSheet} style={styles.shareIconBtn}>
                  <Ionicons name="paper-plane-outline" size={17} color="#fff" />
                </TouchableOpacity>
              </View>

              <View style={styles.replyRow}>
                <TextInput
                  style={styles.replyInput}
                  placeholder={`Reply privately to ${storyUser.name.split(' ')[0]} (DM)...`}
                  placeholderTextColor="rgba(255,255,255,0.65)"
                  value={replyText}
                  onChangeText={setReplyText}
                  onFocus={() => setReplyFocused(true)}
                  onBlur={() => setReplyFocused(false)}
                />
                <TouchableOpacity
                  style={[styles.replySendBtn, !replyText.trim() && { opacity: 0.45 }]}
                  onPress={sendPrivateDmReply}
                  disabled={!replyText.trim() || sendingReply}
                >
                  <Ionicons name="paper-plane" size={17} color="#fff" />
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Top-Right 3-Dot Action Sheet */}
          <Modal
            visible={menuOpen}
            transparent
            animationType="slide"
            onRequestClose={() => setMenuOpen(false)}
          >
            <TouchableOpacity
              activeOpacity={1}
              style={styles.sheetBackdrop}
              onPress={() => setMenuOpen(false)}
            >
              <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 20) }]}>
                <Text style={[styles.sheetTitle, { marginBottom: 12 }]}>Story Options</Text>

                {isOwner && (
                  <>
                    <TouchableOpacity style={styles.menuOptionRow} onPress={confirmDeleteStory}>
                      <Ionicons name="trash-outline" size={20} color="#F87171" />
                      <Text style={[styles.menuOptionText, { color: '#F87171' }]}>Delete Story</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.menuOptionRow}
                      onPress={() => openInsightsSheet('viewers')}
                    >
                      <Ionicons name="eye-outline" size={20} color="#fff" />
                      <Text style={styles.menuOptionText}>
                        Seen & Private DM Replies ({displayedViewsCount})
                      </Text>
                    </TouchableOpacity>
                  </>
                )}

                <TouchableOpacity style={styles.menuOptionRow} onPress={openShareSheet}>
                  <Ionicons name="paper-plane-outline" size={20} color="#60A5FA" />
                  <Text style={styles.menuOptionText}>Share / Forward Story</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.menuOptionRow} onPress={openCommentsSheet}>
                  <Ionicons name="chatbubble-ellipses-outline" size={20} color="#fff" />
                  <Text style={styles.menuOptionText}>
                    Public Story Comments ({displayedCommentsCount})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.menuOptionRow}
                  onPress={() => {
                    setMenuOpen(false);
                    closeViewer();
                  }}
                >
                  <Ionicons name="arrow-down-circle-outline" size={20} color="#94A3B8" />
                  <Text style={[styles.menuOptionText, { color: '#94A3B8' }]}>Close Story</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          </Modal>

          {/* Owner Insights Sheet: Seen Viewers + Private DM Replies */}
          <Modal
            visible={insightsOpen}
            transparent
            animationType="slide"
            onRequestClose={() => setInsightsOpen(false)}
          >
            <View style={styles.sheetBackdrop}>
              <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 20) }]}>
                <View style={styles.sheetHeader}>
                  <View style={styles.tabSwitchRow}>
                    <TouchableOpacity
                      style={[styles.tabPill, insightsTab === 'viewers' && styles.tabPillActive]}
                      onPress={() => setInsightsTab('viewers')}
                    >
                      <Ionicons name="eye" size={15} color="#fff" />
                      <Text style={styles.tabPillText}>Seen ({viewers.length})</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.tabPill, insightsTab === 'replies' && styles.tabPillActive]}
                      onPress={() => setInsightsTab('replies')}
                    >
                      <Ionicons name="mail" size={14} color="#fff" />
                      <Text style={styles.tabPillText}>DM Replies ({dmReplies.length})</Text>
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity onPress={() => setInsightsOpen(false)} style={{ padding: 4 }}>
                    <Ionicons name="close" size={22} color="#fff" />
                  </TouchableOpacity>
                </View>

                {insightsLoading ? (
                  <ActivityIndicator size="small" color="#fff" style={{ marginVertical: 24 }} />
                ) : insightsTab === 'viewers' ? (
                  viewers.length === 0 ? (
                    <Text style={styles.emptyViewers}>No one has viewed this story yet.</Text>
                  ) : (
                    <ScrollView style={{ maxHeight: 320 }}>
                      {viewers.map((v) => (
                        <View key={v.id} style={styles.viewerRow}>
                          <Avatar name={v.name} avatarUrl={v.avatar_url} color={v.avatar_color} size={38} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.viewerName}>{v.name}</Text>
                            <Text style={styles.viewerSub}>
                              @{v.username} • {formatViewedTime(v.viewed_at)}
                            </Text>
                          </View>
                          {!!v.reaction_emoji && <Text style={{ fontSize: 20 }}>{v.reaction_emoji}</Text>}
                        </View>
                      ))}
                    </ScrollView>
                  )
                ) : dmReplies.length === 0 ? (
                  <Text style={styles.emptyViewers}>No private DM replies yet.</Text>
                ) : (
                  <ScrollView style={{ maxHeight: 320 }}>
                    {dmReplies.map((r) => (
                      <View key={r.id} style={styles.viewerRow}>
                        <Avatar name={r.name} avatarUrl={r.avatar_url} color={r.avatar_color} size={38} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.viewerName}>
                            {r.name} <Text style={styles.viewerSub}>• {formatViewedTime(r.created_at)}</Text>
                          </Text>
                          <Text style={styles.replyBubbleText}>{r.text}</Text>
                        </View>
                      </View>
                    ))}
                  </ScrollView>
                )}
              </View>
            </View>
          </Modal>

          {/* Public Story Comments Sheet (Visible to Everyone) */}
          <Modal
            visible={commentsOpen}
            transparent
            animationType="slide"
            onRequestClose={() => setCommentsOpen(false)}
          >
            <KeyboardAvoidingView style={styles.sheetBackdrop} behavior="padding">
              <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 18) }]}>
                <View style={styles.sheetHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="chatbubble-ellipses" size={18} color="#60A5FA" />
                    <Text style={styles.sheetTitle}>
                      Story Comments ({currentComments.length})
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setCommentsOpen(false)} style={{ padding: 4 }}>
                    <Ionicons name="close" size={22} color="#fff" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.publicNotice}>
                  Visible to everyone who can see this story
                </Text>

                {commentsLoading ? (
                  <ActivityIndicator size="small" color="#fff" style={{ marginVertical: 20 }} />
                ) : currentComments.length === 0 ? (
                  <Text style={styles.emptyViewers}>No comments yet — be the first to comment!</Text>
                ) : (
                  <ScrollView style={{ maxHeight: 280 }}>
                    {currentComments.map((c) => {
                      const canDel = c.user_id === user?.id || isOwner;
                      return (
                        <View key={c.id} style={styles.viewerRow}>
                          <Avatar name={c.name} avatarUrl={c.avatar_url} color={c.avatar_color} size={34} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.viewerName}>
                              {c.name}{' '}
                              <Text style={styles.viewerSub}>@{c.username} • {formatViewedTime(c.created_at)}</Text>
                            </Text>
                            <Text style={styles.replyBubbleText}>{c.text}</Text>
                          </View>
                          {canDel && (
                            <TouchableOpacity onPress={() => deletePublicComment(c.id)} style={{ padding: 6 }}>
                              <Ionicons name="trash-outline" size={16} color="#F87171" />
                            </TouchableOpacity>
                          )}
                        </View>
                      );
                    })}
                  </ScrollView>
                )}

                <View style={[styles.replyRow, { marginTop: 12 }]}>
                  <TextInput
                    style={styles.replyInput}
                    placeholder="Add a public comment..."
                    placeholderTextColor="rgba(255,255,255,0.55)"
                    value={commentInput}
                    onChangeText={setCommentInput}
                  />
                  <TouchableOpacity
                    style={[styles.replySendBtn, !commentInput.trim() && { opacity: 0.45 }]}
                    onPress={submitPublicComment}
                    disabled={!commentInput.trim() || postingComment}
                  >
                    <Ionicons name="arrow-up" size={18} color="#fff" />
                  </TouchableOpacity>
                </View>
              </View>
            </KeyboardAvoidingView>
          </Modal>

          {/* Instagram-Style Share / Forward Story Modal */}
          <Modal
            visible={shareOpen}
            transparent
            animationType="slide"
            onRequestClose={() => setShareOpen(false)}
          >
            <KeyboardAvoidingView style={styles.sheetBackdrop} behavior="padding">
              <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 18) }]}>
                <View style={styles.sheetHeader}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Ionicons name="paper-plane" size={18} color="#60A5FA" />
                    <Text style={styles.sheetTitle}>Forward Story</Text>
                  </View>
                  <TouchableOpacity onPress={() => setShareOpen(false)} style={{ padding: 4 }}>
                    <Ionicons name="close" size={22} color="#fff" />
                  </TouchableOpacity>
                </View>

                <TextInput
                  style={[styles.replyInput, { marginBottom: 10, height: 40 }]}
                  placeholder="Write a message with story (optional)..."
                  placeholderTextColor="rgba(255,255,255,0.55)"
                  value={shareNote}
                  onChangeText={setShareNote}
                />

                <TextInput
                  style={[styles.replyInput, { marginBottom: 12, height: 40 }]}
                  placeholder="Search friends or groups..."
                  placeholderTextColor="rgba(255,255,255,0.55)"
                  value={shareSearch}
                  onChangeText={setShareSearch}
                />

                {shareLoading ? (
                  <ActivityIndicator size="small" color="#fff" style={{ marginVertical: 20 }} />
                ) : filteredShareFriends.length === 0 && filteredShareGroups.length === 0 ? (
                  <Text style={styles.emptyViewers}>No friends or groups found.</Text>
                ) : (
                  <ScrollView style={{ maxHeight: 300 }}>
                    {filteredShareFriends.map((f) => {
                      const state = sentTargets[`dm_${f.id}`];
                      return (
                        <View key={`f_${f.id}`} style={styles.viewerRow}>
                          <Avatar name={f.name} avatarUrl={f.avatar_url} color={f.avatar_color} size={38} />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.viewerName}>{f.name}</Text>
                            <Text style={styles.viewerSub}>@{f.username} • Direct Message</Text>
                          </View>
                          <TouchableOpacity
                            style={[
                              styles.forwardSendBtn,
                              state === 'sent' && { backgroundColor: '#16A34A' },
                            ]}
                            onPress={() => sendShareTarget('dm', f.id, f.name)}
                            disabled={Boolean(state)}
                          >
                            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>
                              {state === 'sent' ? 'Sent ✓' : state === 'sending' ? '...' : 'Send'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}

                    {filteredShareGroups.map((g) => {
                      const state = sentTargets[`group_${g.id}`];
                      return (
                        <View key={`g_${g.id}`} style={styles.viewerRow}>
                          <Avatar
                            name={g.name}
                            avatarUrl={g.avatar_url}
                            color="#6366F1"
                            size={38}
                            borderRadius={11}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={styles.viewerName}>{g.name}</Text>
                            <Text style={styles.viewerSub}>{g.member_count || 1} members • Group</Text>
                          </View>
                          <TouchableOpacity
                            style={[
                              styles.forwardSendBtn,
                              state === 'sent' && { backgroundColor: '#16A34A' },
                            ]}
                            onPress={() => sendShareTarget('group', g.id, g.name)}
                            disabled={Boolean(state)}
                          >
                            <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>
                              {state === 'sent' ? 'Sent ✓' : state === 'sending' ? '...' : 'Send'}
                            </Text>
                          </TouchableOpacity>
                        </View>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            </KeyboardAvoidingView>
          </Modal>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  rootBg: { flex: 1, backgroundColor: '#000' },
  container: { flex: 1, backgroundColor: '#000' },
  progressRow: { flexDirection: 'row', gap: 4, paddingHorizontal: 14, marginBottom: 10 },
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
    zIndex: 30,
  },
  topIconBtn: { padding: 7 },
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
  tapZonesRow: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
    zIndex: 20,
  },
  leftTapZone: { width: '33%', height: '100%', backgroundColor: 'rgba(0,0,0,0.01)' },
  rightTapZone: { width: '67%', height: '100%', backgroundColor: 'rgba(0,0,0,0.01)' },
  floatingCommentsWrap: {
    position: 'absolute',
    left: 14,
    bottom: 14,
    zIndex: 24,
    gap: 6,
    maxWidth: '78%',
  },
  floatingCommentBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  floatingCommentText: { color: '#fff', fontSize: 12, flexShrink: 1 },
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
    zIndex: 25,
    backgroundColor: 'rgba(17,24,39,0.9)',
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
  ownerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  viewsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 20,
  },
  viewsBtnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  viewerFooter: { paddingHorizontal: 14, paddingTop: 10, gap: 10, zIndex: 30 },
  reactionRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  emojiChip: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  emojiChipActive: { backgroundColor: 'rgba(59,130,246,0.45)', borderWidth: 1.5, borderColor: '#60A5FA' },
  commentCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  shareIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  replyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  replyInput: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.3)',
    backgroundColor: 'rgba(255,255,255,0.12)',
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
  forwardSendBtn: {
    backgroundColor: '#3B82F6',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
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
    marginBottom: 8,
  },
  sheetTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  publicNotice: { color: '#94A3B8', fontSize: 11, marginBottom: 10 },
  menuOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  menuOptionText: { color: '#fff', fontSize: 15, fontWeight: '600' },
  tabSwitchRow: { flexDirection: 'row', gap: 8 },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  tabPillActive: { backgroundColor: '#3B82F6' },
  tabPillText: { color: '#fff', fontSize: 13, fontWeight: '700' },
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
  replyBubbleText: { color: '#E2E8F0', fontSize: 13, marginTop: 3, lineHeight: 18 },
});
