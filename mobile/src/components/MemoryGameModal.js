// HINGLISH SUMMARY (FE-B): Live multiplayer "Dive Into Old Memories" game — Host date range set karke Dice ghumata hai aur sabhi dosto ke phone par ek saath same purani group photo aati hai.
// Sab log photo zoom kar sakte hain, emoji react aur live chat/voice kar sakte hain, aur Host apni power transfer ya game end kar sakta hai.

/**
 * @file MemoryGameModal.js
 * @description Fullscreen synchronized multiplayer "Dive into Old Memories" game modal for groups.
 * @layer Mobile UI Component (mobile/src/components)
 *
 * Key Symbols & Socket/API Events:
 * - Emits via `socketRef`: `memory_game_roll`, `memory_game_transfer_host`, `memory_game_end`,
 *   `memory_game_react`, `memory_game_chat`, `memory_game_set_range`.
 * - Uploads live voice reactions via `POST /api/groups/:groupId/memory-voice` (multipart FormData `.m4a`).
 * - `PanResponder`: Handles two-finger pinch-to-zoom (1x–4x) and one-finger panning when zoomed in.
 *
 * User Flow:
 * Group members join a live room -> Host picks a date range filter & rolls the dice -> server broadcasts
 * a random historical Photo Wall / Group Chat photo to all screens simultaneously -> players pinch-zoom,
 * react with emojis, send live text chat, or record playable voice notes; Host can transfer crown or end game.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Animated,
  Alert,
  PanResponder,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import {
  useAudioRecorder,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  createAudioPlayer,
} from 'expo-audio';
import { apiFetch, resolveMediaUrl } from '../api';
import FilteredPhoto from './FilteredPhoto';
import Avatar from './Avatar';
import VoiceRecordingBar from './VoiceRecordingBar';

// Host-selectable memory time-window presets
const DATE_PRESETS = [
  { id: 'all', label: 'All Photos' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_3_months', label: 'Last 3 Months' },
  { id: 'this_year', label: 'This Year' },
  { id: 'custom', label: 'Custom Dates' },
];

// Quick emoji reactions synchronized live across all participants
const GAME_REACTIONS = ['❤️', '🔥', '😂', '😮', '👍'];

/**
 * Formats a database UTC timestamp into a readable memory date badge (e.g. `14 Aug 2026`).
 * @param {string} dateStr
 * @returns {string}
 */
function formatMemoryDate(dateStr) {
  if (!dateStr) return 'Memory';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return 'Memory';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Builds the concise label shown in the top-right date-filter pill from live `gameState`.
 * @param {object|null} gameState
 * @returns {string}
 */
function presetBadgeLabel(gameState) {
  if (!gameState) return 'All Photos';
  if (gameState.datePreset === 'this_month') return 'This Month';
  if (gameState.datePreset === 'last_3_months') return '3 Months';
  if (gameState.datePreset === 'this_year') return 'This Year';
  if (gameState.datePreset === 'custom') {
    const f = gameState.dateFrom || 'Start';
    const t = gameState.dateTo || 'Now';
    return `${f} → ${t}`;
  }
  return 'All Photos';
}

/**
 * Computes Euclidean pixel distance between two touch points for pinch-to-zoom scaling.
 */
function pinchDistance(touches) {
  if (!touches || touches.length < 2) return 0;
  const dx = touches[0].pageX - touches[1].pageX;
  const dy = touches[0].pageY - touches[1].pageY;
  return Math.hypot(dx, dy);
}

/**
 * Fullscreen multiplayer memory-rewind game room synchronized by Socket.IO.
 * @param {object} props
 * @param {boolean} props.visible - Controls modal visibility.
 * @param {number|string} props.groupId - Active group ID.
 * @param {string} props.groupName - Display name of the group.
 * @param {object} props.user - Authenticated user object.
 * @param {string} props.token - JWT token for voice-note uploads.
 * @param {React.MutableRefObject} props.socketRef - Shared Socket.IO client ref from GroupDetailScreen.
 * @param {object|null} props.gameState - Live server room state (host, participants, currentMemory, reactions, chatMessages).
 * @param {Function} props.onClose - Emits `memory_game_leave` in parent and closes modal.
 */
export default function MemoryGameModal({
  visible,
  groupId,
  groupName,
  user,
  token,
  socketRef,
  gameState,
  onClose,
}) {
  const insets = useSafeAreaInsets();
  const [chatInput, setChatInput] = useState('');
  const [rangeModalOpen, setRangeModalOpen] = useState(false);
  const [draftPreset, setDraftPreset] = useState('all');
  const [draftFrom, setDraftFrom] = useState('');
  const [draftTo, setDraftTo] = useState('');

  // Audio recording (with Lock + Cancel) & tap-to-play chat voice notes
  const [recording, setRecording] = useState(false);
  const [recordLocked, setRecordLocked] = useState(false);
  const [recordStartMs, setRecordStartMs] = useState(0);
  const [playingVoiceId, setPlayingVoiceId] = useState(null);

  // Pinch & button photo zoom state
  const [zoomLevel, setZoomLevel] = useState(1);
  const zoomRef = useRef(1);
  const panOffsetRef = useRef({ x: 0, y: 0 });
  const pinchStartDistRef = useRef(0);
  const pinchStartZoomRef = useRef(1);
  const panStartPosRef = useRef({ x: 0, y: 0 });
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const panAnim = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const playerRef = useRef(null);
  const chatScrollRef = useRef(null);
  const diceSpin = useRef(new Animated.Value(0)).current;

  // Only the current room host can roll dice, change date range, pass host, or end the game
  const isHost = Boolean(user?.id && gameState?.hostId === user.id);
  const currentMem = gameState?.currentMemory || null;

  // Keep draft date-filter controls synced with server-broadcast gameState
  useEffect(() => {
    if (gameState) {
      setDraftPreset(gameState.datePreset || 'all');
      setDraftFrom(gameState.dateFrom || '');
      setDraftTo(gameState.dateTo || '');
    }
  }, [gameState?.datePreset, gameState?.dateFrom, gameState?.dateTo]);

  // Reset zoom whenever the displayed photo changes
  useEffect(() => {
    resetZoom();
  }, [currentMem?.id, gameState?.rollNonce]);

  // Animate dice whenever a new roll happens on ANY device
  useEffect(() => {
    if (!gameState?.rollNonce) return;
    diceSpin.setValue(0);
    Animated.sequence([
      Animated.timing(diceSpin, { toValue: 1, duration: 420, useNativeDriver: true }),
    ]).start();
  }, [gameState?.rollNonce, diceSpin]);

  // Clean up active audio playback or in-progress mic recording if the modal closes
  useEffect(() => {
    if (!visible) {
      if (playerRef.current) {
        try {
          playerRef.current.pause();
          playerRef.current.remove();
        } catch {}
        playerRef.current = null;
      }
      setPlayingVoiceId(null);
      if (recording) {
        cancelRecording();
      }
    }
  }, [visible]);

  // Auto-scroll live game chat feed to newest message
  useEffect(() => {
    setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, [gameState?.chatMessages?.length]);

  /**
   * Clamps zoom between 1.0x and 4.0x and resets pan offsets when returning to 1.0x.
   */
  function applyZoom(nextScale, x = panOffsetRef.current.x, y = panOffsetRef.current.y) {
    const clamped = Math.max(1, Math.min(4, Number(nextScale.toFixed(2))));
    zoomRef.current = clamped;
    setZoomLevel(clamped);
    scaleAnim.setValue(clamped);
    if (clamped <= 1.02) {
      panOffsetRef.current = { x: 0, y: 0 };
      panAnim.setValue({ x: 0, y: 0 });
    } else {
      panOffsetRef.current = { x, y };
      panAnim.setValue({ x, y });
    }
  }

  /**
   * Resets photo zoom & pan back to centered 1.0x.
   */
  function resetZoom() {
    applyZoom(1, 0, 0);
  }

  // Gesture handler supporting 2-finger pinch zoom and 1-finger panning when zoomed > 1.05x
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: (evt) =>
          evt.nativeEvent.touches.length >= 2 || zoomRef.current > 1.05,
        onMoveShouldSetPanResponder: (evt, gs) =>
          evt.nativeEvent.touches.length >= 2 ||
          (zoomRef.current > 1.05 && (Math.abs(gs.dx) > 3 || Math.abs(gs.dy) > 3)),
        onPanResponderGrant: (evt) => {
          const touches = evt.nativeEvent.touches;
          if (touches.length >= 2) {
            pinchStartDistRef.current = pinchDistance(touches);
            pinchStartZoomRef.current = zoomRef.current;
          } else {
            panStartPosRef.current = { ...panOffsetRef.current };
          }
        },
        onPanResponderMove: (evt, gs) => {
          const touches = evt.nativeEvent.touches;
          if (touches.length >= 2) {
            const dist = pinchDistance(touches);
            if (pinchStartDistRef.current > 0) {
              const ratio = dist / pinchStartDistRef.current;
              applyZoom(pinchStartZoomRef.current * ratio);
            }
          } else if (zoomRef.current > 1.05) {
            const maxPan = 140 * (zoomRef.current - 1);
            const nx = Math.max(-maxPan, Math.min(maxPan, panStartPosRef.current.x + gs.dx));
            const ny = Math.max(-maxPan, Math.min(maxPan, panStartPosRef.current.y + gs.dy));
            panOffsetRef.current = { x: nx, y: ny };
            panAnim.setValue({ x: nx, y: ny });
          }
        },
        onPanResponderRelease: () => {
          pinchStartDistRef.current = 0;
        },
      }),
    []
  );

  /**
   * Emits `memory_game_roll` if the current user is the host; otherwise explains host control.
   */
  function handleRollDice() {
    if (!isHost) {
      Alert.alert(
        'Host Controls Dice',
        `Only ${gameState?.hostName || 'the host'} controls the dice right now (they can tap a friend to pass Host anytime)!`
      );
      return;
    }
    socketRef.current?.emit('memory_game_roll', { groupId });
  }

  /**
   * Allows the current host to transfer dice/filter control to another participant.
   */
  function handlePassHost(targetMember) {
    if (!isHost || targetMember.id === user?.id) return;
    Alert.alert(
      'Pass Game Host',
      `Make ${targetMember.name} the Host? They will control the dice & date filter even if you leave.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Pass Host 👑',
          onPress: () => {
            socketRef.current?.emit('memory_game_transfer_host', {
              groupId,
              targetUserId: targetMember.id,
            });
          },
        },
      ]
    );
  }

  /**
   * Confirms and emits `memory_game_end` so all participants exit the shared game room.
   */
  function handleEndGameForAll() {
    if (!isHost) return;
    Alert.alert(
      'End Game For Everyone?',
      'Everyone in this session will exit Dive into Old Memories.',
      [
        { text: 'Keep Playing', style: 'cancel' },
        {
          text: 'End Game',
          style: 'destructive',
          onPress: () => {
            socketRef.current?.emit('memory_game_end', { groupId });
          },
        },
      ]
    );
  }

  /**
   * Broadcasts an emoji reaction toggle for the currently displayed memory photo.
   */
  function handleReactToMemory(emoji) {
    if (!currentMem?.id) return;
    socketRef.current?.emit('memory_game_react', {
      groupId,
      memoryId: currentMem.id,
      emoji,
    });
  }

  /**
   * Sends a live text chat message inside the game room.
   */
  function handleSendChat() {
    const clean = chatInput.trim();
    if (!clean) return;
    socketRef.current?.emit('memory_game_chat', { groupId, text: clean });
    setChatInput('');
  }

  /**
   * Host-only: updates the server-side date filter window for subsequent dice rolls.
   */
  function applyDateRange() {
    if (!isHost) return;
    socketRef.current?.emit('memory_game_set_range', {
      groupId,
      datePreset: draftPreset,
      dateFrom: draftFrom.trim(),
      dateTo: draftTo.trim(),
    });
    setRangeModalOpen(false);
  }

  /**
   * Requests microphone permission, configures audio mode for recording, and starts `expo-audio`.
   */
  async function startLiveVoice() {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Mic Permission Needed', 'Allow microphone access to record voice notes.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setRecordStartMs(Date.now());
      setRecordLocked(false);
      setRecording(true);
    } catch (err) {
      Alert.alert('Mic Error', err.message);
    }
  }

  /**
   * Stops and discards the active voice recording without uploading.
   */
  async function cancelRecording() {
    try {
      await audioRecorder.stop();
    } catch {}
    setRecording(false);
    setRecordLocked(false);
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    } catch {}
  }

  /**
   * Stops recording and uploads the `.m4a` voice clip via `POST /api/groups/:groupId/memory-voice`,
   * which broadcasts a playable voice item to the game chat feed.
   */
  async function stopAndSendVoice() {
    if (!recording) return;
    try {
      await audioRecorder.stop();
      let uri = audioRecorder.uri;
      const durationSec = Math.max(1, Math.round((Date.now() - recordStartMs) / 1000));
      setRecording(false);
      setRecordLocked(false);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (!uri) return;
      if (!uri.startsWith('file://') && !uri.startsWith('content://')) {
        uri = `file://${uri}`;
      }
      const form = new FormData();
      form.append('durationSec', String(durationSec));
      form.append('audio', { uri, name: `mv_${Date.now()}.m4a`, type: 'audio/mp4' });
      await apiFetch(`/api/groups/${groupId}/memory-voice`, {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });
    } catch (err) {
      setRecording(false);
      setRecordLocked(false);
      Alert.alert('Voice Error', err.message);
    }
  }

  /**
   * Plays or pauses a voice-note message inside the live game chat feed.
   */
  async function togglePlayVoiceMessage(msg) {
    try {
      if (playerRef.current) {
        playerRef.current.pause();
        playerRef.current.remove();
        playerRef.current = null;
      }
      if (playingVoiceId === msg.id) {
        setPlayingVoiceId(null);
        return;
      }
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      setPlayingVoiceId(msg.id);
      const player = createAudioPlayer(resolveMediaUrl(msg.audioUrl));
      playerRef.current = player;
      player.addListener('playbackStatusUpdate', (st) => {
        if (st.didJustFinish) setPlayingVoiceId(null);
      });
      player.play();
    } catch (err) {
      setPlayingVoiceId(null);
      Alert.alert('Playback Error', err.message);
    }
  }

  // Maps dice animation progress (0 -> 1) to a full 360deg rotation
  const spinInterpolate = diceSpin.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['0deg', '180deg', '360deg'],
  });

  const currentReactions = gameState?.currentReactions || [];

  return (
    <Modal visible={visible} transparent={false} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <SafeAreaView style={styles.safe}>
          {/* Top Header + End Game + Corner Date Range Selector */}
          <View style={styles.topBar}>
            <TouchableOpacity onPress={onClose} style={styles.circleBtn}>
              <Ionicons name="close" size={20} color="#fff" />
            </TouchableOpacity>

            <View style={{ flex: 1, marginHorizontal: 8 }}>
              <Text style={styles.title} numberOfLines={1}>
                🎲 Dive into Old Memories
              </Text>
              <Text style={styles.sub} numberOfLines={1}>
                {groupName} · {gameState?.participants?.length || 1} live · {gameState?.matchingCount || 0} photos
              </Text>
            </View>

            {isHost && (
              <TouchableOpacity onPress={handleEndGameForAll} style={styles.endGameBtn}>
                <Text style={styles.endGameTxt}>End Game</Text>
              </TouchableOpacity>
            )}

            {/* Top-Right Corner Date Filter Pill */}
            <TouchableOpacity
              onPress={() =>
                isHost
                  ? setRangeModalOpen(true)
                  : Alert.alert('Date Range', `${gameState?.hostName || 'Host'} set range: ${presetBadgeLabel(gameState)}`)
              }
              style={styles.datePill}
            >
              <Ionicons name="calendar-outline" size={13} color="#FDE047" />
              <Text style={styles.datePillText} numberOfLines={1}>
                {presetBadgeLabel(gameState)}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Joined Participants Row (Host can tap any friend to Pass Host) */}
          <View style={styles.playersBar}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {(gameState?.participants || []).map((p) => {
                const isThisHost = p.id === gameState?.hostId;
                return (
                  <TouchableOpacity
                    key={p.id}
                    disabled={!isHost || isThisHost}
                    onPress={() => handlePassHost(p)}
                    style={[styles.playerChip, isThisHost && styles.hostChip]}
                  >
                    <Avatar name={p.name} color={p.avatar_color} size={20} />
                    <Text style={styles.playerName}>
                      {p.name.split(' ')[0]}
                      {isThisHost ? ' 👑' : isHost ? ' · Tap 👑' : ''}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Synchronized Pinch-Zoomable Memory Photo Stage + Reactions */}
          <View style={styles.stage} {...panResponder.panHandlers}>
            {currentMem ? (
              <>
                <Animated.View
                  style={[
                    styles.zoomLayer,
                    {
                      transform: [
                        { translateX: panAnim.x },
                        { translateY: panAnim.y },
                        { scale: scaleAnim },
                      ],
                    },
                  ]}
                >
                  <FilteredPhoto
                    uri={resolveMediaUrl(currentMem.image_url)}
                    filter={currentMem.filter || 'original'}
                    style={styles.memoryImg}
                    resizeMode="contain"
                  />
                </Animated.View>

                <View pointerEvents="box-none" style={styles.memoryMeta}>
                  <View style={styles.metaBadge}>
                    <Text style={styles.metaDate}>{formatMemoryDate(currentMem.created_at)}</Text>
                    <Text style={styles.metaSource}>
                      {currentMem.source === 'chat' ? 'Chat Photo' : 'Photo Wall'} · @{currentMem.uploader_username}
                    </Text>
                  </View>
                  {!!currentMem.caption && (
                    <Text style={styles.memoryCaption} numberOfLines={2}>
                      {currentMem.caption}
                    </Text>
                  )}
                </View>

                {/* Quick Zoom Controls (+ / - / Reset) */}
                <View style={styles.zoomControls}>
                  <TouchableOpacity
                    onPress={() => applyZoom(zoomRef.current + 0.5)}
                    style={styles.zoomBtn}
                  >
                    <Ionicons name="add" size={16} color="#fff" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={resetZoom} style={styles.zoomResetBtn}>
                    <Text style={styles.zoomLabel}>{zoomLevel.toFixed(1)}x</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => applyZoom(zoomRef.current - 0.5)}
                    style={styles.zoomBtn}
                  >
                    <Ionicons name="remove" size={16} color="#fff" />
                  </TouchableOpacity>
                </View>

                {/* Live Emoji Reactions Bar */}
                <View style={styles.reactionRow}>
                  {GAME_REACTIONS.map((emoji) => {
                    const list = currentReactions.filter((r) => r.emoji === emoji);
                    const mine = list.some((r) => Number(r.userId) === Number(user?.id));
                    return (
                      <TouchableOpacity
                        key={emoji}
                        onPress={() => handleReactToMemory(emoji)}
                        style={[styles.reactPill, mine && styles.reactPillActive]}
                      >
                        <Text style={{ fontSize: 15 }}>{emoji}</Text>
                        {list.length > 0 && (
                          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{list.length}</Text>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : (
              <View style={styles.emptyStage}>
                <Ionicons name="images-outline" size={48} color="rgba(255,255,255,0.45)" />
                <Text style={styles.emptyTitle}>
                  {gameState?.matchingCount === 0
                    ? 'No memories in this date range'
                    : 'Waiting for first dice roll!'}
                </Text>
                <Text style={styles.emptySub}>
                  {isHost
                    ? 'Tap the Dice below (or widen date filter top-right) to rewind a random photo!'
                    : `${gameState?.hostName || 'Host'} can roll the dice anytime.`}
                </Text>
              </View>
            )}
          </View>

          {/* Live Chat Messages + Saved Playable Voice Messages Feed */}
          <View style={styles.chatContainer}>
            <ScrollView ref={chatScrollRef} style={{ maxHeight: 122 }} showsVerticalScrollIndicator={false}>
              {(gameState?.chatMessages || []).map((m) => (
                <View key={m.id} style={styles.chatLine}>
                  {m.system ? (
                    <Text style={styles.sysMsg}>{m.text}</Text>
                  ) : m.type === 'voice' && m.audioUrl ? (
                    <TouchableOpacity
                      onPress={() => togglePlayVoiceMessage(m)}
                      style={[
                        styles.voiceBubble,
                        playingVoiceId === m.id && { backgroundColor: 'rgba(99, 102, 241, 0.35)' },
                      ]}
                    >
                      <Ionicons
                        name={playingVoiceId === m.id ? 'pause-circle' : 'play-circle'}
                        size={20}
                        color="#93C5FD"
                      />
                      <Text style={{ color: '#93C5FD', fontWeight: '800', fontSize: 12 }}>{m.senderName}:</Text>
                      <Text style={{ color: '#F8FAFC', fontSize: 12, fontWeight: '700' }}>
                        Voice note · {m.durationSec || 1}s
                      </Text>
                    </TouchableOpacity>
                  ) : (
                    <Text style={styles.userMsg}>
                      <Text style={{ fontWeight: '800', color: '#93C5FD' }}>{m.senderName}: </Text>
                      {m.text}
                    </Text>
                  )}
                </View>
              ))}
            </ScrollView>
          </View>

          {/* Bottom Bar: Live Chat + Voice Record (Lock & Cancel!) + Roll Dice Icon */}
          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            {recording ? (
              <VoiceRecordingBar
                dark
                startTimeMs={recordStartMs}
                isLocked={recordLocked}
                onToggleLock={() => setRecordLocked((v) => !v)}
                onCancel={cancelRecording}
                onSend={stopAndSendVoice}
              />
            ) : (
              <>
                <TouchableOpacity onPress={startLiveVoice} style={styles.micBtn}>
                  <Ionicons name="mic" size={20} color="#fff" />
                </TouchableOpacity>

                <TextInput
                  style={styles.input}
                  placeholder="Live chat while watching..."
                  placeholderTextColor="rgba(255,255,255,0.55)"
                  value={chatInput}
                  onChangeText={setChatInput}
                  onSubmitEditing={handleSendChat}
                />

                <TouchableOpacity
                  onPress={handleSendChat}
                  disabled={!chatInput.trim()}
                  style={[styles.sendBtn, !chatInput.trim() && { opacity: 0.4 }]}
                >
                  <Ionicons name="send" size={16} color="#fff" />
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity
              onPress={handleRollDice}
              activeOpacity={0.85}
              style={[styles.diceBtn, !isHost && styles.diceBtnLocked]}
            >
              <Animated.View style={{ transform: [{ rotate: spinInterpolate }] }}>
                <Ionicons name="dice" size={24} color={isHost ? '#111827' : 'rgba(255,255,255,0.6)'} />
              </Animated.View>
            </TouchableOpacity>
          </View>

          {/* Host Date Filter Picker Modal */}
          <Modal visible={rangeModalOpen} transparent animationType="fade" onRequestClose={() => setRangeModalOpen(false)}>
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>Set Memory Date Period</Text>
                <Text style={styles.modalSub}>
                  Choose which months/years to roll random photos from (Photo Wall + Group Chat photos):
                </Text>

                <View style={styles.presetGrid}>
                  {DATE_PRESETS.map((p) => {
                    const active = draftPreset === p.id;
                    return (
                      <TouchableOpacity
                        key={p.id}
                        onPress={() => setDraftPreset(p.id)}
                        style={[styles.presetChip, active && styles.presetChipActive]}
                      >
                        <Text style={{ color: active ? '#111827' : '#fff', fontSize: 12, fontWeight: '800' }}>
                          {p.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {draftPreset === 'custom' && (
                  <View style={{ gap: 10, marginTop: 12 }}>
                    <View>
                      <Text style={styles.fieldLbl}>From Date (YYYY-MM-DD or YYYY-MM):</Text>
                      <TextInput
                        style={styles.dateInput}
                        placeholder="e.g. 2026-07-01"
                        placeholderTextColor="rgba(255,255,255,0.4)"
                        value={draftFrom}
                        onChangeText={setDraftFrom}
                      />
                    </View>
                    <View>
                      <Text style={styles.fieldLbl}>To Date (YYYY-MM-DD or YYYY-MM):</Text>
                      <TextInput
                        style={styles.dateInput}
                        placeholder="e.g. 2026-12-31"
                        placeholderTextColor="rgba(255,255,255,0.4)"
                        value={draftTo}
                        onChangeText={setDraftTo}
                      />
                    </View>
                  </View>
                )}

                <View style={styles.modalBtns}>
                  <TouchableOpacity onPress={() => setRangeModalOpen(false)} style={{ padding: 10 }}>
                    <Text style={{ color: '#94A3B8', fontWeight: '700' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={applyDateRange} style={styles.applyBtn}>
                    <Text style={{ color: '#111827', fontWeight: '900' }}>Apply Filter</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050811' },
  safe: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.1)',
  },
  circleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: '#fff', fontSize: 14, fontWeight: '900' },
  sub: { color: '#94A3B8', fontSize: 11, marginTop: 1 },
  endGameBtn: {
    backgroundColor: '#DC2626',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  endGameTxt: { color: '#fff', fontSize: 11, fontWeight: '800' },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(253,224,71,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(253,224,71,0.45)',
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 14,
    maxWidth: 115,
  },
  datePillText: { color: '#FDE047', fontSize: 10.5, fontWeight: '800' },
  playersBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  playerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 14,
  },
  hostChip: {
    borderWidth: 1,
    borderColor: 'rgba(253,224,71,0.55)',
    backgroundColor: 'rgba(253,224,71,0.14)',
  },
  playerName: { color: '#E2E8F0', fontSize: 11, fontWeight: '700' },
  stage: {
    flex: 1,
    marginHorizontal: 12,
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#0B1120',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    position: 'relative',
  },
  zoomLayer: { width: '100%', height: '100%' },
  memoryImg: { width: '100%', height: '100%' },
  memoryMeta: {
    position: 'absolute',
    top: 10,
    left: 10,
    right: 10,
    gap: 6,
  },
  metaBadge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  metaDate: { color: '#FDE047', fontSize: 13, fontWeight: '900' },
  metaSource: { color: '#E2E8F0', fontSize: 11, marginTop: 1 },
  memoryCaption: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(0,0,0,0.65)',
    color: '#fff',
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  zoomControls: {
    position: 'absolute',
    right: 10,
    top: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.68)',
    borderRadius: 16,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  zoomBtn: { padding: 3 },
  zoomResetBtn: { paddingHorizontal: 5 },
  zoomLabel: { color: '#fff', fontSize: 11, fontWeight: '800' },
  reactionRow: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    right: 10,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  reactPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  reactPillActive: {
    backgroundColor: 'rgba(99, 102, 241, 0.8)',
    borderColor: '#A5B4FC',
  },
  emptyStage: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 8 },
  emptyTitle: { color: '#fff', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  emptySub: { color: '#94A3B8', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  chatContainer: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4 },
  chatLine: { marginBottom: 5 },
  sysMsg: { color: '#FDE047', fontSize: 11, fontWeight: '700' },
  userMsg: { color: '#F8FAFC', fontSize: 12.5, lineHeight: 17 },
  voiceBubble: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  micBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.12)',
    color: '#fff',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    fontSize: 13,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#6366F1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  diceBtn: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FDE047',
    alignItems: 'center',
    justifyContent: 'center',
  },
  diceBtnLocked: {
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#111827',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  modalTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  modalSub: { color: '#94A3B8', fontSize: 12, marginTop: 4, lineHeight: 17 },
  presetGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  presetChipActive: { backgroundColor: '#FDE047' },
  fieldLbl: { color: '#CBD5E1', fontSize: 12, fontWeight: '600', marginBottom: 4 },
  dateInput: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    borderRadius: 10,
    color: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  modalBtns: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
    marginTop: 16,
  },
  applyBtn: {
    backgroundColor: '#FDE047',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 10,
  },
});
