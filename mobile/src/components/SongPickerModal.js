// HINGLISH SUMMARY (FE-A): Story, Post aur Profile ke liye Music Picker — song search, camera filter vibe ke hisab se song recommendations, aur Instagram-style single waveform trimmer.
// Ek time par sirf 1 song preview bajta hai (overlap nahi hota) aur user exact start second + clip duration trim kar sakta hai.

/**
 * @file SongPickerModal.js
 * @description Instagram-inspired music search, mood recommender, local MP3 uploader,
 * and interactive waveform segment trimmer.
 *
 * Layer / Owner: Mobile Shared Media Component (`src/components/SongPickerModal.js`).
 * Key Symbols:
 *   - `getFilterVibeQuery`: Maps the active camera/photo filter to a mood search query.
 *   - `formatSec`: Converts seconds into `M:SS` labels.
 *   - `SongPickerModal`: Dual-mode modal (Track Browser/Search + Fullscreen Waveform Clip Trimmer).
 *
 * Step-by-Step User & Audio Flow:
 *   1. On open, queries Audius (full streamable tracks 20s–10m) and iTunes Search API (30s previews)
 *      in parallel via `Promise.allSettled`, falling back to `OFFLINE_FALLBACK` if offline.
 *   2. Users can filter by mood chip, type a debounced search (320ms), or pick a local MP3/audio file
 *      via `DocumentPicker` and upload it to `/api/posts/audio`.
 *   3. Selecting a song with `allowTrim === true` enters the dark Instagram-style trimmer where users
 *      choose sticker style (`music_only` | `pill` | `card`), clip length (10/15/20/30s or synced video length),
 *      and drag across the 40-bar waveform to scrub `startSec` with a looping audio preview.
 *   4. Every async `createAudioPlayer` load checks `sessionNonceRef.current` to prevent overlapping audio.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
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

// Static fallback list shown if both Audius and iTunes APIs are unreachable offline
const OFFLINE_FALLBACK = [
  { id: 't1', title: 'Kesariya', artist: 'Arijit Singh', previewUrl: '', artwork: '', durationSec: 30, isFull: false },
  { id: 't2', title: 'Apna Bana Le', artist: 'Arijit Singh', previewUrl: '', artwork: '', durationSec: 30, isFull: false },
  { id: 't3', title: 'Husn', artist: 'Anuv Jain', previewUrl: '', artwork: '', durationSec: 30, isFull: false },
];

// Selectable music clip durations for photo stories/posts
const PHOTO_DURATION_OPTIONS = [10, 15, 20, 30];

// Decorative 40-bar waveform amplitudes used in the segment trimmer UI
const WAVE_HEIGHTS = [
  12, 22, 16, 30, 24, 34, 18, 28, 36, 26, 14, 32, 28, 20, 36, 30, 16, 26, 34, 24,
  18, 32, 28, 16, 30, 26, 34, 22, 18, 24, 30, 20, 26, 32, 22, 16, 28, 20, 14, 24,
];

/** Maps the active camera filter preset to a matching music vibe recommendation query. */
function getFilterVibeQuery(activeFilter = 'original') {
  switch (activeFilter) {
    case 'sunlit':
    case 'sunset':
    case 'weekday':
    case 'golden':
      return { tag: '✨ For Your Vibe', query: 'summer acoustic indie chill' };
    case 'moody':
    case 'noir':
    case 'midnight':
      return { tag: '✨ For Your Vibe', query: 'midnight rnb lofi chill' };
    case 'y2k':
    case 'vhs':
    case 'dior':
      return { tag: '✨ For Your Vibe', query: 'synthwave retro pop' };
    case 'peachskin':
    case 'paris':
    case 'doodle':
      return { tag: '✨ For Your Vibe', query: 'aesthetic dreamy indie' };
    default:
      return { tag: '✨ For Your Vibe', query: 'chill indie pop' };
  }
}

/** Formats a duration in seconds as `m:ss` (e.g. `1:05`). */
function formatSec(sec) {
  const total = Math.max(0, Math.round(sec));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * Music browser & segment trimmer modal used by CameraScreen and ProfileScreen.
 */
export default function SongPickerModal({
  visible,
  onClose,
  onSelect,
  allowTrim = true,
  activeFilter = 'original',
  isVideo = false,
  videoDurationSec = 0,
}) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  // Browser & search state
  const [query, setQuery] = useState('');
  const [activeMood, setActiveMood] = useState('✨ For Your Vibe');
  const [results, setResults] = useState(OFFLINE_FALLBACK);
  const [loading, setLoading] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [playingId, setPlayingId] = useState(null);

  // Single Unified Instagram-Style Waveform Scrubber state
  const [editingSong, setEditingSong] = useState(null);
  const [trackTotalSec, setTrackTotalSec] = useState(180);
  const [startSec, setStartSec] = useState(0);
  const [clipSec, setClipSec] = useState(30);
  const [cardStyle, setCardStyle] = useState('pill'); // 'music_only' | 'card' | 'pill'
  const [trimPlaying, setTrimPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);

  // Mutable refs for waveform width measurement, active player tracking, and async cancellation
  const waveWidthRef = useRef(300);
  const activePlayersRef = useRef(new Set());
  const sessionNonceRef = useRef(0);
  const loopTimerRef = useRef(null);
  const scrubThrottleRef = useRef(0);
  const searchDebounceRef = useRef(null);

  // Mood filter pills dynamically led by the active photo filter's vibe
  const moodChips = useMemo(() => {
    const vibe = getFilterVibeQuery(activeFilter);
    return [
      { label: vibe.tag, query: vibe.query },
      { label: 'Trending', query: '' },
      { label: 'Bollywood', query: 'bollywood hindi' },
      { label: 'Lo-fi', query: 'lofi chill' },
      { label: 'Punjabi', query: 'punjabi' },
      { label: 'Romantic', query: 'romantic acoustic' },
    ];
  }, [activeFilter]);

  /** Immediately halts and disposes all active `expo-audio` players and loop intervals. */
  function stopAudio() {
    sessionNonceRef.current += 1;
    if (loopTimerRef.current) {
      clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    for (const p of activePlayersRef.current) {
      try {
        p.pause();
      } catch {}
      try {
        p.remove();
      } catch {}
    }
    activePlayersRef.current.clear();
    setPlayingId(null);
    setTrimPlaying(false);
  }

  /**
   * Queries Audius (full streamable tracks) and iTunes Search (30s previews) in parallel.
   * Falls back to `OFFLINE_FALLBACK` if no playable results are returned.
   */
  async function fetchTracks(searchTerm) {
    try {
      setLoading(true);
      const audiusUrl = searchTerm
        ? `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(searchTerm)}&app_name=CircleSpace&limit=28`
        : `https://api.audius.co/v1/tracks/trending?app_name=CircleSpace&limit=28`;

      const [audiusRes, itunesRes] = await Promise.allSettled([
        fetch(audiusUrl).then((r) => r.json()),
        searchTerm
          ? fetch(
              `https://itunes.apple.com/search?term=${encodeURIComponent(searchTerm)}&media=music&limit=20`
            ).then((r) => r.json())
          : fetch(
              `https://itunes.apple.com/search?term=${encodeURIComponent('top hits bollywood pop')}&media=music&limit=12`
            ).then((r) => r.json()),
      ]);

      const combined = [];

      if (audiusRes.status === 'fulfilled' && Array.isArray(audiusRes.value?.data)) {
        for (const t of audiusRes.value.data) {
          if (!t?.id || !t?.title) continue;
          const dur = Math.round(Number(t.duration || 180));
          // Keep normal full songs (20s - 10min) cleanly editable
          if (dur < 20 || dur > 600) continue;
          combined.push({
            id: `aud_${t.id}`,
            title: t.title,
            artist: t.user?.name || t.user?.handle || 'Artist',
            previewUrl: `https://api.audius.co/v1/tracks/${t.id}/stream?app_name=CircleSpace`,
            artwork: t.artwork?.['150x150'] || t.artwork?.['480x480'] || '',
            durationSec: dur,
            isFull: dur > 35,
          });
          if (combined.length >= 25) break;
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

  // Fetch default mood tracks whenever the modal opens without an active search query
  useEffect(() => {
    if (!visible) {
      stopAudio();
      setEditingSong(null);
      return;
    }
    if (!query.trim()) {
      const mood = moodChips.find((m) => m.label === activeMood) || moodChips[0];
      fetchTracks(mood.query);
    }
  }, [visible, moodChips]);

  // Clean up search debounce timer and audio players on unmount
  useEffect(() => {
    return () => {
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
      stopAudio();
    };
  }, []);

  /** Debounces search input (320ms) before querying Audius/iTunes APIs. */
  function handleSearchChange(text) {
    setQuery(text);
    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    searchDebounceRef.current = setTimeout(() => {
      if (!text.trim()) {
        const mood = moodChips.find((m) => m.label === activeMood) || moodChips[0];
        fetchTracks(mood.query);
      } else {
        fetchTracks(text.trim());
      }
    }, 320);
  }

  /** Switches active mood chip and clears custom search input. */
  function selectMood(mood) {
    setActiveMood(mood.label);
    setQuery('');
    fetchTracks(mood.query);
  }

  /** Plays or pauses a quick track preview directly inside the track list. */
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
        } catch {}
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

  /**
   * Plays and loops `[targetStart, targetStart + targetLen]` for the waveform trimmer,
   * updating `playheadSec` every 180ms and calibrating `trackTotalSec` once real duration loads.
   */
  async function playTrimSegment(songObj, targetStart, targetLen) {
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
        } catch {}
        return;
      }

      activePlayersRef.current.add(player);
      if (targetStart > 0 && typeof player.seekTo === 'function') {
        player.seekTo(targetStart);
      }
      player.play();

      const targetEnd = targetStart + targetLen;
      loopTimerRef.current = setInterval(() => {
        if (sessionNonceRef.current !== myNonce) return;
        const realDur = Number(player.duration || 0);
        const cappedTotal = realDur > 3 ? Math.min(600, Math.round(realDur)) : trackTotalSec;
        if (realDur > 3 && Math.abs(cappedTotal - trackTotalSec) >= 2) {
          setTrackTotalSec(cappedTotal);
        }
        const safeEnd = Math.min(cappedTotal, targetEnd);
        const cur = Number(player.currentTime || 0);
        setPlayheadSec(cur);
        if (cur >= safeEnd || (cappedTotal > 1 && cur >= cappedTotal - 0.35)) {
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

  /** Opens device file picker for `audio/*`, uploads to `/api/posts/audio`, and launches trimmer. */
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

  /** Selects a song immediately (if `!allowTrim`) or opens the waveform segment trimmer. */
  function handleChooseSong(song) {
    stopAudio();
    const total = Math.max(10, Math.min(600, song.durationSec || 30));
    const initLen =
      isVideo && videoDurationSec > 0
        ? Math.max(5, Math.min(total, Math.round(videoDurationSec)))
        : Math.min(30, total);
    if (!allowTrim) {
      onSelect({
        label: `${song.title} — ${song.artist}`,
        title: song.title,
        artist: song.artist,
        artwork: song.artwork || '',
        cardStyle,
        previewUrl: song.previewUrl || '',
        startSec: 0,
        durationSec: initLen,
      });
      onClose();
      return;
    }
    setEditingSong(song);
    setTrackTotalSec(total);
    setStartSec(0);
    setClipSec(initLen);
    setPlayheadSec(0);
    if (song.previewUrl) {
      playTrimSegment(song, 0, initLen);
    }
  }

  /** Clamps `[nextStart, nextLen]` inside `[0, trackTotalSec]` and throttles audio re-seeks to 200ms. */
  function slideWindow(nextStart, nextLen, shouldPlay = false) {
    const safeLen = Math.max(5, Math.min(trackTotalSec, nextLen));
    const maxStart = Math.max(0, trackTotalSec - safeLen);
    const s = Math.max(0, Math.min(maxStart, Math.round(nextStart)));
    setStartSec(s);
    setClipSec(safeLen);

    if (shouldPlay && editingSong?.previewUrl) {
      const now = Date.now();
      if (now - scrubThrottleRef.current > 200) {
        scrubThrottleRef.current = now;
        playTrimSegment(editingSong, s, safeLen);
      }
    }
  }

  /** Converts touch `locationX` on the waveform track into a normalized `startSec` offset. */
  function handleWaveTouch(e, isFinal = false) {
    const x = e?.nativeEvent?.locationX;
    if (typeof x !== 'number' || waveWidthRef.current <= 0) return;
    const ratio = Math.max(0, Math.min(1, x / waveWidthRef.current));
    const maxStart = Math.max(0, trackTotalSec - clipSec);
    slideWindow(Math.round(ratio * maxStart), clipSec, isFinal);
  }

  /** Cycles clip length through `10s -> 15s -> 20s -> 30s` (or locks to video duration). */
  function cycleClipDuration() {
    if (isVideo && videoDurationSec > 0) {
      const synced = Math.max(5, Math.min(trackTotalSec, Math.round(videoDurationSec)));
      slideWindow(startSec, synced, true);
      Alert.alert('Synced to Video', `Music matches your video length (${synced}s).`);
      return;
    }
    const allowed = PHOTO_DURATION_OPTIONS.filter((d) => d <= trackTotalSec);
    const list = allowed.length ? allowed : [Math.min(30, trackTotalSec)];
    const idx = list.indexOf(clipSec);
    const nextLen = list[(idx + 1) % list.length];
    slideWindow(startSec, nextLen, true);
  }

  /** Emits the trimmed song selection (`startSec`, `durationSec`, `cardStyle`) back to the caller. */
  function confirmTrimmedSong() {
    if (!editingSong) return;
    stopAudio();
    onSelect({
      label: `${editingSong.title} — ${editingSong.artist}`,
      title: editingSong.title,
      artist: editingSong.artist,
      artwork: editingSong.artwork || '',
      cardStyle,
      previewUrl: editingSong.previewUrl || '',
      startSec,
      durationSec: clipSec,
    });
    setEditingSong(null);
    onClose();
  }

  // Precompute waveform selection window coordinates as CSS percentages
  const endSec = Math.min(trackTotalSec, startSec + clipSec);
  const windowLeftPct = trackTotalSec > 0 ? Math.min(82, (startSec / trackTotalSec) * 100) : 0;
  const windowWidthPct = trackTotalSec > 0 ? Math.max(14, Math.min(100 - windowLeftPct, (clipSec / trackTotalSec) * 100)) : 25;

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
            editingSong ? styles.igSheet : styles.sheet,
            !editingSong && { backgroundColor: theme.surface },
            { paddingBottom: Math.max(insets.bottom, 20) },
          ]}
        >
          {!editingSong ? (
            /* Track Browser View: Search Bar, Device MP3 Picker, Mood Chips & Results List */
            <>
              <View style={styles.header}>
                <Text style={[styles.title, { color: theme.ink }]}>Music Recommendations</Text>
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
                  placeholder="Search songs (Audius full tracks & global previews)..."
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

              <Text style={{ color: theme.textMuted, fontSize: 10.5, marginBottom: 8 }}>
                {isVideo && videoDurationSec > 0
                  ? `Video mode: Music syncs for your full video (${videoDurationSec}s).`
                  : 'Photo mode: Up to 30s clip. Green = Full track; Apple hits = 30s preview; or pick any MP3 below.'}
              </Text>

              <TouchableOpacity
                style={[styles.deviceSongBtn, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
                onPress={pickFullSongFromPhone}
                disabled={uploadingAudio}
              >
                <Ionicons name="folder-open-outline" size={17} color={theme.accentText} />
                <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: '700', flex: 1 }}>
                  {uploadingAudio ? 'Uploading song...' : 'Pick Song from Phone (MP3 / Audio)'}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={theme.accentText} />
              </TouchableOpacity>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, marginBottom: 10 }}
              >
                {moodChips.map((m) => {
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
                              {item.isFull ? `Full · ${formatSec(item.durationSec)}` : `${formatSec(item.durationSec)} Preview`}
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
                          {allowTrim ? 'Use' : 'Add'}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                />
              )}
            </>
          ) : (
            /* Instagram-Inspired Single-Bar Music Trimmer (like uploaded screenshots) */
            <View style={{ flex: 1, justifyContent: 'space-between' }}>
              <View style={styles.igTopBar}>
                <TouchableOpacity
                  onPress={() => {
                    stopAudio();
                    setEditingSong(null);
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 16, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>

                <View style={styles.igStyleRow}>
                  {[
                    { id: 'music_only', icon: 'ban-outline' },
                    { id: 'pill', icon: 'card-outline' },
                    { id: 'card', icon: 'albums-outline' },
                  ].map((opt) => (
                    <TouchableOpacity
                      key={opt.id}
                      onPress={() => setCardStyle(opt.id)}
                      style={[
                        styles.igStyleBtn,
                        cardStyle === opt.id && { backgroundColor: '#fff' },
                      ]}
                    >
                      <Ionicons
                        name={opt.icon}
                        size={17}
                        color={cardStyle === opt.id ? '#111' : '#fff'}
                      />
                    </TouchableOpacity>
                  ))}
                </View>

                <TouchableOpacity onPress={confirmTrimmedSong} style={styles.igConfirmBtn}>
                  <Ionicons name="checkmark" size={22} color="#111" />
                </TouchableOpacity>
              </View>

              {/* Center Live Instagram Song Sticker Preview */}
              <View style={styles.igCenterPreview}>
                {cardStyle === 'music_only' ? (
                  <View style={{ alignItems: 'center', gap: 6 }}>
                    <Text style={{ color: '#fff', fontSize: 18, fontWeight: '800' }}>Music only</Text>
                    <Text style={{ color: 'rgba(255,255,255,0.65)', fontSize: 13 }}>
                      {editingSong.title} • {editingSong.artist}
                    </Text>
                  </View>
                ) : cardStyle === 'card' ? (
                  <View style={styles.igSquareCard}>
                    {editingSong.artwork ? (
                      <Image source={{ uri: editingSong.artwork }} style={styles.igSquareArt} />
                    ) : (
                      <View style={[styles.igSquareArt, { backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' }]}>
                        <Ionicons name="musical-notes" size={44} color="#fff" />
                      </View>
                    )}
                    <Text style={{ color: '#fff', fontSize: 16, fontWeight: '800', marginTop: 10 }} numberOfLines={1}>
                      {editingSong.title}
                    </Text>
                    <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 13 }} numberOfLines={1}>
                      {editingSong.artist}
                    </Text>
                  </View>
                ) : (
                  <View style={styles.igWhitePillCard}>
                    {editingSong.artwork ? (
                      <Image source={{ uri: editingSong.artwork }} style={styles.igPillArt} />
                    ) : (
                      <View style={[styles.igPillArt, { backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' }]}>
                        <Ionicons name="musical-notes" size={22} color="#fff" />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: '#111', fontSize: 14, fontWeight: '800' }} numberOfLines={1}>
                        {editingSong.title}
                      </Text>
                      <Text style={{ color: '#475569', fontSize: 12 }} numberOfLines={1}>
                        {editingSong.artist}
                      </Text>
                    </View>
                  </View>
                )}
              </View>

              {/* Bottom Single Scrubber + Clip Length Pill + Play Toggle */}
              <View style={{ gap: 14 }}>
                <View style={styles.igControlsRow}>
                  <TouchableOpacity onPress={cycleClipDuration} style={styles.igDurCircle}>
                    <Text style={{ color: '#fff', fontSize: 13, fontWeight: '900' }}>{clipSec}</Text>
                  </TouchableOpacity>

                  <View style={{ alignItems: 'center' }}>
                    <Text style={{ color: '#fff', fontSize: 13, fontWeight: '800' }}>
                      {formatSec(startSec)} – {formatSec(endSec)}
                    </Text>
                    <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11 }}>
                      Drag waveform to slide ({clipSec}s clip)
                    </Text>
                  </View>

                  {editingSong.previewUrl ? (
                    <TouchableOpacity
                      onPress={() =>
                        trimPlaying ? stopAudio() : playTrimSegment(editingSong, startSec, clipSec)
                      }
                      style={styles.igPlayStopCircle}
                    >
                      <Ionicons
                        name={trimPlaying ? 'stop' : 'play'}
                        size={18}
                        color="#111"
                      />
                    </TouchableOpacity>
                  ) : (
                    <View style={{ width: 38 }} />
                  )}
                </View>

                {/* Single Unified Instagram Waveform Slider */}
                <View
                  style={styles.igWaveTrack}
                  onLayout={(ev) => {
                    waveWidthRef.current = ev.nativeEvent.layout.width;
                  }}
                  onTouchStart={(e) => handleWaveTouch(e, false)}
                  onTouchMove={(e) => handleWaveTouch(e, false)}
                  onTouchEnd={(e) => handleWaveTouch(e, true)}
                >
                  {/* Highlighted Gradient Window Overlay */}
                  <View
                    pointerEvents="none"
                    style={[
                      styles.igWindowFrame,
                      {
                        left: `${windowLeftPct}%`,
                        width: `${windowWidthPct}%`,
                      },
                    ]}
                  />

                  {WAVE_HEIGHTS.map((h, barIdx) => {
                    const barSec = (barIdx / WAVE_HEIGHTS.length) * trackTotalSec;
                    const inWin = barSec >= startSec && barSec <= endSec;
                    const isHead =
                      trimPlaying &&
                      Math.abs(barSec - playheadSec) < trackTotalSec / WAVE_HEIGHTS.length;
                    return (
                      <View
                        key={barIdx}
                        pointerEvents="none"
                        style={[
                          styles.igWaveBar,
                          {
                            height: h,
                            backgroundColor: isHead
                              ? '#FDE047'
                              : inWin
                              ? '#FFFFFF'
                              : 'rgba(255,255,255,0.28)',
                          },
                        ]}
                      />
                    );
                  })}
                </View>
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, maxHeight: '90%' },
  igSheet: {
    flex: 1,
    backgroundColor: 'rgba(12,12,18,0.96)',
    paddingHorizontal: 18,
    paddingTop: 52,
  },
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
  igTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  igStyleRow: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: 'rgba(255,255,255,0.12)',
    padding: 5,
    borderRadius: 20,
  },
  igStyleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  igConfirmBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  igCenterPreview: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  igSquareCard: {
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    padding: 16,
    borderRadius: 18,
    width: 220,
  },
  igSquareArt: { width: 148, height: 148, borderRadius: 14 },
  igWhitePillCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    width: 245,
  },
  igPillArt: { width: 46, height: 46, borderRadius: 8 },
  igControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 6,
  },
  igDurCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  igPlayStopCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  igWaveTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 64,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.08)',
    position: 'relative',
    overflow: 'hidden',
  },
  igWindowFrame: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    borderRadius: 12,
    borderWidth: 2.5,
    borderColor: '#EC4899',
    backgroundColor: 'rgba(245, 158, 11, 0.25)',
  },
  igWaveBar: { width: 4, borderRadius: 2, zIndex: 2 },
});
