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
  Dimensions,
  KeyboardAvoidingView,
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
import {
  STORY_TEXT_COLORS,
  STORY_TEXT_STYLES,
  StoryTextBubble,
} from '../components/StoryOverlayRenderer';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

function CapturedVideoPreview({ uri, style }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  return (
    <VideoView
      player={player}
      style={style}
      contentFit="contain"
      surfaceType="textureView"
      nativeControls
    />
  );
}

function getPinchDistance(touches) {
  const [a, b] = touches;
  return Math.hypot((b.pageX || 0) - (a.pageX || 0), (b.pageY || 0) - (a.pageY || 0));
}

function getPinchMidpoint(touches) {
  const [a, b] = touches;
  return {
    x: ((a.pageX || 0) + (b.pageX || 0)) / 2,
    y: ((a.pageY || 0) + (b.pageY || 0)) / 2,
  };
}

export default function CameraScreen({ navigation }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const cameraRef = useRef(null);

  const [targetMode, setTargetMode] = useState('story'); // 'story' | 'post'
  const [captureMode, setCaptureMode] = useState('picture'); // 'picture' | 'video'
  const [facing, setFacing] = useState('back');
  const [flash, setFlash] = useState('off');
  const [recording, setRecording] = useState(false);
  const [filter, setFilter] = useState('retro');

  // Captured media array (Story uses 1 item; Post supports multiple photos & videos)
  const [mediaAssets, setMediaAssets] = useState([]);
  const [caption, setCaption] = useState('');
  const [selectedSong, setSelectedSong] = useState(null); // { label, previewUrl, startSec, durationSec }
  const [songModal, setSongModal] = useState(false);

  // Story by-hand Pinch-to-Zoom & Drag state (for photo/video)
  const [storyScale, setStoryScale] = useState(1);
  const [storyPos, setStoryPos] = useState({ x: 0, y: 0 });
  const canvasGestureRef = useRef({
    mode: 'none', // 'pan' | 'pinch'
    startX: 0,
    startY: 0,
    baseX: 0,
    baseY: 0,
    startDist: 0,
    baseScale: 1,
    targetId: null,
  });

  // Instagram-style Story Text Overlays (draggable + pinch-resizable by hand!)
  const [textOverlays, setTextOverlays] = useState([]);
  const [selectedTextId, setSelectedTextId] = useState(null);
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [editingTextId, setEditingTextId] = useState(null);
  const [draftText, setDraftText] = useState('');
  const [draftStyleId, setDraftStyleId] = useState('classic');
  const [draftColor, setDraftColor] = useState('#FFFFFF');
  const stickerTouchRef = useRef({ id: null, startX: 0, startY: 0, baseX: 0, baseY: 0, moved: false });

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
  const hasMedia = mediaAssets.length > 0;
  const primaryAsset = mediaAssets[0] || null;

  function resetComposer() {
    setMediaAssets([]);
    setCaption('');
    setSelectedSong(null);
    setStoryScale(1);
    setStoryPos({ x: 0, y: 0 });
    setTextOverlays([]);
    setSelectedTextId(null);
  }

  async function handleShutterPress() {
    if (!cameraRef.current) return;
    if (captureMode === 'picture') {
      try {
        const photo = await cameraRef.current.takePictureAsync({
          quality: 0.75,
          base64: true,
        });
        if (photo) {
          setStoryScale(1);
          setStoryPos({ x: 0, y: 0 });
          setTextOverlays([]);
          setSelectedTextId(null);
          setMediaAssets([{ ...photo, type: 'image' }]);
        }
      } catch (err) {
        Alert.alert('Camera Error', err.message);
      }
      return;
    }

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
        Alert.alert('Microphone Needed', 'Allow microphone access to record video.');
        return;
      }
    }

    try {
      setRecording(true);
      const video = await cameraRef.current.recordAsync({ maxDuration: 30 });
      if (video?.uri) {
        setStoryScale(1);
        setStoryPos({ x: 0, y: 0 });
        setTextOverlays([]);
        setSelectedTextId(null);
        setMediaAssets([{ uri: video.uri, type: 'video', mimeType: 'video/mp4' }]);
      }
    } catch (err) {
      Alert.alert('Video Error', err.message);
    } finally {
      setRecording(false);
    }
  }

  async function pickFromGallery(append = false) {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo & video library access.');
      return;
    }
    const allowMulti = targetMode === 'post';
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: allowMulti,
      selectionLimit: allowMulti ? 10 : 1,
      quality: 0.75,
      videoMaxDuration: 60,
      base64: !allowMulti,
    });
    if (!res.canceled && res.assets?.length) {
      const normalized = res.assets.map((asset) => {
        const isVid = asset.type === 'video' || asset.mimeType?.startsWith('video/');
        return { ...asset, type: isVid ? 'video' : 'image' };
      });
      if (append && allowMulti) {
        setMediaAssets((prev) => [...prev, ...normalized].slice(0, 10));
      } else {
        setStoryScale(1);
        setStoryPos({ x: 0, y: 0 });
        setTextOverlays([]);
        setSelectedTextId(null);
        setMediaAssets(allowMulti ? normalized : [normalized[0]]);
      }
    }
  }

  function toggleCloseFriend(id) {
    setSelectedFriends((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toFileUri(uri) {
    return uri.startsWith('file://') || uri.startsWith('content://') ? uri : `file://${uri}`;
  }

  async function submitStory(isPrivate) {
    if (!primaryAsset) return;
    if (isPrivate && selectedFriends.length === 0) {
      Alert.alert('Select Friends', 'Choose at least 1 friend for your Close Friends story.');
      return;
    }
    try {
      setPosting(true);
      const transformJson = JSON.stringify({
        scale: Number(storyScale.toFixed(2)),
        x: Math.round(storyPos.x),
        y: Math.round(storyPos.y),
        textOverlays: textOverlays.map((t) => ({
          id: t.id,
          text: t.text,
          styleId: t.styleId,
          color: t.color,
          x: Math.round(t.x),
          y: Math.round(t.y),
          scale: Number((t.scale || 1).toFixed(2)),
        })),
      });

      const isVid = primaryAsset.type === 'video';
      let body;
      let isFormData = false;
      if (!isVid && primaryAsset.base64) {
        body = {
          base64: primaryAsset.base64,
          mediaType: 'image',
          caption,
          filter,
          isPrivate,
          recipientIds: isPrivate ? selectedFriends : [],
          song: selectedSong?.label || '',
          songPreviewUrl: selectedSong?.previewUrl || '',
          songStartSec: selectedSong?.startSec || 0,
          songDurationSec: selectedSong?.durationSec || 15,
          mediaTransform: transformJson,
        };
      } else {
        isFormData = true;
        const form = new FormData();
        form.append('photo', {
          uri: toFileUri(primaryAsset.uri),
          name: isVid ? `story_${Date.now()}.mp4` : `story_${Date.now()}.jpg`,
          type: primaryAsset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
        });
        form.append('mediaType', isVid ? 'video' : 'image');
        form.append('caption', caption);
        form.append('filter', filter);
        form.append('isPrivate', String(Boolean(isPrivate)));
        if (isPrivate) form.append('recipientIds', JSON.stringify(selectedFriends));
        form.append('song', selectedSong?.label || '');
        form.append('songPreviewUrl', selectedSong?.previewUrl || '');
        form.append('songStartSec', String(selectedSong?.startSec || 0));
        form.append('songDurationSec', String(selectedSong?.durationSec || 15));
        form.append('mediaTransform', transformJson);
        body = form;
      }

      await apiFetch('/api/posts/stories', {
        method: 'POST',
        token,
        body,
        isFormData,
      });

      setStoryAudienceModal(false);
      setShowFriendPicker(false);
      setSelectedFriends([]);
      resetComposer();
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
    if (!mediaAssets.length) return;
    try {
      setPosting(true);
      const form = new FormData();
      mediaAssets.forEach((asset, idx) => {
        const isVid = asset.type === 'video';
        form.append('media', {
          uri: toFileUri(asset.uri),
          name: isVid ? `post_${Date.now()}_${idx}.mp4` : `post_${Date.now()}_${idx}.jpg`,
          type: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
        });
      });
      form.append('caption', caption);
      form.append('filter', filter);
      form.append('postType', 'photo');
      form.append('song', selectedSong?.label || '');
      form.append('songPreviewUrl', selectedSong?.previewUrl || '');
      form.append('songStartSec', String(selectedSong?.startSec || 0));
      form.append('songDurationSec', String(selectedSong?.durationSec || 15));

      await apiFetch('/api/posts', {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });

      resetComposer();
      Alert.alert('Posted!', 'Added to your Account & Home feed.');
      navigation.navigate('Home');
    } catch (err) {
      Alert.alert('Upload Error', err.message);
    } finally {
      setPosting(false);
    }
  }

  // By-hand 1-finger drag + 2-finger pinch-to-zoom on Story Canvas (media or selected text sticker)
  function handleCanvasTouchStart(e) {
    const touches = e.nativeEvent.touches || [];
    if (touches.length >= 2) {
      const dist = getPinchDistance(touches);
      const mid = getPinchMidpoint(touches);
      if (selectedTextId) {
        const activeOverlay = textOverlays.find((o) => o.id === selectedTextId);
        if (activeOverlay) {
          canvasGestureRef.current = {
            mode: 'pinch',
            targetId: selectedTextId,
            startDist: Math.max(10, dist),
            baseScale: activeOverlay.scale || 1,
            startX: mid.x,
            startY: mid.y,
            baseX: activeOverlay.x,
            baseY: activeOverlay.y,
          };
          return;
        }
      }
      canvasGestureRef.current = {
        mode: 'pinch',
        targetId: null,
        startDist: Math.max(10, dist),
        baseScale: storyScale,
        startX: mid.x,
        startY: mid.y,
        baseX: storyPos.x,
        baseY: storyPos.y,
      };
      return;
    }

    if (touches.length === 1) {
      setSelectedTextId(null);
      canvasGestureRef.current = {
        mode: 'pan',
        targetId: null,
        startX: touches[0].pageX ?? 0,
        startY: touches[0].pageY ?? 0,
        baseX: storyPos.x,
        baseY: storyPos.y,
        startDist: 0,
        baseScale: storyScale,
      };
    }
  }

  function handleCanvasTouchMove(e) {
    const touches = e.nativeEvent.touches || [];
    const g = canvasGestureRef.current;

    if (touches.length >= 2) {
      const dist = getPinchDistance(touches);
      const mid = getPinchMidpoint(touches);
      if (g.mode !== 'pinch') {
        const activeOverlay = selectedTextId
          ? textOverlays.find((o) => o.id === selectedTextId)
          : null;
        canvasGestureRef.current = {
          mode: 'pinch',
          targetId: activeOverlay ? activeOverlay.id : null,
          startDist: Math.max(10, dist),
          baseScale: activeOverlay ? activeOverlay.scale || 1 : storyScale,
          startX: mid.x,
          startY: mid.y,
          baseX: activeOverlay ? activeOverlay.x : storyPos.x,
          baseY: activeOverlay ? activeOverlay.y : storyPos.y,
        };
        return;
      }

      const nextScale = Math.max(0.4, Math.min(3.2, g.baseScale * (dist / g.startDist)));
      const dx = mid.x - g.startX;
      const dy = mid.y - g.startY;
      if (g.targetId) {
        setTextOverlays((prev) =>
          prev.map((o) =>
            o.id === g.targetId
              ? {
                  ...o,
                  scale: nextScale,
                  x: Math.max(-135, Math.min(135, g.baseX + dx)),
                  y: Math.max(-175, Math.min(175, g.baseY + dy)),
                }
              : o
          )
        );
      } else {
        setStoryScale(nextScale);
        setStoryPos({
          x: Math.max(-140, Math.min(140, g.baseX + dx)),
          y: Math.max(-165, Math.min(165, g.baseY + dy)),
        });
      }
      return;
    }

    if (touches.length === 1 && g.mode === 'pan') {
      const dx = (touches[0].pageX ?? g.startX) - g.startX;
      const dy = (touches[0].pageY ?? g.startY) - g.startY;
      setStoryPos({
        x: Math.max(-140, Math.min(140, g.baseX + dx)),
        y: Math.max(-165, Math.min(165, g.baseY + dy)),
      });
    }
  }

  function handleCanvasTouchEnd() {
    canvasGestureRef.current.mode = 'none';
  }

  // Per-sticker 1-finger drag + tap-to-select/edit
  function onStickerTouchStart(e, overlay) {
    e.stopPropagation();
    const touches = e.nativeEvent.touches || [];
    setSelectedTextId(overlay.id);
    if (touches.length >= 2) {
      handleCanvasTouchStart(e);
      return;
    }
    stickerTouchRef.current = {
      id: overlay.id,
      startX: touches[0]?.pageX ?? 0,
      startY: touches[0]?.pageY ?? 0,
      baseX: overlay.x,
      baseY: overlay.y,
      moved: false,
    };
  }

  function onStickerTouchMove(e) {
    e.stopPropagation();
    const touches = e.nativeEvent.touches || [];
    if (touches.length >= 2) {
      handleCanvasTouchMove(e);
      return;
    }
    const st = stickerTouchRef.current;
    if (!st.id || touches.length !== 1) return;
    const dx = (touches[0].pageX ?? st.startX) - st.startX;
    const dy = (touches[0].pageY ?? st.startY) - st.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      st.moved = true;
    }
    setTextOverlays((prev) =>
      prev.map((o) =>
        o.id === st.id
          ? {
              ...o,
              x: Math.max(-135, Math.min(135, st.baseX + dx)),
              y: Math.max(-175, Math.min(175, st.baseY + dy)),
            }
          : o
      )
    );
  }

  function onStickerTouchEnd(e, overlay) {
    e.stopPropagation();
    if (!stickerTouchRef.current.moved && canvasGestureRef.current.mode !== 'pinch') {
      // Quick tap selects sticker; tapping already-selected sticker opens edit modal
      if (selectedTextId === overlay.id) {
        openTextEditor(overlay);
      } else {
        setSelectedTextId(overlay.id);
      }
    }
    canvasGestureRef.current.mode = 'none';
  }

  function openTextEditor(existing = null) {
    if (existing) {
      setEditingTextId(existing.id);
      setDraftText(existing.text);
      setDraftStyleId(existing.styleId || 'classic');
      setDraftColor(existing.color || '#FFFFFF');
    } else {
      setEditingTextId(null);
      setDraftText('');
      setDraftStyleId('classic');
      setDraftColor('#FFFFFF');
    }
    setTextModalOpen(true);
  }

  function saveTextOverlay() {
    const clean = draftText.trim();
    if (!clean) {
      if (editingTextId) {
        setTextOverlays((prev) => prev.filter((o) => o.id !== editingTextId));
      }
      setTextModalOpen(false);
      return;
    }

    if (editingTextId) {
      setTextOverlays((prev) =>
        prev.map((o) =>
          o.id === editingTextId
            ? { ...o, text: clean, styleId: draftStyleId, color: draftColor }
            : o
        )
      );
      setSelectedTextId(editingTextId);
    } else {
      const newId = `txt_${Date.now()}`;
      setTextOverlays((prev) => [
        ...prev,
        {
          id: newId,
          text: clean,
          styleId: draftStyleId,
          color: draftColor,
          x: 0,
          y: 0,
          scale: 1,
        },
      ]);
      setSelectedTextId(newId);
    }
    setTextModalOpen(false);
  }

  if (hasMedia) {
    const isStory = targetMode === 'story';
    const isVid = primaryAsset?.type === 'video';

    return (
      <SafeAreaView style={[styles.reviewContainer, { backgroundColor: theme.bg }]}>
        <View style={styles.reviewTopBar}>
          <TouchableOpacity onPress={resetComposer} style={styles.iconCircle}>
            <Ionicons name="arrow-back" size={22} color={theme.ink} />
          </TouchableOpacity>

          <View style={[styles.modeSwitchTop, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
            {[
              { id: 'story', label: 'Story' },
              { id: 'post', label: 'Post' },
            ].map((m) => {
              const active = targetMode === m.id;
              return (
                <TouchableOpacity
                  key={m.id}
                  onPress={() => setTargetMode(m.id)}
                  style={[styles.modeSwitchChip, active && { backgroundColor: theme.accent }]}
                >
                  <Text style={{ color: active ? '#fff' : theme.textMuted, fontSize: 12, fontWeight: '800' }}>
                    {m.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {isStory ? (
            <TouchableOpacity
              onPress={() => openTextEditor(null)}
              style={[styles.aaBtn, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
            >
              <Text style={{ color: theme.ink, fontWeight: '900', fontSize: 14 }}>Aa</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 38 }} />
          )}
        </View>

        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 34 }}>
          {isStory ? (
            /* Instagram Story Studio: 2-Finger Pinch & Drag Media + Draggable/Pinchable Text Stickers */
            <View
              style={styles.storyCanvas}
              onTouchStart={handleCanvasTouchStart}
              onTouchMove={handleCanvasTouchMove}
              onTouchEnd={handleCanvasTouchEnd}
            >
              <View
                pointerEvents="none"
                style={[
                  styles.storyMediaTransformWrap,
                  {
                    transform: [
                      { translateX: storyPos.x },
                      { translateY: storyPos.y },
                      { scale: storyScale },
                    ],
                  },
                ]}
              >
                {isVid ? (
                  <CapturedVideoPreview uri={primaryAsset.uri} style={{ width: '100%', height: '100%' }} />
                ) : (
                  <FilteredPhoto
                    uri={primaryAsset.uri}
                    filter={filter}
                    style={{ width: '100%', height: '100%' }}
                    resizeMode="contain"
                  />
                )}
              </View>

              {/* Draggable & 2-Finger Pinchable Text Stickers */}
              {textOverlays.map((ov) => {
                const isSel = selectedTextId === ov.id;
                return (
                  <View
                    key={ov.id}
                    onTouchStart={(e) => onStickerTouchStart(e, ov)}
                    onTouchMove={onStickerTouchMove}
                    onTouchEnd={(e) => onStickerTouchEnd(e, ov)}
                    style={[
                      styles.stickerSlot,
                      isSel && styles.stickerSelectedRing,
                      {
                        transform: [
                          { translateX: ov.x },
                          { translateY: ov.y },
                          { scale: ov.scale || 1 },
                        ],
                      },
                    ]}
                  >
                    <StoryTextBubble overlay={ov} />
                  </View>
                );
              })}

              {/* Quick Edit / Delete pill for currently selected text sticker */}
              {selectedTextId && (
                <View style={styles.selectedTextBar}>
                  <TouchableOpacity
                    style={styles.selToolBtn}
                    onPress={() => {
                      const found = textOverlays.find((o) => o.id === selectedTextId);
                      if (found) openTextEditor(found);
                    }}
                  >
                    <Ionicons name="create-outline" size={14} color="#fff" />
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Edit Text</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.selToolBtn, { backgroundColor: '#DC2626' }]}
                    onPress={() => {
                      setTextOverlays((prev) => prev.filter((o) => o.id !== selectedTextId));
                      setSelectedTextId(null);
                    }}
                  >
                    <Ionicons name="trash-outline" size={14} color="#fff" />
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.storyHintPill} pointerEvents="none">
                <Ionicons name="hand-left-outline" size={13} color="#fff" />
                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '600' }}>
                  {selectedTextId
                    ? 'Pinch with 2 fingers to resize text • Drag to move'
                    : 'Pinch 2 fingers to zoom • Drag to move • Aa for text'}
                </Text>
              </View>
            </View>
          ) : (
            /* Multi-Media Post Carousel Preview */
            <View style={{ marginBottom: 12 }}>
              <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
                {mediaAssets.map((asset, idx) => (
                  <View key={`${asset.uri}_${idx}`} style={styles.carouselSlide}>
                    {asset.type === 'video' ? (
                      <CapturedVideoPreview uri={asset.uri} style={styles.capturedPreview} />
                    ) : (
                      <FilteredPhoto uri={asset.uri} filter={filter} style={styles.capturedPreview} />
                    )}
                    <View style={styles.slideCountBadge}>
                      <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>
                        {idx + 1} / {mediaAssets.length}
                      </Text>
                    </View>
                    {mediaAssets.length > 1 && (
                      <TouchableOpacity
                        style={styles.removeSlideBtn}
                        onPress={() => setMediaAssets((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        <Ionicons name="close" size={16} color="#fff" />
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </ScrollView>

              <TouchableOpacity
                style={[styles.addMoreBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
                onPress={() => pickFromGallery(true)}
              >
                <Ionicons name="images-outline" size={17} color={theme.accent} />
                <Text style={{ color: theme.accentText, fontSize: 13, fontWeight: '700' }}>
                  + Add More Photos / Videos ({mediaAssets.length}/10)
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {!isVid && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 10 }}>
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
            placeholder={isStory ? 'Optional story caption...' : 'Write a caption for your post...'}
            placeholderTextColor={theme.placeholder}
            value={caption}
            onChangeText={setCaption}
          />

          {/* Music Selector + By-Hand Part Scrubber */}
          <TouchableOpacity
            style={[styles.songBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            onPress={() => setSongModal(true)}
          >
            <Ionicons name="musical-notes" size={18} color={theme.accent} />
            <View style={{ flex: 1 }}>
              <Text
                style={{
                  color: selectedSong ? theme.ink : theme.textMuted,
                  fontSize: 14,
                  fontWeight: selectedSong ? '700' : '500',
                }}
                numberOfLines={1}
              >
                {selectedSong ? selectedSong.label : 'Add & edit music / song part...'}
              </Text>
              {selectedSong && (
                <Text style={{ color: theme.accentText, fontSize: 11, fontWeight: '600', marginTop: 2 }}>
                  Clip: {selectedSong.startSec || 0}s – {(selectedSong.startSec || 0) + (selectedSong.durationSec || 15)}s (tap to change)
                </Text>
              )}
            </View>
            {selectedSong ? (
              <TouchableOpacity onPress={() => setSelectedSong(null)}>
                <Ionicons name="close-circle" size={18} color={theme.textMuted} />
              </TouchableOpacity>
            ) : (
              <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
            )}
          </TouchableOpacity>

          {isStory ? (
            <TouchableOpacity
              style={[styles.primaryFullBtn, { backgroundColor: theme.primary }]}
              onPress={() => {
                setShowFriendPicker(false);
                setStoryAudienceModal(true);
              }}
              disabled={posting}
            >
              <Ionicons name="add-circle-outline" size={20} color={theme.primaryText || '#fff'} />
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '800', fontSize: 15 }}>
                {posting ? 'Uploading...' : 'Share to Story'}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.primaryFullBtn, { backgroundColor: theme.primary }]}
              onPress={submitToPost}
              disabled={posting}
            >
              <Ionicons name="checkmark-circle" size={20} color={theme.primaryText || '#fff'} />
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '800', fontSize: 15 }}>
                {posting ? 'Posting...' : `Publish Post (${mediaAssets.length} item${mediaAssets.length > 1 ? 's' : ''})`}
              </Text>
            </TouchableOpacity>
          )}
        </ScrollView>

        <SongPickerModal
          visible={songModal}
          onClose={() => setSongModal(false)}
          onSelect={setSelectedSong}
        />

        {/* Instagram-Style Text Overlay Editor Modal */}
        <Modal
          visible={textModalOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setTextModalOpen(false)}
        >
          <KeyboardAvoidingView style={styles.textEditorBackdrop} behavior="padding">
            <SafeAreaView style={{ flex: 1, justifyContent: 'space-between', padding: 16 }}>
              <View style={styles.textEditorTopRow}>
                <TouchableOpacity onPress={() => setTextModalOpen(false)} style={{ padding: 8 }}>
                  <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>

                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {STORY_TEXT_STYLES.map((st) => {
                    const active = draftStyleId === st.id;
                    return (
                      <TouchableOpacity
                        key={st.id}
                        onPress={() => setDraftStyleId(st.id)}
                        style={[
                          styles.textStyleChip,
                          active && { backgroundColor: '#fff' },
                        ]}
                      >
                        <Text style={{ color: active ? '#111' : '#fff', fontSize: 12, fontWeight: '800' }}>
                          {st.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <TouchableOpacity onPress={saveTextOverlay} style={styles.textDoneBtn}>
                  <Text style={{ color: '#111', fontWeight: '800', fontSize: 14 }}>Done</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.textEditorCenter}>
                <TextInput
                  autoFocus
                  multiline
                  style={[
                    styles.textEditorInput,
                    {
                      color: draftColor,
                      fontWeight:
                        STORY_TEXT_STYLES.find((s) => s.id === draftStyleId)?.fontWeight || '700',
                      fontFamily:
                        STORY_TEXT_STYLES.find((s) => s.id === draftStyleId)?.fontFamily,
                    },
                  ]}
                  placeholder="Type something..."
                  placeholderTextColor="rgba(255,255,255,0.45)"
                  value={draftText}
                  onChangeText={setDraftText}
                />
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.colorSwatchesRow}
              >
                {STORY_TEXT_COLORS.map((c) => {
                  const selected = draftColor === c;
                  return (
                    <TouchableOpacity
                      key={c}
                      onPress={() => setDraftColor(c)}
                      style={[
                        styles.colorDot,
                        { backgroundColor: c },
                        selected && styles.colorDotActive,
                      ]}
                    />
                  );
                })}
              </ScrollView>
            </SafeAreaView>
          </KeyboardAvoidingView>
        </Modal>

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
          Allow camera access to shoot Stories or multi-photo/video Posts inside CircleSpace.
        </Text>
        <TouchableOpacity
          style={[styles.permBtn, { backgroundColor: theme.primary }]}
          onPress={requestPermission}
        >
          <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Allow Camera</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => pickFromGallery(false)} style={{ marginTop: 14 }}>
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
            {recording
              ? '● Recording...'
              : `${targetMode === 'story' ? 'STORY' : 'POST'} • ${captureMode === 'video' ? 'Video' : activeFilterObj.label}`}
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
            contentContainerStyle={{ paddingHorizontal: 16, gap: 8, marginBottom: 12 }}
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
                captureMode === m.id && { backgroundColor: 'rgba(255,255,255,0.28)' },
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
          <TouchableOpacity style={styles.sideActionBtn} onPress={() => pickFromGallery(false)}>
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

        <View style={styles.targetSwitchRow}>
          {[
            { id: 'post', label: 'POST' },
            { id: 'story', label: 'STORY' },
          ].map((t) => {
            const active = targetMode === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => !recording && setTargetMode(t.id)}
                style={[styles.targetTab, active && styles.targetTabActive]}
              >
                <Text
                  style={{
                    color: active ? '#fff' : 'rgba(255,255,255,0.55)',
                    fontSize: 13,
                    fontWeight: '900',
                    letterSpacing: 1,
                  }}
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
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
  camBottom: { paddingBottom: 18 },
  modeToggleRow: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: 12 },
  modePill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14 },
  liveFilterChip: { backgroundColor: 'rgba(0,0,0,0.55)', paddingHorizontal: 13, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  liveFilterChipActive: { backgroundColor: '#fff', borderColor: '#fff' },
  shutterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 24 },
  sideActionBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
  shutterOuter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' },
  targetSwitchRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 18,
    marginTop: 14,
  },
  targetTab: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16 },
  targetTabActive: { backgroundColor: 'rgba(255,255,255,0.2)' },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  permBtn: { marginTop: 18, paddingHorizontal: 24, paddingVertical: 13, borderRadius: 12 },
  reviewContainer: { flex: 1 },
  reviewTopBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10 },
  iconCircle: { padding: 6 },
  modeSwitchTop: { flexDirection: 'row', padding: 3, borderRadius: 18, borderWidth: 1 },
  modeSwitchChip: { paddingHorizontal: 14, paddingVertical: 5, borderRadius: 15 },
  aaBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, borderWidth: 1 },
  storyCanvas: {
    width: '100%',
    height: 390,
    backgroundColor: '#09090B',
    borderRadius: 18,
    overflow: 'hidden',
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  storyMediaTransformWrap: { width: '100%', height: '100%' },
  stickerSlot: {
    position: 'absolute',
    zIndex: 15,
    padding: 4,
  },
  stickerSelectedRing: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#60A5FA',
    borderRadius: 10,
  },
  selectedTextBar: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 25,
    flexDirection: 'row',
    gap: 6,
  },
  selToolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15,23,42,0.85)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  storyHintPill: {
    position: 'absolute',
    bottom: 10,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  carouselSlide: { width: SCREEN_WIDTH - 28, position: 'relative' },
  capturedPreview: { width: '100%', height: 320, borderRadius: 16 },
  slideCountBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  removeSlideBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 10,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  filterChip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 18, borderWidth: 1, marginRight: 8 },
  input: { borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, marginBottom: 10, fontSize: 14 },
  songBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, marginBottom: 14 },
  primaryFullBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 15, borderRadius: 12 },
  textEditorBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.85)' },
  textEditorTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  textStyleChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
  textDoneBtn: { backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16 },
  textEditorCenter: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  textEditorInput: { fontSize: 28, textAlign: 'center', minWidth: 220, maxWidth: '90%' },
  colorSwatchesRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  colorDot: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)' },
  colorDotActive: { borderColor: '#fff', transform: [{ scale: 1.2 }] },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20 },
  sheetTitle: { fontSize: 18, fontWeight: '800', marginBottom: 14 },
  audCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1 },
  audIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  friendPickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
});
