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
  { id: 't1', title: 'Kesariya', artist: 'Arijit Singh', previewUrl: '', artwork: '', durationSec: 30, isFull: false },
  { id: 't2', title: 'Apna Bana Le', artist: 'Arijit Singh', previewUrl: '', artwork: '', durationSec: 30, isFull: false },
  { id: 't3', title: 'Husn', artist: 'Anuv Jain', previewUrl: '', artwork: '', durationSec: 30, isFull: false },
];

const MOOD_CHIPS = [
  { label: 'Trending', query: '' },
  { label: 'Bollywood', query: 'bollywood hindi' },
  { label: 'Lo-fi', query: 'lofi chill' },
  { label: 'Punjabi', query: 'punjabi' },
  { label: 'Electronic', query: 'electronic vibes' },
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

  // Step 2: Instagram-style Front (Start) & Back (End) Song Trimmer
  const [editingSong, setEditingSong] = useState(null);
  const [trackTotalSec, setTrackTotalSec] = useState(180);
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(30);
  const [trimPlaying, setTrimPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);

  const waveWidthRef = useRef(280);
  const startBarWidthRef = useRef(280);
  const endBarWidthRef = useRef(280);
  const activePlayersRef = useRef(new Set());
  const sessionNonceRef = useRef(0);
  const loopTimerRef = useRef(null);
  const scrubThrottleRef = useRef(0);
  const searchDebounceRef = useRef(null);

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

  async function fetchTracks(searchTerm) {
    try {
      setLoading(true);
      const audiusUrl = searchTerm
        ? `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(searchTerm)}&app_name=CircleSpace`
        : `https://api.audius.co/v1/tracks/trending?app_name=CircleSpace&limit=18`;

      const [audiusRes, itunesRes] = await Promise.allSettled([
        fetch(audiusUrl).then((r) => r.json()),
        searchTerm
          ? fetch(
              `https://itunes.apple.com/search?term=${encodeURIComponent(searchTerm)}&media=music&limit=10`
            ).then((r) => r.json())
          : Promise.resolve({ results: [] }),
      ]);

      const combined = [];

      if (audiusRes.status === 'fulfilled' && Array.isArray(audiusRes.value?.data)) {
        for (const t of audiusRes.value.data.slice(0, 16)) {
          if (!t?.id || !t?.title) continue;
          const dur = Math.max(15, Number(t.duration || 180));
          combined.push({
            id: `aud_${t.id}`,
            title: t.title,
            artist: t.user?.name || t.user?.handle || 'Artist',
            previewUrl: `https://api.audius.co/v1/tracks/${t.id}/stream?app_name=CircleSpace`,
            artwork: t.artwork?.['150x150'] || t.artwork?.['480x480'] || '',
            durationSec: dur,
            isFull: dur > 35,
          });
        }
      }

      if (itunesRes.status === 'fulfilled' && Array.isArray(itunesRes.value?.results)) {
        for (const r of itunesRes.value.results) {
          if (!r?.trackName || !r?.previewUrl) continue;
          combined.push({
            id: `itu_${r.trackId}`,
            title: r.trackName,
            artist: r.artistName || 'Artist',
            previewUrl: r.previewUrl,
            artwork: r.artworkUrl100 || '',
            durationSec: 30,
            isFull: false,
          });
        }
      }

      setResults(combined.length > 0 ? combined : OFFLINE_FALLBACK);
    } catch {
      setResults(OFFLINE_FALLBACK);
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
      const mood = MOOD_CHIPS.find((m) => m.label === activeMood) || MOOD_CHIPS[0];
      fetchTracks(mood.query);
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      stopAudio();
    };
  }, []);

  function handleSearchChange(text) {
    setQuery(text);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      if (!text.trim()) {
        const mood = MOOD_CHIPS.find((m) => m.label === activeMood) || MOOD_CHIPS[0];
        fetchTracks(mood.query);
      } else {
        fetchTracks(text.trim());
      }
    }, 320);
  }

  function selectMood(mood) {
    setActiveMood(mood.label);
    setQuery('');
    fetchTracks(mood.query);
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
      if (sessionNonceRef.current === myNonce) stopAudio();
    }
  }

  async function playTrimSegment(songObj, targetStart, targetEnd) {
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
        const total = realDur > 3 ? Math.round(realDur) : trackTotalSec;
        if (realDur > 3 && Math.abs(total - trackTotalSec) >= 2) {
          setTrackTotalSec(total);
        }
        const safeEnd = Math.min(total, targetEnd);
        const cur = Number(player.currentTime || 0);
        setPlayheadSec(cur);
        if (cur >= safeEnd || (total > 1 && cur >= total - 0.35)) {
          if (typeof player.seekTo === 'function') {
            player.seekTo(targetStart);
          }
          player.play();
          setPlayheadSec(targetStart);
        }
      }, 180);
    } catch {
      if (sessionNonceRef.current === myNonce) setTrimPlaying(false);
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
      handleChooseSong({
        id: `local_${Date.now()}`,
        title: cleanTitle,
        artist: 'Full Device Track',
        previewUrl: uploaded.audioUrl,
        artwork: '',
        durationSec: 210,
        isFull: true,
      });
    } catch (err) {
      Alert.alert('Audio Upload Error', err.message);
    } finally {
      setUploadingAudio(false);
    }
  }

  function handleChooseSong(song) {
    stopAudio();
    const total = Math.max(10, song.durationSec || 30);
    const defaultClip = Math.min(30, total);
    if (!allowTrim) {
      onSelect({
        label: `${song.title} — ${song.artist}`,
        previewUrl: song.previewUrl || '',
        startSec: 0,
        durationSec: defaultClip,
      });
      onClose();
      return;
    }
    setEditingSong(song);
    setTrackTotalSec(total);
    setStartSec(0);
    setEndSec(defaultClip);
    setPlayheadSec(0);
    if (song.previewUrl) {
      playTrimSegment(song, 0, defaultClip);
    }
  }

  function applyRange(nextStart, nextEnd, shouldPlay = false) {
    const s = Math.max(0, Math.min(trackTotalSec - 5, Math.round(nextStart)));
    const maxAllowedEnd = Math.min(trackTotalSec, s + 90);
    const e = Math.max(s + 5, Math.min(maxAllowedEnd, Math.round(nextEnd)));

    setStartSec(s);
    setEndSec(e);

    if (shouldPlay && editingSong?.previewUrl) {
      const now = Date.now();
      if (now - scrubThrottleRef.current > 220) {
        scrubThrottleRef.current = now;
        playTrimSegment(editingSong, s, e);
      }
    }
  }

  function handleWaveWindowTouch(e, isFinal = false) {
    const x = e?.nativeEvent?.locationX;
    if (typeof x !== 'number' || waveWidthRef.current <= 0) return;
    const curLen = Math.max(5, Math.min(90, endSec - startSec));
    const ratio = Math.max(0, Math.min(1, x / waveWidthRef.current));
    const maxStart = Math.max(0, trackTotalSec - curLen);
    const nextStart = Math.round(ratio * maxStart);
    applyRange(nextStart, nextStart + curLen, isFinal);
  }

  function handleStartBarTouch(e, isFinal = false) {
    const x = e?.nativeEvent?.locationX;
    if (typeof x !== 'number' || startBarWidthRef.current <= 0) return;
    const ratio = Math.max(0, Math.min(1, x / startBarWidthRef.current));
    const targetStart = Math.round(ratio * Math.max(0, endSec - 5));
    applyRange(targetStart, endSec, isFinal);
  }

  function handleEndBarTouch(e, isFinal = false) {
    const x = e?.nativeEvent?.locationX;
    if (typeof x !== 'number' || endBarWidthRef.current <= 0) return;
    const ratio = Math.max(0, Math.min(1, x / endBarWidthRef.current));
    const minEnd = startSec + 5;
    const maxEnd = Math.min(trackTotalSec, startSec + 90);
    const targetEnd = Math.round(minEnd + ratio * Math.max(0, maxEnd - minEnd));
    applyRange(startSec, targetEnd, isFinal);
  }

  function confirmTrimmedSong() {
    if (!editingSong) return;
    const clipSec = Math.max(5, endSec - startSec);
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

  const clipLen = Math.max(5, endSec - startSec);
  const startSliderPct = endSec > 5 ? Math.min(100, Math.round((startSec / (endSec - 5)) * 100)) : 0;
  const maxEndSpan = Math.max(1, Math.min(trackTotalSec, startSec + 90) - (startSec + 5));
  const endSliderPct = Math.min(100, Math.max(8, Math.round(((endSec - (startSec + 5)) / maxEndSpan) * 100)));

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
                  placeholder="Search songs (full tracks + previews)..."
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
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                          <Text style={{ color: theme.textMuted, fontSize: 12, flexShrink: 1 }} numberOfLines={1}>
                            {item.artist}
                          </Text>
                          <View
                            style={{
                              backgroundColor: item.isFull ? 'rgba(22,163,74,0.18)' : theme.surfaceMuted,
                              paddingHorizontal: 6,
                              paddingVertical: 1,
                              borderRadius: 6,
                            }}
                          >
                            <Text
                              style={{
                                color: item.isFull ? '#22C55E' : theme.textMuted,
                                fontSize: 10,
                                fontWeight: '700',
                              }}
                            >
                              {item.isFull ? `Full ${formatSec(item.durationSec)}` : `${item.durationSec}s`}
                            </Text>
                          </View>
                        </View>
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
                          {allowTrim ? 'Cut' : 'Add'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                />
              )}
            </>
          ) : (
            /* Step 2: Instagram-Style Front (Start) + Back (End) Song Trimmer */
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
                  <Text style={[styles.title, { color: theme.ink }]}>Cut Song (Start & End)</Text>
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
                    {editingSong.artist} • Total {formatSec(trackTotalSec)}
                  </Text>
                  <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '800', marginTop: 4 }}>
                    Selected: {formatSec(startSec)} → {formatSec(endSec)} ({clipLen}s)
                  </Text>
                </View>
                {!!editingSong.previewUrl && (
                  <TouchableOpacity
                    onPress={() =>
                      trimPlaying ? stopAudio() : playTrimSegment(editingSong, startSec, endSec)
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
                  Full Song Waveform (drag to slide clip)
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                  {formatSec(playheadSec)} / {formatSec(trackTotalSec)}
                </Text>
              </View>

              {/* Draggable Waveform Window */}
              <View
                style={[styles.waveWrap, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                onLayout={(ev) => {
                  waveWidthRef.current = ev.nativeEvent.layout.width;
                }}
                onTouchStart={(e) => handleWaveWindowTouch(e, false)}
                onTouchMove={(e) => handleWaveWindowTouch(e, false)}
                onTouchEnd={(e) => handleWaveWindowTouch(e, true)}
              >
                {WAVE_HEIGHTS.map((h, barIdx) => {
                  const barSec = (barIdx / WAVE_HEIGHTS.length) * trackTotalSec;
                  const inWindow = barSec >= startSec && barSec <= endSec;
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
              </View>

              {/* Front Trim Slider (Start Time) */}
              <View style={styles.sliderLabelRow}>
                <Text style={{ color: theme.inkSoft, fontSize: 12, fontWeight: '700' }}>
                  Start From (Aage se cut)
                </Text>
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '800' }}>
                  {formatSec(startSec)}
                </Text>
              </View>
              <View
                style={[styles.durSliderTrack, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                onLayout={(ev) => {
                  startBarWidthRef.current = ev.nativeEvent.layout.width;
                }}
                onTouchStart={(e) => handleStartBarTouch(e, false)}
                onTouchMove={(e) => handleStartBarTouch(e, false)}
                onTouchEnd={(e) => handleStartBarTouch(e, true)}
              >
                <View
                  pointerEvents="none"
                  style={[
                    styles.durSliderFill,
                    { width: `${Math.max(4, startSliderPct)}%`, backgroundColor: theme.accent },
                  ]}
                />
              </View>

              {/* Back Trim Slider (End Time / Length) */}
              <View style={styles.sliderLabelRow}>
                <Text style={{ color: theme.inkSoft, fontSize: 12, fontWeight: '700' }}>
                  End At (Peeche se cut)
                </Text>
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '800' }}>
                  {formatSec(endSec)} ({clipLen}s)
                </Text>
              </View>
              <View
                style={[styles.durSliderTrack, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                onLayout={(ev) => {
                  endBarWidthRef.current = ev.nativeEvent.layout.width;
                }}
                onTouchStart={(e) => handleEndBarTouch(e, false)}
                onTouchMove={(e) => handleEndBarTouch(e, false)}
                onTouchEnd={(e) => handleEndBarTouch(e, true)}
              >
                <View
                  pointerEvents="none"
                  style={[
                    styles.durSliderFill,
                    { width: `${endSliderPct}%`, backgroundColor: '#10B981' },
                  ]}
                />
              </View>

              <TouchableOpacity
                style={[styles.usePartBtn, { backgroundColor: theme.primary }]}
                onPress={confirmTrimmedSong}
              >
                <Ionicons name="checkmark-circle" size={19} color={theme.primaryText || '#fff'} />
                <Text style={{ color: theme.primaryText || '#fff', fontSize: 15, fontWeight: '800' }}>
                  Use Song ({formatSec(startSec)} – {formatSec(endSec)} • {clipLen}s)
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
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, maxHeight: '90%' },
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
    marginBottom: 12,
  },
  trimArtwork: { width: 54, height: 54, borderRadius: 10 },
  sliderLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },
  waveWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 58,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  waveBar: { width: 4, borderRadius: 2 },
  durSliderTrack: {
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    overflow: 'hidden',
    marginBottom: 12,
    justifyContent: 'center',
  },
  durSliderFill: { height: '100%', borderRadius: 8 },
  usePartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 4,
  },
});
