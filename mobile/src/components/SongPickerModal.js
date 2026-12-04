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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useTheme } from '../context/ThemeContext';

const OFFLINE_FALLBACK = [
  { id: 't1', title: 'Kesariya', artist: 'Arijit Singh', previewUrl: '', artwork: '' },
  { id: 't2', title: 'Apna Bana Le', artist: 'Arijit Singh', previewUrl: '', artwork: '' },
  { id: 't3', title: 'Husn', artist: 'Anuv Jain', previewUrl: '', artwork: '' },
  { id: 't4', title: 'Night Changes', artist: 'One Direction', previewUrl: '', artwork: '' },
  { id: 't5', title: 'Blinding Lights', artist: 'The Weeknd', previewUrl: '', artwork: '' },
  { id: 't6', title: 'Yellow', artist: 'Coldplay', previewUrl: '', artwork: '' },
];

const MOOD_CHIPS = [
  { label: 'Trending', term: 'arijit singh bollywood hits' },
  { label: 'Punjabi', term: 'diljit dosanjh ap dhillon' },
  { label: 'Lo-fi', term: 'lofi chill hindi' },
  { label: 'English', term: 'the weeknd coldplay hits' },
  { label: 'Party', term: 'badshah bollywood dance' },
];

const WAVE_HEIGHTS = [14, 22, 18, 30, 24, 34, 20, 28, 36, 26, 16, 32, 28, 22, 36, 30, 18, 26, 34, 24, 20, 32, 28, 16, 30, 26, 34, 22, 18, 24];

function formatSec(sec) {
  const s = Math.max(0, Math.round(sec));
  return `0:${s < 10 ? '0' : ''}${s}`;
}

export default function SongPickerModal({ visible, onClose, onSelect, allowTrim = true }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [activeMood, setActiveMood] = useState('Trending');
  const [results, setResults] = useState(OFFLINE_FALLBACK);
  const [loading, setLoading] = useState(false);
  const [playingId, setPlayingId] = useState(null);

  // Step 2: Song Segment / Part Editor
  const [editingSong, setEditingSong] = useState(null);
  const [startSec, setStartSec] = useState(0);
  const [clipSec, setClipSec] = useState(15);
  const [trimPlaying, setTrimPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);

  const playerRef = useRef(null);
  const loopTimerRef = useRef(null);

  function stopAudio() {
    if (loopTimerRef.current) {
      clearInterval(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    if (playerRef.current) {
      playerRef.current.remove();
      playerRef.current = null;
    }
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
        }));
      if (mapped.length > 0) {
        setResults(mapped);
      } else {
        setResults(OFFLINE_FALLBACK);
      }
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
    try {
      stopAudio();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const player = createAudioPlayer(song.previewUrl);
      playerRef.current = player;
      setPlayingId(song.id);
      player.addListener('playbackStatusUpdate', (st) => {
        if (st.didJustFinish) setPlayingId(null);
      });
      player.play();
    } catch {
      setPlayingId(null);
    }
  }

  async function playTrimSegment(songObj, targetStart, targetClip) {
    if (!songObj?.previewUrl) return;
    try {
      stopAudio();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const player = createAudioPlayer(songObj.previewUrl);
      playerRef.current = player;
      setTrimPlaying(true);
      setPlayheadSec(targetStart);
      if (targetStart > 0 && typeof player.seekTo === 'function') {
        player.seekTo(targetStart);
      }
      player.play();

      const endAt = Math.min(30, targetStart + targetClip);
      loopTimerRef.current = setInterval(() => {
        if (!playerRef.current) return;
        const cur = Number(playerRef.current.currentTime || 0);
        setPlayheadSec(cur);
        if (cur >= endAt || cur >= 29.6) {
          if (typeof playerRef.current.seekTo === 'function') {
            playerRef.current.seekTo(targetStart);
          }
          playerRef.current.play();
          setPlayheadSec(targetStart);
        }
      }, 200);
    } catch {
      setTrimPlaying(false);
    }
  }

  function handleChooseSong(song) {
    stopAudio();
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
    setStartSec(0);
    setClipSec(15);
    setPlayheadSec(0);
    if (song.previewUrl) {
      playTrimSegment(song, 0, 15);
    }
  }

  function updateTrimWindow(nextStart, nextClip = clipSec) {
    const maxStart = Math.max(0, 30 - nextClip);
    const clampedStart = Math.max(0, Math.min(maxStart, nextStart));
    setStartSec(clampedStart);
    setClipSec(nextClip);
    if (editingSong?.previewUrl) {
      playTrimSegment(editingSong, clampedStart, nextClip);
    }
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

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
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
                  style={{ maxHeight: 360 }}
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
                            size={26}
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
            /* Step 2: Instagram-Style Song Part / Clip Trimmer */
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
                  <Text style={[styles.title, { color: theme.ink }]}>Select Song Part</Text>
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
                    {editingSong.artist}
                  </Text>
                  <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700', marginTop: 4 }}>
                    Selected part: {formatSec(startSec)} – {formatSec(Math.min(30, startSec + clipSec))} ({clipSec}s)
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

              <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '600', marginBottom: 8 }}>
                Tap anywhere on the waveform to pick which part of the song plays:
              </Text>

              {/* Interactive 30-second Waveform Scrubber */}
              <View style={[styles.waveWrap, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
                {WAVE_HEIGHTS.map((h, secIdx) => {
                  const inWindow = secIdx >= startSec && secIdx < startSec + clipSec;
                  const isPlayhead = trimPlaying && Math.floor(playheadSec) === secIdx;
                  return (
                    <TouchableOpacity
                      key={secIdx}
                      onPress={() => updateTrimWindow(secIdx, clipSec)}
                      style={styles.waveTapCol}
                    >
                      <View
                        style={[
                          styles.waveBar,
                          {
                            height: h,
                            backgroundColor: isPlayhead
                              ? '#F59E0B'
                              : inWindow
                              ? theme.accent
                              : theme.border,
                          },
                        ]}
                      />
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Fine Nudge & Clip Length Controls */}
              <View style={styles.trimControlsRow}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity
                    style={[styles.nudgeBtn, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                    onPress={() => updateTrimWindow(startSec - 3, clipSec)}
                  >
                    <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>-3s</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.nudgeBtn, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                    onPress={() => updateTrimWindow(startSec + 3, clipSec)}
                  >
                    <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>+3s</Text>
                  </TouchableOpacity>
                </View>

                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {[10, 15, 20, 30].map((len) => {
                    const active = clipSec === len;
                    return (
                      <TouchableOpacity
                        key={len}
                        style={[
                          styles.lenChip,
                          {
                            backgroundColor: active ? theme.accent : theme.surfaceMuted,
                            borderColor: active ? theme.accent : theme.border,
                          },
                        ]}
                        onPress={() => updateTrimWindow(startSec, len)}
                      >
                        <Text style={{ color: active ? '#fff' : theme.ink, fontSize: 12, fontWeight: '700' }}>
                          {len}s
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <TouchableOpacity
                style={[styles.usePartBtn, { backgroundColor: theme.primary }]}
                onPress={confirmTrimmedSong}
              >
                <Ionicons name="checkmark-circle" size={19} color={theme.primaryText || '#fff'} />
                <Text style={{ color: theme.primaryText || '#fff', fontSize: 15, fontWeight: '800' }}>
                  Use This Song Part ({formatSec(startSec)} – {formatSec(Math.min(30, startSec + clipSec))})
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
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, maxHeight: '85%' },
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
  waveWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 62,
    paddingHorizontal: 10,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 14,
  },
  waveTapCol: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center' },
  waveBar: { width: 4, borderRadius: 2 },
  trimControlsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  nudgeBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  lenChip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1 },
  usePartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
  },
});
