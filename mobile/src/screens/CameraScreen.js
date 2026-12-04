import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  TextInput,
  Alert,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import FilteredPhoto, { FilterOverlay, PHOTO_FILTERS } from '../components/FilteredPhoto';
import SongPickerModal from '../components/SongPickerModal';
import Avatar from '../components/Avatar';

function CapturedVideoPreview({ uri, style }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  return <VideoView player={player} style={style} contentFit="cover" nativeControls />;
}

export default function CameraScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const cameraRef = useRef(null);

  const [facing, setFacing] = useState('back');
  const [flash, setFlash] = useState('off');
  const [captureMode, setCaptureMode] = useState('picture'); // 'picture' | 'video'
  const [recording, setRecording] = useState(false);
  const [filter, setFilter] = useState('retro');
  const [captured, setCaptured] = useState(null);
  const [caption, setCaption] = useState('');
  const [selectedSong, setSelectedSong] = useState(null); // { label, previewUrl }
  const [songModal, setSongModal] = useState(false);

  // Story Audience Sheet (Public Story vs Close Friends / Private Story)
  const [storyAudienceModal, setStoryAudienceModal] = useState(false);
  const [showFriendPicker, setShowFriendPicker] = useState(false);
  const [friends, setFriends] = useState([]);
  const [selectedFriends, setSelectedFriends] = useState([]);
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    if (storyAudienceModal && token) {
      apiFetch('/api/friends', { token })
        .then((d) => setFriends(d.friends || []))
        .catch(() => {});
    }
  }, [storyAudienceModal, token]);

  const activeFilterObj = PHOTO_FILTERS.find((f) => f.id === filter) || PHOTO_FILTERS[0];

  async function handleShutterPress() {
    if (!cameraRef.current) return;
    if (captureMode === 'picture') {
      try {
        const photo = await cameraRef.current.takePictureAsync({
          quality: 0.72,
          base64: true,
        });
        if (photo) {
          setCaptured({ ...photo, type: 'image' });
        }
      } catch (err) {
        Alert.alert('Camera Error', err.message);
      }
      return;
    }

    // Video mode toggle start/stop
    if (recording) {
      try {
        cameraRef.current.stopRecording();
      } catch {
        setRecording(false);
      }
      return;
    }

    if (!micPermission?.granted) {
      const micRes = await requestMicPermission();
      if (!micRes.granted) {
        Alert.alert('Microphone Needed', 'Allow microphone access to record video stories.');
        return;
      }
    }

    try {
      setRecording(true);
      const video = await cameraRef.current.recordAsync({ maxDuration: 30 });
      if (video?.uri) {
        setCaptured({ uri: video.uri, type: 'video', mimeType: 'video/mp4' });
      }
    } catch (err) {
      Alert.alert('Video Error', err.message);
    } finally {
      setRecording(false);
    }
  }

  async function pickFromGallery() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo & video library access.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      quality: 0.72,
      videoMaxDuration: 60,
      base64: true,
    });
    if (!res.canceled && res.assets?.[0]) {
      const asset = res.assets[0];
      const isVid = asset.type === 'video' || asset.mimeType?.startsWith('video/');
      setCaptured({ ...asset, type: isVid ? 'video' : 'image' });
    }
  }

  function toggleCloseFriend(id) {
    setSelectedFriends((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function buildMediaPayload(extraFields) {
    const isVid = captured?.type === 'video';
    if (!isVid && captured?.base64) {
      return {
        isFormData: false,
        body: {
          base64: captured.base64,
          mediaType: 'image',
          caption,
          filter,
          song: selectedSong?.label || '',
          songPreviewUrl: selectedSong?.previewUrl || '',
          ...extraFields,
        },
      };
    }

    let uri = captured?.uri || '';
    if (uri && !uri.startsWith('file://') && !uri.startsWith('content://')) {
      uri = `file://${uri}`;
    }
    const form = new FormData();
    form.append('photo', {
      uri,
      name: isVid ? `story_${Date.now()}.mp4` : `photo_${Date.now()}.jpg`,
      type: captured?.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
    });
    form.append('mediaType', isVid ? 'video' : 'image');
    form.append('caption', caption);
    form.append('filter', filter);
    form.append('song', selectedSong?.label || '');
    form.append('songPreviewUrl', selectedSong?.previewUrl || '');
    for (const [k, v] of Object.entries(extraFields)) {
      if (v === undefined || v === null) continue;
      form.append(k, Array.isArray(v) ? JSON.stringify(v) : String(v));
    }
    return { isFormData: true, body: form };
  }

  async function submitStory(isPrivate) {
    if (!captured?.uri && !captured?.base64) return;
    if (isPrivate && selectedFriends.length === 0) {
      Alert.alert('Select Friends', 'Choose at least 1 friend for your Close Friends story.');
      return;
    }
    try {
      setPosting(true);
      const { body, isFormData } = buildMediaPayload({
        isPrivate,
        recipientIds: isPrivate ? selectedFriends : [],
      });
      await apiFetch('/api/posts/stories', {
        method: 'POST',
        token,
        body,
        isFormData,
      });
      setStoryAudienceModal(false);
      setShowFriendPicker(false);
      setSelectedFriends([]);
      setCaptured(null);
      setCaption('');
      setSelectedSong(null);
      Alert.alert(
        isPrivate ? 'Close Friends Story Posted' : 'Story Posted',
        isPrivate ? 'Only selected friends can see this story!' : 'Visible to your friends!'
      );
      navigation.navigate('Home');
    } catch (err) {
      Alert.alert('Upload Error', err.message);
    } finally {
      setPosting(false);
    }
  }

  async function submitToPost() {
    if (!captured?.uri && !captured?.base64) return;
    try {
      setPosting(true);
      const { body, isFormData } = buildMediaPayload({ postType: 'photo' });
      await apiFetch('/api/posts', {
        method: 'POST',
        token,
        body,
        isFormData,
      });
      setCaptured(null);
      setCaption('');
      setSelectedSong(null);
      Alert.alert('Posted!', 'Added to your Account & Home feed.');
      navigation.navigate('Home');
    } catch (err) {
      Alert.alert('Upload Error', err.message);
    } finally {
      setPosting(false);
    }
  }

  if (captured) {
    const isVideo = captured.type === 'video';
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
          {isVideo ? (
            <CapturedVideoPreview uri={captured.uri} style={styles.capturedPreview} />
          ) : (
            <FilteredPhoto uri={captured.uri} filter={filter} style={styles.capturedPreview} />
          )}

          {!isVideo && (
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
          )}

          <TextInput
            style={[styles.input, { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border }]}
            placeholder="Write a caption..."
            placeholderTextColor={theme.placeholder}
            value={caption}
            onChangeText={setCaption}
          />

          {/* Real Song Selector Button */}
          <TouchableOpacity
            style={[styles.songBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            onPress={() => setSongModal(true)}
          >
            <Ionicons name="musical-notes" size={18} color={theme.accent} />
            <Text
              style={{
                color: selectedSong ? theme.ink : theme.textMuted,
                fontSize: 14,
                fontWeight: selectedSong ? '700' : '500',
                flex: 1,
              }}
              numberOfLines={1}
            >
              {selectedSong ? selectedSong.label : 'Add music / song...'}
            </Text>
            {selectedSong ? (
              <TouchableOpacity onPress={() => setSelectedSong(null)}>
                <Ionicons name="close-circle" size={18} color={theme.textMuted} />
              </TouchableOpacity>
            ) : (
              <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
            )}
          </TouchableOpacity>

          <View style={styles.postActionsRow}>
            <TouchableOpacity
              style={[
                styles.postChoiceBtn,
                { backgroundColor: theme.surface, borderColor: theme.accent, borderWidth: 1.5 },
              ]}
              onPress={() => {
                setShowFriendPicker(false);
                setStoryAudienceModal(true);
              }}
              disabled={posting}
            >
              <Ionicons name="add-circle-outline" size={18} color={theme.accentText} />
              <Text style={{ color: theme.accentText, fontWeight: '800', fontSize: 14 }}>Story</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.postChoiceBtn, { backgroundColor: theme.primary }]}
              onPress={submitToPost}
              disabled={posting}
            >
              <Ionicons name="checkmark" size={18} color={theme.primaryText || '#fff'} />
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '800', fontSize: 14 }}>
                {posting ? 'Posting...' : 'Add to Post'}
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>

        <SongPickerModal
          visible={songModal}
          onClose={() => setSongModal(false)}
          onSelect={setSelectedSong}
        />

        {/* Public Story vs Close Friends / Private Story Modal */}
        <Modal visible={storyAudienceModal} transparent animationType="slide">
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.sheetTitle, { color: theme.ink }]}>
                {showFriendPicker ? 'Choose Close Friends' : 'Share Story To'}
              </Text>

              {!showFriendPicker ? (
                <View style={{ gap: 10 }}>
                  <TouchableOpacity
                    style={[styles.audCard, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                    onPress={() => submitStory(false)}
                    disabled={posting}
                  >
                    <View style={[styles.audIcon, { backgroundColor: theme.accentSoft }]}>
                      <Ionicons name="earth-outline" size={20} color={theme.accentText} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 15 }}>Public Story</Text>
                      <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                        All your friends can view this story
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.audCard, { backgroundColor: theme.surfaceMuted, borderColor: '#16A34A' }]}
                    onPress={() => setShowFriendPicker(true)}
                  >
                    <View style={[styles.audIcon, { backgroundColor: '#DCFCE7' }]}>
                      <Ionicons name="star" size={19} color="#16A34A" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 15 }}>
                        Close Friends (Private Story)
                      </Text>
                      <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                        Pick specific friends • green ring badge
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={18} color="#16A34A" />
                  </TouchableOpacity>

                  <TouchableOpacity
                    onPress={() => setStoryAudienceModal(false)}
                    style={{ alignSelf: 'center', padding: 10 }}
                  >
                    <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View>
                  <ScrollView style={{ maxHeight: 260, marginBottom: 12 }}>
                    {friends.length === 0 ? (
                      <Text style={{ color: theme.textMuted, fontSize: 13 }}>
                        No friends added yet. Add friends first!
                      </Text>
                    ) : (
                      friends.map((f) => {
                        const checked = selectedFriends.includes(f.id);
                        return (
                          <TouchableOpacity
                            key={f.id}
                            style={[
                              styles.friendPickRow,
                              {
                                backgroundColor: checked ? '#DCFCE7' : theme.surfaceMuted,
                                borderColor: checked ? '#16A34A' : theme.border,
                              },
                            ]}
                            onPress={() => toggleCloseFriend(f.id)}
                          >
                            <Avatar name={f.name} avatarUrl={f.avatar_url} color={f.avatar_color} size={36} />
                            <View style={{ flex: 1 }}>
                              <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14 }}>{f.name}</Text>
                              <Text style={{ color: theme.textMuted, fontSize: 11 }}>@{f.username}</Text>
                            </View>
                            <Ionicons
                              name={checked ? 'checkmark-circle' : 'ellipse-outline'}
                              size={22}
                              color={checked ? '#16A34A' : theme.placeholder}
                            />
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </ScrollView>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <TouchableOpacity onPress={() => setShowFriendPicker(false)} style={{ padding: 10 }}>
                      <Text style={{ color: theme.textMuted, fontWeight: '600' }}>← Back</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={{ backgroundColor: '#16A34A', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 11 }}
                      onPress={() => submitStory(true)}
                      disabled={posting}
                    >
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                        {posting ? 'Posting...' : `Share (${selectedFriends.length})`}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    );
  }

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.permBox, { backgroundColor: theme.bg }]}>
        <Ionicons name="camera-outline" size={54} color={theme.accent} />
        <Text style={{ color: theme.ink, fontSize: 19, fontWeight: '800', marginTop: 12 }}>
          Enable Live Camera
        </Text>
        <Text style={{ color: theme.textMuted, textAlign: 'center', marginTop: 6, fontSize: 13 }}>
          Allow camera access to click filtered photos & stories inside CircleSpace.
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
          mode={captureMode}
        />
      )}

      {/* Live Color + Cute/Funny Snapchat Overlay */}
      {captureMode === 'picture' && <FilterOverlay filter={filter} />}

      <SafeAreaView edges={['top']} style={styles.camTopBar}>
        <TouchableOpacity
          style={styles.camPillBtn}
          onPress={() => setFlash((f) => (f === 'off' ? 'on' : 'off'))}
        >
          <Ionicons name={flash === 'on' ? 'flash' : 'flash-off'} size={20} color="#fff" />
        </TouchableOpacity>
        <View style={styles.camTitleBadge}>
          <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>
            {recording ? '● Recording...' : captureMode === 'video' ? 'Video Story' : activeFilterObj.label}
          </Text>
        </View>
        <TouchableOpacity
          style={styles.camPillBtn}
          onPress={() => setFacing((f) => (f === 'back' ? 'front' : 'back'))}
        >
          <Ionicons name="camera-reverse-outline" size={22} color="#fff" />
        </TouchableOpacity>
      </SafeAreaView>

      <View style={styles.camBottom}>
        {captureMode === 'picture' && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 16, gap: 8, marginBottom: 14 }}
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
        )}

        <View style={styles.modeToggleRow}>
          {[
            { id: 'picture', label: 'Photo' },
            { id: 'video', label: 'Video' },
          ].map((m) => (
            <TouchableOpacity
              key={m.id}
              onPress={() => !recording && setCaptureMode(m.id)}
              style={[
                styles.modePill,
                captureMode === m.id && { backgroundColor: 'rgba(255,255,255,0.25)' },
              ]}
            >
              <Text
                style={{
                  color: captureMode === m.id ? '#fff' : 'rgba(255,255,255,0.65)',
                  fontSize: 12,
                  fontWeight: '800',
                }}
              >
                {m.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.shutterRow}>
          <TouchableOpacity style={styles.sideActionBtn} onPress={pickFromGallery}>
            <Ionicons name="images-outline" size={24} color="#fff" />
          </TouchableOpacity>

          <TouchableOpacity style={styles.shutterOuter} onPress={handleShutterPress}>
            <View
              style={[
                styles.shutterInner,
                captureMode === 'video' && { backgroundColor: '#EF4444' },
                recording && { width: 28, height: 28, borderRadius: 6 },
              ]}
            />
          </TouchableOpacity>

          <View style={{ width: 48 }} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  liveWrap: { flex: 1, backgroundColor: '#000', justifyContent: 'space-between' },
  camTopBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 10 },
  camPillBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' },
  camTitleBadge: { backgroundColor: 'rgba(0,0,0,0.5)', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16 },
  camBottom: { paddingBottom: 24 },
  modeToggleRow: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: 14 },
  modePill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14 },
  liveFilterChip: { backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 13, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  liveFilterChipActive: { backgroundColor: '#fff', borderColor: '#fff' },
  shutterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 24 },
  sideActionBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  shutterOuter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  permBtn: { marginTop: 18, paddingHorizontal: 24, paddingVertical: 13, borderRadius: 12 },
  reviewContainer: { flex: 1 },
  reviewTopBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10 },
  iconCircle: { padding: 6 },
  capturedPreview: { width: '100%', height: 320, borderRadius: 16 },
  filterChip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, borderWidth: 1, marginRight: 8 },
  input: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, marginBottom: 10, fontSize: 14 },
  songBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, borderWidth: 1, marginBottom: 14 },
  postActionsRow: { flexDirection: 'row', gap: 10 },
  postChoiceBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingVertical: 14, borderRadius: 12 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20 },
  sheetTitle: { fontSize: 18, fontWeight: '800', marginBottom: 14 },
  audCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1 },
  audIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  friendPickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
});
