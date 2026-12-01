import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import FilteredPhoto, { PHOTO_FILTERS } from '../components/FilteredPhoto';

export default function CameraScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef(null);

  const [facing, setFacing] = useState('back');
  const [flash, setFlash] = useState('off');
  const [filter, setFilter] = useState('retro');
  const [captured, setCaptured] = useState(null);
  const [caption, setCaption] = useState('');
  const [song, setSong] = useState('');
  const [posting, setPosting] = useState(false);

  const activeFilterObj = PHOTO_FILTERS.find((f) => f.id === filter) || PHOTO_FILTERS[0];

  async function takePicture() {
    if (!cameraRef.current) return;
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.72,
        base64: true,
      });
      if (photo) {
        setCaptured(photo);
      }
    } catch (err) {
      Alert.alert('Camera Error', err.message);
    }
  }

  async function pickFromGallery() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo library access.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.72,
      base64: true,
    });
    if (!res.canceled && res.assets?.[0]) {
      setCaptured(res.assets[0]);
    }
  }

  async function handlePost(dest) {
    if (!captured?.base64) return;
    try {
      setPosting(true);
      if (dest === 'story') {
        await apiFetch('/api/posts/stories', {
          method: 'POST',
          token,
          body: { base64: captured.base64, caption, filter },
        });
        Alert.alert('24-Hr Story Posted', 'Your story is live for 24 hours!');
      } else {
        await apiFetch('/api/posts', {
          method: 'POST',
          token,
          body: {
            base64: captured.base64,
            caption,
            filter,
            postType: dest === 'blog' ? 'blog' : 'photo',
            song,
          },
        });
        Alert.alert('Posted!', 'Shared to Home feed and your Account!');
      }
      setCaptured(null);
      setCaption('');
      setSong('');
      navigation.navigate('Home');
    } catch (err) {
      Alert.alert('Upload Error', err.message);
    } finally {
      setPosting(false);
    }
  }

  // Review & Post Screen after photo is clicked
  if (captured) {
    return (
      <SafeAreaView style={[styles.reviewContainer, { backgroundColor: theme.bg }]}>
        <View style={styles.reviewTopBar}>
          <TouchableOpacity onPress={() => setCaptured(null)} style={styles.iconCircle}>
            <Ionicons name="arrow-back" size={22} color={theme.ink} />
          </TouchableOpacity>
          <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '700' }}>Share Moment</Text>
          <View style={{ width: 38 }} />
        </View>

        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 32 }}>
          <FilteredPhoto uri={captured.uri} filter={filter} style={styles.capturedPreview} />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 12 }}>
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
            style={[styles.input, { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border }]}
            placeholder="Write a caption or blog note..."
            placeholderTextColor={theme.placeholder}
            value={caption}
            onChangeText={setCaption}
          />

          <TextInput
            style={[styles.input, { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border }]}
            placeholder="🎵 Add a song (e.g. Night Changes - One Direction)"
            placeholderTextColor={theme.placeholder}
            value={song}
            onChangeText={setSong}
          />

          <View style={styles.postActionsRow}>
            <TouchableOpacity
              style={[styles.postChoiceBtn, { backgroundColor: theme.surface, borderColor: theme.accent, borderWidth: 1.5 }]}
              onPress={() => handlePost('story')}
              disabled={posting}
            >
              <Ionicons name="time-outline" size={18} color={theme.accentText} />
              <Text style={{ color: theme.accentText, fontWeight: '800', fontSize: 14 }}>
                24h Story
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.postChoiceBtn, { backgroundColor: theme.primary }]}
              onPress={() => handlePost('blog')}
              disabled={posting}
            >
              <Ionicons name="sparkles-outline" size={18} color={theme.primaryText || '#fff'} />
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '800', fontSize: 14 }}>
                {posting ? 'Posting...' : 'Post Blog / Feed'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // Permission Gate
  if (!permission) {
    return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.permBox, { backgroundColor: theme.bg }]}>
        <Ionicons name="camera-outline" size={54} color={theme.accent} />
        <Text style={{ color: theme.ink, fontSize: 19, fontWeight: '800', marginTop: 12 }}>
          Enable Live Camera
        </Text>
        <Text style={{ color: theme.textMuted, textAlign: 'center', marginTop: 6, fontSize: 13 }}>
          Allow camera access to click retro-filtered photos & 24h stories inside CircleSpace.
        </Text>
        <TouchableOpacity
          style={[styles.permBtn, { backgroundColor: theme.primary }]}
          onPress={requestPermission}
        >
          <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Allow Camera</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={pickFromGallery} style={{ marginTop: 14 }}>
          <Text style={{ color: theme.accentText, fontWeight: '700' }}>Or Pick from Gallery</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.liveWrap}>
      {isFocused && (
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing={facing}
          flash={flash}
        />
      )}

      {/* Live Filter Tint Overlay */}
      {activeFilterObj.overlay && (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: activeFilterObj.overlay, opacity: activeFilterObj.opacity },
          ]}
        />
      )}

      {/* Top Controls */}
      <SafeAreaView edges={['top']} style={styles.camTopBar}>
        <TouchableOpacity
          style={styles.camPillBtn}
          onPress={() => setFlash((f) => (f === 'off' ? 'on' : 'off'))}
        >
          <Ionicons name={flash === 'on' ? 'flash' : 'flash-off'} size={20} color="#fff" />
        </TouchableOpacity>
        <View style={styles.camTitleBadge}>
          <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>
            {activeFilterObj.label}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.camPillBtn}
          onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
        >
          <Ionicons name="camera-reverse-outline" size={22} color="#fff" />
        </TouchableOpacity>
      </SafeAreaView>

      {/* Bottom Filter Strip & Shutter */}
      <View style={styles.camBottom}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 8, marginBottom: 18 }}
        >
          {PHOTO_FILTERS.map((f) => {
            const active = filter === f.id;
            return (
              <TouchableOpacity
                key={f.id}
                style={[styles.liveFilterChip, active && styles.liveFilterChipActive]}
                onPress={() => setFilter(f.id)}
              >
                <Text style={{ color: active ? '#000' : '#fff', fontSize: 12, fontWeight: '700' }}>
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.shutterRow}>
          <TouchableOpacity style={styles.sideActionBtn} onPress={pickFromGallery}>
            <Ionicons name="images-outline" size={24} color="#fff" />
          </TouchableOpacity>

          <TouchableOpacity style={styles.shutterOuter} onPress={takePicture}>
            <View style={styles.shutterInner} />
          </TouchableOpacity>

          <View style={{ width: 48 }} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  liveWrap: { flex: 1, backgroundColor: '#000', justifyContent: 'space-between' },
  camTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  camPillBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  camTitleBadge: {
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
  },
  camBottom: { paddingBottom: 24 },
  liveFilterChip: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  liveFilterChipActive: { backgroundColor: '#fff', borderColor: '#fff' },
  shutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 24,
  },
  sideActionBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#fff',
  },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  permBtn: { marginTop: 18, paddingHorizontal: 24, paddingVertical: 13, borderRadius: 12 },
  reviewContainer: { flex: 1 },
  reviewTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  iconCircle: { padding: 6 },
  capturedPreview: { width: '100%', height: 340, borderRadius: 16 },
  filterChip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, borderWidth: 1, marginRight: 8 },
  input: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, marginBottom: 12, fontSize: 14 },
  postActionsRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  postChoiceBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 14,
    borderRadius: 12,
  },
});
