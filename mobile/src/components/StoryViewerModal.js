// HINGLISH SUMMARY (FE-A): Instagram-style full-screen 24h Story player — right tap par next story, left tap par previous, screen hold par photo/video pause, aur swipe-down par close.
// Top 3-dots me Delete, Comments ON/OFF aur hidden @mention hai; neeche Seen+Liked sheet aur 2-way reply (Public Comment vs Private DM Reply) milta hai.

/**
 * @file StoryViewerModal.js
 * @description Fullscreen Instagram-style 24-hour story viewer supporting photos, videos,
 * synced background songs, touch gestures, reactions, public comments, private DM replies,
 * hidden mentions, story forwarding, and owner insights.
 *
 * Layer / Owner: Mobile Feature Modal Component (`src/components/StoryViewerModal.js`).
 * Key Symbols:
 *   - `StoryVideoContent`: `expo-video` player with progress/end event bridges and pause/mute sync.
 *   - `StoryViewerModal`: Main modal managing story ring navigation, wall-clock timers, audio playback,
 *     touch gestures (`onStageTouch*`), and 5 nested bottom sheets (Menu, Insights, Comments, Hidden Mentions, Share).
 *
 * Step-by-Step Viewer & Gesture Flow:
 *   1. Displays segmented progress bars across `storyUser.items`; photo stories run a 50ms wall-clock timer
 *      matched to `song_duration_sec` (or 5s default), while video stories drive progress via `timeUpdate`.
 *   2. Direct native touch handlers on `photoWrap` detect:
 *      - Hold >260ms -> pause story & audio (`holdPaused`).
 *      - Drag Down >85px -> slide down & close modal (`dragY` Animated.Value).
 *      - Horizontal Swipe >55px -> switch to next/previous friend's story ring.
 *      - Quick Tap (<34% width) -> previous item; (>=34% width) -> next item.
 *   3. Automatically records a view (`POST /api/posts/stories/:id/view`) once per story when non-owners watch.
 *   4. Viewers can react (`❤️ 😂 😮 🔥 👏`), post public comments, reply privately via DM, or repost if mentioned;
 *      owners can inspect Seen vs Liked vs Just Watched viewers, toggle comments, add hidden mentions, or delete.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  Animated,
  Dimensions,
  Alert,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  ScrollView,
  Keyboard,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { VideoView, useVideoPlayer } from 'expo-video';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import Avatar from './Avatar';
import FilteredPhoto from './FilteredPhoto';
import { StoryTextBubble, StoryMusicSticker } from './StoryOverlayRenderer';

// Default duration for photo stories without an attached song clip
const PHOTO_DURATION_MS = 5000;
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const STORY_REACTIONS = ['❤️', '😂', '😮', '🔥', '👏'];

/** Formats story expiration timestamp into a compact `"Xh left"` countdown badge. */
function timeLeftLabel(expiresAt) {
  if (!expiresAt) return 'Story';
  const exp = new Date(expiresAt.replace(' ', 'T') + (expiresAt.includes('Z') ? '' : 'Z')).getTime();
  const hrs = Math.max(1, Math.round((exp - Date.now()) / 3600000));
  return `${hrs}h left`;
}

/** Formats viewer/comment UTC timestamps into local `HH:MM` display strings. */
function formatViewedTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Safely parses `media_transform` JSON (position, scale, rotation, text overlays, music sticker). */
function parseMediaTransform(raw) {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Video renderer for video stories using `expo-video`, emitting normalized playback progress
 * and guaranteeing `onFinish` fires once at end-of-stream.
 */
function StoryVideoContent({ uri, paused, muted, restartTick, onProgress, onFinish }) {
  const [loading, setLoading] = useState(true);
  // Prevents duplicate advance calls if `playToEnd` fires more than once
  const finishCalledRef = useRef(false);

  const player = useVideoPlayer(uri, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.08;
    p.muted = muted;
    p.play();
  });

  // Reset completion guard & spinner when switching to a new video URI
  useEffect(() => {
    finishCalledRef.current = false;
    setLoading(true);
  }, [uri]);

  // Seek back to 0 when user taps/swipes back to restart the current story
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

  // Sync hold/modal pause and mute button state to the native video player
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

  // Subscribe to readiness, progress ticks, and end-of-playback events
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

/**
 * Fullscreen interactive Story Viewer modal with multi-user ring switching,
 * synchronized background music playback, owner insights, comments, and DM replies.
 */
export default function StoryViewerModal({
  storyUser,
  storyUsers,
  onSelectUser,
  visible,
  onClose,
  onDeleted,
}) {
  const { user, token } = useAuth();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  // Playback, mute, menu & deletion state
  const [commentsDisabledOverride, setCommentsDisabledOverride] = useState({});
  const [index, setIndex] = useState(0);
  const [restartTick, setRestartTick] = useState(0);
  const [progressRatio, setProgressRatio] = useState(0);
  const [holdPaused, setHoldPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletedIds, setDeletedIds] = useState([]);

  // Owner Insights (Seen + Liked vs Only Watched + Private DM Replies)
  const [insightsOpen, setInsightsOpen] = useState(false);
  const [insightsTab, setInsightsTab] = useState('viewers');
  const [viewersFilter, setViewersFilter] = useState('all'); // 'all' | 'liked' | 'watched'
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [viewers, setViewers] = useState([]);
  const [dmReplies, setDmReplies] = useState([]);
  const [viewsCountOverride, setViewsCountOverride] = useState({});
  const [repliesCountOverride, setRepliesCountOverride] = useState({});

  // Public Story Comments
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsByStory, setCommentsByStory] = useState({});
  const [commentInput, setCommentInput] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // Forward / Share Story & Post-Publish Hidden Mentions
  const [shareOpen, setShareOpen] = useState(false);
  const [shareLoading, setShareLoading] = useState(false);
  const [shareFriends, setShareFriends] = useState([]);
  const [shareGroups, setShareGroups] = useState([]);
  const [shareSearch, setShareSearch] = useState('');
  const [shareNote, setShareNote] = useState('');
  const [sentTargets, setSentTargets] = useState({});
  const [hiddenMentionOpen, setHiddenMentionOpen] = useState(false);
  const [selectedHiddenIds, setSelectedHiddenIds] = useState([]);
  const [savingMentions, setSavingMentions] = useState(false);

  // Reactions & Private DM Reply
  const [reactionOverride, setReactionOverride] = useState({});
  const [replyText, setReplyText] = useState('');
  const [replyFocused, setReplyFocused] = useState(false);
  const [sendingReply, setSendingReply] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Mutable refs for vertical dismiss drag, elapsed timer, view deduplication & audio cleanup
  const dragY = useRef(new Animated.Value(0)).current;
  const elapsedMsRef = useRef(0);
  const toastTimerRef = useRef(null);
  const songLoopRef = useRef(null);
  const recordedViewsRef = useRef(new Set());
  const playerRef = useRef(null);

  // Tracks active touch coordinates and disambiguates hold vs dragDown vs horizontal swipe
  const touchRef = useRef({
    startX: SCREEN_WIDTH * 0.5,
    startY: 0,
    gesture: null, // null | 'hold' | 'dragDown' | 'swipeX'
    holdTimer: null,
  });

  // Active story slice excluding locally deleted items
  const items = (storyUser?.items || []).filter((item) => !deletedIds.includes(item.id));
  const safeIndex = Math.min(index, Math.max(0, items.length - 1));
  const current = items[safeIndex];
  const isVideo = current?.media_type === 'video';
  const isOwner = Boolean(user?.id && storyUser?.userId === user.id);
  // Pause story progression and audio whenever user holds screen or opens any overlay/input
  const effectivePaused =
    holdPaused ||
    menuOpen ||
    insightsOpen ||
    commentsOpen ||
    shareOpen ||
    hiddenMentionOpen ||
    replyFocused ||
    deleteConfirmOpen;

  /** Shows a temporary centered toast pill inside the story stage for 1.8s. */
  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 1800);
  }, []);

  /** Resets all modal/timer state and closes the viewer. */
  const closeViewer = useCallback(() => {
    elapsedMsRef.current = 0;
    setProgressRatio(0);
    dragY.setValue(0);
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
  }, [onClose, dragY]);

  /** Advances to the next user's story ring in `storyUsers`, returning `false` at the end. */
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

  /** Steps back to the previous user's last story item in `storyUsers`, if available. */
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

  /** Advances to the next story slide, next user's ring, or closes the viewer. */
  const handleNext = useCallback(() => {
    elapsedMsRef.current = 0;
    setProgressRatio(0);
    setReplyText('');
    setReplyFocused(false);
    if (safeIndex + 1 < items.length) {
      setIndex(safeIndex + 1);
      return;
    }
    if (!switchToNextUser()) {
      closeViewer();
    }
  }, [safeIndex, items.length, switchToNextUser, closeViewer]);

  /** Returns to the previous story slide, previous user's ring, or restarts the first slide. */
  const handlePrev = useCallback(() => {
    elapsedMsRef.current = 0;
    setProgressRatio(0);
    setReplyText('');
    setReplyFocused(false);
    if (safeIndex > 0) {
      setIndex(safeIndex - 1);
      return;
    }
    if (!switchToPrevUser()) {
      setRestartTick((t) => t + 1);
    }
  }, [safeIndex, switchToPrevUser]);

  // Ref mirrors avoid stale closures inside timer intervals and native touch callbacks
  const handleNextRef = useRef(handleNext);
  const handlePrevRef = useRef(handlePrev);
  const closeViewerRef = useRef(closeViewer);
  handleNextRef.current = handleNext;
  handlePrevRef.current = handlePrev;
  closeViewerRef.current = closeViewer;

  // Reset progress whenever modal opens or active story item changes
  useEffect(() => {
    if (!visible) {
      setIndex(0);
      setRestartTick(0);
      elapsedMsRef.current = 0;
      setProgressRatio(0);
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
      return;
    }
    elapsedMsRef.current = 0;
    setProgressRatio(0);
  }, [visible, safeIndex, storyUser?.userId, restartTick, dragY]);

  // Load public story comments
  const loadStoryComments = useCallback(
    async (storyId) => {
      if (!storyId || !token) return;
      try {
        const data = await apiFetch(`/api/posts/stories/${storyId}/comments`, { token });
        setCommentsByStory((prev) => ({ ...prev, [storyId]: data.comments || [] }));
      } catch {
        // ignore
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

  // Rock-solid wall-clock 50ms interval for photo stories (matches selected song clip duration like Instagram!)
  useEffect(() => {
    if (!visible || !current || isVideo || effectivePaused) return undefined;

    const storyDurationMs = current?.song_preview_url
      ? Math.max(5, Number(current.song_duration_sec || 15)) * 1000
      : PHOTO_DURATION_MS;

    let lastTick = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const delta = now - lastTick;
      lastTick = now;
      elapsedMsRef.current += delta;
      const ratio = Math.min(1, elapsedMsRef.current / storyDurationMs);
      setProgressRatio(ratio);
      if (elapsedMsRef.current >= storyDurationMs) {
        clearInterval(timer);
        handleNextRef.current();
      }
    }, 50);

    return () => clearInterval(timer);
  }, [visible, current?.id, current?.song_preview_url, current?.song_duration_sec, restartTick, isVideo, effectivePaused]);

  // Background song playback seeking to user's selected startSec & durationSec (pause before remove!)
  useEffect(() => {
    if (songLoopRef.current) {
      clearInterval(songLoopRef.current);
      songLoopRef.current = null;
    }
    if (playerRef.current) {
      try {
        playerRef.current.pause();
      } catch {
        // ignore
      }
      try {
        playerRef.current.remove();
      } catch {
        // ignore
      }
      playerRef.current = null;
    }
    if (!visible || !current?.song_preview_url || isVideo) return undefined;

    let cancelled = false;
    const startSec = Number(current.song_start_sec || 0);
    const clipSec = Number(current.song_duration_sec || 15);
    const songUri = resolveMediaUrl(current.song_preview_url);

    (async () => {
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        if (cancelled) return;
        const player = createAudioPlayer(songUri);
        if (cancelled) {
          try {
            player.pause();
            player.remove();
          } catch {
            // ignore
          }
          return;
        }
        playerRef.current = player;
        player.muted = muted;
        if (startSec > 0 && typeof player.seekTo === 'function') {
          player.seekTo(startSec);
        }
        if (!effectivePaused) player.play();

        songLoopRef.current = setInterval(() => {
          if (!playerRef.current || cancelled) return;
          const totalDur = Number(playerRef.current.duration || 30);
          const endAt = Math.min(totalDur > 1 ? totalDur : 30, startSec + clipSec);
          const cur = Number(playerRef.current.currentTime || 0);
          if (cur >= endAt || (totalDur > 1 && cur >= totalDur - 0.35)) {
            if (typeof playerRef.current.seekTo === 'function') {
              playerRef.current.seekTo(startSec);
            }
            if (!effectivePaused) playerRef.current.play();
          }
        }, 250);
      } catch {
        // ignore audio preview fail
      }
    })();

    return () => {
      cancelled = true;
      if (songLoopRef.current) {
        clearInterval(songLoopRef.current);
        songLoopRef.current = null;
      }
      if (playerRef.current) {
        try {
          playerRef.current.pause();
        } catch {
          // ignore
        }
        try {
          playerRef.current.remove();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
  }, [visible, current?.id, current?.song_preview_url, current?.song_start_sec, current?.song_duration_sec, isVideo]);

  // Keep background song muted/paused state synchronized with `effectivePaused` and mute toggle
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

  /** Progress callback passed into `StoryVideoContent`. */
  const handleVideoProgress = useCallback((ratio) => {
    setProgressRatio(ratio);
  }, []);

  // Native touch handlers directly on photoWrap (guaranteed Android touch delivery for tap, hold, drag down, swipe)
  /** Records touch origin and starts the 260ms long-press timer to pause the story. */
  function onStageTouchStart(e) {
    const t = e.nativeEvent.touches?.[0] || e.nativeEvent;
    if (touchRef.current.holdTimer) clearTimeout(touchRef.current.holdTimer);
    touchRef.current.startX = t.pageX ?? SCREEN_WIDTH * 0.5;
    touchRef.current.startY = t.pageY ?? 0;
    touchRef.current.gesture = null;
    touchRef.current.holdTimer = setTimeout(() => {
      if (!touchRef.current.gesture) {
        touchRef.current.gesture = 'hold';
        setHoldPaused(true);
      }
    }, 260);
  }

  /** Classifies drag direction (vertical dismiss vs horizontal ring swipe) and updates dragY. */
  function onStageTouchMove(e) {
    const t = e.nativeEvent.touches?.[0] || e.nativeEvent;
    const dx = (t.pageX ?? touchRef.current.startX) - touchRef.current.startX;
    const dy = (t.pageY ?? touchRef.current.startY) - touchRef.current.startY;

    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
      if (touchRef.current.holdTimer) {
        clearTimeout(touchRef.current.holdTimer);
        touchRef.current.holdTimer = null;
      }
    }

    if (!touchRef.current.gesture) {
      if (dy > 14 && dy > Math.abs(dx)) {
        touchRef.current.gesture = 'dragDown';
        setHoldPaused(true);
      } else if (Math.abs(dx) > 22 && Math.abs(dx) > Math.abs(dy)) {
        touchRef.current.gesture = 'swipeX';
        setHoldPaused(true);
      }
    }

    if (touchRef.current.gesture === 'dragDown') {
      dragY.setValue(Math.max(0, dy));
    }
  }

  /** Completes the active gesture: dismisses modal, switches user ring, resumes hold, or taps prev/next. */
  function onStageTouchEnd(e) {
    if (touchRef.current.holdTimer) {
      clearTimeout(touchRef.current.holdTimer);
      touchRef.current.holdTimer = null;
    }

    const t = e.nativeEvent.changedTouches?.[0] || e.nativeEvent;
    const endX = t.pageX ?? touchRef.current.startX;
    const endY = t.pageY ?? touchRef.current.startY;
    const dx = endX - touchRef.current.startX;
    const dy = endY - touchRef.current.startY;
    const gesture = touchRef.current.gesture;
    touchRef.current.gesture = null;

    // 1) Drag Down -> Close Story
    if (gesture === 'dragDown' || dy > 85) {
      if (dy > 80) {
        Animated.timing(dragY, {
          toValue: SCREEN_HEIGHT,
          duration: 160,
          useNativeDriver: true,
        }).start(() => {
          dragY.setValue(0);
          closeViewerRef.current();
        });
      } else {
        Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
        setHoldPaused(false);
      }
      return;
    }

    // 2) Horizontal Swipe -> Switch User Story Ring
    if (gesture === 'swipeX' || Math.abs(dx) > 55) {
      setHoldPaused(false);
      if (dx < 0) {
        if (!switchToNextUser()) closeViewerRef.current();
      } else if (!switchToPrevUser()) {
        setRestartTick((tk) => tk + 1);
      }
      return;
    }

    // 3) Hold Release -> Resume smoothly
    if (gesture === 'hold') {
      setHoldPaused(false);
      return;
    }

    setHoldPaused(false);

    // 4) Quick Tap -> Left 34% Previous, Right 66% Next
    if (replyFocused) {
      Keyboard.dismiss();
      return;
    }
    if (endX < SCREEN_WIDTH * 0.34) {
      handlePrevRef.current();
    } else {
      handleNextRef.current();
    }
  }

  /** Resets gesture state and springs the stage back if the OS cancels the touch sequence. */
  function onStageTouchCancel() {
    if (touchRef.current.holdTimer) {
      clearTimeout(touchRef.current.holdTimer);
      touchRef.current.holdTimer = null;
    }
    touchRef.current.gesture = null;
    setHoldPaused(false);
    Animated.spring(dragY, { toValue: 0, useNativeDriver: true }).start();
  }

  /** Fetches story viewers, emoji reactions, and private DM replies for the story owner. */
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

  /** Enables or disables public comments for the current story. */
  async function toggleStoryCommentsDisabled() {
    if (!current || !isOwner) return;
    setMenuOpen(false);
    try {
      const data = await apiFetch(`/api/posts/stories/${current.id}/comments-toggle`, {
        method: 'PATCH',
        token,
      });
      setCommentsDisabledOverride((prev) => ({ ...prev, [current.id]: data.comments_disabled }));
      showToast(data.comments_disabled ? 'Comments turned off' : 'Comments turned on');
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /** Closes viewer and navigates to Camera pre-loaded with this story for one-tap mention reposting. */
  function handleAddMentionToMyStory() {
    if (!current || !storyUser) return;
    closeViewer();
    setTimeout(() => {
      navigation.navigate('MainTabs', {
        screen: 'Camera',
        params: {
          repostStory: {
            id: current.id,
            image_url: current.image_url,
            media_type: current.media_type || 'image',
            ownerId: storyUser.userId,
            ownerUsername: storyUser.username,
            ownerName: storyUser.name,
          },
        },
      });
    }, 180);
  }

  /** Opens the public story comments bottom sheet and refreshes comments from the server. */
  async function openCommentsSheet() {
    if (!current) return;
    setMenuOpen(false);
    setCommentsOpen(true);
    setCommentsLoading(true);
    await loadStoryComments(current.id);
    setCommentsLoading(false);
  }

  /** Loads friends list so the story owner can secretly mention friends post-publish. */
  async function openHiddenMentionSheet() {
    if (!current || !isOwner) return;
    setMenuOpen(false);
    setSelectedHiddenIds([]);
    setHiddenMentionOpen(true);
    try {
      const frData = await apiFetch('/api/friends', { token });
      setShareFriends(frData.friends || []);
    } catch {}
  }

  /** Persists post-publish hidden mentions for the selected friends. */
  async function submitHiddenMentions() {
    if (!current || selectedHiddenIds.length === 0) return;
    try {
      setSavingMentions(true);
      const data = await apiFetch(`/api/posts/stories/${current.id}/mentions`, {
        method: 'POST',
        token,
        body: { userIds: selectedHiddenIds },
      });
      setHiddenMentionOpen(false);
      showToast(data.message || 'Mentioned secretly!');
    } catch (err) {
      Alert.alert('Mention Error', err.message);
    } finally {
      setSavingMentions(false);
    }
  }

  /** Opens the story forwarding sheet and loads friends + groups in parallel. */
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

  /** Forwards the current story into a specific DM or Group conversation. */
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

  /** Posts a new public comment on the active story. */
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

  /** Deletes a public story comment (allowed for comment author or story owner). */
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

  /** Optimistically applies or toggles an emoji reaction on the active story. */
  async function sendReaction(emoji, toggle = false) {
    if (!current) return;
    const prevEmoji =
      reactionOverride[current.id] !== undefined
        ? reactionOverride[current.id]
        : current.my_reaction || '';
    const optimisticNext = toggle && prevEmoji === emoji ? '' : emoji;
    setReactionOverride((prev) => ({ ...prev, [current.id]: optimisticNext }));
    showToast(optimisticNext ? `Liked story ${optimisticNext}` : 'Like removed');
    try {
      const res = await apiFetch(`/api/posts/stories/${current.id}/react`, {
        method: 'POST',
        token,
        body: { emoji, toggle },
      });
      if (res && res.emoji !== undefined) {
        setReactionOverride((prev) => ({ ...prev, [current.id]: res.emoji }));
      }
    } catch (err) {
      setReactionOverride((prev) => ({ ...prev, [current.id]: prevEmoji }));
      Alert.alert('Reaction Error', err.message);
    }
  }

  /** Sends a private direct-message reply linked to this story to the creator. */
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

  /** Confirms and permanently deletes the active story item. */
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

  // Derived counters, transforms, mentions list, and search-filtered share targets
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

  const tf = parseMediaTransform(current.media_transform);
  const mediaTransformStyle = tf
    ? {
        transform: [
          { translateX: Number(tf.x || 0) },
          { translateY: Number(tf.y || 0) },
          { scale: Number(tf.scale || 1) },
          { rotate: `${Number(tf.rotation || 0)}deg` },
        ],
      }
    : null;

  let storyMentions = [];
  if (current.mentions_json) {
    try {
      const parsedM = JSON.parse(current.mentions_json);
      if (Array.isArray(parsedM)) storyMentions = parsedM;
    } catch {}
  }
  const isUserMentioned = storyMentions.some((m) => Number(m.id) === Number(user?.id));
  const isCommentsDisabled =
    commentsDisabledOverride[current.id] !== undefined
      ? Boolean(commentsDisabledOverride[current.id])
      : Boolean(current.comments_disabled);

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
          style={[
            styles.container,
            {
              paddingTop: Math.max(insets.top, 14) + 6,
              paddingBottom: Math.max(insets.bottom, 16),
              transform: [{ translateY: dragY }],
            },
          ]}
        >
          {/* Progress Bars */}
          <View style={styles.progressRow}>
            {items.map((item, idx) => {
              const pct = idx < safeIndex ? 100 : idx > safeIndex ? 0 : Math.round(progressRatio * 100);
              return (
                <View key={item.id} style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${pct}%` }]} />
                </View>
              );
            })}
          </View>

          {/* Top Bar: User Info + Sound Toggle + 3-Dot Menu ONLY (Swipe Down on screen to close) */}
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

          {((!!current.song && (!tf?.musicSticker || tf.musicSticker.cardStyle === 'music_only')) ||
            !!current.reposted_from_username) && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginHorizontal: 14, marginBottom: 8 }}>
              {!!current.song && (!tf?.musicSticker || tf.musicSticker.cardStyle === 'music_only') && (
                <View style={[styles.songBar, { marginHorizontal: 0, marginBottom: 0 }]}>
                  <Ionicons name="musical-notes" size={14} color="#fff" />
                  <Text style={styles.songBarText} numberOfLines={1}>
                    {current.song}
                  </Text>
                </View>
              )}
              {!!current.reposted_from_username && (
                <View style={[styles.songBar, { marginHorizontal: 0, marginBottom: 0, backgroundColor: 'rgba(59,130,246,0.35)' }]}>
                  <Ionicons name="repeat" size={13} color="#93C5FD" />
                  <Text style={styles.songBarText}>From @{current.reposted_from_username}</Text>
                </View>
              )}
            </View>
          )}

          {/* Media Stage with Direct Native Touch Events (Tap Left/Right, Hold Pause, Swipe Down Close) */}
          <View
            style={styles.photoWrap}
            onTouchStart={onStageTouchStart}
            onTouchMove={onStageTouchMove}
            onTouchEnd={onStageTouchEnd}
            onTouchCancel={onStageTouchCancel}
          >
            <View style={[styles.photo, mediaTransformStyle]} pointerEvents="none">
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
                <FilteredPhoto
                  uri={resolveMediaUrl(current.image_url)}
                  filter={current.filter || 'original'}
                  style={styles.photo}
                  resizeMode="contain"
                />
              )}
            </View>

            {/* Creator's Movable Music Card / Pill Sticker */}
            {tf?.musicSticker && tf.musicSticker.cardStyle !== 'music_only' && (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  alignSelf: 'center',
                  transform: [
                    { translateX: Number(tf.musicSticker.x || 0) },
                    { translateY: Number(tf.musicSticker.y || 0) },
                    { scale: Number(tf.musicSticker.scale || 1) },
                    { rotate: `${Number(tf.musicSticker.rotation || 0)}deg` },
                  ],
                }}
              >
                <StoryMusicSticker musicSticker={tf.musicSticker} />
              </View>
            )}

            {/* Creator's Styled Text Overlays */}
            {Array.isArray(tf?.textOverlays) &&
              tf.textOverlays.map((ov, idx) => (
                <View
                  key={ov.id || idx}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    alignSelf: 'center',
                    transform: [
                      { translateX: Number(ov.x || 0) },
                      { translateY: Number(ov.y || 0) },
                      { scale: Number(ov.scale || 1) },
                      { rotate: `${Number(ov.rotation || 0)}deg` },
                    ],
                  }}
                >
                  <StoryTextBubble overlay={ov} />
                </View>
              ))}

            {/* Mentioned Friend CTA: Add to Your Story & Mention Back or Onward */}
            {isUserMentioned && !isOwner && (
              <TouchableOpacity
                activeOpacity={0.9}
                onPress={handleAddMentionToMyStory}
                style={styles.mentionRepostBtn}
              >
                <Ionicons name="repeat" size={16} color="#111827" />
                <Text style={{ color: '#111827', fontSize: 12, fontWeight: '900' }}>
                  You were mentioned • Add to Your Story
                </Text>
              </TouchableOpacity>
            )}

            {/* Floating Public Story Comments Preview */}
            {!isCommentsDisabled && currentComments.length > 0 && (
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
                {['😂', '😮', '🔥', '👏'].map((emoji) => {
                  const chosen = activeReaction === emoji;
                  return (
                    <TouchableOpacity
                      key={emoji}
                      onPress={() => sendReaction(emoji, true)}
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
                <TouchableOpacity
                  onPress={() => sendReaction('❤️', true)}
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 21,
                    backgroundColor: activeReaction === '❤️' ? 'rgba(239, 68, 68, 0.28)' : 'rgba(255,255,255,0.14)',
                    borderWidth: 1,
                    borderColor: activeReaction === '❤️' ? '#EF4444' : 'rgba(255,255,255,0.22)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons
                    name={activeReaction === '❤️' ? 'heart' : 'heart-outline'}
                    size={21}
                    color={activeReaction === '❤️' ? '#EF4444' : '#fff'}
                  />
                </TouchableOpacity>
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

                    <TouchableOpacity style={styles.menuOptionRow} onPress={openHiddenMentionSheet}>
                      <Ionicons name="at" size={20} color="#60A5FA" />
                      <Text style={styles.menuOptionText}>Add Mentions (Hidden)</Text>
                    </TouchableOpacity>

                    <TouchableOpacity style={styles.menuOptionRow} onPress={toggleStoryCommentsDisabled}>
                      <Ionicons
                        name={isCommentsDisabled ? 'chatbubble-ellipses-outline' : 'ban-outline'}
                        size={20}
                        color="#FBBF24"
                      />
                      <Text style={styles.menuOptionText}>
                        {isCommentsDisabled ? 'Turn On Comments' : 'Turn Off Comments'}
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

          {/* Owner Insights Sheet */}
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
                    <>
                      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
                        {[
                          { id: 'all', label: `All Seen (${viewers.length})` },
                          {
                            id: 'liked',
                            label: `❤️ Liked (${viewers.filter((v) => Boolean(v.reaction_emoji)).length})`,
                          },
                          {
                            id: 'watched',
                            label: `👁️ Just Watched (${viewers.filter((v) => !v.reaction_emoji).length})`,
                          },
                        ].map((f) => {
                          const active = viewersFilter === f.id;
                          return (
                            <TouchableOpacity
                              key={f.id}
                              onPress={() => setViewersFilter(f.id)}
                              style={{
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                                borderRadius: 14,
                                backgroundColor: active ? '#6366F1' : 'rgba(255,255,255,0.1)',
                              }}
                            >
                              <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{f.label}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <ScrollView style={{ maxHeight: 300 }}>
                        {viewers
                          .filter((v) =>
                            viewersFilter === 'liked'
                              ? Boolean(v.reaction_emoji)
                              : viewersFilter === 'watched'
                              ? !v.reaction_emoji
                              : true
                          )
                          .sort((a, b) => Number(Boolean(b.reaction_emoji)) - Number(Boolean(a.reaction_emoji)))
                          .map((v) => (
                            <View key={v.id} style={styles.viewerRow}>
                              <Avatar name={v.name} avatarUrl={v.avatar_url} color={v.avatar_color} size={38} />
                              <View style={{ flex: 1 }}>
                                <Text style={styles.viewerName}>{v.name}</Text>
                                <Text style={styles.viewerSub}>
                                  @{v.username} • {formatViewedTime(v.viewed_at)}
                                </Text>
                              </View>
                              {v.reaction_emoji ? (
                                <View
                                  style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 4,
                                    backgroundColor: 'rgba(239,68,68,0.22)',
                                    paddingHorizontal: 9,
                                    paddingVertical: 4,
                                    borderRadius: 12,
                                  }}
                                >
                                  <Text style={{ fontSize: 15 }}>{v.reaction_emoji}</Text>
                                  <Text style={{ color: '#FCA5A5', fontSize: 10, fontWeight: '800' }}>Liked</Text>
                                </View>
                              ) : (
                                <Text style={{ color: 'rgba(255,255,255,0.45)', fontSize: 11, fontWeight: '600' }}>
                                  Watched
                                </Text>
                              )}
                            </View>
                          ))}
                      </ScrollView>
                    </>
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

          {/* Public Story Comments Sheet */}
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

                {isCommentsDisabled ? (
                  <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                    <Text style={{ color: '#94A3B8', fontSize: 13, fontWeight: '700' }}>
                      Comments are turned off for this story.
                    </Text>
                  </View>
                ) : (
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
                )}
              </View>
            </KeyboardAvoidingView>
          </Modal>

          {/* Post-Publish Hidden Mention Modal */}
          <Modal
            visible={hiddenMentionOpen}
            transparent
            animationType="slide"
            onRequestClose={() => setHiddenMentionOpen(false)}
          >
            <View style={styles.sheetBackdrop}>
              <View style={[styles.sheetCard, { paddingBottom: Math.max(insets.bottom, 18) }]}>
                <View style={styles.sheetHeader}>
                  <Text style={styles.sheetTitle}>Add Mentions (Won't show on screen)</Text>
                  <TouchableOpacity onPress={() => setHiddenMentionOpen(false)} style={{ padding: 4 }}>
                    <Ionicons name="close" size={22} color="#fff" />
                  </TouchableOpacity>
                </View>
                <ScrollView style={{ maxHeight: 280 }}>
                  {shareFriends.map((f) => {
                    const picked = selectedHiddenIds.includes(f.id);
                    return (
                      <TouchableOpacity
                        key={f.id}
                        style={styles.viewerRow}
                        onPress={() =>
                          setSelectedHiddenIds((prev) =>
                            prev.includes(f.id) ? prev.filter((id) => id !== f.id) : [...prev, f.id]
                          )
                        }
                      >
                        <Avatar name={f.name} avatarUrl={f.avatar_url} color={f.avatar_color} size={34} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.viewerName}>{f.name}</Text>
                          <Text style={styles.viewerSub}>@{f.username}</Text>
                        </View>
                        <Ionicons
                          name={picked ? 'checkmark-circle' : 'ellipse-outline'}
                          size={22}
                          color={picked ? '#60A5FA' : 'rgba(255,255,255,0.45)'}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <TouchableOpacity
                  style={[styles.forwardSendBtn, { marginTop: 12, paddingVertical: 12, alignItems: 'center' }]}
                  onPress={submitHiddenMentions}
                  disabled={savingMentions || selectedHiddenIds.length === 0}
                >
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                    {savingMentions ? 'Sending...' : `Mention (${selectedHiddenIds.length})`}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </Modal>

          {/* Forward / Share Story Modal */}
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
  photoWrap: { flex: 1, justifyContent: 'center', position: 'relative', overflow: 'hidden', backgroundColor: '#000' },
  photo: { width: '100%', height: '100%' },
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
  mentionRepostBtn: {
    position: 'absolute',
    alignSelf: 'center',
    top: 16,
    zIndex: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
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
