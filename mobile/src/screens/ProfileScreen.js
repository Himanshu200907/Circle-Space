import React, { useCallback, useState } from 'react';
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
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getServerUrl, setServerUrl } from '../config';
import ScreenBackground from '../components/ScreenBackground';
import Avatar from '../components/Avatar';
import BrandLogo from '../components/BrandLogo';
import FilteredPhoto from '../components/FilteredPhoto';
import StoryViewerModal from '../components/StoryViewerModal';

const TILE_SIZE = (Dimensions.get('window').width - 42) / 3;

function formatJoined(dateStr) {
  if (!dateStr) return 'Recently';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString([], { month: 'long', year: 'numeric' });
}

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

  const [posts, setPosts] = useState([]);
  const [stories, setStories] = useState([]);
  const [storyViewerOpen, setStoryViewerOpen] = useState(false);
  const [previewPost, setPreviewPost] = useState(null);

  const [busy, setBusy] = useState(false);
  const [serverInput, setServerInput] = useState(getServerUrl());

  // Modals / Folders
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

  // Password form
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');

  // Razorpay state
  const [payMethod, setPayMethod] = useState('upi');
  const [upiId, setUpiId] = useState('himanshu@okicici');
  const [paying, setPaying] = useState(false);

  const loadMyContent = useCallback(async () => {
    try {
      const data = await apiFetch('/api/posts/me', { token });
      setPosts(data.posts || []);
      setStories(data.stories || []);
    } catch {
      // ignore
    }
  }, [token]);

  useFocusEffect(
    useCallback(() => {
      refreshUser();
      loadMyContent();
    }, [refreshUser, loadMyContent])
  );

  const isPro = user?.subscription_tier === 'pro';
  const isPublic = user?.is_public !== 0;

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

  function openEditModal() {
    setName(user?.name || '');
    setUsername(user?.username || '');
    setBio(user?.bio || '');
    setBirthday(user?.birthday || '');
    setEditModal(true);
  }

  async function handleSaveProfile() {
    try {
      setBusy(true);
      await updateProfile({ name, username, bio, birthday });
      setEditModal(false);
      Alert.alert('Saved', 'Profile updated.');
    } catch (err) {
      Alert.alert('Update Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePrivacy(val) {
    try {
      await updateProfile({ isPublic: val });
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  async function handleDeletePost(postId) {
    try {
      await apiFetch(`/api/posts/${postId}`, { method: 'DELETE', token });
      setPreviewPost(null);
      loadMyContent();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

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

  async function handleSaveServer() {
    const updated = await setServerUrl(serverInput);
    setServerInput(updated);
    setServerModal(false);
    Alert.alert('Saved', `Connected to ${updated}`);
  }

  return (
    <ScreenBackground>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
        {/* Clean Instagram-style Profile Header: DP, Name (+Unique Pro Badge), @username, Bio, Birthday */}
        <View style={[styles.profileCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={styles.profileTop}>
            <TouchableOpacity
              onPress={() => (stories.length > 0 ? setStoryViewerOpen(true) : handlePickDp())}
              style={[
                styles.dpOuter,
                stories.length > 0 && { borderColor: theme.accent, borderWidth: 2.5, padding: 2 },
              ]}
            >
              <Avatar
                name={user?.name}
                avatarUrl={user?.avatar_url}
                color={user?.avatar_color || theme.accent}
                size={76}
              />
              <TouchableOpacity
                style={[styles.dpCamBadge, { backgroundColor: theme.primary }]}
                onPress={handlePickDp}
              >
                <Ionicons name="camera" size={12} color={theme.primaryText || '#fff'} />
              </TouchableOpacity>
            </TouchableOpacity>

            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <Text style={[styles.name, { color: theme.ink }]}>{user?.name}</Text>
                {isPro && (
                  <View style={styles.uniqueProBadge}>
                    <Ionicons name="diamond" size={11} color="#FEF3C7" />
                    <Text style={styles.uniqueProText}>CIRCLE PRO</Text>
                  </View>
                )}
              </View>

              <Text style={[styles.handle, { color: theme.textMuted }]}>@{user?.username}</Text>

              <Text
                style={[
                  styles.bioInline,
                  { color: user?.bio ? theme.inkSoft : theme.placeholder },
                ]}
              >
                {user?.bio || 'Add a bio about yourself...'}
              </Text>

              {!!user?.birthday && (
                <View style={styles.bdayRow}>
                  <Ionicons name="gift-outline" size={13} color={theme.accentText} />
                  <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '600' }}>
                    {user.birthday}
                  </Text>
                </View>
              )}
            </View>
          </View>

          <View style={styles.profileActionRow}>
            <TouchableOpacity
              style={[styles.profileActionBtn, { backgroundColor: theme.surfaceMuted }]}
              onPress={openEditModal}
            >
              <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '700' }}>Edit Profile</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.profileActionBtn, { backgroundColor: theme.primary }]}
              onPress={() => navigation.navigate('Camera')}
            >
              <Ionicons name="add" size={16} color={theme.primaryText || '#fff'} />
              <Text style={{ color: theme.primaryText || '#fff', fontSize: 13, fontWeight: '700' }}>
                Post / 24h Story
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Personal Posts Grid (Like Instagram) */}
        <View style={styles.gridHeader}>
          <Text style={[styles.sectionTitle, { color: theme.inkSoft, marginBottom: 0 }]}>
            My Posts ({posts.length})
          </Text>
          <Text style={{ color: theme.textMuted, fontSize: 11 }}>
            {isPublic ? 'Public Profile' : 'Private Profile'}
          </Text>
        </View>

        {posts.length === 0 ? (
          <TouchableOpacity
            style={[styles.emptyPosts, { backgroundColor: theme.surface, borderColor: theme.border }]}
            onPress={() => navigation.navigate('Camera')}
          >
            <Ionicons name="camera-outline" size={26} color={theme.placeholder} />
            <Text style={{ color: theme.textMuted, fontSize: 13 }}>
              No personal posts yet. Tap Camera to share a photo!
            </Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.postsGrid}>
            {posts.map((p) => (
              <TouchableOpacity key={p.id} onPress={() => setPreviewPost(p)} style={styles.postTile}>
                <FilteredPhoto
                  uri={resolveMediaUrl(p.image_url)}
                  filter={p.filter || 'original'}
                  style={styles.postImg}
                />
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Settings & Account Folders */}
        <Text style={[styles.sectionTitle, { color: theme.inkSoft, marginTop: 18 }]}>
          Account & Settings
        </Text>
        <View style={[styles.menuCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {/* Theme Folder */}
          <TouchableOpacity style={styles.menuRow} onPress={() => setThemesModal(true)}>
            <View style={[styles.menuIconBox, { backgroundColor: theme.accentSoft }]}>
              <Ionicons name="color-palette-outline" size={18} color={theme.accentText} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuTitle, { color: theme.ink }]}>Theme Folder</Text>
              <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                Current: {theme.name} ({themes.length} themes)
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
          </TouchableOpacity>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          {/* Account Privacy: Public / Private */}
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
                {isPublic ? 'Anyone can view your posts & stories' : 'Only friends see your posts & stories'}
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

          {/* Activity & Streaks (moved out of main header!) */}
          <TouchableOpacity style={styles.menuRow} onPress={() => setStreaksModal(true)}>
            <View style={[styles.menuIconBox, { backgroundColor: theme.warningSoft }]}>
              <Ionicons name="flame-outline" size={18} color={theme.warning} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuTitle, { color: theme.ink }]}>Streaks & Activity</Text>
              <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                Best group streak: {stats.bestStreak} days • {stats.friendsCount} friends
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
          </TouchableOpacity>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          {/* Change Password */}
          <TouchableOpacity style={styles.menuRow} onPress={() => setPwModal(true)}>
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

          {/* About This Account */}
          <TouchableOpacity style={styles.menuRow} onPress={() => setAboutAccountModal(true)}>
            <View style={[styles.menuIconBox, { backgroundColor: theme.surfaceMuted }]}>
              <Ionicons name="person-circle-outline" size={18} color={theme.inkSoft} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuTitle, { color: theme.ink }]}>About This Account</Text>
              <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                Joined {formatJoined(user?.created_at)}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
          </TouchableOpacity>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          {/* About Our App */}
          <TouchableOpacity style={styles.menuRow} onPress={() => setAboutAppModal(true)}>
            <View style={[styles.menuIconBox, { backgroundColor: theme.surfaceMuted }]}>
              <Ionicons name="information-circle-outline" size={18} color={theme.inkSoft} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.menuTitle, { color: theme.ink }]}>About CircleSpace</Text>
              <Text style={{ color: theme.textMuted, fontSize: 11 }}>App info, version & features</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.placeholder} />
          </TouchableOpacity>

          <View style={[styles.divider, { backgroundColor: theme.border }]} />

          {/* Server Connection */}
          <TouchableOpacity style={styles.menuRow} onPress={() => setServerModal(true)}>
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
        </View>

        {/* Subscription Card (7 Free Groups / ₹99 Pro) */}
        <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>Membership</Text>
        <View
          style={[
            styles.planCard,
            { backgroundColor: theme.surface, borderColor: isPro ? theme.accent : theme.border },
          ]}
        >
          <View style={styles.planHeader}>
            <Text style={[styles.planTitle, { color: theme.ink }]}>
              {isPro ? 'CircleSpace Pro' : 'Free Plan'}
            </Text>
            <Text style={[styles.price, { color: theme.accentText }]}>
              {isPro ? '₹99/mo' : 'Free'}
            </Text>
          </View>
          <View style={{ gap: 6, marginBottom: 14 }}>
            <Text style={{ color: theme.inkSoft, fontSize: 13 }}>
              ✓ Unlimited Photo Wall, Retro Filters & 24h Stories
            </Text>
            <Text style={{ color: theme.inkSoft, fontSize: 13 }}>
              {isPro ? '✓ Unlimited Groups & 50 members/group' : '✓ Up to 7 Free Groups (10 members each)'}
            </Text>
            <Text style={{ color: isPro ? theme.inkSoft : theme.placeholder, fontSize: 13 }}>
              {isPro ? '✓ Voice Messages & Unique Circle Pro Badge' : '🔒 Voice Messages & Unique Pro Badge'}
            </Text>
          </View>

          {isPro ? (
            <TouchableOpacity
              style={[styles.downgradeBtn, { backgroundColor: theme.surfaceMuted }]}
              onPress={handleDowngrade}
              disabled={busy}
            >
              <Text style={{ color: theme.inkSoft, fontWeight: '600', fontSize: 13 }}>
                Switch to Free Plan
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.upgradeBtn, { backgroundColor: theme.primary }]}
              onPress={() => setRazorpayModal(true)}
            >
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700', fontSize: 14 }}>
                Upgrade to Pro — ₹99/mo
              </Text>
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity
          style={[styles.logoutBtn, { backgroundColor: theme.dangerSoft }]}
          onPress={logout}
        >
          <Ionicons name="log-out-outline" size={18} color={theme.danger} />
          <Text style={[styles.logoutText, { color: theme.danger }]}>Sign out</Text>
        </TouchableOpacity>

        {/* Theme Folder Sheet */}
        <Modal visible={themesModal} transparent animationType="slide">
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>Theme Folder</Text>
              <Text style={{ color: theme.textMuted, fontSize: 12, marginBottom: 14 }}>
                Choose a Light, Dark, or Retro theme — saved automatically.
              </Text>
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
              <TouchableOpacity onPress={() => setThemesModal(false)} style={{ alignSelf: 'flex-end', padding: 10 }}>
                <Text style={{ color: theme.accentText, fontWeight: '700' }}>Done</Text>
              </TouchableOpacity>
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

        {/* About CircleSpace (Our App) Modal */}
        <Modal visible={aboutAppModal} transparent animationType="fade">
          <View style={styles.centerBackdrop}>
            <View style={[styles.centerCard, { backgroundColor: theme.surface, alignItems: 'center' }]}>
              <BrandLogo size={54} />
              <Text style={[styles.modalTitle, { color: theme.ink, marginTop: 10, marginBottom: 2 }]}>
                CircleSpace v1.0
              </Text>
              <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700', marginBottom: 10 }}>
                Create memories with us and your friends
              </Text>
              <Text style={{ color: theme.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19 }}>
                Built with React Native (Expo) + Node.js + Express + Socket.io + SQLite. Keep your school, college, and close friend groups isolated with shared photo walls, retro filters, 24h stories, polls, and hangout alarms.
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
                <FilteredPhoto
                  uri={resolveMediaUrl(previewPost.image_url)}
                  filter={previewPost.filter || 'original'}
                  style={{ width: '100%', height: '65%' }}
                  resizeMode="contain"
                />
                {!!previewPost.caption && (
                  <Text style={{ color: '#fff', fontSize: 15, marginTop: 12 }}>{previewPost.caption}</Text>
                )}
                <TouchableOpacity
                  style={{ marginTop: 18, backgroundColor: theme.danger, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20 }}
                  onPress={() => handleDeletePost(previewPost.id)}
                >
                  <Text style={{ color: '#fff', fontWeight: '700' }}>Delete Post</Text>
                </TouchableOpacity>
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
                  <Text style={styles.razorpayOrder}>CircleSpace Pro • Monthly</Text>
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

        {/* Edit Profile Modal */}
        <Modal visible={editModal} transparent animationType="slide">
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.ink }]}>Edit Profile</Text>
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
            </View>
          </View>
        </Modal>

        {/* Change Password Modal */}
        <Modal visible={pwModal} transparent animationType="slide">
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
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
          </View>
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

        <StoryViewerModal
          storyUser={
            stories.length > 0
              ? {
                  userId: user?.id,
                  name: user?.name,
                  username: user?.username,
                  avatar_color: user?.avatar_color,
                  avatar_url: user?.avatar_url,
                  items: stories,
                }
              : null
          }
          visible={storyViewerOpen}
          onClose={() => setStoryViewerOpen(false)}
        />
      </ScrollView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  profileCard: { borderRadius: 18, padding: 16, borderWidth: 1, marginBottom: 18 },
  profileTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  dpOuter: { position: 'relative', borderRadius: 44 },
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
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  uniqueProText: { color: '#FDE68A', fontSize: 9, fontWeight: '900', letterSpacing: 0.6 },
  handle: { fontSize: 13, marginTop: 1 },
  bioInline: { fontSize: 13, marginTop: 5, lineHeight: 18 },
  bdayRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  profileActionRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  profileActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 10,
    borderRadius: 10,
  },
  gridHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  emptyPosts: { borderRadius: 14, padding: 20, borderWidth: 1, alignItems: 'center', gap: 6 },
  postsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  postTile: { width: TILE_SIZE, height: TILE_SIZE, borderRadius: 8, overflow: 'hidden' },
  postImg: { width: '100%', height: '100%' },
  sectionTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 8 },
  menuCard: { borderRadius: 16, borderWidth: 1, marginBottom: 20 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13 },
  menuIconBox: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  menuTitle: { fontSize: 14, fontWeight: '700' },
  divider: { height: 1 },
  planCard: { borderRadius: 16, padding: 16, borderWidth: 1, marginBottom: 18 },
  planHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  planTitle: { fontSize: 17, fontWeight: '700' },
  price: { fontSize: 16, fontWeight: '700' },
  upgradeBtn: { paddingVertical: 13, borderRadius: 11, alignItems: 'center' },
  downgradeBtn: { paddingVertical: 11, borderRadius: 11, alignItems: 'center' },
  logoutBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 13, borderRadius: 12 },
  logoutText: { fontWeight: '700', fontSize: 14 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20 },
  centerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 22 },
  centerCard: { borderRadius: 18, padding: 20 },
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
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
  primaryModalBtn: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  fullPhotoBackdrop: { flex: 1, backgroundColor: '#000', justifyContent: 'center', alignItems: 'center', padding: 16 },
});
