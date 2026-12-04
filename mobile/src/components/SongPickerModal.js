import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  FlatList,
  Image,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

const OFFLINE_FALLBACK = [
  { id: 't1', title: 'Kesariya', artist: 'Arijit Singh', previewUrl: '', artwork: '', durationSec: 30 },
  { id: 't2', title: 'Apna Bana Le', artist: 'Arijit Singh', previewUrl: '', artwork: '', durationSec: 30 },
  { id: 't3', title: 'Husn', artist: 'Anuv Jain', previewUrl: '', artwork: '', durationSec: 30 },
  { id: 't4', title: 'Night Changes', artist: 'One Direction', previewUrl: '', artwork: '', durationSec: 30 },
  { id: 't5', title: 'Blinding Lights', artist: 'The Weeknd', previewUrl: '', artwork: '', durationSec: 30 },
  { id: 't6', title: 'Yellow', artist: 'Coldplay', previewUrl: '', artwork: '', durationSec: 30 },
];

const MOOD_CHIPS = [
  { label: 'Trending', term: 'arijit singh bollywood hits' },
  { label: 'Punjabi', term: 'diljit dosanjh ap dhillon' },
  { label: 'Lo-fi', term: 'lofi chill hindi' },
  { label: 'English', term: 'the weeknd coldplay hits' },
  { label: 'Party', term: 'badshah bollywood dance' },
];

const WAVE_HEIGHTS = [14, 22, 18, 30, 24, 34, 20, 28, 36, 26, 16, 32, 28, 22, 36, 30, 18, 26, 34, 24, 20, 32, 28, 16, 30, 26, 34, 22, 18, 24, 30, 20, 26, 32, 22, 18];

function formatSec(sec) {
  const total = Math.max(0, Math.round(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export default function SongPickerModal({ visible, onClose, onSelect, allowTrim = true }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [activeMood, setActiveMood] = useState('Trending');
  const [results, setResults] = useState(OFFLINE_FALLBACK);
  const [loading, setLoading] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [playingId, setPlayingId] = useState(null);

  // Step 2: By-hand Song Part & Duration Editor
  const [editingSong, setEditingSong] = useState(null);
  const [trackTotalSec, setTrackTotalSec] = useState(30);
  const [startSec, setStartSec] = useState(0);
  const [clipSec, setClipSec] = useState(15);
  const [trimPlaying, setTrimPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);

  const waveWidthRef = useRef(280);
  const durWidthRef = useRef(260);
  const activePlayersRef = useRef(new Set());
  const sessionNonceRef = useRef(0);
  const loopTimerRef = useRef(null);
  const scrubThrottleRef = useRef(0);

  function stopAudio() {
    sessionNonceRef.current += 1;
    if (loopTimerRef.current) {
      clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    for (const p of activePlayersRef.current) {
      try {
        p.pause();
      } catch {
        // ignore
      }
      try {
        p.remove();
      } catch {
        // ignore
      }
    }
    activePlayersRef.current.clear();
    setPlayingId(null);
    setTrimPlaying(false);
  }

  async function fetchItunes(term) {
    try {
      setLoading(true);
      const res = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&limit=15`
      );
      const data = await res.json();
      const mapped = (data.results || [])
        .filter((r) => r.trackName && r.previewUrl)
        .map((r) => ({
          id: String(r.trackId),
          title: r.trackName,
          artist: r.artistName || 'Unknown Artist',
          previewUrl: r.previewUrl || '',
          artwork: r.artworkUrl100 || '',
          durationSec: 30,
          isPreviewOnly: true,
        }));
      setResults(mapped.length > 0 ? mapped : OFFLINE_FALLBACK);
    } catch {
      setResults(
        OFFLINE_FALLBACK.filter(
          (s) =>
            !query.trim() ||
            s.title.toLowerCase().includes(query.toLowerCase()) ||
            s.artist.toLowerCase().includes(query.toLowerCase())
        )
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!visible) {
      stopAudio();
      setEditingSong(null);
      return;
    }
    if (!query.trim()) {
      const moodObj = MOOD_CHIPS.find((m) => m.label === activeMood) || MOOD_CHIPS[0];
      fetchItunes(moodObj.term);
    }
  }, [visible]);

  useEffect(() => {
    return () => stopAudio();
  }, []);

  function handleSearchChange(text) {
    setQuery(text);
    if (!text.trim()) {
      const moodObj = MOOD_CHIPS.find((m) => m.label === activeMood) || MOOD_CHIPS[0];
      fetchItunes(moodObj.term);
      return;
    }
    fetchItunes(text.trim());
  }

  function selectMood(mood) {
    setActiveMood(mood.label);
    setQuery('');
    fetchItunes(mood.term);
  }

  async function toggleListPreview(song) {
    if (!song.previewUrl) return;
    if (playingId === song.id) {
      stopAudio();
      return;
    }

    stopAudio();
    const myNonce = sessionNonceRef.current;
    setPlayingId(song.id);

    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (sessionNonceRef.current !== myNonce) return;

      const player = createAudioPlayer(resolveMediaUrl(song.previewUrl));
      if (sessionNonceRef.current !== myNonce) {
        try {
          player.pause();
          player.remove();
        } catch {
          // ignore
        }
        return;
      }

      activePlayersRef.current.add(player);
      player.addListener('playbackStatusUpdate', (st) => {
        if (st.didJustFinish && sessionNonceRef.current === myNonce) {
          stopAudio();
        }
      });
      player.play();
    } catch {
      if (sessionNonceRef.current === myNonce) {
        stopAudio();
      }
    }
  }

  async function playTrimSegment(songObj, targetStart, targetClip) {
    if (!songObj?.previewUrl) return;
    stopAudio();
    const myNonce = sessionNonceRef.current;
    setTrimPlaying(true);
    setPlayheadSec(targetStart);

    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (sessionNonceRef.current !== myNonce) return;

      const player = createAudioPlayer(resolveMediaUrl(songObj.previewUrl));
      if (sessionNonceRef.current !== myNonce) {
        try {
          player.pause();
          player.remove();
        } catch {
          // ignore
        }
        return;
      }

      activePlayersRef.current.add(player);
      if (targetStart > 0 && typeof player.seekTo === 'function') {
        player.seekTo(targetStart);
      }
      player.play();

      loopTimerRef.current = setInterval(() => {
        if (sessionNonceRef.current !== myNonce) return;
        const realDur = Number(player.duration || 0);
        const effectiveTotal = realDur > 2 ? Math.round(realDur) : trackTotalSec;
        if (realDur > 2 && Math.abs(effectiveTotal - trackTotalSec) >= 2) {
          setTrackTotalSec(effectiveTotal);
        }
        const endAt = Math.min(effectiveTotal, targetStart + targetClip);
        const cur = Number(player.currentTime || 0);
        setPlayheadSec(cur);
        if (cur >= endAt || (effectiveTotal > 1 && cur >= effectiveTotal - 0.35)) {
          if (typeof player.seekTo === 'function') {
            player.seekTo(targetStart);
          }
          player.play();
          setPlayheadSec(targetStart);
        }
      }, 180);
    } catch {
      if (sessionNonceRef.current === myNonce) {
        setTrimPlaying(false);
      }
    }
  }

  async function pickFullSongFromPhone() {
    try {
      stopAudio();
      const res = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      const uri =
        asset.uri.startsWith('file://') || asset.uri.startsWith('content://')
          ? asset.uri
          : `file://${asset.uri}`;

      setUploadingAudio(true);
      const form = new FormData();
      form.append('audio', {
        uri,
        name: asset.name || `song_${Date.now()}.mp3`,
        type: asset.mimeType || 'audio/mpeg',
      });

      const uploaded = await apiFetch('/api/posts/audio', {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });

      const cleanTitle = (asset.name || 'My Track').replace(/\.[^.]+$/, '');
      const localSong = {
        id: `local_${Date.now()}`,
        title: cleanTitle,
        artist: 'Full Device Track',
        previewUrl: uploaded.audioUrl,
        artwork: '',
        durationSec: 180,
        isPreviewOnly: false,
      };
      handleChooseSong(localSong);
    } catch (err) {
      Alert.alert('Audio Upload Error', err.message);
    } finally {
      setUploadingAudio(false);
    }
  }

  function handleChooseSong(song) {
    stopAudio();
    const initialLen = song.durationSec || 30;
    if (!allowTrim) {
      onSelect({
        label: `${song.title} — ${song.artist}`,
        previewUrl: song.previewUrl || '',
        startSec: 0,
        durationSec: 15,
      });
      onClose();
      return;
    }
    setEditingSong(song);
    setTrackTotalSec(initialLen);
    setStartSec(0);
    setClipSec(Math.min(15, initialLen));
    setPlayheadSec(0);
    if (song.previewUrl) {
      playTrimSegment(song, 0, Math.min(15, initialLen));
    }
  }

  function applyTrimWindow(nextStart, nextClip, shouldPlay = true) {
    const maxClip = Math.min(60, Math.max(5, trackTotalSec));
    const clampedClip = Math.max(5, Math.min(maxClip, Math.round(nextClip)));
    const maxStart = Math.max(0, trackTotalSec - clampedClip);
    const clampedStart = Math.max(0, Math.min(maxStart, Math.round(nextStart)));

    setClipSec(clampedClip);
    setStartSec(clampedStart);
    if (shouldPlay && editingSong?.previewUrl) {
      const now = Date.now();
      if (now - scrubThrottleRef.current > 220) {
        scrubThrottleRef.current = now;
        playTrimSegment(editingSong, clampedStart, clampedClip);
      }
    }
  }

  function handleWaveTouch(e, isFinal = false) {
    const x = e?.nativeEvent?.locationX;
    if (typeof x !== 'number' || waveWidthRef.current <= 0) return;
    const ratio = Math.max(0, Math.min(1, x / waveWidthRef.current));
    const maxStart = Math.max(0, trackTotalSec - clipSec);
    const targetStart = Math.round(ratio * maxStart);
    applyTrimWindow(targetStart, clipSec, isFinal);
  }

  function handleDurationTouch(e, isFinal = false) {
    const x = e?.nativeEvent?.locationX;
    if (typeof x !== 'number' || durWidthRef.current <= 0) return;
    const ratio = Math.max(0, Math.min(1, x / durWidthRef.current));
    const maxClip = Math.min(60, Math.max(5, trackTotalSec));
    const targetClip = Math.round(5 + ratio * (maxClip - 5));
    applyTrimWindow(startSec, targetClip, isFinal);
  }

  function confirmTrimmedSong() {
    if (!editingSong) return;
    stopAudio();
    onSelect({
      label: `${editingSong.title} — ${editingSong.artist}`,
      previewUrl: editingSong.previewUrl || '',
      startSec,
      durationSec: clipSec,
    });
    setEditingSong(null);
    onClose();
  }

  const maxStartWindow = Math.max(1, trackTotalSec - clipSec);
  const startFraction = Math.min(1, startSec / maxStartWindow);
  const maxAllowedClip = Math.min(60, Math.max(5, trackTotalSec));
  const clipFraction = maxAllowedClip > 5 ? (clipSec - 5) / (maxAllowedClip - 5) : 1;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={() => {
        stopAudio();
        onClose();
      }}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 18) },
          ]}
        >
          {!editingSong ? (
            <>
              <View style={styles.header}>
                <Text style={[styles.title, { color: theme.ink }]}>Choose Music</Text>
                <TouchableOpacity
                  onPress={() => {
                    stopAudio();
                    onClose();
                  }}
                >
                  <Ionicons name="close" size={24} color={theme.ink} />
                </TouchableOpacity>
              </View>

              <View style={[styles.searchBox, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
                <Ionicons name="search-outline" size={18} color={theme.accent} />
                <TextInput
                  style={[styles.searchInput, { color: theme.ink }]}
                  placeholder="Search any song, singer, movie..."
                  placeholderTextColor={theme.placeholder}
                  value={query}
                  onChangeText={handleSearchChange}
                />
                {!!query && (
                  <TouchableOpacity onPress={() => handleSearchChange('')}>
                    <Ionicons name="close-circle" size={18} color={theme.placeholder} />
                  </TouchableOpacity>
                )}
              </View>

              {/* Upload Full MP3/Audio Song from Device */}
              <TouchableOpacity
                style={[styles.deviceSongBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
                onPress={pickFullSongFromPhone}
                disabled={uploadingAudio}
              >
                <Ionicons name="folder-open-outline" size={17} color={theme.accentText} />
                <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: '700', flex: 1 }}>
                  {uploadingAudio ? 'Uploading full song...' : 'Pick Full Song from Phone (MP3 / Audio)'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={theme.accentText} />
              </TouchableOpacity>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, marginBottom: 10 }}
              >
                {MOOD_CHIPS.map((m) => {
                  const active = !query.trim() && activeMood === m.label;
                  return (
                    <TouchableOpacity
                      key={m.label}
                      onPress={() => selectMood(m)}
                      style={[
                        styles.moodChip,
                        {
                          backgroundColor: active ? theme.accent : theme.surfaceMuted,
                          borderColor: active ? theme.accent : theme.border,
                        },
                      ]}
                    >
                      <Text style={{ color: active ? '#fff' : theme.inkSoft, fontSize: 12, fontWeight: '700' }}>
                        {m.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {loading ? (
                <ActivityIndicator size="small" color={theme.accent} style={{ marginVertical: 26 }} />
              ) : (
                <FlatList
                  data={results}
                  keyExtractor={(item) => item.id}
                  style={{ maxHeight: 330 }}
                  renderItem={({ item }) => (
                    <View style={[styles.songRow, { borderBottomColor: theme.border }]}>
                      {item.artwork ? (
                        <Image source={{ uri: item.artwork }} style={styles.artwork} />
                      ) : (
                        <View style={[styles.artworkPlaceholder, { backgroundColor: theme.accentSoft }]}>
                          <Ionicons name="musical-note" size={18} color={theme.accentText} />
                        </View>
                      )}

                      <TouchableOpacity style={{ flex: 1 }} onPress={() => handleChooseSong(item)}>
                        <Text style={[styles.songTitle, { color: theme.ink }]} numberOfLines={1}>
                          {item.title}
                        </Text>
                        <Text style={{ color: theme.textMuted, fontSize: 12 }} numberOfLines={1}>
                          {item.artist}
                        </Text>
                      </TouchableOpacity>

                      {!!item.previewUrl && (
                        <TouchableOpacity onPress={() => toggleListPreview(item)} style={styles.playBtn}>
                          <Ionicons
                            name={playingId === item.id ? 'pause-circle' : 'play-circle-outline'}
                            size={28}
                            color={theme.accent}
                          />
                        </TouchableOpacity>
                      )}

                      <TouchableOpacity
                        style={[styles.addBtn, { backgroundColor: theme.primary }]}
                        onPress={() => handleChooseSong(item)}
                      >
                        <Text style={{ color: theme.primaryText || '#fff', fontSize: 12, fontWeight: '700' }}>
                          {allowTrim ? 'Select' : 'Add'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                />
              )}
            </>
          ) : (
            /* Step 2: By-Hand Instagram-Style Scrubber + Custom Duration Slider */
            <View>
              <View style={styles.header}>
                <TouchableOpacity
                  onPress={() => {
                    stopAudio();
                    setEditingSong(null);
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                >
                  <Ionicons name="arrow-back" size={20} color={theme.ink} />
                  <Text style={[styles.title, { color: theme.ink }]}>Cut Song Part</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    stopAudio();
                    setEditingSong(null);
                    onClose();
                  }}
                >
                  <Ionicons name="close" size={24} color={theme.ink} />
                </TouchableOpacity>
              </View>

              <View style={[styles.trimSongCard, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
                {editingSong.artwork ? (
                  <Image source={{ uri: editingSong.artwork }} style={styles.trimArtwork} />
                ) : (
                  <View style={[styles.trimArtwork, { backgroundColor: theme.accentSoft, alignItems: 'center', justifyContent: 'center' }]}>
                    <Ionicons name="musical-notes" size={24} color={theme.accent} />
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '800' }} numberOfLines={1}>
                    {editingSong.title}
                  </Text>
                  <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
                    {editingSong.artist} • {editingSong.isPreviewOnly ? '30s online preview' : `Full ${formatSec(trackTotalSec)}`}
                  </Text>
                  <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700', marginTop: 4 }}>
                    {formatSec(startSec)} – {formatSec(Math.min(trackTotalSec, startSec + clipSec))} ({clipSec}s)
                  </Text>
                </View>
                {!!editingSong.previewUrl && (
                  <TouchableOpacity
                    onPress={() =>
                      trimPlaying ? stopAudio() : playTrimSegment(editingSong, startSec, clipSec)
                    }
                  >
                    <Ionicons
                      name={trimPlaying ? 'pause-circle' : 'play-circle'}
                      size={40}
                      color={theme.accent}
                    />
                  </TouchableOpacity>
                )}
              </View>

              <View style={styles.sliderLabelRow}>
                <Text style={{ color: theme.inkSoft, fontSize: 12, fontWeight: '700' }}>
                  Drag waveform to choose start part
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                  {formatSec(startSec)} / {formatSec(trackTotalSec)}
                </Text>
              </View>

              {/* Draggable Waveform Timeline (By-Hand Scrubbing across entire track) */}
              <View
                style={[styles.waveWrap, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                onLayout={(ev) => {
                  waveWidthRef.current = ev.nativeEvent.layout.width;
                }}
                onTouchStart={(e) => handleWaveTouch(e, false)}
                onTouchMove={(e) => handleWaveTouch(e, false)}
                onTouchEnd={(e) => handleWaveTouch(e, true)}
              >
                {WAVE_HEIGHTS.map((h, barIdx) => {
                  const barSec = (barIdx / WAVE_HEIGHTS.length) * trackTotalSec;
                  const inWindow = barSec >= startSec && barSec <= startSec + clipSec;
                  const isHead =
                    trimPlaying &&
                    Math.abs(barSec - playheadSec) < trackTotalSec / WAVE_HEIGHTS.length;
                  return (
                    <View
                      key={barIdx}
                      pointerEvents="none"
                      style={[
                        styles.waveBar,
                        {
                          height: h,
                          backgroundColor: isHead
                            ? '#F59E0B'
                            : inWindow
                            ? theme.accent
                            : theme.border,
                        },
                      ]}
                    />
                  );
                })}
                <View
                  pointerEvents="none"
                  style={[styles.waveThumb, { left: `${Math.round(startFraction * 92)}%`, backgroundColor: theme.ink }]}
                />
              </View>

              {/* Draggable Clip Duration Bar (By-Hand Duration Selection: 5s - 60s) */}
              <View style={styles.sliderLabelRow}>
                <Text style={{ color: theme.inkSoft, fontSize: 12, fontWeight: '700' }}>
                  Drag to set clip duration
                </Text>
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '800' }}>
                  {clipSec} sec
                </Text>
              </View>

              <View
                style={[styles.durSliderTrack, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                onLayout={(ev) => {
                  durWidthRef.current = ev.nativeEvent.layout.width;
                }}
                onTouchStart={(e) => handleDurationTouch(e, false)}
                onTouchMove={(e) => handleDurationTouch(e, false)}
                onTouchEnd={(e) => handleDurationTouch(e, true)}
              >
                <View
                  pointerEvents="none"
                  style={[
                    styles.durSliderFill,
                    { width: `${Math.max(8, Math.round(clipFraction * 100))}%`, backgroundColor: theme.accent },
                  ]}
                />
              </View>

              <TouchableOpacity
                style={[styles.usePartBtn, { backgroundColor: theme.primary }]}
                onPress={confirmTrimmedSong}
              >
                <Ionicons name="checkmark-circle" size={19} color={theme.primaryText || '#fff'} />
                <Text style={{ color: theme.primaryText || '#fff', fontSize: 15, fontWeight: '800' }}>
                  Use This Song Part ({formatSec(startSec)} – {formatSec(Math.min(trackTotalSec, startSec + clipSec))})
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, maxHeight: '88%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 18, fontWeight: '800' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  searchInput: { flex: 1, paddingVertical: 10, paddingLeft: 8, fontSize: 14 },
  deviceSongBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  moodChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1 },
  songRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1 },
  artwork: { width: 44, height: 44, borderRadius: 8 },
  artworkPlaceholder: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  songTitle: { fontSize: 14, fontWeight: '700' },
  playBtn: { padding: 4 },
  addBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  trimSongCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  trimArtwork: { width: 54, height: 54, borderRadius: 10 },
  sliderLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  waveWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 64,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
    position: 'relative',
  },
  waveBar: { width: 4, borderRadius: 2 },
  waveThumb: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    width: 3,
    borderRadius: 2,
  },
  durSliderTrack: {
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 18,
    justifyContent: 'center',
  },
  durSliderFill: { height: '100%', borderRadius: 9 },
  usePartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
});
