// HINGLISH SUMMARY (FE-B): All-in-one Group Circle workspace — isme 5 tabs hain: Live Chat, Day-Grouped Photos (July 4/July 5) + Play Game button, Plans (RSVPs), Polls (live voting) aur Members (Multi-Admin + Streak).

/**
 * @file GroupDetailScreen.js
 * @description Comprehensive 4-tab Group Workspace: Real-Time Chat, Date-Grouped Photo Wall + Memory Game,
 * Hangout Plans & Polls, and Admin/Member Management with synced custom chat wallpaper.
 * @layer Mobile Screen (mobile/src/screens)
 *
 * Key Symbols & Socket/API Events:
 * - Socket.IO (`socketRef`): Joins `join_group`, listens for `receive_message`, `delete_message`,
 *   `group_streak_updated`, `memory_game_state`, `memory_game_rolled`, `memory_game_chat_msg`,
 *   and `memory_game_ended`; emits `send_message`, `memory_game_start/join/leave`, `leave_group`.
 * - Chat Tab: Supports text, Pro voice notes, gallery photos/videos, files, live GPS location,
 *   GIFs/custom stickers, shared stories/posts/profiles, and long-press/trash message deletion.
 * - Photos Tab: Builds date-grouped 3-column `SectionList` (`buildPhotoSections`), supports Photo Wall uploads
 *   with filters (`PHOTO_FILTERS`), emoji reactions, and launches `MemoryGameModal` ("Dive into Old Memories").
 * - Plans & Polls Tab: RSVP hangout plans with 1-hour-before local alarm reminders (`getReminderText`) and live polls.
 * - Members Tab: Group avatar/theme editing, adding non-member friends, and Admin role promotion/dismissal/removal.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  SectionList,
  Modal,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Dimensions,
  Image,
  Keyboard,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { io } from 'socket.io-client';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Location from 'expo-location';
import {
  useAudioRecorder,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  createAudioPlayer,
} from 'expo-audio';
import { apiFetch, resolveMediaUrl } from '../api';
import { getServerUrl } from '../config';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ScreenBackground from '../components/ScreenBackground';
import FilteredPhoto, { PHOTO_FILTERS } from '../components/FilteredPhoto';
import Avatar from '../components/Avatar';
import UserProfileModal from '../components/UserProfileModal';
import StoryViewerModal from '../components/StoryViewerModal';
import MemoryGameModal from '../components/MemoryGameModal';
import StickerGifModal from '../components/StickerGifModal';
import StickerBubble, { isGifOrStickerMessage } from '../components/StickerBubble';
import VoiceRecordingBar from '../components/VoiceRecordingBar';
import ChatMediaViewerModal, {
  isImageFile,
  isVideoFile,
  isSharedStoryItem,
  isSharedPostItem,
  isSharedProfileItem,
  openSharedStoryItem,
  openSharedPostItem,
  SharedStoryChatCard,
  SharedPostChatCard,
  SharedProfileChatCard,
  SharedPostViewerModal,
} from '../components/ChatMediaViewerModal';

const REACTION_EMOJIS = ['❤️', '🔥', '😂', '👍'];
const GRID_TILE_SIZE = (Dimensions.get('window').width - 28) / 3;

/**
 * Formats a database UTC timestamp into local `HH:MM` chat bubble time.
 */
function formatTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Computes countdown reminder text for plans with `alarm_enabled` and a valid `event_timestamp`.
 */
function getReminderText(plan) {
  if (!plan.alarm_enabled || !plan.event_timestamp) return null;
  const target = new Date(plan.event_timestamp).getTime();
  if (Number.isNaN(target)) return null;
  const diffMins = Math.round((target - Date.now()) / 60000);
  if (diffMins > 0 && diffMins <= 60) {
    return `Get ready for "${plan.title}"! Starts in ${diffMins} mins`;
  }
  if (diffMins > 60) {
    return `1-hr reminder alarm active`;
  }
  return null;
}

/**
 * Normalizes local asset URIs with `file://` or `content://` for multipart FormData uploads.
 */
function toFileUri(uri) {
  return uri.startsWith('file://') || uri.startsWith('content://') ? uri : `file://${uri}`;
}

/**
 * Parses SQLite UTC timestamps (`YYYY-MM-DD HH:MM:SS` or ISO) into local `Date` instances.
 */
function parseUtcDate(dateStr) {
  if (!dateStr) return null;
  const normalized = String(dateStr).includes('T')
    ? String(dateStr)
    : `${String(dateStr).replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Returns a local calendar day key (`YYYY-MM-DD`) for grouping Photo Wall memories by local date.
 */
function getLocalDayKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Converts a local `Date` into a friendly section heading (`Today`, `Yesterday`, `14 Aug`, or `14 Aug 2025`).
 */
function formatDateSectionLabel(d) {
  if (!d) return 'Earlier';
  const now = new Date();
  const todayKey = getLocalDayKey(now);
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  const yestKey = getLocalDayKey(yest);
  const targetKey = getLocalDayKey(d);
  if (targetKey === todayKey) return 'Today';
  if (targetKey === yestKey) return 'Yesterday';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getDate()} ${months[d.getMonth()]}`;
  }
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Groups flat photo items by local date and chunks each date group into 3-column rows for `SectionList`.
 * @param {Array<object>} photosList
 * @returns {Array<{ key: string, title: string, count: number, data: Array<Array<object>> }>}
 */
function buildPhotoSections(photosList) {
  const groups = new Map();
  for (const item of photosList || []) {
    const d = parseUtcDate(item.created_at);
    const key = d ? getLocalDayKey(d) : 'unknown';
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        title: formatDateSectionLabel(d),
        items: [],
      });
    }
    groups.get(key).items.push(item);
  }
  const sections = [];
  for (const g of groups.values()) {
    const rows = [];
    for (let i = 0; i < g.items.length; i += 3) {
      rows.push(g.items.slice(i, i + 3));
    }
    sections.push({
      key: g.key,
      title: g.title,
      count: g.items.length,
      data: rows,
    });
  }
  return sections;
}

/**
 * Full-featured Group Workspace screen combining Chat, Photo Wall, Memory Game, Plans/Polls, and Members.
 * @param {object} props
 * @param {object} props.route - Expects `{ groupId, groupName, autoJoinMemoryGame? }`.
 * @param {object} props.navigation - React Navigation stack controller.
 */
export default function GroupDetailScreen({ route, navigation }) {
  const { groupId, groupName, autoJoinMemoryGame } = route.params;
  const { user, token, setActiveChat, fetchNotifications } = useAuth();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  const [activeTab, setActiveTab] = useState('chat');
  const [kbOpen, setKbOpen] = useState(false);
  const [groupInfo, setGroupInfo] = useState({
    name: groupName,
    streak_count: 0,
    avatar_url: '',
    chat_bg_url: '',
  });
  const [messages, setMessages] = useState([]);
  const [msgText, setMsgText] = useState('');
  const [photos, setPhotos] = useState([]);
  const [plans, setPlans] = useState([]);
  const [polls, setPolls] = useState([]);
  const [members, setMembers] = useState([]);
  const [myRole, setMyRole] = useState('member');
  const [allFriends, setAllFriends] = useState([]);

  // Photo upload, filter & preview
  const [captionModal, setCaptionModal] = useState(false);
  const [pickedImage, setPickedImage] = useState(null);
  const [photoCaption, setPhotoCaption] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('original');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState(null);

  // Date-grouped photos & Live Memory Game
  const [gamesPopupVisible, setGamesPopupVisible] = useState(false);
  const [memoryGameModalVisible, setMemoryGameModalVisible] = useState(false);
  const [memoryGameState, setMemoryGameState] = useState(null);
  const autoJoinedRef = useRef(false);
  const photoSections = useMemo(() => buildPhotoSections(photos), [photos]);

  // Voice recording (with Lock & Cancel) & playback
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [recordLocked, setRecordLocked] = useState(false);
  const [recordStartMs, setRecordStartMs] = useState(0);
  const [playingId, setPlayingId] = useState(null);
  const playerRef = useRef(null);
  const recordStartRef = useRef(0);
  const [stickerGifOpen, setStickerGifOpen] = useState(false);
  const [memberActionTarget, setMemberActionTarget] = useState(null);

  // Plan & Poll modals
  const [planModal, setPlanModal] = useState(false);
  const [planTitle, setPlanTitle] = useState('');
  const [planDate, setPlanDate] = useState('');
  const [planTimestamp, setPlanTimestamp] = useState('');
  const [planLocation, setPlanLocation] = useState('');
  const [planDesc, setPlanDesc] = useState('');
  const [alarmEnabled, setAlarmEnabled] = useState(true);

  const [pollModal, setPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '', '']);

  // Add member, Edit Group, Attachments & Inspect Profile modals
  const [attachModal, setAttachModal] = useState(false);
  const [addMemberModal, setAddMemberModal] = useState(false);
  const [editGroupModal, setEditGroupModal] = useState(false);
  const [editName, setEditName] = useState(groupName);
  const [editDesc, setEditDesc] = useState('');
  const [inspectUserId, setInspectUserId] = useState(null);
  const [viewerMedia, setViewerMedia] = useState(null);
  const [sharedStoryUser, setSharedStoryUser] = useState(null);
  const [sharedPostView, setSharedPostView] = useState(null);

  const socketRef = useRef(null);
  const flatListRef = useRef(null);

  // Track keyboard visibility to adjust bottom safe-area padding on the chat composer bar
  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => {
      setKbOpen(true);
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 120);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKbOpen(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  /**
   * Parallel-loads messages, photo wall, hangout plans, polls, group metadata/members,
   * friend list (for invites), and any active Memory Game session.
   */
  const loadAll = useCallback(async () => {
    try {
      const [mData, pData, plData, pollData, gData, fData, gameData] = await Promise.all([
        apiFetch(`/api/groups/${groupId}/messages`, { token }),
        apiFetch(`/api/groups/${groupId}/photos`, { token }),
        apiFetch(`/api/groups/${groupId}/plans`, { token }),
        apiFetch(`/api/groups/${groupId}/polls`, { token }),
        apiFetch(`/api/groups/${groupId}`, { token }),
        apiFetch('/api/friends', { token }),
        apiFetch(`/api/groups/${groupId}/memory-game`, { token }).catch(() => ({ game: null })),
      ]);
      setMessages(mData.messages || []);
      setPhotos(pData.photos || []);
      setPlans(plData.plans || []);
      setPolls(pollData.polls || []);
      if (gData.group) setGroupInfo(gData.group);
      setMembers(gData.members || []);
      setMyRole(gData.myRole || 'member');
      setAllFriends(fData.friends || []);
      setMemoryGameState(gameData?.game || null);
      fetchNotifications(token);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }, [groupId, token, fetchNotifications]);

  // Establish Socket.IO connection for group chat, streak increments, and live Memory Game events
  useEffect(() => {
    setActiveChat({ kind: 'group', id: groupId });
    loadAll();

    const socket = io(getServerUrl(), {
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_group', groupId);
      // Support deep-linking straight into an active Memory Game from a push/in-app notification
      if (autoJoinMemoryGame && !autoJoinedRef.current) {
        autoJoinedRef.current = true;
        setActiveTab('photos');
        socket.emit('memory_game_join', { groupId });
        setMemoryGameModalVisible(true);
        navigation.setParams({ autoJoinMemoryGame: false });
      }
    });

    socket.on('receive_message', (msg) => {
      if (Number(msg.group_id) === Number(groupId)) {
        setMessages((prev) => [...prev, msg]);
        if (Number(msg.sender_id) !== Number(user?.id)) {
          apiFetch(`/api/groups/${groupId}/read`, { method: 'POST', token })
            .then(() => fetchNotifications(token))
            .catch(() => {});
        }
      }
    });

    socket.on('delete_message', ({ messageId }) => {
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    });

    socket.on('group_streak_updated', (payload) => {
      if (payload && Number(payload.groupId) === Number(groupId)) {
        setGroupInfo((prev) => ({ ...prev, streak_count: payload.streak_count }));
      }
    });

    socket.on('memory_game_state', (state) => {
      if (state === null) {
        setMemoryGameState(null);
        return;
      }
      if (state && Number(state.groupId) === Number(groupId)) {
        setMemoryGameState(state);
      }
    });

    socket.on('memory_game_rolled', (state) => {
      if (state && Number(state.groupId) === Number(groupId)) {
        setMemoryGameState(state);
      }
    });

    socket.on('memory_game_chat_msg', (msg) => {
      if (!msg) return;
      setMemoryGameState((prev) => {
        if (!prev) return prev;
        const exists = (prev.chatMessages || []).some((m) => m.id === msg.id);
        if (exists) return prev;
        return {
          ...prev,
          chatMessages: [...(prev.chatMessages || []).slice(-59), msg],
        };
      });
    });

    socket.on('memory_game_ended', (payload) => {
      if (payload && Number(payload.groupId) === Number(groupId)) {
        setMemoryGameState(null);
        setMemoryGameModalVisible(false);
        if (payload.endedBy && payload.endedBy !== user?.name) {
          Alert.alert('Game Ended', `${payload.endedBy} ended Dive into Old Memories.`);
        }
      }
    });

    return () => {
      setActiveChat(null);
      socket.emit('leave_group', groupId);
      socket.disconnect();
      if (playerRef.current) {
        playerRef.current.remove();
        playerRef.current = null;
      }
    };
  }, [groupId, token, loadAll]);

  /**
   * Emits a text chat message to the active group Socket.IO room.
   */
  function handleSendText() {
    if (!msgText.trim() || !socketRef.current) return;
    socketRef.current.emit('send_message', { groupId, content: msgText.trim() });
    setMsgText('');
  }

  /**
   * Opens document picker and uploads an arbitrary file attachment (`POST /api/groups/:id/file`).
   */
  async function pickAndSendFile() {
    setAttachModal(false);
    try {
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.[0]) return;
      const file = res.assets[0];

      let uri = file.uri;
      if (!uri.startsWith('file://') && !uri.startsWith('content://')) {
        uri = `file://${uri}`;
      }

      const form = new FormData();
      form.append('file', {
        uri,
        name: file.name || `file_${Date.now()}`,
        type: file.mimeType || 'application/octet-stream',
      });

      await apiFetch(`/api/groups/${groupId}/file`, {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });
    } catch (err) {
      Alert.alert('File Upload Error', err.message);
    }
  }

  /**
   * Selects up to 10 photos/videos from gallery and uploads them sequentially to group chat.
   */
  async function pickAndSendChatGallery() {
    setAttachModal(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow gallery access to share photos and videos.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: 10,
      quality: 1,
      videoMaxDuration: 60,
    });
    if (!res.canceled && res.assets?.length) {
      try {
        for (let i = 0; i < res.assets.length; i++) {
          const asset = res.assets[i];
          const isVid = asset.type === 'video' || asset.mimeType?.startsWith('video/');
          const form = new FormData();
          form.append('type', isVid ? 'video' : 'photo');
          form.append('file', {
            uri: toFileUri(asset.uri),
            name:
              asset.fileName ||
              (isVid ? `chat_video_${Date.now()}_${i}.mp4` : `chat_photo_${Date.now()}_${i}.jpg`),
            type: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
          });
          await apiFetch(`/api/groups/${groupId}/file`, {
            method: 'POST',
            token,
            body: form,
            isFormData: true,
          });
        }
      } catch (err) {
        Alert.alert('Gallery Send Error', err.message);
      }
    }
  }

  /**
   * Shares current GPS location (with reverse-geocoded street/city label) to group chat.
   */
  async function sendLiveLocation() {
    setAttachModal(false);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Allow location access to share your live location.');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const { latitude, longitude } = pos.coords;
      let label = `Live Location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`;
      try {
        const places = await Location.reverseGeocodeAsync({ latitude, longitude });
        if (places?.[0]) {
          const p = places[0];
          label = [p.name, p.street, p.city].filter(Boolean).join(', ') || label;
        }
      } catch {
        // fallback to coords label
      }

      await apiFetch(`/api/groups/${groupId}/location`, {
        method: 'POST',
        token,
        body: { lat: latitude, lng: longitude, label },
      });
    } catch (err) {
      Alert.alert('Location Error', err.message);
    }
  }

  /**
   * Starts Pro-gated voice note recording in group chat.
   */
  async function startRecording() {
    if (user?.subscription_tier !== 'pro') {
      Alert.alert('Pro Feature', 'Voice messages are available on FriendSpace Pro (₹99/mo).', [
        { text: 'Not Now', style: 'cancel' },
        { text: 'Upgrade', onPress: () => navigation.navigate('MainTabs', { screen: 'Profile' }) },
      ]);
      return;
    }
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Microphone access is required for voice notes.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      const nowMs = Date.now();
      recordStartRef.current = nowMs;
      setRecordStartMs(nowMs);
      setRecordLocked(false);
      setRecording(true);
    } catch (err) {
      Alert.alert('Recording Error', err.message);
    }
  }

  /**
   * Cancels and discards the active voice recording.
   */
  async function cancelRecording() {
    try {
      await audioRecorder.stop();
    } catch {}
    setRecording(false);
    setRecordLocked(false);
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    } catch {}
  }

  /**
   * Finalizes and uploads the recorded audio clip to `POST /api/groups/:id/voice`.
   */
  async function stopAndSendRecording() {
    if (!recording) return;
    try {
      await audioRecorder.stop();
      let uri = audioRecorder.uri;
      const durationSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
      setRecording(false);
      setRecordLocked(false);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });

      if (!uri) return;
      if (!uri.startsWith('file://') && !uri.startsWith('content://')) {
        uri = `file://${uri}`;
      }

      const ext = uri.split('.').pop()?.toLowerCase() || 'm4a';
      const mimeType = ext === '3gp' ? 'audio/3gpp' : 'audio/mp4';

      const form = new FormData();
      form.append('audio', { uri, name: `voice_${Date.now()}.${ext}`, type: mimeType });
      form.append('durationSec', String(durationSec));

      await apiFetch(`/api/groups/${groupId}/voice`, {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });
    } catch (err) {
      setRecording(false);
      setRecordLocked(false);
      Alert.alert('Voice Upload Error', err.message);
    }
  }

  /**
   * Sends a selected GIF into group chat (`POST /api/groups/:id/media-item`).
   */
  async function sendGroupGif(gif) {
    try {
      await apiFetch(`/api/groups/${groupId}/media-item`, {
        method: 'POST',
        token,
        body: { kind: 'gif', url: gif.url, title: gif.title || 'GIF' },
      });
    } catch (err) {
      Alert.alert('GIF Error', err.message);
    }
  }

  /**
   * Sends a selected FriendSpace preset or custom photo sticker into group chat.
   */
  async function sendGroupSticker(sticker) {
    try {
      await apiFetch(`/api/groups/${groupId}/media-item`, {
        method: 'POST',
        token,
        body: {
          kind: 'sticker',
          url: sticker.image_url || '',
          title: sticker.title || sticker.overlay_text || 'Sticker',
          sticker,
        },
      });
    } catch (err) {
      Alert.alert('Sticker Error', err.message);
    }
  }

  /**
   * Admin-only: promotes a member to `'admin'` or demotes back to `'member'`.
   */
  async function updateMemberRole(targetMember, nextRole) {
    try {
      const data = await apiFetch(`/api/groups/${groupId}/members/${targetMember.id}/role`, {
        method: 'PATCH',
        token,
        body: { role: nextRole },
      });
      setMemberActionTarget(null);
      Alert.alert('Updated', data.message || `Updated ${targetMember.name} role`);
      loadAll();
    } catch (err) {
      Alert.alert('Role Update Error', err.message);
    }
  }

  /**
   * Plays or pauses a voice-note bubble in group chat.
   */
  async function playVoiceNote(msg) {
    try {
      if (playerRef.current) {
        playerRef.current.remove();
        playerRef.current = null;
      }
      if (playingId === msg.id) {
        setPlayingId(null);
        return;
      }
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      setPlayingId(msg.id);
      const player = createAudioPlayer(resolveMediaUrl(msg.content));
      playerRef.current = player;
      player.addListener('playbackStatusUpdate', (st) => {
        if (st.didJustFinish) setPlayingId(null);
      });
      player.play();
    } catch (err) {
      setPlayingId(null);
      Alert.alert('Playback Error', err.message);
    }
  }

  /**
   * Captures or selects an image for the Photo Wall and opens the filter + caption modal.
   */
  async function pickPhoto(fromCamera) {
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!perm.granted) {
      Alert.alert('Permission needed', 'Please allow camera or photo library access.');
      return;
    }

    const result = fromCamera
      ? await ImagePicker.launchCameraAsync({ quality: 1, base64: true })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          quality: 1,
          base64: true,
        });

    if (!result.canceled && result.assets?.[0]) {
      setPickedImage(result.assets[0]);
      setPhotoCaption('');
      setSelectedFilter('original');
      setCaptionModal(true);
    }
  }

  /**
   * Uploads the picked Photo Wall image (with chosen filter & caption) and updates group streak count.
   */
  async function uploadPickedPhoto() {
    if (!pickedImage) return;
    try {
      setUploadingPhoto(true);
      const resData = await apiFetch(`/api/groups/${groupId}/photos`, {
        method: 'POST',
        token,
        body: {
          base64: pickedImage.base64,
          caption: photoCaption,
          filter: selectedFilter,
        },
      });
      setCaptionModal(false);
      setPickedImage(null);
      if (resData?.streakCount) {
        setGroupInfo((prev) => ({ ...prev, streak_count: resData.streakCount }));
      }
      loadAll();
    } catch (err) {
      Alert.alert('Upload Error', err.message);
    } finally {
      setUploadingPhoto(false);
    }
  }

  /**
   * Updates the group's square icon avatar (`POST /api/groups/:id/avatar`).
   */
  async function pickGroupAvatar() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.65,
      base64: true,
    });
    if (!result.canceled && result.assets?.[0]) {
      try {
        const data = await apiFetch(`/api/groups/${groupId}/avatar`, {
          method: 'POST',
          token,
          body: { base64: result.assets[0].base64 },
        });
        setGroupInfo(data.group);
        Alert.alert('Updated', 'Group photo updated!');
      } catch (err) {
        Alert.alert('Error', err.message);
      }
    }
  }

  /**
   * Uploads a custom group chat wallpaper (`POST /api/groups/:id/chat-bg`) blended across header and footer.
   */
  async function pickChatBackground() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      base64: true,
    });
    if (!result.canceled && result.assets?.[0]) {
      try {
        const data = await apiFetch(`/api/groups/${groupId}/chat-bg`, {
          method: 'POST',
          token,
          body: { base64: result.assets[0].base64 },
        });
        setGroupInfo(data.group);
        Alert.alert('Wallpaper Updated', 'Header & footer now blend with your photo!');
      } catch (err) {
        Alert.alert('Upload Error', err.message);
      }
    }
  }

  /**
   * Resets the group chat wallpaper back to default theme background.
   */
  async function resetChatBackground() {
    try {
      const data = await apiFetch(`/api/groups/${groupId}/chat-bg`, { method: 'DELETE', token });
      setGroupInfo(data.group);
      setEditGroupModal(false);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Saves updated group title and description (`PUT /api/groups/:id`).
   */
  async function saveGroupInfo() {
    if (!editName.trim()) return;
    try {
      const data = await apiFetch(`/api/groups/${groupId}`, {
        method: 'PUT',
        token,
        body: { name: editName, description: editDesc },
      });
      setGroupInfo(data.group);
      setEditGroupModal(false);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Toggles an emoji reaction on a Photo Wall tile and syncs both grid and fullscreen preview state.
   */
  async function toggleReaction(photoId, emoji) {
    try {
      await apiFetch(`/api/groups/photos/${photoId}/react`, {
        method: 'POST',
        token,
        body: { emoji },
      });
      const pData = await apiFetch(`/api/groups/${groupId}/photos`, { token });
      setPhotos(pData.photos || []);
      if (previewPhoto && previewPhoto.id === photoId) {
        const updated = pData.photos.find((p) => p.id === photoId);
        if (updated) setPreviewPhoto(updated);
      }
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Prompts confirmation and deletes a Photo Wall image (allowed for uploader or group admin).
   */
  function deletePhoto(photoId) {
    Alert.alert('Delete Upload', 'Delete this photo from the group wall?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiFetch(`/api/groups/photos/${photoId}`, { method: 'DELETE', token });
            setPreviewPhoto(null);
            loadAll();
          } catch (err) {
            Alert.alert('Error', err.message);
          }
        },
      },
    ]);
  }

  // Handles delayed auto-join when socket finishes connecting after screen navigation
  useEffect(() => {
    if (autoJoinMemoryGame && socketRef.current?.connected) {
      setActiveTab('photos');
      socketRef.current.emit('memory_game_join', { groupId });
      setMemoryGameModalVisible(true);
      navigation.setParams({ autoJoinMemoryGame: false });
    }
  }, [autoJoinMemoryGame, groupId, navigation]);

  /**
   * Starts a brand new "Dive into Old Memories" multiplayer session and invites group members.
   */
  function startDiveIntoMemories() {
    setGamesPopupVisible(false);
    if (!socketRef.current?.connected) {
      Alert.alert('Connecting', 'Please wait a moment for live connection and try again.');
      return;
    }
    socketRef.current.emit('memory_game_start', { groupId, datePreset: 'all' });
    setMemoryGameModalVisible(true);
  }

  /**
   * Joins an already-running Memory Game session in this group.
   */
  function joinActiveMemoryGame() {
    setGamesPopupVisible(false);
    if (!socketRef.current?.connected) {
      Alert.alert('Connecting', 'Please wait a moment for live connection and try again.');
      return;
    }
    socketRef.current.emit('memory_game_join', { groupId });
    setMemoryGameModalVisible(true);
  }

  /**
   * Confirms deletion of a chat message/attachment (allowed for sender or group admin).
   */
  function confirmDeleteMessage(messageId) {
    Alert.alert('Delete Upload', 'Remove this uploaded file/message from chat?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiFetch(`/api/groups/${groupId}/messages/${messageId}`, {
              method: 'DELETE',
              token,
            });
            setMessages((prev) => prev.filter((m) => m.id !== messageId));
          } catch (err) {
            Alert.alert('Error', err.message);
          }
        },
      },
    ]);
  }

  /**
   * Populates a quick future ISO timestamp & human-readable date string for Plan creation.
   */
  function applyQuickTime(hoursFromNow, label) {
    const dt = new Date(Date.now() + hoursFromNow * 3600000);
    setPlanTimestamp(dt.toISOString());
    setPlanDate(`${label} (${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`);
  }

  /**
   * Creates a new hangout plan with optional 1-hour-before reminder (`POST /api/groups/:id/plans`).
   */
  async function createPlan() {
    if (!planTitle.trim() || !planDate.trim()) {
      Alert.alert('Missing Info', 'Enter a plan title and time.');
      return;
    }
    try {
      await apiFetch(`/api/groups/${groupId}/plans`, {
        method: 'POST',
        token,
        body: {
          title: planTitle,
          eventDate: planDate,
          location: planLocation,
          description: planDesc,
          eventTimestamp: planTimestamp,
          alarmEnabled,
        },
      });
      setPlanModal(false);
      setPlanTitle('');
      setPlanDate('');
      setPlanTimestamp('');
      setPlanLocation('');
      setPlanDesc('');
      loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Submits `'yes' | 'maybe' | 'no'` RSVP status for a hangout plan.
   */
  async function rsvpPlan(planId, status) {
    try {
      await apiFetch(`/api/groups/plans/${planId}/rsvp`, {
        method: 'POST',
        token,
        body: { status },
      });
      loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Deletes a hangout plan (creator or group admin).
   */
  async function deletePlan(planId) {
    try {
      await apiFetch(`/api/groups/plans/${planId}`, { method: 'DELETE', token });
      loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Creates a group poll with 2–5 non-empty options (`POST /api/groups/:id/polls`).
   */
  async function createPoll() {
    const validOpts = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!pollQuestion.trim() || validOpts.length < 2) {
      Alert.alert('Incomplete Poll', 'Enter a question and at least 2 options.');
      return;
    }
    try {
      await apiFetch(`/api/groups/${groupId}/polls`, {
        method: 'POST',
        token,
        body: { question: pollQuestion, options: validOpts },
      });
      setPollModal(false);
      setPollQuestion('');
      setPollOptions(['', '', '']);
      loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Casts or switches the user's vote on a group poll option.
   */
  async function votePoll(pollId, optionIndex) {
    try {
      await apiFetch(`/api/groups/polls/${pollId}/vote`, {
        method: 'POST',
        token,
        body: { optionIndex },
      });
      loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Deletes a group poll (creator or group admin).
   */
  async function deletePoll(pollId) {
    try {
      await apiFetch(`/api/groups/polls/${pollId}`, { method: 'DELETE', token });
      loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Adds an accepted friend into the group (`POST /api/groups/:id/members`).
   */
  async function addFriendToGroup(friendId) {
    try {
      await apiFetch(`/api/groups/${groupId}/members`, {
        method: 'POST',
        token,
        body: { friendId },
      });
      setAddMemberModal(false);
      loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Removes another member (admin) or leaves the group (self), navigating back on self-leave.
   */
  async function removeOrLeave(targetUserId) {
    try {
      await apiFetch(`/api/groups/${groupId}/members/${targetUserId}`, { method: 'DELETE', token });
      if (targetUserId === user.id) navigation.goBack();
      else loadAll();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  // Filter accepted friends not yet in the group; compute active wallpaper & 1-hr-away Going alarms
  const nonMemberFriends = allFriends.filter((f) => !members.some((m) => m.id === f.id));
  const chatBgFullUrl = groupInfo.chat_bg_url ? resolveMediaUrl(groupInfo.chat_bg_url) : null;
  const isBlendedBg = activeTab === 'chat' && Boolean(chatBgFullUrl);

  const upcomingAlarms = plans
    .filter((p) => p.myRsvp === 'yes')
    .map((p) => ({ plan: p, text: getReminderText(p) }))
    .filter((item) => item.text && item.text.includes('Starts in'));

  // Main 4-tab layout shared between default ScreenBackground and full-bleed chat wallpaper wrapper
  const screenContent = (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior="padding"
      keyboardVerticalOffset={0}
    >
      {/* Custom Header (Blends with background photo when chat wallpaper is set!) */}
      <View
        style={[
          styles.customHeader,
          {
            paddingTop: Math.max(insets.top, 12) + 4,
            backgroundColor: isBlendedBg ? 'rgba(0,0,0,0.34)' : theme.surface,
            borderBottomColor: isBlendedBg ? 'rgba(255,255,255,0.14)' : theme.border,
          },
        ]}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ padding: 4 }}>
          <Ionicons name="arrow-back" size={22} color={isBlendedBg ? '#fff' : theme.ink} />
        </TouchableOpacity>

        <TouchableOpacity
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}
          onPress={() => setActiveTab('members')}
        >
          <Avatar
            name={groupInfo.name}
            avatarUrl={groupInfo.avatar_url}
            color={theme.accent}
            size={36}
            borderRadius={11}
          />
          <View style={{ flex: 1 }}>
            <Text
              style={{ color: isBlendedBg ? '#fff' : theme.ink, fontSize: 16, fontWeight: '700' }}
              numberOfLines={1}
            >
              {groupInfo.name}
            </Text>
            <Text style={{ color: isBlendedBg ? 'rgba(255,255,255,0.75)' : theme.textMuted, fontSize: 11 }}>
              {members.length} members {groupInfo.streak_count > 0 ? `• 🔥 ${groupInfo.streak_count}d` : ''}
            </Text>
          </View>
        </TouchableOpacity>

        <TouchableOpacity onPress={pickChatBackground} style={{ padding: 6 }}>
          <Ionicons name="image-outline" size={20} color={isBlendedBg ? '#fff' : theme.ink} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => {
            setEditName(groupInfo.name || groupName);
            setEditDesc(groupInfo.description || '');
            setEditGroupModal(true);
          }}
          style={{ padding: 6 }}
        >
          <Ionicons name="create-outline" size={20} color={isBlendedBg ? '#fff' : theme.ink} />
        </TouchableOpacity>
      </View>

      {/* Top Navigation Tabs */}
      <View
        style={[
          styles.topTabs,
          {
            backgroundColor: isBlendedBg ? 'rgba(0,0,0,0.28)' : theme.surface,
            borderBottomColor: isBlendedBg ? 'rgba(255,255,255,0.12)' : theme.border,
          },
        ]}
      >
        {[
          { id: 'chat', label: 'Chat', icon: 'chatbubble-outline' },
          { id: 'photos', label: 'Photos', icon: 'images-outline' },
          { id: 'plans', label: 'Plans & Polls', icon: 'calendar-outline' },
          { id: 'members', label: 'Members', icon: 'people-outline' },
        ].map((t) => {
          const active = activeTab === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              style={[
                styles.topTab,
                active && {
                  backgroundColor: isBlendedBg ? 'rgba(255,255,255,0.22)' : theme.accentSoft,
                },
              ]}
              onPress={() => setActiveTab(t.id)}
            >
              <Ionicons
                name={t.icon}
                size={14}
                color={isBlendedBg ? '#fff' : active ? theme.accentText : theme.textMuted}
              />
              <Text
                style={[
                  styles.topTabText,
                  { color: isBlendedBg ? '#fff' : active ? theme.accentText : theme.textMuted },
                ]}
                numberOfLines={1}
              >
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* CHAT TAB */}
      {activeTab === 'chat' && (
        <View style={{ flex: 1 }}>
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={{ padding: 14, paddingBottom: 16 }}
            onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
            ListEmptyComponent={
              <Text
                style={[
                  styles.emptyCenter,
                  {
                    color: isBlendedBg ? '#fff' : theme.textMuted,
                    backgroundColor: isBlendedBg ? 'rgba(0,0,0,0.4)' : 'transparent',
                    alignSelf: 'center',
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                    borderRadius: 12,
                  },
                ]}
              >
                Say hi to start the conversation in {groupInfo.name}.
              </Text>
            }
            renderItem={({ item }) => {
              const isMe = item.sender_id === user.id;
              const canDelete = isMe || myRole === 'admin';
              const isUpload = Boolean(item.file_url || item.type === 'voice');
              return (
                <TouchableOpacity
                  activeOpacity={0.92}
                  onLongPress={() => canDelete && confirmDeleteMessage(item.id)}
                  style={[
                    styles.msgBubble,
                    isMe
                      ? { alignSelf: 'flex-end', backgroundColor: theme.bubbleMe, borderBottomRightRadius: 4 }
                      : {
                          alignSelf: 'flex-start',
                          backgroundColor: theme.bubbleOther,
                          borderBottomLeftRadius: 4,
                          borderWidth: 1,
                          borderColor: theme.border,
                        },
                  ]}
                >
                  {!isMe && (
                    <Text style={[styles.msgSender, { color: theme.accentText }]}>
                      {item.sender_name}
                    </Text>
                  )}

                  {item.type === 'voice' ? (
                    <TouchableOpacity style={styles.voiceRow} onPress={() => playVoiceNote(item)}>
                      <Ionicons
                        name={playingId === item.id ? 'pause-circle' : 'play-circle'}
                        size={26}
                        color={isMe ? '#fff' : theme.accent}
                      />
                      <Text style={[styles.msgText, { color: isMe ? '#fff' : theme.ink }]}>
                        Voice note • {item.duration_sec}s
                      </Text>
                    </TouchableOpacity>
                  ) : item.location_lat != null && item.location_lng != null ? (
                    <TouchableOpacity
                      onPress={() =>
                        Linking.openURL(
                          `https://maps.google.com/?q=${item.location_lat},${item.location_lng}`
                        )
                      }
                      style={styles.fileCard}
                    >
                      <Ionicons
                        name="location"
                        size={22}
                        color={isMe ? '#fff' : theme.danger}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: isMe ? '#fff' : theme.ink, fontSize: 13, fontWeight: '700' }}>
                          {item.location_label || 'Live Location'}
                        </Text>
                        <Text
                          style={{
                            color: isMe ? 'rgba(255,255,255,0.8)' : theme.accentText,
                            fontSize: 11,
                          }}
                        >
                          Tap to open in Maps
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ) : isSharedStoryItem(item) ? (
                    <SharedStoryChatCard
                      item={item}
                      isMe={isMe}
                      accentColor={theme.accent}
                      onPress={() => openSharedStoryItem(item, token, setSharedStoryUser)}
                    />
                  ) : isSharedPostItem(item) ? (
                    <SharedPostChatCard
                      item={item}
                      isMe={isMe}
                      accentColor={theme.accent}
                      onPress={() =>
                        openSharedPostItem(item, token, setSharedPostView, setInspectUserId)
                      }
                    />
                  ) : isSharedProfileItem(item) ? (
                    <SharedProfileChatCard
                      item={item}
                      isMe={isMe}
                      accentColor={theme.accent}
                      onPress={() =>
                        item?.shared_profile_id && setInspectUserId(item.shared_profile_id)
                      }
                    />
                  ) : isGifOrStickerMessage(item) ? (
                    <StickerBubble item={item} size={150} />
                  ) : item.file_url ? (
                    item.type === 'photo' || isImageFile(item.file_name || item.file_url) ? (
                      <TouchableOpacity
                        onPress={() =>
                          setViewerMedia({
                            uri: resolveMediaUrl(item.file_url),
                            type: 'image',
                            title: item.file_name || 'Photo',
                          })
                        }
                        style={{ gap: 6 }}
                      >
                        <Image
                          source={{ uri: resolveMediaUrl(item.file_url) }}
                          style={{ width: 205, height: 160, borderRadius: 10 }}
                          resizeMode="cover"
                        />
                      </TouchableOpacity>
                    ) : item.type === 'video' || isVideoFile(item.file_name || item.file_url) ? (
                      <TouchableOpacity
                        onPress={() =>
                          setViewerMedia({
                            uri: resolveMediaUrl(item.file_url),
                            type: 'video',
                            title: item.file_name || 'Video',
                          })
                        }
                        style={{
                          width: 205,
                          height: 145,
                          borderRadius: 10,
                          backgroundColor: '#0F172A',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Ionicons name="play-circle" size={40} color="#fff" />
                        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', marginTop: 4 }}>
                          Tap to play video
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(resolveMediaUrl(item.file_url))}
                        style={{ gap: 6 }}
                      >
                        <View style={styles.fileCard}>
                          <Ionicons
                            name="document-attach-outline"
                            size={22}
                            color={isMe ? '#fff' : theme.accent}
                          />
                          <Text
                            style={{ color: isMe ? '#fff' : theme.ink, fontSize: 13, fontWeight: '700', flex: 1 }}
                            numberOfLines={2}
                          >
                            {item.file_name || 'Attachment'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    )
                  ) : (
                    <Text style={[styles.msgText, { color: isMe ? '#fff' : theme.ink }]}>
                      {item.content}
                    </Text>
                  )}

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                    {canDelete && isUpload && (
                      <TouchableOpacity onPress={() => confirmDeleteMessage(item.id)} hitSlop={6}>
                        <Ionicons
                          name="trash-outline"
                          size={13}
                          color={isMe ? 'rgba(255,255,255,0.85)' : theme.danger}
                        />
                      </TouchableOpacity>
                    )}
                    <Text
                      style={[
                        styles.msgTime,
                        { color: isMe ? 'rgba(255,255,255,0.75)' : theme.textMuted, marginTop: 0 },
                      ]}
                    >
                      {formatTime(item.created_at)}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            }}
          />

          {/* Footer Input Bar (Blends with background wallpaper & sits cleanly above keyboard / navbar) */}
          <View
            style={[
              styles.chatInputBar,
              {
                backgroundColor: isBlendedBg ? 'rgba(0,0,0,0.38)' : theme.surface,
                borderTopColor: isBlendedBg ? 'rgba(255,255,255,0.14)' : theme.border,
                paddingBottom: kbOpen ? 8 : Math.max(insets.bottom, 10),
              },
            ]}
          >
            <TouchableOpacity
              style={[
                styles.iconActionBtn,
                { backgroundColor: isBlendedBg ? 'rgba(255,255,255,0.16)' : theme.surfaceMuted },
              ]}
              onPress={() => setAttachModal(true)}
            >
              <Ionicons name="add" size={21} color={isBlendedBg ? '#fff' : theme.inkSoft} />
            </TouchableOpacity>

            {recording ? (
              <VoiceRecordingBar
                dark={isBlendedBg}
                startTimeMs={recordStartMs}
                isLocked={recordLocked}
                onToggleLock={() => setRecordLocked((v) => !v)}
                onCancel={cancelRecording}
                onSend={stopAndSendRecording}
                accentColor={theme.accent}
                textColor={theme.ink}
                mutedColor={theme.textMuted}
                surfaceColor={theme.surfaceMuted}
              />
            ) : (
              <>
                <TouchableOpacity
                  style={[
                    styles.iconActionBtn,
                    { backgroundColor: isBlendedBg ? 'rgba(255,255,255,0.16)' : theme.surfaceMuted },
                  ]}
                  onPress={() => setStickerGifOpen(true)}
                >
                  <Ionicons name="happy-outline" size={20} color={isBlendedBg ? '#fff' : theme.inkSoft} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.iconActionBtn,
                    { backgroundColor: isBlendedBg ? 'rgba(255,255,255,0.16)' : theme.surfaceMuted },
                  ]}
                  onPress={startRecording}
                >
                  <Ionicons name="mic-outline" size={19} color={isBlendedBg ? '#fff' : theme.inkSoft} />
                </TouchableOpacity>

                <TextInput
                  style={[
                    styles.chatInput,
                    {
                      backgroundColor: isBlendedBg ? 'rgba(255,255,255,0.18)' : theme.surfaceMuted,
                      color: isBlendedBg ? '#fff' : theme.ink,
                    },
                  ]}
                  placeholder="Message..."
                  placeholderTextColor={isBlendedBg ? 'rgba(255,255,255,0.65)' : theme.placeholder}
                  value={msgText}
                  onChangeText={setMsgText}
                />

                <TouchableOpacity
                  style={[
                    styles.sendBtn,
                    { backgroundColor: theme.accent },
                    !msgText.trim() && { opacity: 0.45 },
                  ]}
                  onPress={handleSendText}
                  disabled={!msgText.trim()}
                >
                  <Ionicons name="arrow-up" size={18} color="#fff" />
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      )}

      {/* PHOTO WALL TAB (Date-grouped Memories + Play Game) */}
      {activeTab === 'photos' && (
        <View style={{ flex: 1 }}>
          <View style={[styles.streakBanner, { backgroundColor: theme.surface, borderBottomColor: theme.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.streakTitle, { color: theme.ink }]}>
                🔥 {groupInfo.streak_count || 0} Day Group Streak
              </Text>
              <Text style={[styles.streakSub, { color: theme.textMuted }]}>
                Active daily in chat or photos to keep streak alive! ({photos.length} memories)
              </Text>
            </View>
            <TouchableOpacity
              style={[styles.playGameBtn, { backgroundColor: theme.accent }]}
              onPress={() => setGamesPopupVisible(true)}
            >
              <Ionicons name="game-controller" size={16} color="#fff" />
              <Text style={styles.playGameBtnText}>Play Game</Text>
            </TouchableOpacity>
          </View>

          {memoryGameState && (
            <TouchableOpacity
              style={[styles.liveGameBanner, { backgroundColor: theme.accent + '1E', borderColor: theme.accent + '55' }]}
              onPress={joinActiveMemoryGame}
            >
              <Text style={{ fontSize: 16 }}>🎲</Text>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '800' }}>
                  Dive into Old Memories is LIVE!
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                  Hosted by {memoryGameState.hostName} • {memoryGameState.participants?.length || 1} in room
                </Text>
              </View>
              <View style={[styles.joinPillBtn, { backgroundColor: theme.accent }]}>
                <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Join Live</Text>
              </View>
            </TouchableOpacity>
          )}

          <View style={styles.photoActionRow}>
            <TouchableOpacity
              style={[styles.photoBtnSecondary, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() => pickPhoto(false)}
            >
              <Ionicons name="images-outline" size={18} color={theme.ink} />
              <Text style={[styles.photoBtnSecondaryText, { color: theme.ink }]}>Gallery</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.photoBtnPrimary, { backgroundColor: theme.primary }]}
              onPress={() => pickPhoto(true)}
            >
              <Ionicons name="camera-outline" size={18} color={theme.primaryText || '#fff'} />
              <Text style={[styles.photoBtnPrimaryText, { color: theme.primaryText || '#fff' }]}>
                Camera
              </Text>
            </TouchableOpacity>
          </View>

          <SectionList
            sections={photoSections}
            keyExtractor={(row, idx) => row.map((r) => r.id).join('_') + '_' + idx}
            stickySectionHeadersEnabled={false}
            contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: Math.max(insets.bottom, 24) }}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Ionicons name="images-outline" size={34} color={theme.placeholder} />
                <Text style={[styles.emptyCenter, { color: theme.textMuted }]}>
                  No group memories yet. Upload photos here or send photos in group chat!
                </Text>
              </View>
            }
            renderSectionHeader={({ section }) => (
              <View style={styles.dateSectionHeader}>
                <Text style={[styles.dateSectionTitle, { color: theme.ink }]}>{section.title}</Text>
                <Text style={[styles.dateSectionCount, { color: theme.textMuted }]}>
                  {section.count} {section.count === 1 ? 'photo' : 'photos'}
                </Text>
              </View>
            )}
            renderItem={({ item: row }) => (
              <View style={styles.photoGridRow}>
                {row.map((item) => (
                  <TouchableOpacity
                    key={String(item.id)}
                    style={[styles.photoTile, { backgroundColor: theme.surfaceMuted }]}
                    onPress={() => setPreviewPhoto(item)}
                    onLongPress={() => {
                      if (item.uploaded_by === user.id || myRole === 'admin') {
                        if (item.source === 'chat' && item.rawMessageId) {
                          confirmDeleteMessage(item.rawMessageId);
                        } else {
                          deletePhoto(item.id);
                        }
                      }
                    }}
                  >
                    <FilteredPhoto
                      uri={resolveMediaUrl(item.image_url)}
                      filter={item.filter || 'original'}
                      style={styles.photoImg}
                    />
                    {item.source === 'chat' && (
                      <View style={styles.chatSourceBadge}>
                        <Ionicons name="chatbubble" size={10} color="#fff" />
                      </View>
                    )}
                    {item.reactions?.length > 0 && (
                      <View style={styles.photoBadgeOverlay}>
                        <Text style={styles.photoBadgeText}>
                          {item.reactions[0].emoji} {item.reactions.reduce((acc, r) => acc + r.count, 0)}
                        </Text>
                      </View>
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          />
        </View>
      )}

      {/* PLANS & POLLS TAB */}
      {activeTab === 'plans' && (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 24) }}>
          {upcomingAlarms.map((a, idx) => (
            <View
              key={idx}
              style={[styles.alarmBanner, { backgroundColor: theme.warningSoft, borderColor: theme.warning }]}
            >
              <Ionicons name="alarm" size={20} color={theme.warning} />
              <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '700', flex: 1 }}>{a.text}</Text>
            </View>
          ))}

          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
            <TouchableOpacity
              style={[styles.createPlanBtn, { flex: 1, marginBottom: 0, backgroundColor: theme.primary }]}
              onPress={() => setPlanModal(true)}
            >
              <Ionicons name="calendar-outline" size={17} color={theme.primaryText || '#fff'} />
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700', fontSize: 13 }}>
                + New Plan
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.createPlanBtn, { flex: 1, marginBottom: 0, backgroundColor: theme.accent }]}
              onPress={() => setPollModal(true)}
            >
              <Ionicons name="stats-chart-outline" size={17} color="#fff" />
              <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>+ New Poll</Text>
            </TouchableOpacity>
          </View>

          {polls.map((poll) => (
            <View
              key={`poll_${poll.id}`}
              style={[styles.pollCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
            >
              <View style={styles.pollTop}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.pollTag, { color: theme.accentText }]}>POLL • {poll.creator_name}</Text>
                  <Text style={[styles.pollQuestion, { color: theme.ink }]}>{poll.question}</Text>
                  <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 2 }}>
                    Select an option • {poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}
                  </Text>
                </View>
                {(poll.created_by === user.id || myRole === 'admin') && (
                  <TouchableOpacity onPress={() => deletePoll(poll.id)} style={{ padding: 4 }}>
                    <Ionicons name="trash-outline" size={17} color={theme.textMuted} />
                  </TouchableOpacity>
                )}
              </View>

              <View style={{ gap: 10, marginTop: 14 }}>
                {poll.options.map((opt, idx) => {
                  const votes = poll.counts[idx] || 0;
                  const pct = poll.totalVotes > 0 ? Math.round((votes / poll.totalVotes) * 100) : 0;
                  const selected = poll.myVote === idx;
                  return (
                    <TouchableOpacity
                      key={idx}
                      style={[
                        styles.pollOptionBox,
                        { borderColor: selected ? theme.accent : theme.border, backgroundColor: theme.surfaceMuted },
                      ]}
                      onPress={() => votePoll(poll.id, idx)}
                    >
                      <View
                        style={[
                          styles.pollProgressFill,
                          {
                            width: `${pct}%`,
                            backgroundColor: selected ? theme.accentSoft : 'rgba(128,128,128,0.12)',
                          },
                        ]}
                      />
                      <View style={styles.pollOptionContent}>
                        <Ionicons
                          name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                          size={20}
                          color={selected ? theme.accent : theme.placeholder}
                        />
                        <Text style={[styles.pollOptionText, { color: theme.ink }]}>{opt}</Text>
                        <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700' }}>
                          {votes} ({pct}%)
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ))}

          {plans.length === 0 && polls.length === 0 ? (
            <Text style={[styles.emptyCenter, { color: theme.textMuted }]}>
              No plans or polls yet. Plan a cafe hangout or create a poll!
            </Text>
          ) : (
            plans.map((p) => {
              const remText = getReminderText(p);
              return (
                <View
                  key={p.id}
                  style={[styles.planCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={[styles.planTitle, { color: theme.ink, flex: 1 }]}>{p.title}</Text>
                    {(p.created_by === user.id || myRole === 'admin') && (
                      <TouchableOpacity onPress={() => deletePlan(p.id)} style={{ padding: 4 }}>
                        <Ionicons name="trash-outline" size={16} color={theme.textMuted} />
                      </TouchableOpacity>
                    )}
                  </View>
                  <View style={styles.planMetaRow}>
                    <Ionicons name="calendar-outline" size={14} color={theme.accent} />
                    <Text style={[styles.planInfo, { color: theme.accentText }]}>{p.event_date}</Text>
                  </View>
                  {!!p.location && (
                    <View style={styles.planMetaRow}>
                      <Ionicons name="location-outline" size={14} color={theme.textMuted} />
                      <Text style={[styles.planInfoMuted, { color: theme.textMuted }]}>{p.location}</Text>
                    </View>
                  )}
                  {!!p.description && <Text style={[styles.planDesc, { color: theme.inkSoft }]}>{p.description}</Text>}
                  {remText && (
                    <View style={styles.planMetaRow}>
                      <Ionicons name="alarm-outline" size={14} color={theme.warning} />
                      <Text style={{ color: theme.warning, fontSize: 12, fontWeight: '700' }}>{remText}</Text>
                    </View>
                  )}

                  <View style={styles.rsvpRow}>
                    {[
                      { key: 'yes', label: `Going (${p.counts.yes})`, bg: theme.successSoft, fg: theme.success },
                      { key: 'maybe', label: `Maybe (${p.counts.maybe})`, bg: theme.warningSoft, fg: theme.warning },
                      { key: 'no', label: `Can't (${p.counts.no})`, bg: theme.dangerSoft, fg: theme.danger },
                    ].map((opt) => {
                      const active = p.myRsvp === opt.key;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          style={[
                            styles.rsvpBtn,
                            { borderColor: theme.border },
                            active && { backgroundColor: opt.bg, borderColor: opt.fg },
                          ]}
                          onPress={() => rsvpPlan(p.id, opt.key)}
                        >
                          <Text style={[styles.rsvpBtnText, { color: active ? opt.fg : theme.inkSoft }]}>
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* MEMBERS TAB */}
      {activeTab === 'members' && (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, paddingBottom: Math.max(insets.bottom, 24) }}>
          <View style={[styles.groupHeaderCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <TouchableOpacity onPress={pickGroupAvatar}>
              <Avatar
                name={groupInfo.name}
                avatarUrl={groupInfo.avatar_url}
                color={theme.accent}
                size={56}
                borderRadius={16}
              />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.ink, fontSize: 17, fontWeight: '700' }}>{groupInfo.name}</Text>
              <Text style={{ color: theme.textMuted, fontSize: 12, marginTop: 2 }}>
                {groupInfo.description || 'Tap photo to change group icon'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => {
                setEditName(groupInfo.name || groupName);
                setEditDesc(groupInfo.description || '');
                setEditGroupModal(true);
              }}
            >
              <Text style={{ color: theme.accentText, fontWeight: '700', fontSize: 13 }}>Theme/Edit</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={[styles.createPlanBtn, { backgroundColor: theme.primary }]}
            onPress={() => setAddMemberModal(true)}
          >
            <Ionicons name="person-add-outline" size={17} color={theme.primaryText || '#fff'} />
            <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700', fontSize: 14 }}>
              Add Friend
            </Text>
          </TouchableOpacity>

          {myRole === 'admin' && (
            <Text style={{ color: theme.textMuted, fontSize: 11.5, marginBottom: 8 }}>
              Admin tip: Tap any member below to make them a Group Admin or manage options.
            </Text>
          )}

          {members.map((m) => (
            <TouchableOpacity
              key={m.id}
              style={[styles.memberRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() => {
                if (myRole === 'admin' && m.id !== user.id) {
                  setMemberActionTarget(m);
                } else {
                  setInspectUserId(m.id);
                }
              }}
            >
              <Avatar name={m.name} avatarUrl={m.avatar_url} color={m.avatar_color} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.ink, fontWeight: '600', fontSize: 15 }}>
                  {m.name} {m.role === 'admin' ? '• Admin 👑' : ''}
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 12 }}>@{m.username}</Text>
              </View>
              {(myRole === 'admin' || m.id === user.id) && (
                <TouchableOpacity onPress={() => removeOrLeave(m.id)}>
                  <Text style={{ color: theme.danger, fontWeight: '600', fontSize: 13 }}>
                    {m.id === user.id ? 'Leave' : 'Remove'}
                  </Text>
                </TouchableOpacity>
              )}
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Post Photo + Filter Modal */}
      <Modal visible={captionModal} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.ink }]}>Post to Photo Wall</Text>
            {pickedImage && (
              <FilteredPhoto uri={pickedImage.uri} filter={selectedFilter} style={styles.previewThumb} />
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {PHOTO_FILTERS.map((f) => {
                const active = selectedFilter === f.id;
                return (
                  <TouchableOpacity
                    key={f.id}
                    style={[styles.filterChip, { backgroundColor: active ? theme.accent : theme.surfaceMuted }]}
                    onPress={() => setSelectedFilter(f.id)}
                  >
                    <Text style={{ color: active ? '#fff' : theme.inkSoft, fontSize: 12, fontWeight: '600' }}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TextInput
              style={[styles.modalInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
              placeholder="Write a caption (optional)"
              placeholderTextColor={theme.placeholder}
              value={photoCaption}
              onChangeText={setPhotoCaption}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setCaptionModal(false)} style={{ padding: 10 }}>
                <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryModalBtn, { backgroundColor: theme.primary }]}
                onPress={uploadPickedPhoto}
                disabled={uploadingPhoto}
              >
                <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>
                  {uploadingPhoto ? 'Posting...' : 'Post Photo'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Fullscreen Photo Preview */}
      <Modal visible={Boolean(previewPhoto)} transparent animationType="fade">
        <View style={styles.fullPhotoBackdrop}>
          <View style={styles.fullTopBar}>
            <Text style={styles.fullUploader}>
              {previewPhoto?.uploader_name} • @{previewPhoto?.uploader_username}
            </Text>
            <TouchableOpacity onPress={() => setPreviewPhoto(null)}>
              <Ionicons name="close" size={26} color="#fff" />
            </TouchableOpacity>
          </View>
          {previewPhoto && (
            <>
              <FilteredPhoto
                uri={resolveMediaUrl(previewPhoto.image_url)}
                filter={previewPhoto.filter || 'original'}
                style={styles.fullPhotoImg}
                resizeMode="contain"
              />
              {!!previewPhoto.caption && <Text style={styles.fullCaption}>{previewPhoto.caption}</Text>}
              <View style={styles.reactionBar}>
                {previewPhoto.source !== 'chat' ? (
                  REACTION_EMOJIS.map((emoji) => {
                    const found = previewPhoto.reactions?.find((r) => r.emoji === emoji);
                    return (
                      <TouchableOpacity
                        key={emoji}
                        style={[styles.reactChip, found?.reacted_by_me && { backgroundColor: theme.accent }]}
                        onPress={() => toggleReaction(previewPhoto.id, emoji)}
                      >
                        <Text style={{ color: '#fff', fontSize: 15 }}>
                          {emoji} {found?.count || 0}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                ) : (
                  <View style={styles.reactChip}>
                    <Text style={{ color: '#cbd5e1', fontSize: 12, fontWeight: '700' }}>
                      Sent in Group Chat
                    </Text>
                  </View>
                )}
                {(previewPhoto.uploaded_by === user.id || myRole === 'admin') && (
                  <TouchableOpacity
                    style={[styles.reactChip, { backgroundColor: theme.danger, flexDirection: 'row', alignItems: 'center', gap: 5 }]}
                    onPress={() => {
                      if (previewPhoto.source === 'chat' && previewPhoto.rawMessageId) {
                        const msgId = previewPhoto.rawMessageId;
                        setPreviewPhoto(null);
                        confirmDeleteMessage(msgId);
                      } else {
                        deletePhoto(previewPhoto.id);
                      }
                    }}
                  >
                    <Ionicons name="trash-outline" size={16} color="#fff" />
                    <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Delete</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
        </View>
      </Modal>

      {/* Edit Group & Theme / Chat Wallpaper Modal */}
      <Modal visible={editGroupModal} transparent animationType="slide">
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheetCard, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 20) }]}>
            <Text style={[styles.modalTitle, { color: theme.ink }]}>Group Theme & Details</Text>

            <TouchableOpacity style={styles.changePhotoRow} onPress={pickGroupAvatar}>
              <Avatar name={groupInfo.name} avatarUrl={groupInfo.avatar_url} color={theme.accent} size={44} borderRadius={12} />
              <Text style={{ color: theme.accentText, fontWeight: '700', fontSize: 14 }}>
                Change Group Icon Photo
              </Text>
            </TouchableOpacity>

            <View style={[styles.bgThemeCard, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14 }}>
                  Chat Background Wallpaper
                </Text>
                <Text style={{ color: theme.textMuted, fontSize: 12 }}>
                  Blends upper header & bottom footer seamlessly with your photo!
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.uploadBgBtn, { backgroundColor: theme.accent }]}
                onPress={pickChatBackground}
              >
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Gallery</Text>
              </TouchableOpacity>
            </View>

            {!!groupInfo.chat_bg_url && (
              <TouchableOpacity onPress={resetChatBackground} style={{ marginBottom: 12 }}>
                <Text style={{ color: theme.danger, fontSize: 12, fontWeight: '700' }}>
                  Reset Chat Background to Default
                </Text>
              </TouchableOpacity>
            )}

            <TextInput
              style={[styles.modalInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
              placeholder="Space Name"
              placeholderTextColor={theme.placeholder}
              value={editName}
              onChangeText={setEditName}
            />
            <TextInput
              style={[styles.modalInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
              placeholder="Description"
              placeholderTextColor={theme.placeholder}
              value={editDesc}
              onChangeText={setEditDesc}
            />
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setEditGroupModal(false)} style={{ padding: 10 }}>
                <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryModalBtn, { backgroundColor: theme.primary }]}
                onPress={saveGroupInfo}
              >
                <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Plan Modal */}
      <Modal visible={planModal} transparent animationType="slide">
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheetCard, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 20) }]}>
            <Text style={[styles.modalTitle, { color: theme.ink }]}>New Hangout Plan</Text>
            <TextInput
              style={[styles.modalInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
              placeholder="Title (e.g. Cafe Meetup)"
              placeholderTextColor={theme.placeholder}
              value={planTitle}
              onChangeText={setPlanTitle}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
              {[
                { hrs: 0.75, label: 'In 45 mins' },
                { hrs: 2, label: 'In 2 hrs' },
                { hrs: 4, label: 'In 4 hrs' },
                { hrs: 24, label: 'Tomorrow' },
              ].map((q) => (
                <TouchableOpacity
                  key={q.label}
                  style={[styles.filterChip, { backgroundColor: theme.surfaceMuted }]}
                  onPress={() => applyQuickTime(q.hrs, q.label)}
                >
                  <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '600' }}>{q.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TextInput
              style={[styles.modalInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
              placeholder="Date & Time (e.g. Sat, 6:00 PM)"
              placeholderTextColor={theme.placeholder}
              value={planDate}
              onChangeText={setPlanDate}
            />
            <TextInput
              style={[styles.modalInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
              placeholder="Place (e.g. CCD / Naya Raipur)"
              placeholderTextColor={theme.placeholder}
              value={planLocation}
              onChangeText={setPlanLocation}
            />
            <TextInput
              style={[styles.modalInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
              placeholder="Notes (optional)"
              placeholderTextColor={theme.placeholder}
              value={planDesc}
              onChangeText={setPlanDesc}
            />
            <TouchableOpacity style={styles.alarmToggleRow} onPress={() => setAlarmEnabled((prev) => !prev)}>
              <Ionicons
                name={alarmEnabled ? 'alarm' : 'alarm-outline'}
                size={20}
                color={alarmEnabled ? theme.accent : theme.textMuted}
              />
              <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '600', flex: 1 }}>
                Notify Going members 1 hour before ("Get ready!")
              </Text>
              <Ionicons
                name={alarmEnabled ? 'checkbox' : 'square-outline'}
                size={20}
                color={alarmEnabled ? theme.accent : theme.placeholder}
              />
            </TouchableOpacity>
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setPlanModal(false)} style={{ padding: 10 }}>
                <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryModalBtn, { backgroundColor: theme.primary }]}
                onPress={createPlan}
              >
                <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Post Plan</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Poll Modal */}
      <Modal visible={pollModal} transparent animationType="slide">
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheetCard, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 20) }]}>
            <Text style={[styles.modalTitle, { color: theme.ink }]}>Create Group Poll</Text>
            <TextInput
              style={[styles.modalInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
              placeholder="Ask a question (e.g. Where should we go?)"
              placeholderTextColor={theme.placeholder}
              value={pollQuestion}
              onChangeText={setPollQuestion}
            />
            {pollOptions.map((opt, idx) => (
              <TextInput
                key={idx}
                style={[styles.modalInput, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder={`Option ${idx + 1}${idx > 1 ? ' (optional)' : ''}`}
                placeholderTextColor={theme.placeholder}
                value={opt}
                onChangeText={(txt) => {
                  const copy = [...pollOptions];
                  copy[idx] = txt;
                  setPollOptions(copy);
                }}
              />
            ))}
            {pollOptions.length < 5 && (
              <TouchableOpacity onPress={() => setPollOptions((prev) => [...prev, ''])} style={{ marginBottom: 10 }}>
                <Text style={{ color: theme.accentText, fontWeight: '700', fontSize: 13 }}>
                  + Add another option
                </Text>
              </TouchableOpacity>
            )}
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setPollModal(false)} style={{ padding: 10 }}>
                <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryModalBtn, { backgroundColor: theme.accent }]}
                onPress={createPoll}
              >
                <Text style={{ color: '#fff', fontWeight: '700' }}>Create Poll</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Add Member Modal */}
      <Modal visible={addMemberModal} transparent animationType="slide">
        <View style={styles.sheetBackdrop}>
          <View style={[styles.sheetCard, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 20) }]}>
            <Text style={[styles.modalTitle, { color: theme.ink }]}>Add Friend to {groupInfo.name}</Text>
            <ScrollView style={{ maxHeight: 240 }}>
              {nonMemberFriends.length === 0 ? (
                <Text style={{ color: theme.textMuted, fontSize: 13 }}>
                  All your connected friends are already in this group.
                </Text>
              ) : (
                nonMemberFriends.map((f) => (
                  <TouchableOpacity
                    key={f.id}
                    style={[styles.memberRow, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                    onPress={() => addFriendToGroup(f.id)}
                  >
                    <Text style={{ color: theme.ink, fontWeight: '600' }}>
                      {f.name} (@{f.username})
                    </Text>
                    <Ionicons name="add-circle-outline" size={22} color={theme.accent} />
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
            <TouchableOpacity onPress={() => setAddMemberModal(false)} style={{ alignSelf: 'flex-end', padding: 10 }}>
              <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Close</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* WhatsApp-Style Attachment Sheet (Photo, File, Live Location) */}
      <Modal visible={attachModal} transparent animationType="slide" onRequestClose={() => setAttachModal(false)}>
        <TouchableOpacity
          activeOpacity={1}
          style={styles.sheetBackdrop}
          onPress={() => setAttachModal(false)}
        >
          <View style={[styles.sheetCard, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 22) }]}>
            <Text style={[styles.modalTitle, { color: theme.ink, textAlign: 'center' }]}>Share in Chat</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-around', marginTop: 8 }}>
              <TouchableOpacity style={styles.attachOption} onPress={pickAndSendChatGallery}>
                <View style={[styles.attachCircle, { backgroundColor: '#2563EB' }]}>
                  <Ionicons name="images" size={24} color="#fff" />
                </View>
                <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>Gallery</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.attachOption} onPress={pickAndSendFile}>
                <View style={[styles.attachCircle, { backgroundColor: '#7C3AED' }]}>
                  <Ionicons name="document-text" size={24} color="#fff" />
                </View>
                <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>File</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.attachOption} onPress={sendLiveLocation}>
                <View style={[styles.attachCircle, { backgroundColor: '#16A34A' }]}>
                  <Ionicons name="location" size={24} color="#fff" />
                </View>
                <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>Live Location</Text>
              </TouchableOpacity>
            </View>
          </View>
        </TouchableOpacity>
      </Modal>

      <UserProfileModal
        userId={inspectUserId}
        visible={Boolean(inspectUserId)}
        onClose={() => setInspectUserId(null)}
        onChanged={loadAll}
        onMessagePress={(friend) => navigation.navigate('DirectChat', { friend })}
      />

      <ChatMediaViewerModal media={viewerMedia} onClose={() => setViewerMedia(null)} />

      <StoryViewerModal
        storyUser={sharedStoryUser}
        visible={Boolean(sharedStoryUser)}
        onClose={() => setSharedStoryUser(null)}
      />

      <SharedPostViewerModal
        post={sharedPostView}
        onClose={() => setSharedPostView(null)}
        onInspectProfile={(uid) => setInspectUserId(uid)}
      />

      {/* Games Popup Modal */}
      <Modal
        visible={gamesPopupVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setGamesPopupVisible(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.modalBackdrop}
          onPress={() => setGamesPopupVisible(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[styles.modalCard, { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border }]}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text style={[styles.modalTitle, { color: theme.ink, marginBottom: 0 }]}>🎮 Group Games</Text>
              <TouchableOpacity onPress={() => setGamesPopupVisible(false)}>
                <Ionicons name="close" size={22} color={theme.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 14 }}>
              Invite everyone in {groupInfo.name} to play together live!
            </Text>

            <View
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: theme.accent + '44',
                backgroundColor: theme.surfaceMuted,
                padding: 15,
                gap: 10,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 14,
                    backgroundColor: theme.accent,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontSize: 24 }}>🎲</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '900' }}>
                    Dive into Old Memories
                  </Text>
                  <Text style={{ color: theme.accent, fontSize: 11, fontWeight: '700' }}>
                    {photos.length} group & chat photos ready to rewind
                  </Text>
                </View>
              </View>

              <Text style={{ color: theme.textMuted, fontSize: 12, lineHeight: 18 }}>
                Pick a month, year, or custom date range. Roll the dice to relive random old photos from this group together on everyone’s screen with live text & voice!
              </Text>

              {memoryGameState ? (
                <TouchableOpacity
                  style={[styles.primaryModalBtn, { backgroundColor: theme.accent, alignItems: 'center', paddingVertical: 12 }]}
                  onPress={joinActiveMemoryGame}
                >
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                    Join Live Game ({memoryGameState.participants?.length || 1} playing)
                  </Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.primaryModalBtn, { backgroundColor: theme.accent, alignItems: 'center', paddingVertical: 12 }]}
                  onPress={startDiveIntoMemories}
                >
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>
                    Start & Invite Group Members
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Admin Member Actions Modal (Make Group Admin / View Profile / Remove) */}
      <Modal
        visible={Boolean(memberActionTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setMemberActionTarget(null)}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={styles.sheetBackdrop}
          onPress={() => setMemberActionTarget(null)}
        >
          <View style={[styles.sheetCard, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 22), gap: 10 }]}>
            <Text style={[styles.modalTitle, { color: theme.ink, marginBottom: 2 }]}>
              {memberActionTarget?.name} (@{memberActionTarget?.username})
            </Text>
            <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 4 }}>
              Current role: {memberActionTarget?.role === 'admin' ? 'Group Admin 👑' : 'Member'}
            </Text>

            {memberActionTarget?.role !== 'admin' ? (
              <TouchableOpacity
                style={[styles.memberRow, { backgroundColor: theme.accent + '18', borderColor: theme.accent }]}
                onPress={() => updateMemberRole(memberActionTarget, 'admin')}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name="shield-checkmark" size={20} color={theme.accent} />
                  <Text style={{ color: theme.ink, fontWeight: '800', fontSize: 15 }}>
                    Make Group Admin
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.accent} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.memberRow, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                onPress={() => updateMemberRole(memberActionTarget, 'member')}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Ionicons name="shield-outline" size={20} color={theme.inkSoft} />
                  <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 15 }}>
                    Dismiss as Admin
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.memberRow, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
              onPress={() => {
                const uid = memberActionTarget?.id;
                setMemberActionTarget(null);
                if (uid) setInspectUserId(uid);
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name="person-outline" size={20} color={theme.inkSoft} />
                <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 15 }}>View Profile</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.textMuted} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.memberRow, { backgroundColor: theme.danger + '14', borderColor: theme.danger + '55' }]}
              onPress={() => {
                const uid = memberActionTarget?.id;
                setMemberActionTarget(null);
                if (uid) removeOrLeave(uid);
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Ionicons name="person-remove-outline" size={20} color={theme.danger} />
                <Text style={{ color: theme.danger, fontWeight: '700', fontSize: 15 }}>Remove from Group</Text>
              </View>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <StickerGifModal
        visible={stickerGifOpen}
        onClose={() => setStickerGifOpen(false)}
        onSelectGif={sendGroupGif}
        onSelectSticker={sendGroupSticker}
        token={token}
      />

      <MemoryGameModal
        visible={memoryGameModalVisible}
        groupId={groupId}
        groupName={groupInfo.name || groupName}
        user={user}
        token={token}
        socketRef={socketRef}
        gameState={memoryGameState}
        onClose={() => {
          socketRef.current?.emit('memory_game_leave', { groupId });
          setMemoryGameModalVisible(false);
        }}
      />
    </KeyboardAvoidingView>
  );

  if (isBlendedBg) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {/* Full-bleed crisp photo covers top header, chat area, AND bottom input bar without shrinking! */}
        <Image
          source={{ uri: chatBgFullUrl }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.24)' }]} />
        {screenContent}
      </View>
    );
  }

  return <ScreenBackground>{screenContent}</ScreenBackground>;
}

const styles = StyleSheet.create({
  customHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  topTabs: { flexDirection: 'row', paddingHorizontal: 8, paddingVertical: 8, gap: 5, borderBottomWidth: 1 },
  topTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: 9,
  },
  topTabText: { fontSize: 11, fontWeight: '700' },
  msgBubble: { maxWidth: '78%', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 16, marginBottom: 8 },
  msgSender: { fontSize: 11, fontWeight: '700', marginBottom: 2 },
  msgText: { fontSize: 15, lineHeight: 20 },
  msgTime: { fontSize: 10, alignSelf: 'flex-end', marginTop: 3 },
  voiceRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fileCard: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 140 },
  attachOption: { alignItems: 'center', gap: 7 },
  attachCircle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  chatInputBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingTop: 8, gap: 7, borderTopWidth: 1 },
  iconActionBtn: { padding: 9, borderRadius: 20 },
  chatInput: { flex: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, fontSize: 14 },
  sendBtn: { padding: 10, borderRadius: 20 },
  streakBanner: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1 },
  streakTitle: { fontSize: 14, fontWeight: '800' },
  streakSub: { fontSize: 11, marginTop: 1 },
  photoActionRow: { flexDirection: 'row', gap: 10, padding: 12 },
  photoBtnSecondary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    paddingVertical: 10,
    borderRadius: 10,
  },
  photoBtnSecondaryText: { fontWeight: '600', fontSize: 14 },
  photoBtnPrimary: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  photoBtnPrimaryText: { fontWeight: '600', fontSize: 14 },
  photoTile: { width: GRID_TILE_SIZE, height: GRID_TILE_SIZE, margin: 2, borderRadius: 6, overflow: 'hidden' },
  photoGridRow: { flexDirection: 'row', alignItems: 'center' },
  dateSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 14,
    paddingBottom: 6,
    paddingHorizontal: 4,
  },
  dateSectionTitle: { fontSize: 15, fontWeight: '800' },
  dateSectionCount: { fontSize: 11, fontWeight: '600' },
  chatSourceBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playGameBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
  },
  playGameBtnText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  liveGameBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 12,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
  },
  joinPillBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  photoImg: { width: '100%', height: '100%' },
  photoBadgeOverlay: {
    position: 'absolute',
    bottom: 4,
    right: 4,
    backgroundColor: 'rgba(0,0,0,0.65)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
  },
  photoBadgeText: { color: '#fff', fontSize: 10, fontWeight: '600' },
  emptyBox: { alignItems: 'center', marginTop: 48, paddingHorizontal: 28, gap: 8 },
  emptyCenter: { textAlign: 'center', marginTop: 20, fontSize: 13 },
  alarmBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 12,
  },
  createPlanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 11,
    marginBottom: 14,
  },
  pollCard: { borderRadius: 18, padding: 18, marginBottom: 14, borderWidth: 1 },
  pollTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  pollTag: { fontSize: 10, fontWeight: '800', letterSpacing: 0.7, marginBottom: 3 },
  pollQuestion: { fontSize: 17, fontWeight: '800', lineHeight: 22 },
  pollOptionBox: { borderRadius: 12, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  pollProgressFill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  pollOptionContent: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 13 },
  pollOptionText: { flex: 1, fontSize: 14, fontWeight: '600' },
  planCard: { borderRadius: 14, padding: 15, marginBottom: 12, borderWidth: 1 },
  planTitle: { fontSize: 16, fontWeight: '700', marginBottom: 6 },
  planMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
  planInfo: { fontSize: 13, fontWeight: '600' },
  planInfoMuted: { fontSize: 13 },
  planDesc: { fontSize: 13, marginTop: 6 },
  rsvpRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  rsvpBtn: { flex: 1, paddingVertical: 8, borderRadius: 8, borderWidth: 1, alignItems: 'center' },
  rsvpBtnText: { fontSize: 12, fontWeight: '600' },
  groupHeaderCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, borderWidth: 1, marginBottom: 12 },
  memberRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12, borderRadius: 12, marginBottom: 8, gap: 12, borderWidth: 1 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  modalCard: { borderRadius: 16, padding: 18 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12 },
  previewThumb: { width: '100%', height: 190, borderRadius: 10, marginBottom: 12 },
  filterChip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, marginRight: 8 },
  modalInput: { borderRadius: 10, padding: 12, marginBottom: 10, borderWidth: 1, fontSize: 14 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  primaryModalBtn: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  changePhotoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
  bgThemeCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, marginBottom: 10 },
  uploadBgBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 9 },
  alarmToggleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10, paddingVertical: 4 },
  fullPhotoBackdrop: { flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center', padding: 16 },
  fullTopBar: { position: 'absolute', top: 48, left: 20, right: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 10 },
  fullUploader: { color: '#fff', fontSize: 14, fontWeight: '600' },
  fullPhotoImg: { width: '100%', height: '65%' },
  fullCaption: { color: '#fff', fontSize: 15, marginTop: 12, textAlign: 'center' },
  reactionBar: { flexDirection: 'row', gap: 10, marginTop: 18 },
  reactChip: { backgroundColor: 'rgba(255,255,255,0.16)', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
});
