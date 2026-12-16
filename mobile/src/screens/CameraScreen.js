// HINGLISH SUMMARY (FE-B): Poora Camera aur Editing Studio — upar toggle se user "STORY" ya "POST" mode switch karta hai, aur photo/video capture ya multi-select gallery choose karta hai.
// STORY mode me 2 ungliyon se photo zoom/move/tilt hoti hai aur text add karte hi photo LOCK ho jati hai; 20 designer fonts, custom color slider, @mentions, 14 filters, songs aur collaborators sab yahin lagte hain.

/**
 * @file CameraScreen.js
 * @description Live Camera capture screen + Fullscreen Instagram-style Story Editor + Multi-Media Post Composer.
 * @layer Mobile Screen (mobile/src/screens)
 *
 * Key Symbols & API Calls:
 * - `CapturedVideoPreview` / `PostVideoPreview`: `expo-video` players that also report `player.duration` for SongPicker trimming.
 * - `handleCanvasTouchStart/Move/End` & `onStickerTouchStart/Move/End`: Custom multi-touch gesture engine supporting
 *   1-finger drag, 2-finger pinch-to-scale & two-finger rotation (tilt), plus tap-anywhere-to-type text overlays.
 *   Note: Background photo auto-locks (`imageLocked`) once text overlays exist, unless manually unlocked via pill button.
 * - `submitStory(isPrivate)`: Uploads single photo/video (`base64` JSON, `FormData` multipart, or `repostStoryId` clone)
 *   to `POST /api/posts/stories` with serialized `mediaTransform`, `mentions`, `commentsDisabled`, and Close Friends `recipientIds`.
 * - `submitToPost()`: Uploads up to 10 carousel photos/videos (`FormData`) to `POST /api/posts` with optional `collaboratorId`.
 *
 * User Flow:
 * 1) Live Camera Viewfinder (`CameraView` with Photo/Video toggle, Flash, Front/Back, Live Filter strip, Gallery picker, Story/Post mode).
 * 2) If `targetMode === 'story'`: Fullscreen Story Studio with Aa text styles, `@mention` inline autocomplete, Song Cutter, Filters, Comments toggle.
 * 3) If `targetMode === 'post'`: Multi-Media Post Composer supporting up to 10 slides, Collaborator invite, Song Cutter, and Comments toggle.
 */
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
  Pressable,
  Switch,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { VideoView, useVideoPlayer } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import FilteredPhoto, { FilterOverlay, PHOTO_FILTERS } from '../components/FilteredPhoto';
import SongPickerModal from '../components/SongPickerModal';
import Avatar from '../components/Avatar';
import SwipeTabWrapper from '../components/SwipeTabWrapper';
import {
  STORY_TEXT_COLORS,
  STORY_TEXT_STYLES,
  StoryTextBubble,
  StoryMusicSticker,
  CustomColorBar,
  getOverlayTextStyle,
} from '../components/StoryOverlayRenderer';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

/**
 * Looping, controls-free video preview used inside the fullscreen Story Editor canvas.
 * Reports detected duration to `onDuration` so `SongPickerModal` can match video length.
 */
function CapturedVideoPreview({ uri, style, onDuration }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  useEffect(() => {
    if (!player || !onDuration) return undefined;
    const sub = player.addListener('statusChange', () => {
      if (player.duration > 0) onDuration(Math.round(player.duration));
    });
    return () => sub.remove();
  }, [player, onDuration]);
  return (
    <VideoView
      player={player}
      style={style}
      contentFit="contain"
      surfaceType="textureView"
      nativeControls={false}
    />
  );
}

/**
 * Looping video preview with native playback controls used inside the Post Composer carousel.
 */
function PostVideoPreview({ uri, style, onDuration }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  useEffect(() => {
    if (!player || !onDuration) return undefined;
    const sub = player.addListener('statusChange', () => {
      if (player.duration > 0) onDuration(Math.round(player.duration));
    });
    return () => sub.remove();
  }, [player, onDuration]);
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

/**
 * Euclidean distance between two active finger touches for pinch-to-zoom calculation.
 */
function getPinchDistance(touches) {
  const [a, b] = touches;
  return Math.hypot((b.pageX || 0) - (a.pageX || 0), (b.pageY || 0) - (a.pageY || 0));
}

/**
 * Midpoint between two touches so simultaneous 2-finger pan + pinch feels anchored.
 */
function getPinchMidpoint(touches) {
  const [a, b] = touches;
  return {
    x: ((a.pageX || 0) + (b.pageX || 0)) / 2,
    y: ((a.pageY || 0) + (b.pageY || 0)) / 2,
  };
}

/**
 * Angle (in degrees) of the vector between two touches for two-finger rotation/tilt gestures.
 */
function getPinchAngle(touches) {
  const [a, b] = touches;
  return (Math.atan2((b.pageY || 0) - (a.pageY || 0), (b.pageX || 0) - (a.pageX || 0)) * 180) / Math.PI;
}

/**
 * Unified Camera, Fullscreen Story Studio, and Multi-Media Post Composer screen.
 * @param {object} props
 * @param {object} props.navigation - React Navigation controller.
 * @param {object} props.route - Optional `route.params.repostStory` when opened from a story mention notification/card.
 */
export default function CameraScreen({ navigation, route }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const isFocused = useIsFocused();
  const [permission, requestPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const cameraRef = useRef(null);

  // Camera capture configuration (`story` vs `post`, `picture` vs `video`, lens, flash, filter)
  const [targetMode, setTargetMode] = useState('story'); // 'story' | 'post'
  const [captureMode, setCaptureMode] = useState('picture'); // 'picture' | 'video'
  const [facing, setFacing] = useState('back');
  const [flash, setFlash] = useState('off');
  const [recording, setRecording] = useState(false);
  const [filter, setFilter] = useState('original');

  // Captured media array (Story uses 1 item; Post supports continuous camera + gallery up to 10 items)
  const [mediaAssets, setMediaAssets] = useState([]);
  const [appendCameraCapture, setAppendCameraCapture] = useState(false);
  const [measuredVideoSec, setMeasuredVideoSec] = useState(0);
  const [caption, setCaption] = useState('');
  const [selectedSong, setSelectedSong] = useState(null); // { label, title, artist, artwork, cardStyle, previewUrl, startSec, durationSec }
  const [musicSticker, setMusicSticker] = useState(null); // { title, artist, artwork, cardStyle, x, y, scale, rotation }
  const [editorAudioMuted, setEditorAudioMuted] = useState(false);
  const [songModal, setSongModal] = useState(false);
  const editorAudioPlayerRef = useRef(null);
  const editorAudioLoopRef = useRef(null);
  const editorAudioNonceRef = useRef(0);

  // Fullscreen Story Studio tool toggles
  const [showFiltersStrip, setShowFiltersStrip] = useState(false);
  const [showCaptionInput, setShowCaptionInput] = useState(false);

  // Story by-hand Pinch-to-Zoom, Tilt/Rotate & Drag state (locks automatically after text is added!)
  const [storyScale, setStoryScale] = useState(1);
  const [storyPos, setStoryPos] = useState({ x: 0, y: 0 });
  const [storyRotation, setStoryRotation] = useState(0);
  const [photoManualUnlock, setPhotoManualUnlock] = useState(false);
  const canvasGestureRef = useRef({
    mode: 'none',
    startX: 0,
    startY: 0,
    baseX: 0,
    baseY: 0,
    startDist: 0,
    baseScale: 1,
    startAngle: 0,
    baseRotation: 0,
    moved: false,
    targetId: null,
  });

  // Instagram-style Story/Post Text Overlays (20 MS Word + Calligraphy styles, draggable + pinch-resizable + tilt!)
  const [textOverlays, setTextOverlays] = useState([]);
  const [selectedTextId, setSelectedTextId] = useState(null);
  const [textModalOpen, setTextModalOpen] = useState(false);
  const [editingTextId, setEditingTextId] = useState(null);
  const [draftText, setDraftText] = useState('');
  const [draftStyleId, setDraftStyleId] = useState('classic');
  const [draftColor, setDraftColor] = useState('#FFFFFF');
  const [draftSpawnPos, setDraftSpawnPos] = useState({ x: 0, y: 0 });
  const stickerTouchRef = useRef({
    id: null,
    startX: 0,
    startY: 0,
    baseX: 0,
    baseY: 0,
    moved: false,
    hadMultiTouch: false,
    wasAlreadySelected: false,
    startTime: 0,
  });

  // Comments Off, Story Mentions & Mentioned Repost, Post Collaborator
  const [commentsDisabled, setCommentsDisabled] = useState(false);
  const [mentions, setMentions] = useState([]); // [{ id, username, name }]
  const [repostFromStory, setRepostFromStory] = useState(null); // { id, ownerUsername, mediaUrl, mediaType }
  const [collaborator, setCollaborator] = useState(null); // { id, name, username, avatar_url, avatar_color }
  const [friendPickerMode, setFriendPickerMode] = useState(null); // 'closeFriends' | 'mention' | 'collab' | null

  // Close Friends / Friends list (loaded eagerly for inline @mention autocomplete!)
  const [friends, setFriends] = useState([]);
  const [selectedFriends, setSelectedFriends] = useState([]);
  const [posting, setPosting] = useState(false);

  // Eagerly load accepted friends so `@mention` autocomplete and Close Friends/Collab sheets work offline-fast
  useEffect(() => {
    if (token) {
      apiFetch('/api/friends', { token })
        .then((d) => setFriends(d.friends || []))
        .catch(() => {});
    }
  }, [friendPickerMode, token]);

  // Pre-load Story Studio if opened via "Add Mention to Your Story" (independent editable repost!)
  useEffect(() => {
    const rp = route?.params?.repostStory;
    if (rp?.id && rp?.image_url) {
      setTargetMode('story');
      setMediaAssets([
        {
          uri: resolveMediaUrl(rp.image_url),
          type: rp.media_type === 'video' ? 'video' : 'image',
          isRepost: true,
        },
      ]);
      setRepostFromStory({
        id: rp.id,
        ownerUsername: rp.ownerUsername,
        ownerId: rp.ownerId,
        ownerName: rp.ownerName,
      });
      setStoryScale(0.84);
      setStoryPos({ x: 0, y: 0 });
      setStoryRotation(0);
      setPhotoManualUnlock(false);
      setTextOverlays([
        {
          id: `txt_repost_${Date.now()}`,
          text: `@${rp.ownerUsername}`,
          styleId: 'cursive',
          color: '#FDE047',
          x: 0,
          y: 135,
          scale: 0.9,
          rotation: 0,
        },
      ]);
      if (rp.ownerId && rp.ownerUsername) {
        setMentions([{ id: rp.ownerId, username: rp.ownerUsername, name: rp.ownerName || rp.ownerUsername }]);
      }
      navigation.setParams?.({ repostStory: undefined });
    }
  }, [route?.params?.repostStory, navigation]);

  const activeFilterObj = PHOTO_FILTERS.find((f) => f.id === filter) || PHOTO_FILTERS[0];
  const hasMedia = mediaAssets.length > 0 && !appendCameraCapture;
  const primaryAsset = mediaAssets[0] || null;
  const effectiveVideoDurationSec =
    measuredVideoSec ||
    (primaryAsset?.duration ? Math.round(Number(primaryAsset.duration) / 1000) : 0);

  /**
   * Stops the looping background editor song preview and cancels any pending async audio initialization
   * via `editorAudioNonceRef` to prevent race conditions.
   */
  function stopEditorSong() {
    editorAudioNonceRef.current += 1;
    if (editorAudioLoopRef.current) {
      clearInterval(editorAudioLoopRef.current);
      editorAudioLoopRef.current = null;
    }
    if (editorAudioPlayerRef.current) {
      try {
        editorAudioPlayerRef.current.pause();
        editorAudioPlayerRef.current.remove();
      } catch {}
      editorAudioPlayerRef.current = null;
    }
  }

  // Keep selected song playing & looping continuously while editing Story or Post (like Instagram!)
  useEffect(() => {
    stopEditorSong();
    if (!hasMedia || !isFocused || songModal || editorAudioMuted || !selectedSong?.previewUrl) {
      return undefined;
    }

    const myNonce = editorAudioNonceRef.current;
    const startSec = Math.max(0, Number(selectedSong.startSec || 0));
    const clipLen = Math.max(5, Number(selectedSong.durationSec || 30));

    (async () => {
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        if (editorAudioNonceRef.current !== myNonce) return;
        const player = createAudioPlayer(resolveMediaUrl(selectedSong.previewUrl));
        if (editorAudioNonceRef.current !== myNonce) {
          try {
            player.pause();
            player.remove();
          } catch {}
          return;
        }
        editorAudioPlayerRef.current = player;
        if (startSec > 0 && typeof player.seekTo === 'function') {
          player.seekTo(startSec);
        }
        player.play();

        editorAudioLoopRef.current = setInterval(() => {
          if (editorAudioNonceRef.current !== myNonce) return;
          const totalDur = Number(player.duration || 0);
          const safeEnd = totalDur > 2 ? Math.min(totalDur - 0.35, startSec + clipLen) : startSec + clipLen;
          const cur = Number(player.currentTime || 0);
          if (cur >= safeEnd) {
            if (typeof player.seekTo === 'function') player.seekTo(startSec);
            player.play();
          }
        }, 250);
      } catch {}
    })();

    return () => {
      stopEditorSong();
    };
  }, [hasMedia, isFocused, songModal, editorAudioMuted, selectedSong]);

  /**
   * Applies the chosen song clip from `SongPickerModal` and creates/updates the draggable music sticker
   * unless `cardStyle === 'music_only'` (audio without visual sticker).
   */
  function handleSelectSong(song) {
    setSelectedSong(song);
    setEditorAudioMuted(false);
    if (!song || song.cardStyle === 'music_only') {
      setMusicSticker(null);
    } else {
      setMusicSticker((prev) => ({
        title: song.title || song.label || 'Song',
        artist: song.artist || '',
        artwork: song.artwork || '',
        cardStyle: song.cardStyle || 'pill',
        x: prev?.x ?? 0,
        y: prev?.y ?? -115,
        scale: prev?.scale ?? 1,
        rotation: prev?.rotation ?? 0,
      }));
    }
  }

  /**
   * Removes a slide from the Post carousel and resets the composer if the last slide was removed.
   */
  function removeMediaSlideAt(idx) {
    setMediaAssets((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      if (next.length === 0) {
        setTimeout(() => resetComposer(), 0);
      }
      return next;
    });
  }

  /**
   * Clears captured media, audio preview, canvas transforms, overlays, and social tags back to viewfinder mode.
   */
  function resetComposer() {
    stopEditorSong();
    setMediaAssets([]);
    setAppendCameraCapture(false);
    setMeasuredVideoSec(0);
    setCaption('');
    setSelectedSong(null);
    setMusicSticker(null);
    setEditorAudioMuted(false);
    setStoryScale(1);
    setStoryPos({ x: 0, y: 0 });
    setStoryRotation(0);
    setPhotoManualUnlock(false);
    setTextOverlays([]);
    setSelectedTextId(null);
    setShowFiltersStrip(false);
    setShowCaptionInput(false);
    setCommentsDisabled(false);
    setMentions([]);
    setRepostFromStory(null);
    setCollaborator(null);
  }

  /**
   * Captures a still photo or starts/stops a 60s max video recording.
   * When `appendCameraCapture` is true (from Post Composer "+ Camera"), appends up to 10 carousel items.
   */
  async function handleShutterPress() {
    if (!cameraRef.current) return;
    if (captureMode === 'picture') {
      try {
        const photo = await cameraRef.current.takePictureAsync({
          quality: 1,
          base64: false,
        });
        if (photo) {
          if (appendCameraCapture) {
            setMediaAssets((prev) => [...prev, { ...photo, type: 'image' }].slice(0, 10));
            setAppendCameraCapture(false);
          } else {
            setMeasuredVideoSec(0);
            setStoryScale(1);
            setStoryPos({ x: 0, y: 0 });
            setStoryRotation(0);
            setPhotoManualUnlock(false);
            setTextOverlays([]);
            setSelectedTextId(null);
            setMediaAssets([{ ...photo, type: 'image' }]);
          }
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
      const video = await cameraRef.current.recordAsync({ maxDuration: 60 });
      if (video?.uri) {
        if (appendCameraCapture) {
          setMediaAssets((prev) => [...prev, { uri: video.uri, type: 'video', mimeType: 'video/mp4' }].slice(0, 10));
          setAppendCameraCapture(false);
        } else {
          setMeasuredVideoSec(0);
          setStoryScale(1);
          setStoryPos({ x: 0, y: 0 });
          setStoryRotation(0);
          setPhotoManualUnlock(false);
          setTextOverlays([]);
          setSelectedTextId(null);
          setMediaAssets([{ uri: video.uri, type: 'video', mimeType: 'video/mp4' }]);
        }
      }
    } catch (err) {
      Alert.alert('Video Error', err.message);
    } finally {
      setRecording(false);
    }
  }

  /**
   * Opens system gallery picker (single item for Story; up to 10 images/videos for Post carousel).
   */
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
      quality: 1,
      videoMaxDuration: 60,
      base64: false,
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
        setStoryRotation(0);
        setPhotoManualUnlock(false);
        setTextOverlays([]);
        setSelectedTextId(null);
        setMediaAssets(allowMulti ? normalized : [normalized[0]]);
      }
    }
  }

  /**
   * Toggles a friend's ID in the Close Friends story audience list.
   */
  function toggleCloseFriend(id) {
    setSelectedFriends((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  /**
   * Normalizes local media paths to include `file://` or `content://` for React Native FormData uploads.
   */
  function toFileUri(uri) {
    return uri.startsWith('file://') || uri.startsWith('content://') ? uri : `file://${uri}`;
  }

  /**
   * Publishes the active Story (`POST /api/posts/stories`), choosing among 3 payload strategies:
   * 1) `repostStoryId` JSON (server clones media from original mentioned story),
   * 2) `base64` JSON (fast still image upload when base64 is present), or
   * 3) multipart `FormData` (for camera/gallery videos and URI-only photos).
   */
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
        rotation: Math.round(storyRotation),
        musicSticker: musicSticker
          ? {
              ...musicSticker,
              x: Math.round(musicSticker.x || 0),
              y: Math.round(musicSticker.y || 0),
              scale: Number((musicSticker.scale || 1).toFixed(2)),
              rotation: Math.round(musicSticker.rotation || 0),
            }
          : null,
        textOverlays: textOverlays.map((t) => ({
          id: t.id,
          text: t.text,
          styleId: t.styleId,
          color: t.color,
          x: Math.round(t.x),
          y: Math.round(t.y),
          scale: Number((t.scale || 1).toFixed(2)),
          rotation: Math.round(t.rotation || 0),
        })),
      });

      const isVid = primaryAsset.type === 'video';
      let body;
      let isFormData = false;
      if (primaryAsset.isRepost && repostFromStory?.id) {
        body = {
          repostStoryId: repostFromStory.id,
          caption,
          filter,
          isPrivate,
          recipientIds: isPrivate ? selectedFriends : [],
          song: selectedSong?.label || '',
          songPreviewUrl: selectedSong?.previewUrl || '',
          songStartSec: selectedSong?.startSec || 0,
          songDurationSec: selectedSong?.durationSec || 15,
          mediaTransform: transformJson,
          commentsDisabled,
          mentions,
        };
      } else if (!isVid && primaryAsset.base64) {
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
          commentsDisabled,
          mentions,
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
        form.append('commentsDisabled', String(Boolean(commentsDisabled)));
        if (mentions.length > 0) form.append('mentions', JSON.stringify(mentions));
        body = form;
      }

      await apiFetch('/api/posts/stories', {
        method: 'POST',
        token,
        body,
        isFormData,
      });

      setFriendPickerMode(null);
      setSelectedFriends([]);
      resetComposer();
      Alert.alert(
        isPrivate ? 'Close Friends Story Shared' : 'Story Shared',
        isPrivate ? 'Only selected close friends can see this story!' : 'Your story is live!'
      );
      navigation.navigate('Home');
    } catch (err) {
      Alert.alert('Upload Error', err.message);
    } finally {
      setPosting(false);
    }
  }

  /**
   * Publishes a multi-media Post (up to 10 slides) via multipart `FormData` to `POST /api/posts`,
   * including optional song trim metadata, `commentsDisabled`, `collaboratorId`, and primary-slide overlays.
   */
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
      form.append('commentsDisabled', String(Boolean(commentsDisabled)));
      if (collaborator?.id) {
        form.append('collaboratorId', String(collaborator.id));
      }
      if (textOverlays.length > 0 || musicSticker) {
        form.append(
          'mediaTransform',
          JSON.stringify({
            musicSticker: musicSticker
              ? {
                  ...musicSticker,
                  x: Math.round(musicSticker.x || 0),
                  y: Math.round(musicSticker.y || 0),
                  scale: Number((musicSticker.scale || 1).toFixed(2)),
                  rotation: Math.round(musicSticker.rotation || 0),
                }
              : null,
            textOverlays: textOverlays.map((t) => ({
              id: t.id,
              text: t.text,
              styleId: t.styleId,
              color: t.color,
              x: Math.round(t.x),
              y: Math.round(t.y),
              scale: Number((t.scale || 1).toFixed(2)),
              rotation: Math.round(t.rotation || 0),
            })),
          })
        );
      }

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

  const imageLocked = !photoManualUnlock && textOverlays.length > 0;

  // Fullscreen Story Studio by-hand 1-finger drag + 2-finger pinch/tilt + tap anywhere to type (Image auto-locks after text is added!)
  function handleCanvasTouchStart(e) {
    const touches = e.nativeEvent.touches || [];
    if (touches.length >= 2) {
      const dist = getPinchDistance(touches);
      const mid = getPinchMidpoint(touches);
      const angle = getPinchAngle(touches);
      if (selectedTextId === '__music__' && musicSticker) {
        canvasGestureRef.current = {
          mode: 'pinch',
          targetId: '__music__',
          startDist: Math.max(10, dist),
          baseScale: musicSticker.scale || 1,
          startAngle: angle,
          baseRotation: musicSticker.rotation || 0,
          startX: mid.x,
          startY: mid.y,
          baseX: musicSticker.x || 0,
          baseY: musicSticker.y || 0,
          moved: true,
        };
        return;
      }
      if (selectedTextId) {
        const activeOverlay = textOverlays.find((o) => o.id === selectedTextId);
        if (activeOverlay) {
          canvasGestureRef.current = {
            mode: 'pinch',
            targetId: selectedTextId,
            startDist: Math.max(10, dist),
            baseScale: activeOverlay.scale || 1,
            startAngle: angle,
            baseRotation: activeOverlay.rotation || 0,
            startX: mid.x,
            startY: mid.y,
            baseX: activeOverlay.x,
            baseY: activeOverlay.y,
            moved: true,
          };
          return;
        }
      }
      if (imageLocked) return;
      canvasGestureRef.current = {
        mode: 'pinch',
        targetId: null,
        startDist: Math.max(10, dist),
        baseScale: storyScale,
        startAngle: angle,
        baseRotation: storyRotation,
        startX: mid.x,
        startY: mid.y,
        baseX: storyPos.x,
        baseY: storyPos.y,
        moved: true,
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
        startAngle: 0,
        baseRotation: storyRotation,
        moved: false,
      };
    }
  }

  /**
   * Handles 1-finger panning (on unlocked canvas) and 2-finger pinch-scale + twist-rotation
   * on either the selected sticker/text overlay or the background photo.
   */
  function handleCanvasTouchMove(e) {
    const touches = e.nativeEvent.touches || [];
    const g = canvasGestureRef.current;

    if (touches.length >= 2) {
      const dist = getPinchDistance(touches);
      const mid = getPinchMidpoint(touches);
      const angle = getPinchAngle(touches);
      if (g.mode !== 'pinch') {
        const activeOverlay =
          selectedTextId === '__music__' && musicSticker
            ? { id: '__music__', ...musicSticker }
            : selectedTextId
            ? textOverlays.find((o) => o.id === selectedTextId)
            : null;
        if (!activeOverlay && imageLocked) return;
        canvasGestureRef.current = {
          mode: 'pinch',
          targetId: activeOverlay ? activeOverlay.id : null,
          startDist: Math.max(10, dist),
          baseScale: activeOverlay ? activeOverlay.scale || 1 : storyScale,
          startAngle: angle,
          baseRotation: activeOverlay ? activeOverlay.rotation || 0 : storyRotation,
          startX: mid.x,
          startY: mid.y,
          baseX: activeOverlay ? activeOverlay.x : storyPos.x,
          baseY: activeOverlay ? activeOverlay.y : storyPos.y,
          moved: true,
        };
        return;
      }

      const nextScale = Math.max(0.35, Math.min(4.0, g.baseScale * (dist / g.startDist)));
      let deltaAngle = angle - g.startAngle;
      if (deltaAngle > 180) deltaAngle -= 360;
      if (deltaAngle < -180) deltaAngle += 360;
      const nextRot = Math.round(g.baseRotation + deltaAngle);
      const dx = mid.x - g.startX;
      const dy = mid.y - g.startY;
      if (g.targetId === '__music__') {
        setMusicSticker((prev) =>
          prev
            ? {
                ...prev,
                scale: nextScale,
                rotation: nextRot,
                x: Math.max(-160, Math.min(160, g.baseX + dx)),
                y: Math.max(-260, Math.min(260, g.baseY + dy)),
              }
            : prev
        );
      } else if (g.targetId) {
        setTextOverlays((prev) =>
          prev.map((o) =>
            o.id === g.targetId
              ? {
                  ...o,
                  scale: nextScale,
                  rotation: nextRot,
                  x: Math.max(-160, Math.min(160, g.baseX + dx)),
                  y: Math.max(-260, Math.min(260, g.baseY + dy)),
                }
              : o
          )
        );
      } else if (!imageLocked) {
        setStoryScale(nextScale);
        setStoryRotation(nextRot);
        setStoryPos({
          x: Math.max(-190, Math.min(190, g.baseX + dx)),
          y: Math.max(-280, Math.min(280, g.baseY + dy)),
        });
      }
      return;
    }

    if (touches.length === 1 && g.mode === 'pan') {
      const dx = (touches[0].pageX ?? g.startX) - g.startX;
      const dy = (touches[0].pageY ?? g.startY) - g.startY;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) {
        g.moved = true;
      }
      if (!imageLocked && g.moved) {
        setStoryPos({
          x: Math.max(-190, Math.min(190, g.baseX + dx)),
          y: Math.max(-280, Math.min(280, g.baseY + dy)),
        });
      }
    }
  }

  /**
   * Ends active canvas gesture; if the user tapped without dragging, opens the text editor at tap coordinates.
   */
  function handleCanvasTouchEnd(e) {
    const g = canvasGestureRef.current;
    if (g.mode === 'pan' && !g.moved) {
      const pageX = e.nativeEvent.pageX ?? SCREEN_WIDTH / 2;
      const pageY = e.nativeEvent.pageY ?? Dimensions.get('window').height / 2;
      const relX = Math.max(-130, Math.min(130, Math.round(pageX - SCREEN_WIDTH / 2)));
      const relY = Math.max(-200, Math.min(200, Math.round(pageY - Dimensions.get('window').height / 2)));
      openTextEditor(null, { x: relX, y: relY });
    }
    canvasGestureRef.current.mode = 'none';
  }

  /**
   * Captures touch-start on a text overlay or music sticker, stopping propagation from the background canvas.
   * Escalates 2-finger touches to `handleCanvasTouchStart` so stickers can be pinch-resized and tilted.
   */
  function onStickerTouchStart(e, overlay) {
    e.stopPropagation();
    const touches = e.nativeEvent.touches || [];
    const wasSelected = selectedTextId === overlay.id;
    setSelectedTextId(overlay.id);
    if (touches.length >= 2) {
      stickerTouchRef.current.hadMultiTouch = true;
      stickerTouchRef.current.moved = true;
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
      hadMultiTouch: false,
      wasAlreadySelected: wasSelected,
      startTime: Date.now(),
    };
  }

  /**
   * Handles 1-finger sticker dragging (clamped within visible canvas bounds) or 2-finger pinch/tilt.
   */
  function onStickerTouchMove(e) {
    e.stopPropagation();
    const touches = e.nativeEvent.touches || [];
    if (touches.length >= 2) {
      stickerTouchRef.current.hadMultiTouch = true;
      stickerTouchRef.current.moved = true;
      handleCanvasTouchMove(e);
      return;
    }
    const st = stickerTouchRef.current;
    if (!st.id || touches.length !== 1 || st.hadMultiTouch) return;
    const dx = (touches[0].pageX ?? st.startX) - st.startX;
    const dy = (touches[0].pageY ?? st.startY) - st.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) {
      st.moved = true;
    }
    if (st.moved) {
      if (st.id === '__music__') {
        setMusicSticker((prev) =>
          prev
            ? {
                ...prev,
                x: Math.max(-160, Math.min(160, st.baseX + dx)),
                y: Math.max(-260, Math.min(260, st.baseY + dy)),
              }
            : prev
        );
        return;
      }
      setTextOverlays((prev) =>
        prev.map((o) =>
          o.id === st.id
            ? {
                ...o,
                x: Math.max(-160, Math.min(160, st.baseX + dx)),
                y: Math.max(-260, Math.min(260, st.baseY + dy)),
              }
            : o
        )
      );
    }
  }

  /**
   * Distinguishes a clean second tap on an already-selected sticker (opens text editor or flips music card/pill style)
   * from a drag or multi-touch release.
   */
  function onStickerTouchEnd(e, overlay) {
    e.stopPropagation();
    const remaining = e.nativeEvent.touches?.length || 0;
    const st = stickerTouchRef.current;
    if (remaining > 0) {
      st.hadMultiTouch = true;
      st.moved = true;
      return;
    }
    const isCleanTap =
      !st.moved &&
      !st.hadMultiTouch &&
      canvasGestureRef.current.mode !== 'pinch' &&
      Date.now() - (st.startTime || 0) < 350;

    if (isCleanTap && st.wasAlreadySelected) {
      if (overlay.id === '__music__') {
        setMusicSticker((prev) =>
          prev ? { ...prev, cardStyle: prev.cardStyle === 'card' ? 'pill' : 'card' } : prev
        );
      } else {
        openTextEditor(overlay);
      }
    } else {
      setSelectedTextId(overlay.id);
    }
    canvasGestureRef.current.mode = 'none';
  }

  /**
   * Opens the floating text-overlay editor either for an existing sticker or at a tapped spawn coordinate.
   */
  function openTextEditor(existing = null, spawnPos = null) {
    if (existing) {
      setEditingTextId(existing.id);
      setDraftText(existing.text);
      setDraftStyleId(existing.styleId || 'classic');
      setDraftColor(existing.color || '#FFFFFF');
      setDraftSpawnPos({ x: existing.x || 0, y: existing.y || 0 });
    } else {
      setEditingTextId(null);
      setDraftText('');
      setDraftStyleId('calligraphy');
      setDraftColor('#FFFFFF');
      setDraftSpawnPos(spawnPos || { x: 0, y: 0 });
    }
    setTextModalOpen(true);
  }

  /**
   * Commits the drafted text overlay (or deletes it if cleared to empty) and updates selection state.
   */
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
      setPhotoManualUnlock(false);
      setTextOverlays((prev) => [
        ...prev,
        {
          id: newId,
          text: clean,
          styleId: draftStyleId,
          color: draftColor,
          x: draftSpawnPos.x || 0,
          y: draftSpawnPos.y || 0,
          scale: 1,
          rotation: 0,
        },
      ]);
      setSelectedTextId(newId);
    }
    setTextModalOpen(false);
  }

  /**
   * Toggles a friend in the story's `@mention` list.
   */
  function toggleMentionFriend(friendObj) {
    setMentions((prev) => {
      const exists = prev.some((m) => m.id === friendObj.id);
      if (exists) return prev.filter((m) => m.id !== friendObj.id);
      return [...prev, { id: friendObj.id, username: friendObj.username, name: friendObj.name }];
    });
  }

  if (hasMedia) {
    const isStory = targetMode === 'story';
    const isVid = primaryAsset?.type === 'video';
    const liveDraftStyle = getOverlayTextStyle(draftStyleId, draftColor, false);
    const mentionMatch = draftText.match(/(?:^|\s)@([a-zA-Z0-9_.-]*)$/);
    const mentionSearch = mentionMatch ? mentionMatch[1].toLowerCase() : null;
    const suggestedMentionFriends =
      mentionSearch !== null
        ? friends
            .filter(
              (f) =>
                !mentionSearch ||
                f.username.toLowerCase().includes(mentionSearch) ||
                f.name.toLowerCase().includes(mentionSearch)
            )
            .slice(0, 8)
        : [];

    /**
     * Replaces the trailing `@partial` token in `draftText` with `@username ` and records the mention recipient.
     */
    function insertInlineMention(f) {
      setDraftText((prev) => prev.replace(/@([a-zA-Z0-9_.-]*)$/, `@${f.username} `));
      setMentions((prev) =>
        prev.some((m) => m.id === f.id)
          ? prev
          : [...prev, { id: f.id, username: f.username, name: f.name }]
      );
    }

    /**
     * Shared fullscreen text-overlay editor modal with 20 typography styles, inline `@mention` chips,
     * preset color swatches, and custom RGB/hex color bar.
     */
    const renderTextEditorModal = () => (
      <Modal
        visible={textModalOpen}
        transparent
        animationType="fade"
        onRequestClose={saveTextOverlay}
      >
        <KeyboardAvoidingView style={styles.textEditorBackdrop} behavior="padding">
          <Pressable style={{ flex: 1 }} onPress={saveTextOverlay}>
            <SafeAreaView style={{ flex: 1, justifyContent: 'space-between', padding: 16 }}>
              <View style={styles.textEditorTopRow} onStartShouldSetResponder={() => true}>
                <TouchableOpacity onPress={() => setTextModalOpen(false)} style={{ padding: 8 }}>
                  <Text style={{ color: '#fff', fontSize: 15, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingHorizontal: 6 }}
                >
                  {STORY_TEXT_STYLES.map((st) => {
                    const active = draftStyleId === st.id;
                    return (
                      <TouchableOpacity
                        key={st.id}
                        onPress={() => setDraftStyleId(st.id)}
                        style={[styles.textStyleChip, active && { backgroundColor: '#fff' }]}
                      >
                        <Text
                          style={{
                            color: active ? '#111' : '#fff',
                            fontSize: 13,
                            fontFamily: st.fontFamily,
                            fontWeight: st.fontFamily ? undefined : '800',
                          }}
                        >
                          {st.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                <TouchableOpacity onPress={saveTextOverlay} style={styles.textTickBtn}>
                  <Ionicons name="checkmark" size={20} color="#111" />
                </TouchableOpacity>
              </View>

              <View style={styles.textEditorCenter}>
                <View onStartShouldSetResponder={() => true} style={{ width: '92%', alignItems: 'center' }}>
                  <TextInput
                    autoFocus
                    multiline
                    style={[styles.textEditorInput, liveDraftStyle]}
                    placeholder="Type text..."
                    placeholderTextColor="rgba(255,255,255,0.5)"
                    value={draftText}
                    onChangeText={setDraftText}
                  />
                </View>
                <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 11, marginTop: 10 }}>
                  Type @friend to mention on screen · Tap ✓ or outside to place
                </Text>
              </View>

              <View style={{ gap: 6 }} onStartShouldSetResponder={() => true}>
                {suggestedMentionFriends.length > 0 && (
                  <ScrollView
                    horizontal
                    keyboardShouldPersistTaps="always"
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingVertical: 6 }}
                  >
                    {suggestedMentionFriends.map((f) => (
                      <TouchableOpacity
                        key={f.id}
                        onPress={() => insertInlineMention(f)}
                        style={styles.inlineMentionChip}
                      >
                        <Avatar name={f.name} avatarUrl={f.avatar_url} color={f.avatar_color} size={22} />
                        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>
                          @{f.username}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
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
                <CustomColorBar color={draftColor} onChangeColor={setDraftColor} />
              </View>
            </SafeAreaView>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    );

    /**
     * Shared bottom-sheet friend picker serving 3 modes: Close Friends story audience, Story `@mentions`,
     * and Post Co-Author Collaborator selection.
     */
    const renderFriendPickerModal = () => (
      <Modal
        visible={Boolean(friendPickerMode)}
        transparent
        animationType="slide"
        onRequestClose={() => setFriendPickerMode(null)}
      >
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
            <Text style={[styles.sheetTitle, { color: theme.ink }]}>
              {friendPickerMode === 'closeFriends'
                ? 'Choose Close Friends'
                : friendPickerMode === 'mention'
                ? '@ Mention Friends in Story'
                : 'Invite Post Collaborator'}
            </Text>
            <ScrollView style={{ maxHeight: 260, marginBottom: 12 }}>
              {friends.length === 0 ? (
                <Text style={{ color: theme.textMuted, fontSize: 13 }}>
                  No friends added yet. Add friends first!
                </Text>
              ) : (
                friends.map((f) => {
                  const checked =
                    friendPickerMode === 'closeFriends'
                      ? selectedFriends.includes(f.id)
                      : friendPickerMode === 'mention'
                      ? mentions.some((m) => m.id === f.id)
                      : collaborator?.id === f.id;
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
                      onPress={() => {
                        if (friendPickerMode === 'closeFriends') {
                          toggleCloseFriend(f.id);
                        } else if (friendPickerMode === 'mention') {
                          toggleMentionFriend(f);
                        } else {
                          setCollaborator((prev) => (prev?.id === f.id ? null : f));
                          setFriendPickerMode(null);
                        }
                      }}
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
              <TouchableOpacity onPress={() => setFriendPickerMode(null)} style={{ padding: 10 }}>
                <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Close</Text>
              </TouchableOpacity>
              {friendPickerMode === 'closeFriends' ? (
                <TouchableOpacity
                  style={{ backgroundColor: '#16A34A', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 11 }}
                  onPress={() => submitStory(true)}
                  disabled={posting}
                >
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                    {posting ? 'Posting...' : `Share (${selectedFriends.length})`}
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={{ backgroundColor: theme.accent, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 11 }}
                  onPress={() => setFriendPickerMode(null)}
                >
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>Done</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </Modal>
    );

    if (isStory) {
      /* FULLSCREEN NON-SCROLLING INSTAGRAM STORY EDITOR */
      return (
        <View style={styles.fullStoryRoot}>
          {/* Fullscreen Touch Canvas (Zero ScrollView interference!) */}
          <View
            style={styles.fullStoryCanvas}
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
                    { rotate: `${storyRotation}deg` },
                  ],
                },
              ]}
            >
              {isVid ? (
                <CapturedVideoPreview
                  uri={primaryAsset.uri}
                  style={{ width: '100%', height: '100%' }}
                  onDuration={setMeasuredVideoSec}
                />
              ) : (
                <FilteredPhoto
                  uri={primaryAsset.uri}
                  filter={filter}
                  style={{ width: '100%', height: '100%' }}
                  resizeMode="contain"
                />
              )}
            </View>

            {/* Draggable & 2-Finger Pinchable Song Card / Pill Sticker (when mode != music_only) */}
            {musicSticker && musicSticker.cardStyle !== 'music_only' && (
              <View
                onTouchStart={(e) => onStickerTouchStart(e, { id: '__music__', ...musicSticker })}
                onTouchMove={onStickerTouchMove}
                onTouchEnd={(e) => onStickerTouchEnd(e, { id: '__music__', ...musicSticker })}
                style={[
                  styles.stickerSlot,
                  selectedTextId === '__music__' && styles.stickerSelectedRing,
                  {
                    transform: [
                      { translateX: musicSticker.x || 0 },
                      { translateY: musicSticker.y || 0 },
                      { scale: musicSticker.scale || 1 },
                      { rotate: `${musicSticker.rotation || 0}deg` },
                    ],
                  },
                ]}
              >
                <StoryMusicSticker musicSticker={musicSticker} />
              </View>
            )}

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
                        { rotate: `${ov.rotation || 0}deg` },
                      ],
                    },
                  ]}
                >
                  <StoryTextBubble overlay={ov} />
                </View>
              );
            })}
          </View>

          {/* Instagram Floating Top Toolbar */}
          <SafeAreaView edges={['top']} style={styles.igTopToolsOverlay} pointerEvents="box-none">
            <View style={styles.igTopToolsRow}>
              <TouchableOpacity onPress={resetComposer} style={styles.igToolCircle}>
                <Ionicons name="close" size={23} color="#fff" />
              </TouchableOpacity>

              <View style={styles.igRightTools}>
                <TouchableOpacity onPress={() => openTextEditor(null)} style={styles.igToolCircle}>
                  <Text style={{ color: '#fff', fontWeight: '900', fontSize: 15 }}>Aa</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setFriendPickerMode('mention')}
                  style={[styles.igToolCircle, mentions.length > 0 && { backgroundColor: '#2563EB' }]}
                >
                  <Ionicons name="at" size={20} color="#fff" />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setSongModal(true)}
                  style={[styles.igToolCircle, selectedSong && { backgroundColor: '#3B82F6' }]}
                >
                  <Ionicons name="musical-notes" size={20} color="#fff" />
                </TouchableOpacity>
                {!isVid && (
                  <TouchableOpacity
                    onPress={() => setShowFiltersStrip((v) => !v)}
                    style={[styles.igToolCircle, showFiltersStrip && { backgroundColor: '#3B82F6' }]}
                  >
                    <Ionicons name="color-wand-outline" size={20} color="#fff" />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={() => setCommentsDisabled((v) => !v)}
                  style={[styles.igToolCircle, commentsDisabled && { backgroundColor: '#DC2626' }]}
                >
                  <Ionicons
                    name={commentsDisabled ? 'chatbubble-ellipses-outline' : 'chatbubble-ellipses'}
                    size={19}
                    color="#fff"
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setTargetMode('post')}
                  style={styles.igSwitchPostBtn}
                >
                  <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Post</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Lock/Unlock Photo + Mentions + Comments Off status badges */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
              {repostFromStory && (
                <View style={styles.statusTagPill}>
                  <Ionicons name="repeat" size={12} color="#60A5FA" />
                  <Text style={styles.statusTagText}>Reposting @{repostFromStory.ownerUsername}</Text>
                </View>
              )}
              {textOverlays.length > 0 && (
                <TouchableOpacity
                  onPress={() => setPhotoManualUnlock((v) => !v)}
                  style={[styles.statusTagPill, !imageLocked && { backgroundColor: 'rgba(37,99,235,0.75)' }]}
                >
                  <Ionicons name={imageLocked ? 'lock-closed' : 'lock-open'} size={12} color="#fff" />
                  <Text style={styles.statusTagText}>
                    {imageLocked ? 'Photo Locked (Tap to move photo)' : 'Photo Unlocked'}
                  </Text>
                </TouchableOpacity>
              )}
              {commentsDisabled && (
                <TouchableOpacity onPress={() => setCommentsDisabled(false)} style={[styles.statusTagPill, { backgroundColor: 'rgba(220,38,38,0.82)' }]}>
                  <Ionicons name="ban-outline" size={12} color="#fff" />
                  <Text style={styles.statusTagText}>Comments Off</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Floating Music Badge (Tap to re-cut, toggle mute, or delete) */}
            {selectedSong && (
              <View style={styles.igSongPill}>
                <TouchableOpacity
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}
                  onPress={() => setSongModal(true)}
                >
                  <Ionicons name="musical-notes" size={14} color="#60A5FA" />
                  <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }} numberOfLines={1}>
                    {selectedSong.label} ({selectedSong.startSec}s–{selectedSong.startSec + selectedSong.durationSec}s)
                  </Text>
                </TouchableOpacity>
                {!!selectedSong.previewUrl && (
                  <TouchableOpacity
                    onPress={() => setEditorAudioMuted((v) => !v)}
                    style={{ paddingLeft: 8 }}
                  >
                    <Ionicons
                      name={editorAudioMuted ? 'volume-mute' : 'volume-high'}
                      size={16}
                      color="#FDE047"
                    />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  onPress={() => {
                    setSelectedSong(null);
                    setMusicSticker(null);
                  }}
                  style={{ paddingLeft: 6 }}
                >
                  <Ionicons name="close-circle" size={16} color="rgba(255,255,255,0.75)" />
                </TouchableOpacity>
              </View>
            )}

            {/* Quick Edit / Delete pill for selected Text or Music Sticker */}
            {selectedTextId && (
              <View style={styles.igSelectedTextBar}>
                <TouchableOpacity
                  style={styles.selToolBtn}
                  onPress={() => {
                    if (selectedTextId === '__music__') {
                      setMusicSticker((prev) =>
                        prev ? { ...prev, cardStyle: prev.cardStyle === 'card' ? 'pill' : 'card' } : prev
                      );
                      return;
                    }
                    const found = textOverlays.find((o) => o.id === selectedTextId);
                    if (found) openTextEditor(found);
                  }}
                >
                  <Ionicons name="create-outline" size={14} color="#fff" />
                  <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>
                    {selectedTextId === '__music__' ? 'Switch Box/Bar' : 'Edit Text'}
                  </Text>
                </TouchableOpacity>
                {selectedTextId === '__music__' && (
                  <TouchableOpacity style={styles.selToolBtn} onPress={() => setSongModal(true)}>
                    <Ionicons name="musical-notes" size={14} color="#60A5FA" />
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Change</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.selToolBtn, { backgroundColor: '#DC2626' }]}
                  onPress={() => {
                    if (selectedTextId === '__music__') {
                      setMusicSticker(null);
                      setSelectedTextId(null);
                      return;
                    }
                    setTextOverlays((prev) => prev.filter((o) => o.id !== selectedTextId));
                    setSelectedTextId(null);
                  }}
                >
                  <Ionicons name="trash-outline" size={14} color="#fff" />
                </TouchableOpacity>
              </View>
            )}
          </SafeAreaView>

          {/* Instagram Floating Bottom Dock: Optional Filters + Caption + Your Story / Close Friends */}
          <KeyboardAvoidingView behavior="padding" style={styles.igBottomDock}>
            <SafeAreaView edges={['bottom']} style={{ gap: 10 }}>
              {showFiltersStrip && !isVid && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 14, gap: 8 }}
                >
                  {PHOTO_FILTERS.map((f) => {
                    const active = filter === f.id;
                    return (
                      <TouchableOpacity
                        key={f.id}
                        style={[
                          styles.liveFilterChip,
                          active && styles.liveFilterChipActive,
                        ]}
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

              {showCaptionInput && (
                <View style={styles.igCaptionFloat}>
                  <TextInput
                    style={styles.igCaptionInput}
                    placeholder="Add a caption..."
                    placeholderTextColor="rgba(255,255,255,0.6)"
                    value={caption}
                    onChangeText={setCaption}
                  />
                </View>
              )}

              <View style={styles.igShareBottomRow}>
                <TouchableOpacity
                  style={styles.igYourStoryBtn}
                  onPress={() => submitStory(false)}
                  disabled={posting}
                >
                  <Ionicons name="earth-outline" size={18} color="#111827" />
                  <Text style={{ color: '#111827', fontWeight: '800', fontSize: 14 }}>
                    {posting ? 'Sharing...' : 'Your Story'}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.igCloseFriendsBtn}
                  onPress={() => setFriendPickerMode('closeFriends')}
                  disabled={posting}
                >
                  <Ionicons name="star" size={16} color="#fff" />
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                    Close Friends
                  </Text>
                </TouchableOpacity>
              </View>
            </SafeAreaView>
          </KeyboardAvoidingView>

          <SongPickerModal
            visible={songModal}
            onClose={() => setSongModal(false)}
            onSelect={handleSelectSong}
            activeFilter={filter}
            isVideo={isVid}
            videoDurationSec={effectiveVideoDurationSec}
          />

          {renderTextEditorModal()}

          {renderFriendPickerModal()}
        </View>
      );
    }

    /* MULTI-MEDIA POST COMPOSER */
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
          <View style={{ width: 34 }} />
        </View>

        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 34 }}>
          <View style={{ marginBottom: 12 }}>
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
              {mediaAssets.map((asset, idx) => (
                <View key={`${asset.uri}_${idx}`} style={styles.carouselSlide}>
                  {asset.type === 'video' ? (
                    <PostVideoPreview
                      uri={asset.uri}
                      style={styles.capturedPreview}
                      onDuration={idx === 0 ? setMeasuredVideoSec : undefined}
                    />
                  ) : (
                    <FilteredPhoto uri={asset.uri} filter={filter} style={styles.capturedPreview} />
                  )}
                  {idx === 0 && (
                    <View pointerEvents="box-none" style={styles.postStickerStage}>
                      {musicSticker && musicSticker.cardStyle !== 'music_only' && (
                        <View
                          onTouchStart={(e) => onStickerTouchStart(e, { id: '__music__', ...musicSticker })}
                          onTouchMove={onStickerTouchMove}
                          onTouchEnd={(e) => onStickerTouchEnd(e, { id: '__music__', ...musicSticker })}
                          style={[
                            styles.stickerSlot,
                            selectedTextId === '__music__' && styles.stickerSelectedRing,
                            {
                              transform: [
                                { translateX: (musicSticker.x || 0) * 0.85 },
                                { translateY: (musicSticker.y || 0) * 0.55 },
                                { scale: Math.min(1.4, musicSticker.scale || 1) },
                                { rotate: `${musicSticker.rotation || 0}deg` },
                              ],
                            },
                          ]}
                        >
                          <StoryMusicSticker musicSticker={musicSticker} compact />
                        </View>
                      )}
                      {textOverlays.map((ov) => (
                        <View
                          key={ov.id}
                          onTouchStart={(e) => onStickerTouchStart(e, ov)}
                          onTouchMove={onStickerTouchMove}
                          onTouchEnd={(e) => onStickerTouchEnd(e, ov)}
                          style={[
                            styles.stickerSlot,
                            selectedTextId === ov.id && styles.stickerSelectedRing,
                            {
                              transform: [
                                { translateX: ov.x * 0.85 },
                                { translateY: ov.y * 0.55 },
                                { scale: Math.min(1.6, ov.scale || 1) },
                                { rotate: `${ov.rotation || 0}deg` },
                              ],
                            },
                          ]}
                        >
                          <StoryTextBubble overlay={ov} compact />
                        </View>
                      ))}
                    </View>
                  )}
                  <View style={styles.slideCountBadge}>
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>
                      {idx + 1} / {mediaAssets.length}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.removeSlideBtn}
                    onPress={() => removeMediaSlideAt(idx)}
                  >
                    <Ionicons name="close" size={16} color="#fff" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <TouchableOpacity
                style={[styles.addMoreBtn, { flex: 1, marginTop: 0, backgroundColor: theme.surface, borderColor: theme.border }]}
                onPress={() => {
                  setTargetMode('post');
                  setAppendCameraCapture(true);
                }}
              >
                <Ionicons name="camera-outline" size={17} color={theme.accent} />
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                  + Camera
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.addMoreBtn, { flex: 1, marginTop: 0, backgroundColor: theme.surface, borderColor: theme.border }]}
                onPress={() => pickFromGallery(true)}
              >
                <Ionicons name="images-outline" size={17} color={theme.accent} />
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                  + Media ({mediaAssets.length}/10)
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.addMoreBtn, { flex: 1, marginTop: 0, backgroundColor: theme.surface, borderColor: theme.border }]}
                onPress={() => openTextEditor(null)}
              >
                <Text style={{ color: theme.accent, fontWeight: '900', fontSize: 14 }}>Aa</Text>
                <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                  Add Text
                </Text>
              </TouchableOpacity>
            </View>

            {selectedTextId && (
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, justifyContent: 'center' }}>
                <TouchableOpacity
                  style={styles.selToolBtn}
                  onPress={() => {
                    const found = textOverlays.find((o) => o.id === selectedTextId);
                    if (found) openTextEditor(found);
                  }}
                >
                  <Ionicons name="create-outline" size={14} color="#fff" />
                  <Text style={{ color: '#fff', fontSize: 11, fontWeight: '700' }}>Edit Selected Text</Text>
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
          </View>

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
            placeholder="Write a caption for your post..."
            placeholderTextColor={theme.placeholder}
            value={caption}
            onChangeText={setCaption}
          />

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
                {selectedSong ? selectedSong.label : 'Add & cut song (Start & End)...'}
              </Text>
              {selectedSong && (
                <Text style={{ color: theme.accentText, fontSize: 11, fontWeight: '600', marginTop: 2 }}>
                  Clip: {selectedSong.startSec || 0}s – {(selectedSong.startSec || 0) + (selectedSong.durationSec || 15)}s ({selectedSong.durationSec}s)
                </Text>
              )}
            </View>
            {selectedSong ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {!!selectedSong.previewUrl && (
                  <TouchableOpacity onPress={() => setEditorAudioMuted((v) => !v)}>
                    <Ionicons
                      name={editorAudioMuted ? 'volume-mute' : 'volume-high'}
                      size={18}
                      color={theme.accent}
                    />
                  </TouchableOpacity>
                )}
                <TouchableOpacity onPress={() => { setSelectedSong(null); setMusicSticker(null); }}>
                  <Ionicons name="close-circle" size={18} color={theme.textMuted} />
                </TouchableOpacity>
              </View>
            ) : (
              <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.songBtn, { backgroundColor: theme.surface, borderColor: theme.border }]}
            onPress={() => setFriendPickerMode('collab')}
          >
            <Ionicons name="people-outline" size={18} color={theme.accent} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: collaborator ? theme.ink : theme.textMuted, fontSize: 14, fontWeight: collaborator ? '700' : '500' }}>
                {collaborator ? `Collaborating with @${collaborator.username}` : 'Invite Collaborator (Co-Post with Friend)...'}
              </Text>
            </View>
            {collaborator ? (
              <TouchableOpacity onPress={() => setCollaborator(null)}>
                <Ionicons name="close-circle" size={18} color={theme.textMuted} />
              </TouchableOpacity>
            ) : (
              <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
            )}
          </TouchableOpacity>

          <View
            style={[
              styles.songBtn,
              { backgroundColor: theme.surface, borderColor: theme.border, justifyContent: 'space-between' },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="chatbubble-ellipses-outline" size={18} color={commentsDisabled ? '#DC2626' : theme.accent} />
              <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '600' }}>Turn Off Comments</Text>
            </View>
            <Switch value={commentsDisabled} onValueChange={setCommentsDisabled} />
          </View>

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
        </ScrollView>

        <SongPickerModal
          visible={songModal}
          onClose={() => setSongModal(false)}
          onSelect={handleSelectSong}
          activeFilter={filter}
          isVideo={isVid}
          videoDurationSec={effectiveVideoDurationSec}
        />

        {renderTextEditorModal()}
        {renderFriendPickerModal()}
      </SafeAreaView>
    );
  }

  // Render loading screen while camera permissions initialize, or permission prompt with gallery fallback
  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;

  if (!permission.granted) {
    return (
      <SafeAreaView style={[styles.permBox, { backgroundColor: theme.bg }]}>
        <Ionicons name="camera-outline" size={54} color={theme.accent} />
        <Text style={{ color: theme.ink, fontSize: 19, fontWeight: '800', marginTop: 12 }}>
          Enable Live Camera
        </Text>
        <Text style={{ color: theme.textMuted, textAlign: 'center', marginTop: 6, fontSize: 13 }}>
          Allow camera access to shoot Stories or multi-photo/video Posts inside FriendSpace.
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

  /* LIVE CAMERA VIEWFINDER (Mounted only when tab is focused to save hardware camera battery) */
  return (
    <SwipeTabWrapper
      prevTab="Home"
      nextTab="Messages"
      navigation={navigation}
      enabled={!hasMedia && !recording}
      style={styles.liveWrap}
    >
      {/* Active Camera Preview */}
      {isFocused && (
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing={facing}
          flash={flash}
          mode={captureMode}
          videoQuality="1080p"
          autofocus="on"
        />
      )}

      {/* Live Color Filter Tint Overlay in Photo Mode */}
      {captureMode === 'picture' && <FilterOverlay filter={filter} />}

      {/* Top Viewfinder Controls: Flash / Back, Mode Badge, Lens Flip */}
      <SafeAreaView edges={['top']} style={styles.camTopBar}>
        {appendCameraCapture ? (
          <TouchableOpacity
            style={styles.camPillBtn}
            onPress={() => setAppendCameraCapture(false)}
          >
            <Ionicons name="arrow-back" size={20} color="#fff" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={styles.camPillBtn}
            onPress={() => setFlash((f) => (f === 'off' ? 'on' : 'off'))}
          >
            <Ionicons name={flash === 'on' ? 'flash' : 'flash-off'} size={20} color="#fff" />
          </TouchableOpacity>
        )}
        <View style={styles.camTitleBadge}>
          <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>
            {recording
              ? '● Recording...'
              : appendCameraCapture
              ? `POST SHOT #${mediaAssets.length + 1} • ${captureMode === 'video' ? 'Video' : activeFilterObj.label}`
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

      {/* Bottom Viewfinder Dock: Filter Strip, Photo/Video Toggle, Gallery + Shutter, Post/Story Switcher */}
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
    </SwipeTabWrapper>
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
  targetSwitchRow: { flexDirection: 'row', justifyContent: 'center', gap: 18, marginTop: 14 },
  targetTab: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16 },
  targetTabActive: { backgroundColor: 'rgba(255,255,255,0.2)' },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 },
  permBtn: { marginTop: 18, paddingHorizontal: 24, paddingVertical: 13, borderRadius: 12 },

  /* Fullscreen Instagram Story Editor */
  fullStoryRoot: { flex: 1, backgroundColor: '#000' },
  fullStoryCanvas: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  storyMediaTransformWrap: { width: '100%', height: '100%' },
  stickerSlot: { position: 'absolute', zIndex: 15, padding: 4 },
  stickerSelectedRing: {
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#60A5FA',
    borderRadius: 10,
  },
  igTopToolsOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 30,
    paddingHorizontal: 14,
    paddingTop: 8,
    gap: 10,
  },
  igTopToolsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  igRightTools: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  igToolCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  igSwitchPostBtn: {
    paddingHorizontal: 12,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  igSongPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15,23,42,0.78)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    maxWidth: '88%',
  },
  igSelectedTextBar: {
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  selToolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15,23,42,0.85)',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
  },
  igBottomDock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 30,
    paddingBottom: 10,
  },
  igCaptionFloat: { paddingHorizontal: 14 },
  igCaptionInput: {
    backgroundColor: 'rgba(0,0,0,0.65)',
    color: '#fff',
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    fontSize: 14,
  },
  igShareBottomRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingBottom: 4,
  },
  igYourStoryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#FFFFFF',
    paddingVertical: 14,
    borderRadius: 24,
  },
  igCloseFriendsBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#16A34A',
    paddingVertical: 14,
    borderRadius: 24,
  },

  /* Post Composer */
  reviewContainer: { flex: 1 },
  reviewTopBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 10 },
  iconCircle: { padding: 6 },
  modeSwitchTop: { flexDirection: 'row', padding: 3, borderRadius: 18, borderWidth: 1 },
  modeSwitchChip: { paddingHorizontal: 14, paddingVertical: 5, borderRadius: 15 },
  carouselSlide: { width: SCREEN_WIDTH - 28, position: 'relative' },
  postStickerStage: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 16,
  },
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

  textEditorBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.48)' },
  textEditorTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  textStyleChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)', backgroundColor: 'rgba(0,0,0,0.35)' },
  textTickBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  statusTagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(0,0,0,0.62)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
  },
  statusTagText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  inlineMentionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(37,99,235,0.9)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  textEditorCenter: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  textEditorInput: { fontSize: 28, textAlign: 'center', minWidth: 220, maxWidth: '90%' },
  colorSwatchesRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  colorDot: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)' },
  colorDotActive: { borderColor: '#fff', transform: [{ scale: 1.2 }] },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20 },
  sheetTitle: { fontSize: 18, fontWeight: '800', marginBottom: 14 },
  friendPickRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 11, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
});
