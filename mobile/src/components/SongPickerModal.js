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
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { useTheme } from '../context/ThemeContext';

const TRENDING_SONGS = [
  { id: 't1', title: 'Kesariya', artist: 'Arijit Singh', previewUrl: '', artwork: '' },
  { id: 't2', title: 'Night Changes', artist: 'One Direction', previewUrl: '', artwork: '' },
  { id: 't3', title: 'Apna Bana Le', artist: 'Arijit Singh', previewUrl: '', artwork: '' },
  { id: 't4', title: 'Blinding Lights', artist: 'The Weeknd', previewUrl: '', artwork: '' },
  { id: 't5', title: 'Yellow', artist: 'Coldplay', previewUrl: '', artwork: '' },
  { id: 't6', title: 'Husn', artist: 'Anuv Jain', previewUrl: '', artwork: '' },
];

export default function SongPickerModal({ visible, onClose, onSelect }) {
  const { theme } = useTheme();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(TRENDING_SONGS);
  const [loading, setLoading] = useState(false);
  const [playingId, setPlayingId] = useState(null);
  const playerRef = useRef(null);

  useEffect(() => {
    if (!visible) {
      stopPreview();
    }
  }, [visible]);

  function stopPreview() {
    if (playerRef.current) {
      playerRef.current.remove();
      playerRef.current = null;
    }
    setPlayingId(null);
  }

  async function searchSongs(text) {
    setQuery(text);
    if (!text.trim()) {
      setResults(TRENDING_SONGS);
      return;
    }
    try {
      setLoading(true);
      const res = await fetch(
        `https://itunes.apple.com/search?term=${encodeURIComponent(text.trim())}&media=music&limit=12`
      );
      const data = await res.json();
      const mapped = (data.results || []).map((r) => ({
        id: String(r.trackId),
        title: r.trackName,
        artist: r.artistName,
        previewUrl: r.previewUrl || '',
        artwork: r.artworkUrl100 || '',
      }));
      setResults(mapped);
    } catch {
      // fallback to trending filter if offline
      setResults(
        TRENDING_SONGS.filter(
          (s) =>
            s.title.toLowerCase().includes(text.toLowerCase()) ||
            s.artist.toLowerCase().includes(text.toLowerCase())
        )
      );
    } finally {
      setLoading(false);
    }
  }

  async function togglePreview(song) {
    if (!song.previewUrl) return;
    if (playingId === song.id) {
      stopPreview();
      return;
    }
    try {
      stopPreview();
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

  function handlePick(song) {
    stopPreview();
    onSelect({
      label: `${song.title} — ${song.artist}`,
      previewUrl: song.previewUrl || '',
    });
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { backgroundColor: theme.surface }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: theme.ink }]}>Choose Music</Text>
            <TouchableOpacity
              onPress={() => {
                stopPreview();
                onClose();
              }}
            >
              <Ionicons name="close" size={24} color={theme.ink} />
            </TouchableOpacity>
          </View>

          <View style={[styles.searchBox, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
            <Ionicons name="musical-notes-outline" size={18} color={theme.accent} />
            <TextInput
              style={[styles.searchInput, { color: theme.ink }]}
              placeholder="Search any song or artist..."
              placeholderTextColor={theme.placeholder}
              value={query}
              onChangeText={searchSongs}
            />
            {!!query && (
              <TouchableOpacity onPress={() => searchSongs('')}>
                <Ionicons name="close-circle" size={18} color={theme.placeholder} />
              </TouchableOpacity>
            )}
          </View>

          {loading ? (
            <ActivityIndicator size="small" color={theme.accent} style={{ marginVertical: 20 }} />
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

                  <TouchableOpacity style={{ flex: 1 }} onPress={() => handlePick(item)}>
                    <Text style={[styles.songTitle, { color: theme.ink }]} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={{ color: theme.textMuted, fontSize: 12 }} numberOfLines={1}>
                      {item.artist}
                    </Text>
                  </TouchableOpacity>

                  {!!item.previewUrl && (
                    <TouchableOpacity onPress={() => togglePreview(item)} style={styles.playBtn}>
                      <Ionicons
                        name={playingId === item.id ? 'pause-circle' : 'play-circle-outline'}
                        size={26}
                        color={theme.accent}
                      />
                    </TouchableOpacity>
                  )}

                  <TouchableOpacity
                    style={[styles.addBtn, { backgroundColor: theme.primary }]}
                    onPress={() => handlePick(item)}
                  >
                    <Text style={{ color: theme.primaryText || '#fff', fontSize: 12, fontWeight: '700' }}>
                      Add
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            />
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, maxHeight: '80%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { fontSize: 18, fontWeight: '800' },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  searchInput: { flex: 1, paddingVertical: 10, paddingLeft: 8, fontSize: 14 },
  songRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1 },
  artwork: { width: 44, height: 44, borderRadius: 8 },
  artworkPlaceholder: { width: 44, height: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  songTitle: { fontSize: 14, fontWeight: '700' },
  playBtn: { padding: 4 },
  addBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
});
