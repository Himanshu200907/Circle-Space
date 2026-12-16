// HINGLISH SUMMARY (FE-A): User ki apni Profile screen — DP hold-to-zoom, Followers/Following count, apni posts grid, Edit Profile, Change Password, Public/Private toggle aur Theme picker.
// Isme SafeArea + KeyboardAvoidingView + ScrollView laga hai taaki Android ke bottom buttons aur keyboard inputs ko cover na karein.

/**
 * @file ProfileScreen.js
 * @description Personal Instagram-style profile screen, posts grid, post composer, and settings drawer.
 *
 * Layer / Owner: Mobile Main Tab Screen (`src/screens/ProfileScreen.js`).
 * Key Symbols:
 *   - `ProfileVideoPreview`: Auto-playing muted/controllable video preview inside post composer & fullscreen modal.
 *   - `formatJoined`: Formats SQLite UTC timestamps into `Month Year` strings.
 *   - `ProfileScreen`: User profile header, 3-column posts grid, settings sheet, Razorpay Pro checkout, and modals.
 *
 * Step-by-Step User Flow:
 *   1. On focus (`useFocusEffect`), throttled to 10s, refreshes `/api/auth/me` and fetches `/api/posts/me`.
 *   2. Users can tap DP to view their active story (or change DP), long-press DP for fullscreen preview,
 *      view Followers/Following in `ConnectionsModal`, or share their QR profile card.
 *   3. Top-right `+` opens gallery/camera multi-media selection (`New Post` modal with filters, caption, song).
 *   4. Top-right gear opens the Settings sheet: Theme Folder (17+ palettes), Public/Private toggle,
 *      Streaks & Activity, Change Password, FriendSpace Pro upgrade (Razorpay mock checkout), About, and Sign Out.
 */
import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Alert,
  TextInput,
  Modal,
  ActivityIndicator,
  Dimensions,
  Switch,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { VideoView, useVideoPlayer } from 'expo-video';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getServerUrl, setServerUrl } from '../config';
import ScreenBackground from '../components/ScreenBackground';
import Avatar from '../components/Avatar';
import BrandLogo from '../components/BrandLogo';
import FilteredPhoto, { PHOTO_FILTERS } from '../components/FilteredPhoto';
import StoryViewerModal from '../components/StoryViewerModal';
import QRShareModal from '../components/QRShareModal';
import SongPickerModal from '../components/SongPickerModal';
import { PostTextOverlays } from '../components/StoryOverlayRenderer';
import SwipeTabWrapper from '../components/SwipeTabWrapper';
import ShareTargetModal from '../components/ShareTargetModal';
import PostPartialDeleteModal from '../components/PostPartialDeleteModal';
import ConnectionsModal from '../components/ConnectionsModal';
import AvatarPreviewModal from '../components/AvatarPreviewModal';
import UserProfileModal from '../components/UserProfileModal';

// 3-column grid tile dimension accounting for outer padding and 4px gaps
const TILE_SIZE = (Dimensions.get('window').width - 40) / 3;

/**
 * Looping video preview used inside the New Post composer and Fullscreen Post preview modal.
 */
function ProfileVideoPreview({ uri, style }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.play();
  });
  return <VideoView player={player} style={style} contentFit="contain" nativeControls />;
}

/**
 * Formats an SQLite UTC datetime string (`YYYY-MM-DD HH:MM:SS`) into a readable Month + Year label.
 */
function formatJoined(dateStr) {
  if (!dateStr) return 'Recently';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString([], { month: 'long', year: 'numeric' });
}

/**
 * Personal profile screen displaying user identity, bio/song/birthday, stats,
 * 3-column personal posts grid, and the Settings drawer + sub-modals.
 */
export default function ProfileScreen({ navigation }) {
  const {
    user,
    token,
    stats,
    refreshUser,
    updateProfile,
    uploadAvatar,
    changePassword,
    setSubscriptionTier,
    logout,
  } = useAuth();
  const { theme, themeId, selectTheme, themes } = useTheme();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);

  // Personal posts & active stories state
  const [posts, setPosts] = useState([]);
  const [stories, setStories] = useState([]);
  const [storyViewerOpen, setStoryViewerOpen] = useState(false);
  const [previewPost, setPreviewPost] = useState(null);

  const [busy, setBusy] = useState(false);
  const [serverInput, setServerInput] = useState(getServerUrl());

  // Settings Drawer + Sub-modals
  const [settingsModal, setSettingsModal] = useState(false);
  const [addPostModal, setAddPostModal] = useState(false);
  const [newPostAssets, setNewPostAssets] = useState([]);
  const [newPostFilter, setNewPostFilter] = useState('original');
  const [newPostCaption, setNewPostCaption] = useState('');
  const [newPostSong, setNewPostSong] = useState(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [shareMyProfileOpen, setShareMyProfileOpen] = useState(false);
  const [songPickerTarget, setSongPickerTarget] = useState(null); // 'profile' | 'post' | null
  const [partialDeletePost, setPartialDeletePost] = useState(null);
  const [sharePostTarget, setSharePostTarget] = useState(null);
  const [connectionsTab, setConnectionsTab] = useState(null); // null | 'followers' | 'following'
  const [inspectFriendId, setInspectFriendId] = useState(null);
  const [pfpPreviewOpen, setPfpPreviewOpen] = useState(false);

  // Secondary settings modal visibility flags
  const [editModal, setEditModal] = useState(false);
  const [themesModal, setThemesModal] = useState(false);
  const [streaksModal, setStreaksModal] = useState(false);
  const [pwModal, setPwModal] = useState(false);
  const [aboutAccountModal, setAboutAccountModal] = useState(false);
  const [aboutAppModal, setAboutAppModal] = useState(false);
  const [serverModal, setServerModal] = useState(false);
  const [razorpayModal, setRazorpayModal] = useState(false);

  // Edit profile form
  const [name, setName] = useState(user?.name || '');
  const [username, setUsername] = useState(user?.username || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [birthday, setBirthday] = useState(user?.birthday || '');
  const [profileSong, setProfileSong] = useState(user?.profile_song || '');
  const [profileSongPreview, setProfileSongPreview] = useState(user?.profile_song_preview || '');

  // Password form
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');

  // Razorpay state
  const [payMethod, setPayMethod] = useState('upi');
  const [upiId, setUpiId] = useState('himanshu@okicici');
  const [paying, setPaying] = useState(false);

  // Throttles automatic focus refreshes to at most once every 10 seconds
  const lastProfileLoadRef = React.useRef(0);

  /** Fetches the authenticated user's personal posts and active 24h stories. */
  const loadMyContent = useCallback(async () => {
    try {
      const data = await apiFetch('/api/posts/me', { token });
      setPosts(data.posts || []);
      setStories(data.stories || []);
    } catch {
      // ignore
    }
  }, [token]);

  // Refresh profile stats and personal posts grid when switching to the Profile tab
  useFocusEffect(
    useCallback(() => {
      const now = Date.now();
      if (lastProfileLoadRef.current > 0 && now - lastProfileLoadRef.current < 10000) {
        return;
      }
      lastProfileLoadRef.current = now;
      refreshUser();
      loadMyContent();
    }, [refreshUser, loadMyContent])
  );

  /** Manual pull-to-refresh bypassing the 10s throttle. */
  async function onRefresh() {
    lastProfileLoadRef.current = Date.now();
    setRefreshing(true);
    await Promise.all([refreshUser(), loadMyContent()]);
    setRefreshing(false);
  }

  const isPro = user?.subscription_tier === 'pro';
  const isPublic = user?.is_public !== 0;

  /** Launches cropped 1:1 image picker and uploads the new profile avatar as base64. */
  async function handlePickDp() {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo library access to update your DP.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.65,
      base64: true,
    });
    if (!result.canceled && result.assets?.[0]) {
      try {
        await uploadAvatar(result.assets[0]);
        Alert.alert('Updated', 'Profile photo updated!');
      } catch (err) {
        Alert.alert('Upload Error', err.message);
      }
    }
  }

  /** Opens multi-select gallery picker (up to 10 photos/videos) to start or append a personal post. */
  async function handleAddPersonalPost(append = false) {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow gallery access to select photos or videos.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images', 'videos'],
      allowsMultipleSelection: true,
      selectionLimit: 10,
      quality: 0.75,
      videoMaxDuration: 60,
    });
    if (!res.canceled && res.assets?.length) {
      const normalized = res.assets.map((asset) => {
        const isVid = asset.type === 'video' || asset.mimeType?.startsWith('video/');
        return { ...asset, type: isVid ? 'video' : 'image' };
      });
      if (append) {
        setNewPostAssets((prev) => [...prev, ...normalized].slice(0, 10));
      } else {
        setNewPostAssets(normalized);
        setNewPostFilter('original');
        setNewPostCaption('');
        setNewPostSong(null);
        setAddPostModal(true);
      }
    }
  }

  /** Uploads selected media items, filter, caption, and song trim metadata via FormData to `/api/posts`. */
  async function submitPersonalPost() {
    if (!newPostAssets.length) return;
    try {
      setBusy(true);
      const form = new FormData();
      newPostAssets.forEach((asset, idx) => {
        const isVid = asset.type === 'video';
        // Ensure file:// prefix on iOS/Android URIs before sending via XMLHttpRequest
        const uri = asset.uri.startsWith('file://') || asset.uri.startsWith('content://')
          ? asset.uri
          : `file://${asset.uri}`;
        form.append('media', {
          uri,
          name: isVid ? `post_${Date.now()}_${idx}.mp4` : `post_${Date.now()}_${idx}.jpg`,
          type: asset.mimeType || (isVid ? 'video/mp4' : 'image/jpeg'),
        });
      });
      form.append('caption', newPostCaption);
      form.append('filter', newPostFilter);
      form.append('postType', 'photo');
      form.append('song', newPostSong?.label || '');
      form.append('songPreviewUrl', newPostSong?.previewUrl || '');
      form.append('songStartSec', String(newPostSong?.startSec || 0));
      form.append('songDurationSec', String(newPostSong?.durationSec || 15));

      await apiFetch('/api/posts', {
        method: 'POST',
        token,
        body: form,
        isFormData: true,
      });
      setAddPostModal(false);
      setNewPostAssets([]);
      loadMyContent();
    } catch (err) {
      Alert.alert('Upload Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  /** Pre-populates Edit Profile fields from `user` and opens the edit sheet. */
  function openEditModal() {
    setName(user?.name || '');
    setUsername(user?.username || '');
    setBio(user?.bio || '');
    setBirthday(user?.birthday || '');
    setProfileSong(user?.profile_song || '');
    setProfileSongPreview(user?.profile_song_preview || '');
    setEditModal(true);
  }

  /** Persists updated profile fields to the backend via `AuthContext.updateProfile`. */
  async function handleSaveProfile() {
    try {
      setBusy(true);
      await updateProfile({ name, username, bio, birthday, profileSong, profileSongPreview });
      setEditModal(false);
      Alert.alert('Saved', 'Profile updated.');
    } catch (err) {
      Alert.alert('Update Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  /** Toggles between Public and Private account visibility. */
  async function handleTogglePrivacy(val) {
    try {
      await updateProfile({ isPublic: val });
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /** Captures a photo via device camera to include in the personal post composer. */
  async function handleCameraForPersonalPost(append = true) {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow camera access to click photos.');
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.85,
    });
    if (!res.canceled && res.assets?.[0]) {
      const normalized = { ...res.assets[0], type: 'image' };
      if (append && addPostModal) {
        setNewPostAssets((prev) => [...prev, normalized].slice(0, 10));
      } else {
        setNewPostAssets([normalized]);
        setNewPostFilter('original');
        setNewPostCaption('');
        setNewPostSong(null);
        setAddPostModal(true);
      }
    }
  }

  /** Prompts for single-post deletion or partial media deletion when post has multiple items. */
  function handleDeletePost(postObj) {
    if (!postObj?.id) return;
    const hasMulti = (postObj.media_items?.length || 0) > 1;
    if (hasMulti) {
      Alert.alert(
        'Delete Post Options',
        `This post has ${postObj.media_items.length} photos/videos. What would you like to delete?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete Particular Photo(s)',
            onPress: () => {
              setPreviewPost(null);
              setPartialDeletePost(postObj);
            },
          },
          {
            text: 'Delete Whole Post',
            style: 'destructive',
            onPress: async () => {
              try {
                await apiFetch(`/api/posts/${postObj.id}`, { method: 'DELETE', token });
                setPreviewPost(null);
                loadMyContent();
              } catch (err) {
                Alert.alert('Error', err.message);
              }
            },
          },
        ]
      );
      return;
    }
    Alert.alert('Delete Post', 'Delete this post permanently?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete Whole Post',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiFetch(`/api/posts/${postObj.id}`, { method: 'DELETE', token });
            setPreviewPost(null);
            loadMyContent();
          } catch (err) {
            Alert.alert('Error', err.message);
          }
        },
      },
    ]);
  }

  /** Submits current & new password to `/api/auth/password`. */
  async function handleChangePassword() {
    try {
      setBusy(true);
      const data = await changePassword(currentPw, newPw);
      setPwModal(false);
      setCurrentPw('');
      setNewPw('');
      Alert.alert('Done', data.message);
    } catch (err) {
      Alert.alert('Password Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  /** Simulates Razorpay ₹99/mo checkout and upgrades the account to `'pro'` tier. */
  async function handleRazorpayPay() {
    if (payMethod === 'upi' && !upiId.includes('@')) {
      Alert.alert('Invalid UPI ID', 'Please enter a valid UPI ID (e.g. name@okaxis)');
      return;
    }
    try {
      setPaying(true);
      await new Promise((r) => setTimeout(r, 1200));
      const data = await setSubscriptionTier('pro');
      setRazorpayModal(false);
      const txId = `pay_CS${Date.now().toString().slice(-6)}`;
      Alert.alert('Payment Successful (₹99)', `Receipt: ${txId}\n${data.message}`);
    } catch (err) {
      Alert.alert('Payment Failed', err.message);
    } finally {
      setPaying(false);
    }
  }

  /** Downgrades an active FriendSpace Pro subscription back to the Free tier. */
  async function handleDowngrade() {
    try {
      setBusy(true);
      const data = await setSubscriptionTier('free');
      Alert.alert('Plan Updated', data.message);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  /** Saves custom backend server URL (dev mode). */
  async function handleSaveServer() {
    const updated = await setServerUrl(serverInput);
    setServerInput(updated);
    setServerModal(false);
    Alert.alert('Saved', `Connected to ${updated}`);
  }

  // Shape personal stories into the object structure expected by StoryViewerModal
  const myStoryUserObj = useMemo(() => {
    if (!stories.length || !user) return null;
    return {
      userId: user.id,
      name: user.name,
      username: user.username,
      avatar_color: user.avatar_color,
      avatar_url: user.avatar_url,
      items: stories,
    };
  }, [stories, user]);

  /** Closes the settings drawer and immediately logs out. */
  function handleSignOut() {
    // Close settings sheet immediately & sign out in 1 tap
    setSettingsModal(false);
    logout();
  }

  return (
    <ScreenBackground>
      <SwipeTabWrapper prevTab="Messages" navigation={navigation}>
        <SafeAreaView edges={['top']} style={{ flex: 1 }}>
        {/* Clean Instagram-style Top Bar: @username + top-right (+) Post & (⚙️) Settings */}
        <View style={[styles.topBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons
              name={isPublic ? 'earth-outline' : 'lock-closed-outline'}
              size={16}
              color={theme.inkSoft}
            />
            <Text style={[styles.topUsername, { color: theme.ink }]}>@{user?.username}</Text>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <TouchableOpacity onPress={() => handleAddPersonalPost(false)}>
              <Ionicons name="add-circle-outline" size={25} color={theme.ink} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setSettingsModal(true)}>
              <Ionicons name="settings-outline" size={23} color={theme.ink} />
            </TouchableOpacity>
          </View>
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={styles.content}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
        >
          {/* Pure IG Profile Header: DP, Name, @username, Bio, Song, Birthday — NO clutter */}
          <View style={[styles.profileCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={styles.profileTop}>
              <TouchableOpacity
                onPress={() => (stories.length > 0 ? setStoryViewerOpen(true) : handlePickDp())}
                onLongPress={() => setPfpPreviewOpen(true)}
                style={[
                  styles.dpOuter,
                  stories.length > 0 && { borderColor: theme.accent, borderWidth: 2.5, padding: 2 },
                ]}
              >
                <Avatar
                  name={user?.name}
                  avatarUrl={user?.avatar_url}
                  color={user?.avatar_color || theme.accent}
                  size={78}
                />
                <TouchableOpacity
                  style={[styles.dpCamBadge, { backgroundColor: theme.primary }]}
                  onPress={handlePickDp}
                >
                  <Ionicons name="camera" size={12} color={theme.primaryText || '#fff'} />
                </TouchableOpacity>
              </TouchableOpacity>

              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: theme.ink }]}>{user?.name}</Text>
                <Text style={[styles.handle, { color: theme.textMuted }]}>@{user?.username}</Text>
                <Text
                  style={[
                    styles.bioInline,
                    { color: user?.bio ? theme.inkSoft : theme.placeholder },
                  ]}
                >
                  {user?.bio || 'Add a bio about yourself...'}
                </Text>

                {!!user?.profile_song && (
                  <View style={[styles.songChip, { backgroundColor: theme.accentSoft }]}>
                    <Ionicons name="musical-notes" size={12} color={theme.accentText} />
                    <Text style={{ color: theme.accentText, fontSize: 11, fontWeight: '700' }} numberOfLines={1}>
                      {user.profile_song}
                    </Text>
                  </View>
                )}

                {!!user?.birthday && (
                  <View style={styles.bdayRow}>
                    <Ionicons name="gift-outline" size={13} color={theme.textMuted} />
                    <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '600' }}>
                      {user.birthday}
                    </Text>
                  </View>
                )}
              </View>
            </View>

            <View style={[styles.myStatsRow, { borderTopColor: theme.border }]}>
              <View style={styles.myStatCol}>
                <Text style={[styles.myStatNum, { color: theme.ink }]}>{posts.length}</Text>
                <Text style={[styles.myStatLbl, { color: theme.textMuted }]}>Posts</Text>
              </View>
              <TouchableOpacity
                style={styles.myStatCol}
                onPress={() => setConnectionsTab('followers')}
              >
                <Text style={[styles.myStatNum, { color: theme.ink }]}>
                  {stats?.followersCount ?? stats?.friendsCount ?? 0}
                </Text>
                <Text style={[styles.myStatLbl, { color: theme.textMuted }]}>Followers</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.myStatCol}
                onPress={() => setConnectionsTab('following')}
              >
                <Text style={[styles.myStatNum, { color: theme.ink }]}>
                  {stats?.followingCount ?? stats?.friendsCount ?? 0}
                </Text>
                <Text style={[styles.myStatLbl, { color: theme.textMuted }]}>Following</Text>
              </TouchableOpacity>
            </View>

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
              <TouchableOpacity
                style={[styles.editProfileBtn, { flex: 1, marginTop: 0, backgroundColor: theme.surfaceMuted }]}
                onPress={openEditModal}
              >
                <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '700' }}>Edit Profile</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.editProfileBtn, { flex: 1, marginTop: 0, backgroundColor: theme.primary, flexDirection: 'row', justifyContent: 'center', gap: 6 }]}
                onPress={() => setQrModalOpen(true)}
              >
                <Ionicons name="qr-code-outline" size={15} color={theme.primaryText || '#fff'} />
                <Text style={{ color: theme.primaryText || '#fff', fontSize: 13, fontWeight: '700' }}>
                  Share Profile
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Personal Posts Grid ONLY */}
          <View style={styles.gridHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="grid-outline" size={15} color={theme.ink} />
              <Text style={[styles.sectionTitle, { color: theme.ink, marginBottom: 0 }]}>
                Posts ({posts.length})
              </Text>
            </View>
            <TouchableOpacity onPress={() => handleAddPersonalPost(false)}>
              <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>+ Add Post</Text>
            </TouchableOpacity>
          </View>

          {posts.length === 0 ? (
            <TouchableOpacity
              style={[styles.emptyPosts, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() => handleAddPersonalPost(false)}
            >
              <Ionicons name="images-outline" size={30} color={theme.placeholder} />
              <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14 }}>Share Your First Post</Text>
              <Text style={{ color: theme.textMuted, fontSize: 12, textAlign: 'center' }}>
                Tap + at the top right to post photos on your personal account.
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.postsGrid}>
              {posts.map((p) => (
                <TouchableOpacity
                  key={p.id}
                  onPress={() => setPreviewPost(p)}
                  onLongPress={() => handleDeletePost(p)}
                  style={styles.postTile}
                >
                  {p.image_url ? (
                    <>
                      <FilteredPhoto
                        uri={resolveMediaUrl(p.image_url)}
                        filter={p.filter || 'original'}
                        style={styles.postImg}
                      />
                      {p.media_type === 'video' && (
                        <View style={{ position: 'absolute', top: 6, right: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 12, padding: 3 }}>
                          <Ionicons name="videocam" size={14} color="#fff" />
                        </View>
                      )}
                      {p.media_items?.length > 1 && (
                        <View style={{ position: 'absolute', top: 6, left: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 12, paddingHorizontal: 6, paddingVertical: 2 }}>
                          <Text style={{ color: '#fff', fontSize: 10, fontWeight: '800' }}>{p.media_items.length}</Text>
                        </View>
                      )}
                    </>
                  ) : (
                    <View style={[styles.blogMiniTile, { backgroundColor: theme.surfaceMuted }]}>
                      <Text style={{ color: theme.ink, fontSize: 11, fontWeight: '600' }} numberOfLines={4}>
                        {p.caption}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          )}
        </ScrollView>

        {/* SETTINGS MODAL (Opened from top-right ⚙️ icon!) */}
        <Modal visible={settingsModal} animationType="slide" transparent>
          <View style={styles.sheetBackdrop}>
            <View style={[styles.settingsSheet, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 16) + 10 }]}>
              <View style={styles.settingsHeader}>
                <Text style={[styles.modalTitle, { color: theme.ink, marginBottom: 0 }]}>Settings</Text>
                <TouchableOpacity onPress={() => setSettingsModal(false)}>
                  <Ionicons name="close" size={24} color={theme.ink} />
                </TouchableOpacity>
              </View>

              <ScrollView showsVerticalScrollIndicator={false}>
                {/* Theme Folder */}
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={() => {
                    setSettingsModal(false);
                    setThemesModal(true);
                  }}
                >
                  <View style={[styles.menuIconBox, { backgroundColor: theme.accentSoft }]}>
                    <Ionicons name="color-palette-outline" size={18} color={theme.accentText} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuTitle, { color: theme.ink }]}>Theme Folder</Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                      {theme.name} • {themes.length} themes
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
                </TouchableOpacity>

                <View style={[styles.divider, { backgroundColor: theme.border }]} />

                {/* Public / Private Account */}
                <View style={styles.menuRow}>
                  <View style={[styles.menuIconBox, { backgroundColor: theme.surfaceMuted }]}>
                    <Ionicons
                      name={isPublic ? 'earth-outline' : 'lock-closed-outline'}
                      size={18}
                      color={theme.inkSoft}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuTitle, { color: theme.ink }]}>
                      {isPublic ? 'Public Account' : 'Private Account'}
                    </Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                      {isPublic ? 'Everyone can see your posts' : 'Only friends see your posts'}
                    </Text>
                  </View>
                  <Switch
                    value={isPublic}
                    onValueChange={handleTogglePrivacy}
                    trackColor={{ false: theme.border, true: theme.accent }}
                    thumbColor="#fff"
                  />
                </View>

                <View style={[styles.divider, { backgroundColor: theme.border }]} />

                {/* Activity & Streaks */}
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={() => {
                    setSettingsModal(false);
                    setStreaksModal(true);
                  }}
                >
                  <View style={[styles.menuIconBox, { backgroundColor: theme.warningSoft }]}>
                    <Ionicons name="flame-outline" size={18} color={theme.warning} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuTitle, { color: theme.ink }]}>Streaks & Activity</Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                      Best streak: {stats.bestStreak} days
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
                </TouchableOpacity>

                <View style={[styles.divider, { backgroundColor: theme.border }]} />

                {/* Change Password */}
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={() => {
                    setSettingsModal(false);
                    setPwModal(true);
                  }}
                >
                  <View style={[styles.menuIconBox, { backgroundColor: theme.surfaceMuted }]}>
                    <Ionicons name="key-outline" size={18} color={theme.inkSoft} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuTitle, { color: theme.ink }]}>Change Password</Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11 }}>Update account password</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
                </TouchableOpacity>

                <View style={[styles.divider, { backgroundColor: theme.border }]} />

                {/* Pro Subscription */}
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={() => {
                    setSettingsModal(false);
                    if (isPro) {
                      Alert.alert('FriendSpace Pro Active', 'Switch back to Free plan?', [
                        { text: 'Keep Pro', style: 'cancel' },
                        { text: 'Switch to Free', onPress: handleDowngrade },
                      ]);
                    } else {
                      setRazorpayModal(true);
                    }
                  }}
                >
                  <View style={[styles.menuIconBox, { backgroundColor: theme.proBg }]}>
                    <Ionicons name="diamond-outline" size={18} color={theme.proText} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuTitle, { color: theme.ink }]}>
                      {isPro ? 'FriendSpace Pro (Active)' : 'Upgrade to FriendSpace Pro'}
                    </Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                      {isPro ? 'Unlimited groups + Voice + Pro badge' : '₹99/mo • Up to 7 groups free'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
                </TouchableOpacity>

                <View style={[styles.divider, { backgroundColor: theme.border }]} />

                {/* About This Account */}
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={() => {
                    setSettingsModal(false);
                    setAboutAccountModal(true);
                  }}
                >
                  <View style={[styles.menuIconBox, { backgroundColor: theme.surfaceMuted }]}>
                    <Ionicons name="person-circle-outline" size={18} color={theme.inkSoft} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuTitle, { color: theme.ink }]}>About This Account</Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11 }}>Joined {formatJoined(user?.created_at)}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
                </TouchableOpacity>

                <View style={[styles.divider, { backgroundColor: theme.border }]} />

                {/* About Our App */}
                <TouchableOpacity
                  style={styles.menuRow}
                  onPress={() => {
                    setSettingsModal(false);
                    setAboutAppModal(true);
                  }}
                >
                  <View style={[styles.menuIconBox, { backgroundColor: theme.surfaceMuted }]}>
                    <Ionicons name="information-circle-outline" size={18} color={theme.inkSoft} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.menuTitle, { color: theme.ink }]}>About FriendSpace</Text>
                    <Text style={{ color: theme.textMuted, fontSize: 11 }}>Version 1.0 • App overview</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
                </TouchableOpacity>

                {__DEV__ && (
                  <>
                    <View style={[styles.divider, { backgroundColor: theme.border }]} />

                    {/* Server Connection (dev builds only — hidden from end users in production APK) */}
                    <TouchableOpacity
                      style={styles.menuRow}
                      onPress={() => {
                        setSettingsModal(false);
                        setServerModal(true);
                      }}
                    >
                      <View style={[styles.menuIconBox, { backgroundColor: theme.surfaceMuted }]}>
                        <Ionicons name="server-outline" size={18} color={theme.inkSoft} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.menuTitle, { color: theme.ink }]}>Server Connection</Text>
                        <Text style={{ color: theme.textMuted, fontSize: 11 }} numberOfLines={1}>
                          {getServerUrl()}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
                    </TouchableOpacity>
                  </>
                )}

                <TouchableOpacity
                  style={[styles.logoutBtn, { backgroundColor: theme.dangerSoft, marginTop: 14 }]}
                  onPress={handleSignOut}
                >
                  <Ionicons name="log-out-outline" size={18} color={theme.danger} />
                  <Text style={[styles.logoutText, { color: theme.danger }]}>Sign out</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        </Modal>

        {/* Add Personal Post Modal (from top-right +) */}
        <Modal visible={addPostModal} transparent animationType="fade">
          <View style={styles.centerBackdrop}>
            <View style={[styles.centerCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>
                New Post ({newPostAssets.length} selected)
              </Text>
              {newPostAssets.length > 0 && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, marginBottom: 10 }}
                >
                  {newPostAssets.map((asset, idx) => (
                    <View key={`${asset.uri}_${idx}`} style={{ width: 220, height: 185, position: 'relative' }}>
                      {asset.type === 'video' ? (
                        <ProfileVideoPreview
                          uri={asset.uri}
                          style={{ width: 220, height: 185, borderRadius: 12 }}
                        />
                      ) : (
                        <FilteredPhoto
                          uri={asset.uri}
                          filter={newPostFilter}
                          style={{ width: 220, height: 185, borderRadius: 12 }}
                        />
                      )}
                      <TouchableOpacity
                        onPress={() => {
                          setNewPostAssets((prev) => {
                            const next = prev.filter((_, i) => i !== idx);
                            if (next.length === 0) setAddPostModal(false);
                            return next;
                          });
                        }}
                        style={{ position: 'absolute', top: 6, right: 6, backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 12, padding: 4 }}
                      >
                        <Ionicons name="close" size={14} color="#fff" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 10 }}>
                <TouchableOpacity onPress={() => handleCameraForPersonalPost(true)}>
                  <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                    + Camera
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => handleAddPersonalPost(true)}>
                  <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                    + Gallery ({newPostAssets.length}/10)
                  </Text>
                </TouchableOpacity>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                {PHOTO_FILTERS.map((f) => (
                  <TouchableOpacity
                    key={f.id}
                    style={[
                      styles.statusChip,
                      { backgroundColor: newPostFilter === f.id ? theme.accent : theme.surfaceMuted },
                    ]}
                    onPress={() => setNewPostFilter(f.id)}
                  >
                    <Text style={{ color: newPostFilter === f.id ? '#fff' : theme.inkSoft, fontSize: 11, fontWeight: '700' }}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="Write a caption..."
                placeholderTextColor={theme.placeholder}
                value={newPostCaption}
                onChangeText={setNewPostCaption}
              />
              <TouchableOpacity
                style={[styles.input, { backgroundColor: theme.surfaceMuted, borderColor: theme.border, flexDirection: 'row', alignItems: 'center', gap: 8 }]}
                onPress={() => setSongPickerTarget('post')}
              >
                <Ionicons name="musical-notes" size={16} color={theme.accent} />
                <Text style={{ color: newPostSong ? theme.ink : theme.placeholder, fontSize: 13, flex: 1 }} numberOfLines={1}>
                  {newPostSong ? newPostSong.label : 'Choose a song (optional)'}
                </Text>
              </TouchableOpacity>
              <View style={styles.modalActions}>
                <TouchableOpacity onPress={() => setAddPostModal(false)} style={{ padding: 10 }}>
                  <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryModalBtn, { backgroundColor: theme.primary }]}
                  onPress={submitPersonalPost}
                  disabled={busy}
                >
                  <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>
                    {busy ? 'Posting...' : 'Post'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Theme Folder Sheet */}
        <Modal visible={themesModal} transparent animationType="slide" onRequestClose={() => setThemesModal(false)}>
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { backgroundColor: theme.surface, maxHeight: '84%', paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
              <View style={styles.settingsHeader}>
                <Text style={[styles.modalTitle, { color: theme.ink, marginBottom: 0 }]}>
                  Theme Folder ({themes.length})
                </Text>
                <TouchableOpacity onPress={() => setThemesModal(false)} style={{ padding: 6 }}>
                  <Text style={{ color: theme.accentText, fontWeight: '700', fontSize: 15 }}>Done</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                style={{ maxHeight: 460 }}
                contentContainerStyle={{ paddingBottom: 12 }}
                showsVerticalScrollIndicator
                nestedScrollEnabled
              >
                {themes.map((t) => {
                  const active = t.id === themeId;
                  return (
                    <TouchableOpacity
                      key={t.id}
                      style={[
                        styles.themeRow,
                        {
                          backgroundColor: t.surface,
                          borderColor: active ? theme.accent : t.border,
                          borderWidth: active ? 2 : 1,
                        },
                      ]}
                      onPress={() => selectTheme(t.id)}
                    >
                      <View style={styles.swatchRow}>
                        <View style={[styles.swatch, { backgroundColor: t.bg }]} />
                        <View style={[styles.swatch, { backgroundColor: t.accent }]} />
                        <View style={[styles.swatch, { backgroundColor: t.primary }]} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: t.ink, fontWeight: '700', fontSize: 14 }}>{t.name}</Text>
                        <Text style={{ color: t.textMuted, fontSize: 11 }}>{t.badge}</Text>
                      </View>
                      {active && <Ionicons name="checkmark-circle" size={20} color={theme.accent} />}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>
        </Modal>

        {/* Streaks & Activity Modal */}
        <Modal visible={streaksModal} transparent animationType="fade">
          <View style={styles.centerBackdrop}>
            <View style={[styles.centerCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>Streaks & Activity</Text>
              <View style={[styles.statsRow, { backgroundColor: theme.surfaceMuted }]}>
                <View style={styles.statBox}>
                  <Text style={[styles.statNum, { color: theme.warning }]}>🔥 {stats.bestStreak}d</Text>
                  <Text style={[styles.statLbl, { color: theme.textMuted }]}>Best Streak</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={[styles.statNum, { color: theme.ink }]}>{stats.friendsCount}</Text>
                  <Text style={[styles.statLbl, { color: theme.textMuted }]}>Friends</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={[styles.statNum, { color: theme.ink }]}>{stats.groupsCount}</Text>
                  <Text style={[styles.statLbl, { color: theme.textMuted }]}>Groups</Text>
                </View>
                <View style={styles.statBox}>
                  <Text style={[styles.statNum, { color: theme.ink }]}>{stats.photosCount}</Text>
                  <Text style={[styles.statLbl, { color: theme.textMuted }]}>Group Photos</Text>
                </View>
              </View>
              <TouchableOpacity onPress={() => setStreaksModal(false)} style={{ alignSelf: 'flex-end', marginTop: 14 }}>
                <Text style={{ color: theme.accentText, fontWeight: '700' }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* About This Account Modal */}
        <Modal visible={aboutAccountModal} transparent animationType="fade">
          <View style={styles.centerBackdrop}>
            <View style={[styles.centerCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>About This Account</Text>
              <View style={{ gap: 10 }}>
                <Text style={{ color: theme.inkSoft, fontSize: 13 }}>
                  <Text style={{ fontWeight: '700' }}>Username:</Text> @{user?.username}
                </Text>
                <Text style={{ color: theme.inkSoft, fontSize: 13 }}>
                  <Text style={{ fontWeight: '700' }}>Account ID:</Text> #{user?.id}
                </Text>
                <Text style={{ color: theme.inkSoft, fontSize: 13 }}>
                  <Text style={{ fontWeight: '700' }}>Date Joined:</Text> {formatJoined(user?.created_at)}
                </Text>
                <Text style={{ color: theme.inkSoft, fontSize: 13 }}>
                  <Text style={{ fontWeight: '700' }}>Sign-in Method:</Text>{' '}
                  {user?.auth_provider === 'google' ? 'Google Account' : 'Email & Password'}
                </Text>
                <Text style={{ color: theme.inkSoft, fontSize: 13 }}>
                  <Text style={{ fontWeight: '700' }}>Privacy:</Text>{' '}
                  {isPublic ? 'Public Profile' : 'Private Profile'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setAboutAccountModal(false)} style={{ alignSelf: 'flex-end', marginTop: 16 }}>
                <Text style={{ color: theme.accentText, fontWeight: '700' }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* About FriendSpace Modal */}
        <Modal visible={aboutAppModal} transparent animationType="fade">
          <View style={styles.centerBackdrop}>
            <View style={[styles.centerCard, { backgroundColor: theme.surface, alignItems: 'center' }]}>
              <BrandLogo size={54} />
              <Text style={[styles.modalTitle, { color: theme.ink, marginTop: 10, marginBottom: 2 }]}>
                FriendSpace v1.0
              </Text>
              <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700', marginBottom: 10 }}>
                Create memories with us and your friends
              </Text>
              <Text style={{ color: theme.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19 }}>
                Built with React Native (Expo) + Node.js + Express + Socket.io + SQLite. Separate private circles, retro live camera filters, 24h stories, polls, file sharing & hangout reminders.
              </Text>
              <TouchableOpacity onPress={() => setAboutAppModal(false)} style={{ alignSelf: 'flex-end', marginTop: 16 }}>
                <Text style={{ color: theme.accentText, fontWeight: '700' }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Personal Post Fullscreen Preview */}
        <Modal visible={Boolean(previewPost)} transparent animationType="fade">
          <View style={styles.fullPhotoBackdrop}>
            <TouchableOpacity
              onPress={() => setPreviewPost(null)}
              style={{ position: 'absolute', top: 46, right: 20, zIndex: 10 }}
            >
              <Ionicons name="close" size={28} color="#fff" />
            </TouchableOpacity>
            {previewPost && (
              <>
                {!!previewPost.creator_username && (
                  <Text style={{ color: '#fff', fontSize: 13, fontWeight: '800', marginBottom: 10 }}>
                    {previewPost.collab_username
                      ? `@${previewPost.creator_username} & @${previewPost.collab_username}`
                      : `@${previewPost.creator_username}`}
                  </Text>
                )}
                {previewPost.media_items?.length > 1 ? (
                  <ScrollView
                    horizontal
                    pagingEnabled
                    showsHorizontalScrollIndicator={false}
                    style={{ width: '100%', maxHeight: '62%' }}
                  >
                    {previewPost.media_items.map((m, idx) => (
                      <View key={`${m.url}_${idx}`} style={{ width: Dimensions.get('window').width, height: 380 }}>
                        {m.mediaType === 'video' ? (
                          <ProfileVideoPreview
                            uri={resolveMediaUrl(m.url)}
                            style={{ width: '100%', height: '100%' }}
                          />
                        ) : (
                          <FilteredPhoto
                            uri={resolveMediaUrl(m.url)}
                            filter={previewPost.filter || 'original'}
                            style={{ width: '100%', height: '100%' }}
                            resizeMode="contain"
                          />
                        )}
                        {idx === 0 && <PostTextOverlays mediaTransform={previewPost.media_transform} />}
                      </View>
                    ))}
                  </ScrollView>
                ) : previewPost.image_url ? (
                  <View style={{ width: '100%', height: '62%', position: 'relative' }}>
                    {previewPost.media_type === 'video' ? (
                      <ProfileVideoPreview
                        uri={resolveMediaUrl(previewPost.image_url)}
                        style={{ width: '100%', height: '100%' }}
                      />
                    ) : (
                      <FilteredPhoto
                        uri={resolveMediaUrl(previewPost.image_url)}
                        filter={previewPost.filter || 'original'}
                        style={{ width: '100%', height: '100%' }}
                        resizeMode="contain"
                      />
                    )}
                    <PostTextOverlays mediaTransform={previewPost.media_transform} />
                  </View>
                ) : null}
                {!!previewPost.song && (
                  <Text style={{ color: '#FDE68A', fontSize: 13, marginTop: 10, fontWeight: '700' }}>
                    🎵 {previewPost.song}
                  </Text>
                )}
                {!!previewPost.caption && (
                  <Text style={{ color: '#fff', fontSize: 15, marginTop: 10, textAlign: 'center' }}>
                    {previewPost.caption}
                  </Text>
                )}
                <View style={{ flexDirection: 'row', gap: 12, marginTop: 18 }}>
                  <TouchableOpacity
                    style={{ backgroundColor: theme.accent, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                    onPress={() => {
                      const target = previewPost;
                      setPreviewPost(null);
                      setSharePostTarget(target);
                    }}
                  >
                    <Ionicons name="paper-plane-outline" size={16} color="#fff" />
                    <Text style={{ color: '#fff', fontWeight: '700' }}>Share Post</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ backgroundColor: theme.danger, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20 }}
                    onPress={() => handleDeletePost(previewPost)}
                  >
                    <Text style={{ color: '#fff', fontWeight: '700' }}>Delete Options</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </Modal>

        {/* Razorpay Checkout Modal */}
        <Modal visible={razorpayModal} transparent animationType="slide">
          <View style={styles.sheetBackdrop}>
            <View style={[styles.razorpaySheet, { backgroundColor: theme.surface }]}>
              <View style={styles.razorpayHeader}>
                <View>
                  <Text style={styles.razorpayBrand}>Razorpay Checkout</Text>
                  <Text style={styles.razorpayOrder}>FriendSpace Pro • Monthly</Text>
                </View>
                <Text style={styles.razorpayAmount}>₹99</Text>
              </View>
              <View style={{ padding: 18 }}>
                <View style={styles.payMethodsRow}>
                  {[
                    { id: 'upi', label: 'UPI / GPay', icon: 'qr-code-outline' },
                    { id: 'card', label: 'Card', icon: 'card-outline' },
                    { id: 'netbanking', label: 'Netbanking', icon: 'business-outline' },
                  ].map((m) => (
                    <TouchableOpacity
                      key={m.id}
                      style={[
                        styles.payMethodChip,
                        {
                          borderColor: payMethod === m.id ? '#1A459C' : theme.border,
                          backgroundColor: payMethod === m.id ? 'rgba(26,69,156,0.1)' : theme.surfaceMuted,
                        },
                      ]}
                      onPress={() => setPayMethod(m.id)}
                    >
                      <Ionicons name={m.icon} size={16} color={payMethod === m.id ? '#1A459C' : theme.inkSoft} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: payMethod === m.id ? '#1A459C' : theme.inkSoft }}>
                        {m.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                {payMethod === 'upi' && (
                  <TextInput
                    style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                    placeholder="Enter UPI ID (e.g. name@okicici)"
                    placeholderTextColor={theme.placeholder}
                    value={upiId}
                    onChangeText={setUpiId}
                  />
                )}
                <View style={styles.modalActions}>
                  <TouchableOpacity onPress={() => setRazorpayModal(false)} style={{ padding: 10 }}>
                    <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.razorpayPayBtn} onPress={handleRazorpayPay} disabled={paying}>
                    {paying ? (
                      <ActivityIndicator size="small" color="#fff" />
                    ) : (
                      <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>Pay ₹99 Securely</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </View>
        </Modal>

        {/* Edit Profile Modal (Name, Username, Bio, Song, Birthday) */}
        <Modal visible={editModal} transparent animationType="slide" onRequestClose={() => setEditModal(false)}>
          <KeyboardAvoidingView
            style={styles.sheetBackdrop}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <View
              style={[
                styles.sheetCard,
                {
                  backgroundColor: theme.surface,
                  maxHeight: '88%',
                  paddingBottom: Math.max(insets.bottom, 18) + 14,
                },
              ]}
            >
              <Text style={[styles.modalTitle, { color: theme.ink }]}>Edit Profile</Text>
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                  placeholder="Full Name"
                  placeholderTextColor={theme.placeholder}
                  value={name}
                  onChangeText={setName}
                />
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                  placeholder="Username"
                  placeholderTextColor={theme.placeholder}
                  autoCapitalize="none"
                  value={username}
                  onChangeText={setUsername}
                />
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                  placeholder="Bio"
                  placeholderTextColor={theme.placeholder}
                  value={bio}
                  onChangeText={setBio}
                />
                <TouchableOpacity
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, borderColor: theme.border, flexDirection: 'row', alignItems: 'center', gap: 8 }]}
                  onPress={() => setSongPickerTarget('profile')}
                >
                  <Ionicons name="musical-notes" size={16} color={theme.accent} />
                  <Text style={{ color: profileSong ? theme.ink : theme.placeholder, fontSize: 13, flex: 1 }} numberOfLines={1}>
                    {profileSong || 'Choose profile song...'}
                  </Text>
                </TouchableOpacity>
                <TextInput
                  style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                  placeholder="Birthday (e.g. 14 Aug 2006)"
                  placeholderTextColor={theme.placeholder}
                  value={birthday}
                  onChangeText={setBirthday}
                />
                <View style={styles.modalActions}>
                  <TouchableOpacity onPress={() => setEditModal(false)} style={{ padding: 10 }}>
                    <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryModalBtn, { backgroundColor: theme.primary }]}
                    onPress={handleSaveProfile}
                    disabled={busy}
                  >
                    <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Save</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* Change Password Modal */}
        <Modal visible={pwModal} transparent animationType="slide" onRequestClose={() => setPwModal(false)}>
          <KeyboardAvoidingView
            style={styles.sheetBackdrop}
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          >
            <View style={[styles.sheetCard, { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 18) + 12 }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>Change Password</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="Current password"
                placeholderTextColor={theme.placeholder}
                secureTextEntry
                value={currentPw}
                onChangeText={setCurrentPw}
              />
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                placeholder="New password (min 6 chars)"
                placeholderTextColor={theme.placeholder}
                secureTextEntry
                value={newPw}
                onChangeText={setNewPw}
              />
              <View style={styles.modalActions}>
                <TouchableOpacity onPress={() => setPwModal(false)} style={{ padding: 10 }}>
                  <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryModalBtn, { backgroundColor: theme.primary }]}
                  onPress={handleChangePassword}
                  disabled={busy}
                >
                  <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Update</Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* Server URL Modal */}
        <Modal visible={serverModal} transparent animationType="fade">
          <View style={styles.centerBackdrop}>
            <View style={[styles.centerCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>Backend Server URL</Text>
              <TextInput
                style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
                value={serverInput}
                onChangeText={setServerInput}
                autoCapitalize="none"
                placeholder="https://circlespace-api.onrender.com"
                placeholderTextColor={theme.placeholder}
              />
              <View style={styles.modalActions}>
                <TouchableOpacity onPress={() => setServerModal(false)} style={{ padding: 10 }}>
                  <Text style={{ color: theme.textMuted, fontWeight: '600' }}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryModalBtn, { backgroundColor: theme.accent }]}
                  onPress={handleSaveServer}
                >
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Save</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

        {/* Auxiliary Modals: Story Viewer, QR Share, Song Picker, Connections & User Inspector */}
        <StoryViewerModal
          storyUser={myStoryUserObj}
          visible={storyViewerOpen}
          onClose={() => setStoryViewerOpen(false)}
          onDeleted={loadMyContent}
        />

        <QRShareModal
          user={user}
          visible={qrModalOpen}
          onClose={() => setQrModalOpen(false)}
          onShareInApp={() => setShareMyProfileOpen(true)}
        />

        <ShareTargetModal
          visible={shareMyProfileOpen}
          onClose={() => setShareMyProfileOpen(false)}
          title="Share My Profile"
          onSendToTarget={async (targetType, targetId, note) => {
            await apiFetch(`/api/friends/user/${user.id}/share`, {
              method: 'POST',
              token,
              body: { targetType, targetId, note },
            });
          }}
        />

        <SongPickerModal
          visible={Boolean(songPickerTarget)}
          allowTrim={songPickerTarget === 'post'}
          isVideo={songPickerTarget === 'post' && newPostAssets[0]?.type === 'video'}
          videoDurationSec={
            songPickerTarget === 'post' && newPostAssets[0]?.duration
              ? Math.round(Number(newPostAssets[0].duration) / 1000)
              : 0
          }
          onClose={() => setSongPickerTarget(null)}
          onSelect={(song) => {
            if (songPickerTarget === 'profile') {
              setProfileSong(song.label);
              setProfileSongPreview(song.previewUrl || '');
            } else {
              setNewPostSong(song);
            }
          }}
        />

        <PostPartialDeleteModal
          post={partialDeletePost}
          visible={Boolean(partialDeletePost)}
          token={token}
          onClose={() => setPartialDeletePost(null)}
          onUpdated={() => loadMyContent()}
        />

        <ShareTargetModal
          visible={Boolean(sharePostTarget)}
          onClose={() => setSharePostTarget(null)}
          title="Share Post"
          onSendToTarget={async (targetType, targetId, note) => {
            await apiFetch(`/api/posts/${sharePostTarget.id}/share`, {
              method: 'POST',
              token,
              body: { targetType, targetId, note },
            });
          }}
        />

        <ConnectionsModal
          visible={Boolean(connectionsTab)}
          userId={user?.id}
          userName={user?.name}
          initialTab={connectionsTab || 'followers'}
          onClose={() => setConnectionsTab(null)}
          onSelectUser={(uid) => setInspectFriendId(uid)}
          onChanged={() => {
            refreshUser();
            loadMyContent();
          }}
        />

        <UserProfileModal
          userId={inspectFriendId}
          visible={Boolean(inspectFriendId)}
          onClose={() => setInspectFriendId(null)}
          onChanged={() => {
            refreshUser();
            loadMyContent();
          }}
          onMessagePress={(friend) => navigation.navigate('DirectChat', { friend })}
        />

        <AvatarPreviewModal
          visible={pfpPreviewOpen}
          user={user}
          onClose={() => setPfpPreviewOpen(false)}
        />
        </SafeAreaView>
      </SwipeTabWrapper>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderBottomWidth: 1,
  },
  topUsername: { fontSize: 17, fontWeight: '800' },
  content: { padding: 16, paddingBottom: 36 },
  profileCard: { borderRadius: 18, padding: 16, borderWidth: 1, marginBottom: 16 },
  myStatsRow: { flexDirection: 'row', marginTop: 14, paddingTop: 12, borderTopWidth: 1 },
  myStatCol: { flex: 1, alignItems: 'center' },
  myStatNum: { fontSize: 17, fontWeight: '900' },
  myStatLbl: { fontSize: 11, fontWeight: '600', marginTop: 2 },
  profileTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  dpOuter: { position: 'relative', borderRadius: 46 },
  dpCamBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  name: { fontSize: 19, fontWeight: '800' },
  uniqueProBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#1E1B4B',
    borderWidth: 1,
    borderColor: '#F59E0B',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 9,
  },
  uniqueProText: { color: '#FDE68A', fontSize: 9, fontWeight: '900' },
  handle: { fontSize: 13, marginTop: 1 },
  bioInline: { fontSize: 13, marginTop: 5, lineHeight: 18 },
  songChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
    marginTop: 6,
  },
  bdayRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 5 },
  editProfileBtn: { marginTop: 14, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  gridHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  sectionTitle: { fontSize: 13, fontWeight: '700' },
  emptyPosts: { borderRadius: 14, padding: 24, borderWidth: 1, alignItems: 'center', gap: 6 },
  postsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  postTile: { width: TILE_SIZE, height: TILE_SIZE, borderRadius: 8, overflow: 'hidden' },
  postImg: { width: '100%', height: '100%' },
  blogMiniTile: { flex: 1, padding: 8, justifyContent: 'center' },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  settingsSheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, maxHeight: '85%' },
  settingsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  sheetCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  centerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 22 },
  centerCard: { borderRadius: 18, padding: 20 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  menuIconBox: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  menuTitle: { fontSize: 14, fontWeight: '700' },
  divider: { height: 1 },
  logoutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 13, borderRadius: 12 },
  logoutText: { fontWeight: '700', fontSize: 14 },
  themeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, marginBottom: 8 },
  swatchRow: { flexDirection: 'row', gap: 4 },
  swatch: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(0,0,0,0.1)' },
  statsRow: { flexDirection: 'row', borderRadius: 12, paddingVertical: 12 },
  statBox: { flex: 1, alignItems: 'center' },
  statNum: { fontSize: 16, fontWeight: '800' },
  statLbl: { fontSize: 11, marginTop: 2 },
  razorpaySheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden' },
  razorpayHeader: { backgroundColor: '#1A459C', padding: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  razorpayBrand: { color: '#fff', fontSize: 16, fontWeight: '800' },
  razorpayOrder: { color: 'rgba(255,255,255,0.8)', fontSize: 12, marginTop: 2 },
  razorpayAmount: { color: '#fff', fontSize: 22, fontWeight: '900' },
  payMethodsRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  payMethodChip: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  razorpayPayBtn: { backgroundColor: '#1A459C', paddingHorizontal: 22, paddingVertical: 12, borderRadius: 10, minWidth: 150, alignItems: 'center' },
  input: { borderRadius: 9, padding: 11, borderWidth: 1, marginBottom: 10, fontSize: 13 },
  statusChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 14, marginRight: 6 },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  primaryModalBtn: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  fullPhotoBackdrop: { flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center', padding: 16 },
});
