import React, { useEffect, useRef, useState } from 'react';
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

const DATE_PRESETS = [
  { id: 'all', label: 'All Photos' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_3_months', label: 'Last 3 Months' },
  { id: 'this_year', label: 'This Year' },
  { id: 'custom', label: 'Custom Dates' },
];

function formatMemoryDate(dateStr) {
  if (!dateStr) return 'Memory';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return 'Memory';
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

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

export default function MemoryGameModal({
  visible,
  groupId,
  groupName,
  user,
  token,
  socketRef,
  gameState,
  incomingVoiceClip,
  onClearIncomingVoice,
  onClose,
}) {
  const insets = useSafeAreaInsets();
  const [chatInput, setChatInput] = useState('');
  const [rangeModalOpen, setRangeModalOpen] = useState(false);
  const [draftPreset, setDraftPreset] = useState('all');
  const [draftFrom, setDraftFrom] = useState('');
  const [draftTo, setDraftTo] = useState('');
  const [recording, setRecording] = useState(false);
  const [speakingName, setSpeakingName] = useState('');

  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recordStartRef = useRef(0);
  const playerRef = useRef(null);
  const chatScrollRef = useRef(null);
  const diceSpin = useRef(new Animated.Value(0)).current;

  const isHost = Boolean(user?.id && gameState?.hostId === user.id);
  const currentMem = gameState?.currentMemory || null;

  useEffect(() => {
    if (gameState) {
      setDraftPreset(gameState.datePreset || 'all');
      setDraftFrom(gameState.dateFrom || '');
      setDraftTo(gameState.dateTo || '');
    }
  }, [gameState?.datePreset, gameState?.dateFrom, gameState?.dateTo]);

  // Animate dice whenever a new roll happens on ANY device
  useEffect(() => {
    if (!gameState?.rollNonce) return;
    diceSpin.setValue(0);
    Animated.sequence([
      Animated.timing(diceSpin, { toValue: 1, duration: 420, useNativeDriver: true }),
    ]).start();
  }, [gameState?.rollNonce, diceSpin]);

  // Auto-play incoming live voice bursts from other participants
  useEffect(() => {
    if (!visible || !incomingVoiceClip?.audioUrl) return;
    let active = true;
    (async () => {
      try {
        setSpeakingName(incomingVoiceClip.senderName || 'Friend');
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        if (playerRef.current) {
          try {
            playerRef.current.pause();
            playerRef.current.remove();
          } catch {}
        }
        const player = createAudioPlayer(resolveMediaUrl(incomingVoiceClip.audioUrl));
        if (!active) {
          player.remove();
          return;
        }
        playerRef.current = player;
        player.addListener('playbackStatusUpdate', (st) => {
          if (st.didJustFinish) {
            setSpeakingName('');
          }
        });
        player.play();
      } catch {
        setSpeakingName('');
      } finally {
        onClearIncomingVoice?.();
      }
    })();
    return () => {
      active = false;
    };
  }, [incomingVoiceClip, visible, onClearIncomingVoice]);

  useEffect(() => {
    if (!visible && playerRef.current) {
      try {
        playerRef.current.pause();
        playerRef.current.remove();
      } catch {}
      playerRef.current = null;
      setSpeakingName('');
    }
  }, [visible]);

  useEffect(() => {
    setTimeout(() => chatScrollRef.current?.scrollToEnd({ animated: true }), 80);
  }, [gameState?.chatMessages?.length]);

  function handleRollDice() {
    if (!isHost) {
      Alert.alert(
        'Host Controls Dice',
        `Only ${gameState?.hostName || 'the host'} who started the game can roll the dice!`
      );
      return;
    }
    socketRef.current?.emit('memory_game_roll', { groupId });
  }

  function handleSendChat() {
    const clean = chatInput.trim();
    if (!clean) return;
    socketRef.current?.emit('memory_game_chat', { groupId, text: clean });
    setChatInput('');
  }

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

  async function startLiveVoice() {
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Mic Permission Needed', 'Allow microphone access to talk live with friends.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      recordStartRef.current = Date.now();
      setRecording(true);
    } catch (err) {
      Alert.alert('Mic Error', err.message);
    }
  }

  async function stopAndSendVoice() {
    if (!recording) return;
    try {
      await audioRecorder.stop();
      let uri = audioRecorder.uri;
      const durationSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
      setRecording(false);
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
      Alert.alert('Voice Error', err.message);
    }
  }

  const spinInterpolate = diceSpin.interpolate({
    inputRange: [0, 0.5, 1],
    outputRange: ['0deg', '180deg', '360deg'],
  });

  return (
    <Modal visible={visible} transparent={false} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        <SafeAreaView style={styles.safe}>
          {/* Top Header + Corner Date Range Selector */}
          <View style={styles.topBar}>
            <TouchableOpacity onPress={onClose} style={styles.circleBtn}>
              <Ionicons name="close" size={20} color="#fff" />
            </TouchableOpacity>

            <View style={{ flex: 1, marginHorizontal: 10 }}>
              <Text style={styles.title} numberOfLines={1}>
                🎲 Dive into Old Memories
              </Text>
              <Text style={styles.sub} numberOfLines={1}>
                {groupName} · {gameState?.participants?.length || 1} live · {gameState?.matchingCount || 0} photos
              </Text>
            </View>

            {/* Top-Right Corner Date Filter Pill */}
            <TouchableOpacity
              onPress={() => isHost ? setRangeModalOpen(true) : Alert.alert('Date Range', `${gameState?.hostName || 'Host'} set range: ${presetBadgeLabel(gameState)}`)}
              style={styles.datePill}
            >
              <Ionicons name="calendar-outline" size={14} color="#FDE047" />
              <Text style={styles.datePillText} numberOfLines={1}>
                {presetBadgeLabel(gameState)}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Joined Participants Row + Live Voice Indicator */}
          <View style={styles.playersBar}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {(gameState?.participants || []).map((p) => (
                <View key={p.id} style={styles.playerChip}>
                  <Avatar name={p.name} color={p.avatar_color} size={20} />
                  <Text style={styles.playerName}>
                    {p.name.split(' ')[0]}
                    {p.id === gameState?.hostId ? ' 👑' : ''}
                  </Text>
                </View>
              ))}
            </ScrollView>
            {!!speakingName && (
              <View style={styles.speakingPill}>
                <Ionicons name="volume-high" size={13} color="#fff" />
                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>{speakingName} speaking</Text>
              </View>
            )}
          </View>

          {/* Synchronized Memory Photo Stage */}
          <View style={styles.stage}>
            {currentMem ? (
              <>
                <FilteredPhoto
                  uri={resolveMediaUrl(currentMem.image_url)}
                  filter={currentMem.filter || 'original'}
                  style={styles.memoryImg}
                  resizeMode="contain"
                />
                <View style={styles.memoryMeta}>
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

          {/* Live Chat Messages Feed */}
          <View style={styles.chatContainer}>
            <ScrollView ref={chatScrollRef} style={{ maxHeight: 118 }} showsVerticalScrollIndicator={false}>
              {(gameState?.chatMessages || []).map((m) => (
                <View key={m.id} style={styles.chatLine}>
                  {m.system ? (
                    <Text style={styles.sysMsg}>{m.text}</Text>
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

          {/* Bottom Bar: Live Chat + Live Mic Call + Roll Dice Icon */}
          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            <TouchableOpacity
              onPress={recording ? stopAndSendVoice : startLiveVoice}
              style={[styles.micBtn, recording && { backgroundColor: '#EF4444' }]}
            >
              <Ionicons name={recording ? 'stop' : 'mic'} size={20} color="#fff" />
            </TouchableOpacity>

            <TextInput
              style={styles.input}
              placeholder={recording ? 'Speaking live... tap stop to send' : 'Live chat while watching...'}
              placeholderTextColor="rgba(255,255,255,0.55)"
              value={chatInput}
              onChangeText={setChatInput}
              onSubmitEditing={handleSendChat}
              editable={!recording}
            />

            <TouchableOpacity
              onPress={handleSendChat}
              disabled={!chatInput.trim()}
              style={[styles.sendBtn, !chatInput.trim() && { opacity: 0.4 }]}
            >
              <Ionicons name="send" size={16} color="#fff" />
            </TouchableOpacity>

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
    paddingHorizontal: 14,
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
  title: { color: '#fff', fontSize: 15, fontWeight: '900' },
  sub: { color: '#94A3B8', fontSize: 11, marginTop: 1 },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(253,224,71,0.15)',
    borderWidth: 1,
    borderColor: 'rgba(253,224,71,0.45)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    maxWidth: 135,
  },
  datePillText: { color: '#FDE047', fontSize: 11, fontWeight: '800' },
  playersBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  playerName: { color: '#E2E8F0', fontSize: 11, fontWeight: '700' },
  speakingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#16A34A',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 12,
  },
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
  memoryImg: { width: '100%', height: '100%' },
  memoryMeta: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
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
  emptyStage: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 8 },
  emptyTitle: { color: '#fff', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  emptySub: { color: '#94A3B8', fontSize: 13, textAlign: 'center', lineHeight: 19 },
  chatContainer: { paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4 },
  chatLine: { marginBottom: 4 },
  sysMsg: { color: '#FDE047', fontSize: 11, fontWeight: '700' },
  userMsg: { color: '#F8FAFC', fontSize: 12.5, lineHeight: 17 },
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
