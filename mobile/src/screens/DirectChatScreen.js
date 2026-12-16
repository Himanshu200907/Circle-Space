// HINGLISH SUMMARY (FE-B): Do dosto ke beech real-time private DM chat — Socket.IO room dm_min_max se instant messages aate hain, + Gallery se multiple photos/videos, voice notes, stickers/GIFs aur wallpaper set hota hai.

/**
 * @file DirectChatScreen.js
 * @description Real-time 1-on-1 Direct Message screen supporting Socket.IO text chat, intro-message lock for
 * non-friends, gallery photo/video uploads, files, live location, Pro voice notes, GIFs/stickers, shared
 * stories/posts/profiles, and synced custom chat wallpapers.
 * @layer Mobile Screen (mobile/src/screens)
 *
 * Key Symbols & Socket/API Events:
 * - Socket.IO (`socketRef`): Joins `join_dm` room, listens for `receive_dm` and `dm_background_updated`,
 *   emits `send_dm` and `leave_dm`.
 * - REST Endpoints: `GET /api/dm/:id`, `POST /api/dm/:id/read`, `POST/DELETE /api/dm/:id/chat-bg`,
 *   `POST /api/dm/:id/attachments` (FormData & location JSON), `POST /api/dm/:id/media-item` (GIF/Sticker).
 *
 * User Flow:
 * Screen mounts -> sets `activeChat` context (suppressing duplicate global toast notifications) -> loads DM
 * history & wallpaper -> connects Socket.IO room -> renders multi-type bubbles and Pro voice/attachment composer.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  KeyboardAvoidingView,
  Alert,
  Keyboard,
  Image,
  Linking,
  Modal,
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
import Avatar from '../components/Avatar';
import StoryViewerModal from '../components/StoryViewerModal';
import StickerGifModal from '../components/StickerGifModal';
import StickerBubble, { isGifOrStickerMessage } from '../components/StickerBubble';
import VoiceRecordingBar from '../components/VoiceRecordingBar';
import UserProfileModal from '../components/UserProfileModal';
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

/**
 * Formats a database UTC timestamp into local `HH:MM` bubble time.
 */
function formatTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Ensures Android/iOS file paths carry a valid `file://` or `content://` scheme for FormData uploads.
 */
function toFileUri(uri) {
  return uri.startsWith('file://') || uri.startsWith('content://') ? uri : `file://${uri}`;
}

/**
 * 1-on-1 Direct Chat screen with real-time Socket.IO messaging, rich attachments, and custom wallpapers.
 * @param {object} props
 * @param {object} props.route - Expects `route.params.friend` (`{ id, name, username, avatar_url, avatar_color }`).
 * @param {object} props.navigation - React Navigation stack controller.
 */
export default function DirectChatScreen({ route, navigation }) {
  const { friend } = route.params;
  const { user, token, setActiveChat, fetchNotifications } = useAuth();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  // Chat history, non-friend 1-intro-message gate (`isFriend`, `canSend`), and synced wallpaper URL
  const [messages, setMessages] = useState([]);
  const [isFriend, setIsFriend] = useState(true);
  const [canSend, setCanSend] = useState(true);
  const [text, setText] = useState('');
  const [chatBgUrl, setChatBgUrl] = useState('');
  // Modal/picker & voice-recording states
  const [attachModal, setAttachModal] = useState(false);
  const [stickerGifOpen, setStickerGifOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordLocked, setRecordLocked] = useState(false);
  const [recordStartMs, setRecordStartMs] = useState(0);
  const [playingId, setPlayingId] = useState(null);
  const [viewerMedia, setViewerMedia] = useState(null);
  const [sharedStoryUser, setSharedStoryUser] = useState(null);
  const [sharedPostView, setSharedPostView] = useState(null);
  const [inspectProfileId, setInspectProfileId] = useState(null);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recordStartRef = useRef(0);
  const playerRef = useRef(null);
  const socketRef = useRef(null);
  const flatListRef = useRef(null);

  /**
   * Appends an incoming or uploaded message while deduplicating by `message.id`
   * (prevents duplicates between optimistic REST responses and Socket.IO broadcasts).
   */
  const appendMessage = useCallback((message) => {
    if (!message) return;
    setMessages((prev) => (prev.some((item) => item.id === message.id) ? prev : [...prev, message]));
  }, []);

  /**
   * Fetches DM message history, friendship/intro-message status, and chat wallpaper,
   * and refreshes unread notification counts (the backend marks incoming DMs read on fetch).
   */
  const loadHistory = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/dm/${friend.id}`, { token });
      setMessages(data.messages || []);
      setIsFriend(Boolean(data.isFriend));
      setCanSend(Boolean(data.canSend));
      setChatBgUrl(data.chatBgUrl || '');
      fetchNotifications(token);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }, [friend.id, token, fetchNotifications]);

  /**
   * Picks a photo from gallery and uploads it via multipart FormData as the shared DM wallpaper.
   */
  async function pickChatBackground() {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission needed', 'Allow photo library access to choose a chat wallpaper.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
      });
      const asset = result.assets?.[0];
      if (result.canceled || !asset) return;

      const form = new FormData();
      form.append('bg', {
        uri: toFileUri(asset.uri),
        name: asset.fileName || `dm_background_${Date.now()}.jpg`,
        type: asset.mimeType || 'image/jpeg',
      });
      const data = await apiFetch(`/api/dm/${friend.id}/chat-bg`, {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });
      setChatBgUrl(data.chatBgUrl || '');
    } catch (err) {
      Alert.alert('Wallpaper Error', err.message);
    }
  }

  /**
   * Confirms and resets the shared DM wallpaper for both participants (`DELETE /api/dm/:id/chat-bg`).
   */
  function resetChatBackground() {
    Alert.alert('Reset wallpaper?', 'This resets the wallpaper for both people in this chat.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: async () => {
          try {
            const data = await apiFetch(`/api/dm/${friend.id}/chat-bg`, {
              method: 'DELETE',
              token,
            });
            setChatBgUrl(data.chatBgUrl || '');
          } catch (err) {
            Alert.alert('Wallpaper Error', err.message);
          }
        },
      },
    ]);
  }

  // Hide default React Navigation header so custom blended wallpaper header renders instead
  useEffect(() => {
    navigation.setOptions({ headerShown: false });
  }, [navigation]);

  // Connect Socket.IO, join DM room, mark incoming messages read, and sync live wallpaper changes
  useEffect(() => {
    setActiveChat({ kind: 'dm', id: friend.id });
    loadHistory();

    const socket = io(getServerUrl(), {
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_dm', friend.id);
    });

    socket.on('receive_dm', (msg) => {
      const relevant =
        (msg.sender_id === user.id && msg.receiver_id === friend.id) ||
        (msg.sender_id === friend.id && msg.receiver_id === user.id);
      if (relevant) {
        appendMessage(msg);
        if (msg.sender_id === friend.id) {
          apiFetch(`/api/dm/${friend.id}/read`, { method: 'POST', token })
            .then(() => fetchNotifications(token))
            .catch(() => {});
        }
        // Lock composer immediately after a non-friend sends their single allowed intro message
        if (msg.sender_id === user.id && !isFriend) {
          setCanSend(false);
        }
      }
    });

    socket.on('dm_background_updated', (data) => {
      setChatBgUrl(data.chatBgUrl || '');
    });

    return () => {
      setActiveChat(null);
      socket.emit('leave_dm', friend.id);
      socket.disconnect();
      if (playerRef.current) {
        playerRef.current.remove();
        playerRef.current = null;
      }
    };
  }, [appendMessage, friend.id, isFriend, loadHistory, token, user.id, setActiveChat, fetchNotifications]);

  // Scroll to newest message whenever the soft keyboard opens
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    });
    return () => sub.remove();
  }, []);

  /**
   * Emits a text DM via Socket.IO and enforces the 1-intro-message lock when not yet friends.
   */
  function handleSend() {
    if (!text.trim() || !socketRef.current || !canSend) return;
    socketRef.current.emit('send_dm', { friendId: friend.id, content: text.trim() });
    setText('');
    if (!isFriend) setCanSend(false);
  }

  /**
   * Shared FormData uploader for voice notes and media attachments (`POST /api/dm/:id/attachments`).
   */
  async function sendAttachment(form) {
    const data = await apiFetch(`/api/dm/${friend.id}/attachments`, {
      method: 'POST',
      token,
      body: form,
      isFormData: true,
    });
    appendMessage(data.message);
    setCanSend(Boolean(data.canSend));
  }

  /**
   * Selects up to 10 photos/videos from the gallery and uploads them sequentially to preserve chat order.
   */
  async function pickAndSendGallery() {
    setAttachModal(false);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Permission needed', 'Allow gallery access to share photos and videos.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: 10,
        quality: 1,
        videoMaxDuration: 60,
      });
      if (result.canceled || !result.assets?.length) return;

      for (let i = 0; i < result.assets.length; i++) {
        const asset = result.assets[i];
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
        const data = await apiFetch(`/api/dm/${friend.id}/attachments`, {
          method: 'POST',
          token,
          body: form,
          isFormData: true,
        });
        appendMessage(data.message);
        setCanSend(Boolean(data.canSend));
      }
    } catch (err) {
      Alert.alert('Gallery Send Error', err.message);
    }
  }

  /**
   * Opens the system document picker and uploads any file attachment to DM.
   */
  async function pickAndSendFile() {
    setAttachModal(false);
    try {
      const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      const file = result.assets?.[0];
      if (result.canceled || !file) return;

      const form = new FormData();
      form.append('type', 'file');
      form.append('file', {
        uri: toFileUri(file.uri),
        name: file.name || `file_${Date.now()}`,
        type: file.mimeType || 'application/octet-stream',
      });
      const data = await apiFetch(`/api/dm/${friend.id}/attachments`, {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });
      appendMessage(data.message);
      setCanSend(Boolean(data.canSend));
    } catch (err) {
      Alert.alert('File Upload Error', err.message);
    }
  }

  /**
   * Captures current GPS coordinates, reverse-geocodes a readable street/city label, and shares a location card.
   */
  async function sendLiveLocation() {
    setAttachModal(false);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission needed', 'Allow location access to share your live location.');
        return;
      }

      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      const { latitude, longitude } = position.coords;
      let label = `Live Location (${latitude.toFixed(4)}, ${longitude.toFixed(4)})`;
      try {
        const places = await Location.reverseGeocodeAsync({ latitude, longitude });
        if (places?.[0]) {
          const place = places[0];
          label = [place.name, place.street, place.city].filter(Boolean).join(', ') || label;
        }
      } catch {
        // Keep the coordinates as the location label if reverse geocoding is unavailable.
      }

      const data = await apiFetch(`/api/dm/${friend.id}/attachments`, {
        method: 'POST',
        token,
        body: { type: 'location', lat: latitude, lng: longitude, label },
      });
      appendMessage(data.message);
      setCanSend(Boolean(data.canSend));
    } catch (err) {
      Alert.alert('Location Error', err.message);
    }
  }

  /**
   * Starts voice-note recording (Pro-gated on `subscription_tier === 'pro'`).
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
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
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
   * Stops and discards an active voice recording.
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
   * Stops recording and uploads the `.m4a` / `.3gp` voice note via `sendAttachment`.
   */
  async function stopAndSendRecording() {
    if (!recording) return;
    try {
      await audioRecorder.stop();
      const uri = audioRecorder.uri;
      const durationSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
      setRecording(false);
      setRecordLocked(false);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (!uri) return;

      const ext = uri.split('.').pop()?.toLowerCase() || 'm4a';
      const form = new FormData();
      form.append('type', 'voice');
      form.append('durationSec', String(durationSec));
      form.append('file', {
        uri: toFileUri(uri),
        name: `voice_${Date.now()}.${ext}`,
        type: ext === '3gp' ? 'audio/3gpp' : 'audio/mp4',
      });
      await sendAttachment(form);
    } catch (err) {
      setRecording(false);
      setRecordLocked(false);
      Alert.alert('Voice Upload Error', err.message);
    }
  }

  /**
   * Sends a selected GIF URL as a rich DM media item (`POST /api/dm/:id/media-item`).
   */
  async function sendDmGif(gif) {
    try {
      const data = await apiFetch(`/api/dm/${friend.id}/media-item`, {
        method: 'POST',
        token,
        body: { kind: 'gif', url: gif.url, title: gif.title || 'GIF' },
      });
      appendMessage(data.message);
      setCanSend(Boolean(data.canSend));
    } catch (err) {
      Alert.alert('GIF Error', err.message);
    }
  }

  /**
   * Sends a selected FriendSpace preset or custom photo sticker to the DM (`POST /api/dm/:id/media-item`).
   */
  async function sendDmSticker(sticker) {
    try {
      const data = await apiFetch(`/api/dm/${friend.id}/media-item`, {
        method: 'POST',
        token,
        body: {
          kind: 'sticker',
          url: sticker.image_url || '',
          title: sticker.title || sticker.overlay_text || 'Sticker',
          sticker,
        },
      });
      appendMessage(data.message);
      setCanSend(Boolean(data.canSend));
    } catch (err) {
      Alert.alert('Sticker Error', err.message);
    }
  }

  /**
   * Plays or stops a received/sent voice note message via `expo-audio`.
   */
  async function playVoiceNote(message) {
    try {
      if (playerRef.current) {
        playerRef.current.remove();
        playerRef.current = null;
      }
      if (playingId === message.id) {
        setPlayingId(null);
        return;
      }

      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      setPlayingId(message.id);
      const player = createAudioPlayer(resolveMediaUrl(message.file_url || message.content));
      playerRef.current = player;
      player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) setPlayingId(null);
      });
      player.play();
    } catch (err) {
      setPlayingId(null);
      Alert.alert('Playback Error', err.message);
    }
  }

  /**
   * Opens external URLs (Google Maps coordinates or downloadable file attachments).
   */
  function openUrl(url) {
    Linking.openURL(url).catch((err) => Alert.alert('Unable to open attachment', err.message));
  }

  // Blended dark-glass header/footer styling activates whenever a chat wallpaper is set
  const chatBgFullUrl = chatBgUrl ? resolveMediaUrl(chatBgUrl) : null;
  const isBlendedBg = Boolean(chatBgFullUrl);

  return (
    <ScreenBackground>
      <View style={{ flex: 1 }}>
        {/* Full-bleed synced chat wallpaper + subtle readability scrim */}
        {chatBgFullUrl && (
          <>
            <Image
              pointerEvents="none"
              source={{ uri: chatBgFullUrl }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.2)' }]}
            />
          </>
        )}
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior="padding"
          keyboardVerticalOffset={0}
        >
          {/* Custom Blended Header: Back, Peer Avatar/Handle, Wallpaper Picker & Reset */}
          <View
            style={[
              styles.header,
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
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Avatar
                name={friend.name}
                avatarUrl={friend.avatar_url}
                color={friend.avatar_color}
                size={36}
              />
              <View style={{ flex: 1 }}>
                <Text
                  style={{ color: isBlendedBg ? '#fff' : theme.ink, fontWeight: '700', fontSize: 15 }}
                  numberOfLines={1}
                >
                  {friend.name}
                </Text>
                <Text style={{ color: isBlendedBg ? 'rgba(255,255,255,0.75)' : theme.textMuted, fontSize: 11 }}>
                  @{friend.username}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={pickChatBackground}
              style={{ padding: 6 }}
              accessibilityLabel="Change chat wallpaper"
            >
              <Ionicons name="image-outline" size={21} color={isBlendedBg ? '#fff' : theme.ink} />
            </TouchableOpacity>
            {!!chatBgUrl && (
              <TouchableOpacity
                onPress={resetChatBackground}
                style={{ padding: 6 }}
                accessibilityLabel="Reset chat wallpaper"
              >
                <Ionicons name="refresh-outline" size={21} color={isBlendedBg ? '#fff' : theme.ink} />
              </TouchableOpacity>
            )}
          </View>

          {/* Non-Friend 1-Intro-Message Restriction Banner */}
          {!isFriend && (
            <View
              style={[
                styles.introBanner,
                {
                  backgroundColor: isBlendedBg ? 'rgba(0,0,0,0.48)' : theme.warningSoft,
                  borderBottomColor: isBlendedBg ? 'rgba(255,255,255,0.18)' : theme.warning,
                },
              ]}
            >
              <Ionicons name="information-circle-outline" size={16} color={theme.warning} />
              <Text style={{ color: isBlendedBg ? '#fff' : theme.ink, fontSize: 12, fontWeight: '600', flex: 1 }}>
                {canSend
                  ? 'Not friends yet — you can send 1 intro message until they accept your request.'
                  : '1 intro message sent. Unlimited chat unlocks when they add you back!'}
              </Text>
            </View>
          )}

          {/* Message Feed: Voice, Location, Shared Story/Post/Profile, GIF/Sticker, Image/Video/File, Text */}
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={{ padding: 14, paddingBottom: 16, flexGrow: 1 }}
            onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
            ListEmptyComponent={
              <Text
                style={{
                  color: isBlendedBg ? '#fff' : theme.textMuted,
                  textAlign: 'center',
                  marginTop: 40,
                  fontSize: 13,
                }}
              >
                Say hello to {friend.name}!
              </Text>
            }
            renderItem={({ item }) => {
              const isMe = item.sender_id === user.id;
              const hasLocation = item.location_lat != null && item.location_lng != null;
              return (
                <View
                  style={[
                    styles.bubble,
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
                  {item.type === 'voice' ? (
                    <TouchableOpacity style={styles.mediaRow} onPress={() => playVoiceNote(item)}>
                      <Ionicons
                        name={playingId === item.id ? 'pause-circle' : 'play-circle'}
                        size={26}
                        color={isMe ? '#fff' : theme.accent}
                      />
                      <Text style={{ color: isMe ? '#fff' : theme.ink, fontSize: 14 }}>
                        Voice note • {item.duration_sec}s
                      </Text>
                    </TouchableOpacity>
                  ) : hasLocation ? (
                    <TouchableOpacity
                      onPress={() =>
                        openUrl(`https://maps.google.com/?q=${item.location_lat},${item.location_lng}`)
                      }
                      style={styles.mediaRow}
                    >
                      <Ionicons name="location" size={22} color={isMe ? '#fff' : theme.danger} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: isMe ? '#fff' : theme.ink, fontSize: 13, fontWeight: '700' }}>
                          {item.location_label || 'Live Location'}
                        </Text>
                        <Text style={{ color: isMe ? 'rgba(255,255,255,0.8)' : theme.accentText, fontSize: 11 }}>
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
                        openSharedPostItem(item, token, setSharedPostView, setInspectProfileId)
                      }
                    />
                  ) : isSharedProfileItem(item) ? (
                    <SharedProfileChatCard
                      item={item}
                      isMe={isMe}
                      accentColor={theme.accent}
                      onPress={() =>
                        item?.shared_profile_id && setInspectProfileId(item.shared_profile_id)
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
                        style={[styles.videoCardThumb, { backgroundColor: '#0F172A' }]}
                      >
                        <Ionicons name="play-circle" size={40} color="#fff" />
                        <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', marginTop: 4 }}>
                          Tap to play video
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <TouchableOpacity onPress={() => openUrl(resolveMediaUrl(item.file_url))} style={{ gap: 6 }}>
                        <View style={styles.mediaRow}>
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
                    <Text style={{ color: isMe ? '#fff' : theme.ink, fontSize: 15, lineHeight: 20 }}>
                      {item.content}
                    </Text>
                  )}
                  <Text
                    style={{
                      color: isMe ? 'rgba(255,255,255,0.75)' : theme.textMuted,
                      fontSize: 10,
                      alignSelf: 'flex-end',
                      marginTop: 3,
                    }}
                  >
                    {formatTime(item.created_at)}
                  </Text>
                </View>
              );
            }}
          />

          {/* Bottom Composer Bar (or Locked Banner after 1 intro message) */}
          {canSend ? (
            <View
              style={[
                styles.inputBar,
                {
                  backgroundColor: isBlendedBg ? 'rgba(0,0,0,0.38)' : theme.surface,
                  borderTopColor: isBlendedBg ? 'rgba(255,255,255,0.14)' : theme.border,
                  paddingBottom: Math.max(insets.bottom, 10),
                },
              ]}
            >
              <TouchableOpacity
                style={[
                  styles.iconButton,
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
                  accentColor={theme.primary}
                  textColor={theme.ink}
                  mutedColor={theme.textMuted}
                  surfaceColor={theme.surfaceMuted}
                />
              ) : (
                <>
                  <TouchableOpacity
                    style={[
                      styles.iconButton,
                      { backgroundColor: isBlendedBg ? 'rgba(255,255,255,0.16)' : theme.surfaceMuted },
                    ]}
                    onPress={() => setStickerGifOpen(true)}
                  >
                    <Ionicons name="happy-outline" size={20} color={isBlendedBg ? '#fff' : theme.inkSoft} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.iconButton,
                      { backgroundColor: isBlendedBg ? 'rgba(255,255,255,0.16)' : theme.surfaceMuted },
                    ]}
                    onPress={startRecording}
                  >
                    <Ionicons name="mic-outline" size={19} color={isBlendedBg ? '#fff' : theme.inkSoft} />
                  </TouchableOpacity>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: isBlendedBg ? 'rgba(255,255,255,0.18)' : theme.surfaceMuted,
                        color: isBlendedBg ? '#fff' : theme.ink,
                      },
                    ]}
                    placeholder={`Message ${friend.name}...`}
                    placeholderTextColor={isBlendedBg ? 'rgba(255,255,255,0.65)' : theme.placeholder}
                    value={text}
                    onChangeText={setText}
                  />
                  <TouchableOpacity
                    style={[styles.sendButton, { backgroundColor: theme.primary }, !text.trim() && { opacity: 0.4 }]}
                    onPress={handleSend}
                    disabled={!text.trim()}
                  >
                    <Ionicons name="arrow-up" size={18} color={theme.primaryText || '#fff'} />
                  </TouchableOpacity>
                </>
              )}
            </View>
          ) : (
            <View
              style={[
                styles.lockedBar,
                {
                  backgroundColor: isBlendedBg ? 'rgba(0,0,0,0.38)' : theme.surface,
                  borderTopColor: isBlendedBg ? 'rgba(255,255,255,0.14)' : theme.border,
                  paddingBottom: Math.max(insets.bottom, 12),
                },
              ]}
            >
              <Ionicons name="lock-closed-outline" size={16} color={isBlendedBg ? '#fff' : theme.textMuted} />
              <Text style={{ color: isBlendedBg ? '#fff' : theme.textMuted, fontSize: 12, fontWeight: '600' }}>
                Waiting for {friend.name} to accept your friend request
              </Text>
            </View>
          )}
        </KeyboardAvoidingView>

        {/* Attachment Picker Sheet + Media/Story/Post/Profile/Sticker Modals */}
        <Modal visible={attachModal} transparent animationType="slide" onRequestClose={() => setAttachModal(false)}>
          <TouchableOpacity
            activeOpacity={1}
            style={styles.sheetBackdrop}
            onPress={() => setAttachModal(false)}
          >
            <View style={[styles.sheetCard, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 22) }]}>
              <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '700', textAlign: 'center' }}>
                Share in Chat
              </Text>
              <View style={styles.attachmentOptions}>
                <TouchableOpacity style={styles.attachOption} onPress={pickAndSendGallery}>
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
        <ChatMediaViewerModal media={viewerMedia} onClose={() => setViewerMedia(null)} />

        <StoryViewerModal
          storyUser={sharedStoryUser}
          visible={Boolean(sharedStoryUser)}
          onClose={() => setSharedStoryUser(null)}
        />

        <SharedPostViewerModal
          post={sharedPostView}
          onClose={() => setSharedPostView(null)}
          onInspectProfile={(uid) => setInspectProfileId(uid)}
        />

        <UserProfileModal
          userId={inspectProfileId}
          visible={Boolean(inspectProfileId)}
          onClose={() => setInspectProfileId(null)}
          onMessagePress={(peer) => navigation.replace('DirectChat', { friend: peer })}
        />

        <StickerGifModal
          visible={stickerGifOpen}
          onClose={() => setStickerGifOpen(false)}
          onSelectGif={sendDmGif}
          onSelectSticker={sendDmSticker}
          token={token}
        />
      </View>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  introBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: 1,
  },
  bubble: { maxWidth: '78%', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 16, marginBottom: 8 },
  videoCardThumb: {
    width: 205,
    height: 145,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 150 },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingTop: 8,
    gap: 7,
    borderTopWidth: 1,
  },
  iconButton: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minWidth: 60, borderRadius: 20, paddingHorizontal: 13, paddingVertical: 10, fontSize: 14 },
  sendButton: { padding: 10, borderRadius: 20 },
  lockedBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, gap: 14 },
  attachmentOptions: { flexDirection: 'row', justifyContent: 'space-around', marginTop: 4 },
  attachOption: { alignItems: 'center', gap: 7 },
  attachCircle: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center' },
});
