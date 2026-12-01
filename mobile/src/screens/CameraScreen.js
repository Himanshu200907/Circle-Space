import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  Alert,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ScreenBackground from '../components/ScreenBackground';
import FilteredPhoto, { PHOTO_FILTERS } from '../components/FilteredPhoto';

export default function CameraScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const [asset, setAsset] = useState(null);
  const [filter, setFilter] = useState('retro');
  const [caption, setCaption] = useState('');
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [posting, setPosting] = useState(false);

  const loadGroups = useCallback(async () => {
    try {
      const data = await apiFetch('/api/groups', { token });
      const list = data.groups || [];
      setGroups(list);
      if (list.length > 0 && !selectedGroupId) {
        setSelectedGroupId(list[0].id);
      }
    } catch {
      // ignore
    }
  }, [token, selectedGroupId]);

  useFocusEffect(
    useCallback(() => {
      loadGroups();
    }, [loadGroups])
  );

  async function captureOrPick(fromCamera) {
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow camera or gallery access to click photos.');
      return;
    }

    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 0.72, base64: true })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 0.72,
          base64: true,
        });

    if (!res.canceled && res.assets?.[0]) {
      setAsset(res.assets[0]);
    }
  }

  async function postToDestination(dest) {
    if (!asset?.base64) {
      Alert.alert('No Photo', 'Click a photo or choose one from your gallery first.');
      return;
    }
    try {
      setPosting(true);
      if (dest === 'story') {
        await apiFetch('/api/posts/stories', {
          method: 'POST',
          token,
          body: { base64: asset.base64, caption, filter },
        });
        Alert.alert('24-Hr Story Posted', 'Visible to your friends for the next 24 hours!');
      } else if (dest === 'profile') {
        await apiFetch('/api/posts', {
          method: 'POST',
          token,
          body: { base64: asset.base64, caption, filter },
        });
        Alert.alert('Posted to Account', 'Saved to your personal profile posts!');
      } else if (dest === 'group') {
        if (!selectedGroupId) {
          Alert.alert('No Group', 'Create or join a group first.');
          setPosting(false);
          return;
        }
        const data = await apiFetch(`/api/groups/${selectedGroupId}/photos`, {
          method: 'POST',
          token,
          body: { base64: asset.base64, caption, filter },
        });
        Alert.alert(
          'Posted to Group Wall',
          `Group streak is now ${data.streakCount || 1} day(s)!`
        );
      }
      setAsset(null);
      setCaption('');
    } catch (err) {
      Alert.alert('Upload Error', err.message);
    } finally {
      setPosting(false);
    }
  }

  return (
    <ScreenBackground>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.studioCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {asset ? (
            <View>
              <FilteredPhoto uri={asset.uri} filter={filter} style={styles.preview} />
              <TouchableOpacity
                style={styles.clearBtn}
                onPress={() => setAsset(null)}
              >
                <Ionicons name="close" size={18} color="#fff" />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={[styles.placeholderBox, { backgroundColor: theme.surfaceMuted }]}>
              <Ionicons name="aperture-outline" size={48} color={theme.accent} />
              <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '700', marginTop: 10 }}>
                Retro Camera & Filters
              </Text>
              <Text style={{ color: theme.textMuted, fontSize: 12, textAlign: 'center', marginTop: 4 }}>
                Click a moment, pick a filter, and post to your 24h Story, Account, or Group Wall.
              </Text>
            </View>
          )}

          <View style={styles.captureRow}>
            <TouchableOpacity
              style={[styles.captureBtn, { backgroundColor: theme.primary }]}
              onPress={() => captureOrPick(true)}
            >
              <Ionicons name="camera" size={19} color={theme.primaryText || '#fff'} />
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700', fontSize: 14 }}>
                Click Photo
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.galleryBtn, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
              onPress={() => captureOrPick(false)}
            >
              <Ionicons name="images-outline" size={19} color={theme.ink} />
              <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14 }}>Gallery</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Retro Filters */}
        <Text style={[styles.sectionLabel, { color: theme.inkSoft }]}>Retro Filters</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
          {PHOTO_FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <TouchableOpacity
                key={f.id}
                style={[
                  styles.filterChip,
                  { backgroundColor: active ? theme.accent : theme.surface, borderColor: theme.border },
                ]}
                onPress={() => setFilter(f.id)}
              >
                <Text style={{ color: active ? '#fff' : theme.ink, fontSize: 12, fontWeight: '700' }}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <TextInput
          style={[
            styles.input,
            { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border },
          ]}
          placeholder="Add a caption for your memory..."
          placeholderTextColor={theme.placeholder}
          value={caption}
          onChangeText={setCaption}
        />

        {/* Destinations */}
        <Text style={[styles.sectionLabel, { color: theme.inkSoft }]}>Share Moment To</Text>
        <View style={styles.destGrid}>
          <TouchableOpacity
            style={[styles.destCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
            onPress={() => postToDestination('story')}
            disabled={posting}
          >
            <Ionicons name="time-outline" size={22} color={theme.accent} />
            <Text style={[styles.destTitle, { color: theme.ink }]}>24h Story</Text>
            <Text style={{ color: theme.textMuted, fontSize: 11 }}>Expires in 24 hrs</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.destCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
            onPress={() => postToDestination('profile')}
            disabled={posting}
          >
            <Ionicons name="person-circle-outline" size={22} color={theme.ink} />
            <Text style={[styles.destTitle, { color: theme.ink }]}>My Account</Text>
            <Text style={{ color: theme.textMuted, fontSize: 11 }}>Personal feed</Text>
          </TouchableOpacity>
        </View>

        {groups.length > 0 && (
          <View style={[styles.groupPostBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14, marginBottom: 8 }}>
              Post to Group Photo Wall
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {groups.map((g) => {
                const active = selectedGroupId === g.id;
                return (
                  <TouchableOpacity
                    key={g.id}
                    style={[
                      styles.filterChip,
                      { backgroundColor: active ? theme.accentSoft : theme.surfaceMuted, borderColor: active ? theme.accent : theme.border },
                    ]}
                    onPress={() => setSelectedGroupId(g.id)}
                  >
                    <Text style={{ color: active ? theme.accentText : theme.inkSoft, fontSize: 12, fontWeight: '700' }}>
                      {g.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity
              style={[styles.groupPostBtn, { backgroundColor: theme.primary }]}
              onPress={() => postToDestination('group')}
              disabled={posting}
            >
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>
                {posting ? 'Posting...' : 'Post to Selected Group'}
              </Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 36 },
  studioCard: { borderRadius: 18, padding: 14, borderWidth: 1, marginBottom: 16 },
  preview: { width: '100%', height: 270, borderRadius: 14 },
  clearBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    padding: 6,
    borderRadius: 16,
  },
  placeholderBox: {
    height: 210,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  captureRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  captureBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 11,
  },
  galleryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 11,
    borderWidth: 1,
  },
  sectionLabel: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, borderWidth: 1, marginRight: 8 },
  input: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, borderWidth: 1, marginBottom: 16, fontSize: 14 },
  destGrid: { flexDirection: 'row', gap: 10, marginBottom: 14 },
  destCard: { flex: 1, borderRadius: 14, padding: 14, borderWidth: 1, alignItems: 'center', gap: 4 },
  destTitle: { fontSize: 14, fontWeight: '700', marginTop: 2 },
  groupPostBox: { borderRadius: 14, padding: 14, borderWidth: 1 },
  groupPostBtn: { paddingVertical: 12, borderRadius: 11, alignItems: 'center' },
});
