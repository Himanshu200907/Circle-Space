// HINGLISH SUMMARY (FE-A): Kisi bhi friend ya random/NPC user par click karne par ye Instagram-style profile kholti hai — mutual friends count, Follow/Follow Back/Following button, top Refresh aur Share Profile.
// Agar account Private hai aur viewer friend nahi hai, to posts hidden rehti hain.

/**
 * @file UserProfileModal.js
 * @description Full-screen Instagram-style user profile viewer modal with privacy gating, relationship actions, posts grid, and nested media viewers.
 *
 * Layer / Owner: Mobile Social / Profile UI (`src/components`)
 * Key Symbols:
 *   - `formatJoined` — Formats account `created_at` timestamps into a concise `"Mon YYYY"` label.
 *   - `ProfilePostVideo` — Looping `expo-video` player wrapper for video posts opened in the fullscreen post modal.
 *   - `UserProfileModal` (default export) — Main profile modal handling profile loading, follow/accept/unfollow flows, DM intro gating, and child modals.
 *
 * Data / Render Flow:
 *   1. Syncs `activeUserId` when `userId` or `visible` changes so drilling into connections updates the displayed profile in place.
 *   2. Calls `GET /api/friends/user/:id` to retrieve user metadata, `relationStatus`, `canViewContent`, stories, and posts.
 *   3. Respects privacy: hides posts grid and stories when `canViewContent` is false, while still allowing profile sharing and long-press PFP preview.
 *   4. Coordinates nested modals: `StoryViewerModal`, `AvatarPreviewModal`, `ConnectionsModal`, `ShareTargetModal`, and fullscreen post viewer.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
  RefreshControl,
  Dimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { VideoView, useVideoPlayer } from 'expo-video';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Avatar from './Avatar';
import FilteredPhoto from './FilteredPhoto';
import StoryViewerModal from './StoryViewerModal';
import ShareTargetModal from './ShareTargetModal';
import AvatarPreviewModal from './AvatarPreviewModal';
import ConnectionsModal from './ConnectionsModal';
import { PostTextOverlays } from './StoryOverlayRenderer';

// Compute 3-column square tile dimensions minus 2px grid gaps
const { width: SCREEN_WIDTH } = Dimensions.get('window');
const GRID_SIZE = Math.floor((SCREEN_WIDTH - 4) / 3);

/**
 * Formats an SQLite/ISO timestamp string into a short "Month Year" joined badge label.
 * @param {string} dateStr - Raw timestamp from backend user row.
 * @returns {string} Localized month/year string or `"Recently"` fallback.
 */
function formatJoined(dateStr) {
  if (!dateStr) return 'Recently';
  // Normalize SQLite space-separated UTC datetime strings for reliable JS Date parsing
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString([], { month: 'short', year: 'numeric' });
}

/**
 * Embedded looping video player for post inspection inside `UserProfileModal`.
 * @param {object} props
 * @param {string} props.uri - Resolved media URL for the video file.
 * @param {object|Array} props.style - Sizing styles for the `VideoView`.
 * @returns {JSX.Element}
 */
function ProfilePostVideo({ uri, style }) {
  // Auto-play and loop video inside the fullscreen post viewer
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

/**
 * Full-screen modal displaying another user's (or own) profile, relationship controls, and post grid.
 * @param {object} props
 * @param {number|string|null} props.userId - Initial target user ID to inspect.
 * @param {boolean} props.visible - Controls modal visibility.
 * @param {() => void} props.onClose - Closes the modal.
 * @param {() => void} [props.onChanged] - Notifies parent screens to refresh friend/feed lists after follow state changes.
 * @param {(profile: object) => void} [props.onMessagePress] - Opens direct chat with the inspected user.
 * @returns {JSX.Element}
 */
export default function UserProfileModal({ userId, visible, onClose, onChanged, onMessagePress }) {
  const { user, token } = useAuth();
  const { theme } = useTheme();
  // `activeUserId` can switch dynamically when user taps a connection inside `ConnectionsModal`
  const [activeUserId, setActiveUserId] = useState(userId);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Nested modal and viewer state
  const [storyOpen, setStoryOpen] = useState(false);
  const [pfpPreviewOpen, setPfpPreviewOpen] = useState(false);
  const [connectionsTab, setConnectionsTab] = useState(null); // null | 'followers' | 'following'
  const [selectedPost, setSelectedPost] = useState(null);
  const [shareTargetMode, setShareTargetMode] = useState(null); // null | { kind: 'profile' } | { kind: 'post', postId }

  // Reset activeUserId whenever modal re-opens for a new target userId
  useEffect(() => {
    setActiveUserId(userId);
  }, [userId, visible]);

  // Fetch full profile payload including privacy-filtered posts, stories, counts, and relationship status
  const loadProfile = useCallback(async (isRefresh = false) => {
    if (!activeUserId || !token) return;
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await apiFetch(`/api/friends/user/${activeUserId}`, { token });
      setProfile(data.user);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeUserId, token]);

  // Clear any previously opened post viewer and load profile whenever modal opens or target user switches
  useEffect(() => {
    if (!visible || !activeUserId) return;
    setSelectedPost(null);
    loadProfile(false);
  }, [visible, activeUserId, loadProfile]);

  /**
   * Sends a follow/friend request (instant follow for public accounts, pending request for private accounts).
   */
  async function handleFollowOrAddFriend() {
    try {
      const data = await apiFetch('/api/friends/request', {
        method: 'POST',
        token,
        body: { targetUserId: profile.id },
      });
      Alert.alert('Updated', data.message);
      await loadProfile(false);
      onChanged?.();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Unfollows the inspected user and refreshes both local profile state and parent lists.
   */
  async function handleUnfollow() {
    try {
      await apiFetch(`/api/friends/${profile.id}?mode=unfollow`, {
        method: 'DELETE',
        token,
      });
      await loadProfile(false);
      onChanged?.();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Accepts an incoming follow/friend request from the inspected user.
   */
  async function handleAccept() {
    try {
      await apiFetch('/api/friends/respond', {
        method: 'POST',
        token,
        body: { friendshipId: profile.friendshipId, action: 'accept' },
      });
      await loadProfile(false);
      onChanged?.();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  // Story ring and viewer are only enabled when viewer has permission AND user has active stories
  const hasStories = Boolean(profile?.canViewContent && profile?.stories?.length > 0);
  // Non-friends are allowed at most 1 introductory DM before mutual friendship is established
  const canSendIntro = profile?.relationStatus !== 'friends' && (profile?.dmSentCount || 0) < 1;

  return (
    <Modal visible={visible} transparent={false} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.fullPage, { backgroundColor: theme.bg }]} edges={['top', 'bottom']}>
        {/* Fullscreen Instagram Header: back button, public/private lock icon + @handle, refresh & share actions */}
        <View style={[styles.topBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
          <TouchableOpacity onPress={onClose} style={{ padding: 6 }}>
            <Ionicons name="arrow-back" size={23} color={theme.ink} />
          </TouchableOpacity>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 8 }}>
            <Ionicons
              name={profile?.is_public ? 'earth-outline' : 'lock-closed-outline'}
              size={15}
              color={theme.textMuted}
            />
            <Text style={[styles.topHandle, { color: theme.ink }]} numberOfLines={1}>
              {profile ? `@${profile.username}` : 'Profile'}
            </Text>
          </View>
          {profile && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <TouchableOpacity
                onPress={() => loadProfile(true)}
                style={styles.headerShareBtn}
                accessibilityLabel="Refresh profile"
              >
                <Ionicons name="refresh-outline" size={20} color={theme.ink} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShareTargetMode({ kind: 'profile' })}
                style={styles.headerShareBtn}
              >
                <Ionicons name="paper-plane-outline" size={20} color={theme.ink} />
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Loading Spinner vs. Populated Profile ScrollView */}
        {loading || !profile ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <ActivityIndicator size="large" color={theme.accent} />
          </View>
        ) : (
          <ScrollView
            style={{ flex: 1 }}
            showsVerticalScrollIndicator={false}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => loadProfile(true)} tintColor={theme.accent} />}
          >
            {/* IG Profile Stats & DP Header */}
            <View style={[styles.profileSection, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
              <View style={styles.topRow}>
                {/* Tap opens stories (if permitted & available) or photo preview; long-press always previews PFP */}
                <TouchableOpacity
                  onPress={() => {
                    if (hasStories) {
                      setStoryOpen(true);
                    } else if (!profile.canViewContent) {
                      Alert.alert('Private Account', "You can't see their story without following. Hold PFP to view profile photo.");
                    } else {
                      setPfpPreviewOpen(true);
                    }
                  }}
                  onLongPress={() => setPfpPreviewOpen(true)}
                  style={[
                    styles.dpWrap,
                    hasStories && { borderColor: theme.accent, borderWidth: 3, padding: 2 },
                  ]}
                >
                  <Avatar
                    name={profile.name}
                    avatarUrl={profile.avatar_url}
                    color={profile.avatar_color}
                    size={84}
                  />
                </TouchableOpacity>

                {/* Counters: Posts, Followers, Following */}
                <View style={styles.statsWrap}>
                  <View style={styles.statCol}>
                    <Text style={[styles.statNum, { color: theme.ink }]}>
                      {profile.postsCount ?? profile.posts?.length ?? 0}
                    </Text>
                    <Text style={[styles.statLbl, { color: theme.textMuted }]}>Posts</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.statCol}
                    onPress={() => setConnectionsTab('followers')}
                  >
                    <Text style={[styles.statNum, { color: theme.ink }]}>
                      {profile.followersCount ?? profile.friendsCount ?? 0}
                    </Text>
                    <Text style={[styles.statLbl, { color: theme.textMuted }]}>Followers</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.statCol}
                    onPress={() => setConnectionsTab('following')}
                  >
                    <Text style={[styles.statNum, { color: theme.ink }]}>
                      {profile.followingCount ?? profile.friendsCount ?? 0}
                    </Text>
                    <Text style={[styles.statLbl, { color: theme.textMuted }]}>Following</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Display Name, Bio & Metadata Pills (Mutual Friends, Profile Song, Joined Date) */}
              <Text style={[styles.name, { color: theme.ink }]}>{profile.name}</Text>
              <Text style={[styles.bio, { color: profile.bio ? theme.inkSoft : theme.placeholder }]}>
                {profile.bio || 'No bio yet.'}
              </Text>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {profile.relationStatus !== 'self' && (
                  <View style={[styles.pill, { backgroundColor: theme.surfaceMuted }]}>
                    <Ionicons name="people-outline" size={12} color={theme.accent} />
                    <Text style={{ color: theme.ink, fontSize: 11, fontWeight: '700' }}>
                      {profile.mutualFriendsCount || 0} mutual friend{(profile.mutualFriendsCount || 0) === 1 ? '' : 's'}
                      {profile.mutualFriendNames?.length ? ` (${profile.mutualFriendNames.join(', ')})` : ''}
                    </Text>
                  </View>
                )}
                {!!profile.profile_song && (
                  <View style={[styles.pill, { backgroundColor: theme.accentSoft }]}>
                    <Ionicons name="musical-notes" size={12} color={theme.accentText} />
                    <Text style={{ color: theme.accentText, fontSize: 11, fontWeight: '700' }}>
                      {profile.profile_song}
                    </Text>
                  </View>
                )}
                <View style={[styles.pill, { backgroundColor: theme.surfaceMuted }]}>
                  <Ionicons name="calendar-outline" size={12} color={theme.textMuted} />
                  <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '600' }}>
                    Joined {formatJoined(profile.created_at)}
                  </Text>
                </View>
              </View>

              {/* Follow / Friends / Message / Share Profile buttons */}
              <View style={styles.btnRow}>
                {(profile.relationStatus === 'none' || profile.relationStatus === 'follows_you') && (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                    onPress={handleFollowOrAddFriend}
                  >
                    <Ionicons name="person-add-outline" size={16} color="#fff" />
                    <Text style={styles.actionBtnText}>
                      {profile.relationStatus === 'follows_you' ? 'Follow Back' : 'Follow'}
                    </Text>
                  </TouchableOpacity>
                )}
                {profile.relationStatus === 'sent' && (
                  <View style={[styles.actionBtn, { backgroundColor: theme.surfaceMuted }]}>
                    <Text style={{ color: theme.textMuted, fontWeight: '700', fontSize: 13 }}>Requested</Text>
                  </View>
                )}
                {profile.relationStatus === 'received' && (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                    onPress={handleAccept}
                  >
                    <Text style={styles.actionBtnText}>Accept Follow</Text>
                  </TouchableOpacity>
                )}
                {(profile.relationStatus === 'friends' || profile.relationStatus === 'following') && (
                  <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: theme.surfaceMuted }]}
                    onPress={handleUnfollow}
                  >
                    <Ionicons name="checkmark-circle" size={15} color="#16A34A" />
                    <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 13 }}>Following</Text>
                  </TouchableOpacity>
                )}

                {profile.relationStatus !== 'self' && (
                  <TouchableOpacity
                    style={[
                      styles.actionBtn,
                      {
                        backgroundColor:
                          profile.relationStatus === 'friends' || canSendIntro
                            ? theme.primary
                            : theme.surfaceMuted,
                      },
                    ]}
                    onPress={() => {
                      onClose();
                      onMessagePress?.(profile);
                    }}
                  >
                    <Ionicons
                      name="chatbubble-outline"
                      size={15}
                      color={
                        profile.relationStatus === 'friends' || canSendIntro
                          ? theme.primaryText || '#fff'
                          : theme.textMuted
                      }
                    />
                    <Text
                      style={[
                        styles.actionBtnText,
                        {
                          color:
                            profile.relationStatus === 'friends' || canSendIntro
                              ? theme.primaryText || '#fff'
                              : theme.textMuted,
                        },
                      ]}
                    >
                      {profile.relationStatus === 'friends'
                        ? 'Message'
                        : canSendIntro
                        ? 'Message (1x)'
                        : 'Intro Sent'}
                    </Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={[styles.shareProfileBtn, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}
                  onPress={() => setShareTargetMode({ kind: 'profile' })}
                >
                  <Ionicons name="share-social-outline" size={16} color={theme.ink} />
                  <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 12 }}>Share</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Full 3-Column Posts Grid (Visible if Public or Friend) */}
            <View style={{ paddingTop: 2 }}>
              <View style={[styles.gridTabBar, { borderBottomColor: theme.border }]}>
                <Ionicons name="grid-outline" size={18} color={theme.ink} />
                <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '800', letterSpacing: 0.6 }}>
                  POSTS
                </Text>
              </View>

              {profile.canViewContent ? (
                profile.posts?.length > 0 ? (
                  <View style={styles.grid}>
                    {profile.posts.map((p) => (
                      <TouchableOpacity
                        key={p.id}
                        style={[styles.gridTile, { backgroundColor: theme.surfaceMuted }]}
                        onPress={() => setSelectedPost(p)}
                      >
                        {p.image_url ? (
                          <>
                            <FilteredPhoto
                              uri={resolveMediaUrl(p.image_url)}
                              filter={p.filter || 'original'}
                              style={{ width: '100%', height: '100%' }}
                            />
                            {p.media_type === 'video' && (
                              <View style={styles.tileBadgeRight}>
                                <Ionicons name="videocam" size={13} color="#fff" />
                              </View>
                            )}
                            {p.media_items?.length > 1 && (
                              <View style={styles.tileBadgeLeft}>
                                <Ionicons name="copy-outline" size={12} color="#fff" />
                              </View>
                            )}
                          </>
                        ) : (
                          <View style={{ padding: 8, flex: 1, justifyContent: 'center' }}>
                            <Text style={{ color: theme.ink, fontSize: 11, fontWeight: '600' }} numberOfLines={4}>
                              {p.caption}
                            </Text>
                          </View>
                        )}
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : (
                  <View style={styles.emptyBox}>
                    <Ionicons name="images-outline" size={38} color={theme.placeholder} />
                    <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 15 }}>No Posts Yet</Text>
                  </View>
                )
              ) : (
                <View style={styles.privateBox}>
                  <View style={[styles.lockCircle, { borderColor: theme.border }]}>
                    <Ionicons name="lock-closed-outline" size={28} color={theme.ink} />
                  </View>
                  <Text style={{ color: theme.ink, fontWeight: '800', fontSize: 16 }}>
                    This Account is Private
                  </Text>
                  <Text style={{ color: theme.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19 }}>
                    Follow @{profile.username} to see their posts & stories. You can still share this profile using the Share button above.
                  </Text>
                </View>
              )}
            </View>
          </ScrollView>
        )}

        {/* Fullscreen Post Viewer when tapping a post tile in this profile */}
        <Modal
          visible={Boolean(selectedPost)}
          transparent={false}
          animationType="slide"
          onRequestClose={() => setSelectedPost(null)}
        >
          <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }} edges={['top', 'bottom']}>
            {selectedPost && (
              <>
                <View style={styles.postModalBar}>
                  <TouchableOpacity onPress={() => setSelectedPost(null)} style={{ padding: 6 }}>
                    <Ionicons name="arrow-back" size={23} color="#fff" />
                  </TouchableOpacity>
                  <Text style={{ color: '#fff', fontSize: 15, fontWeight: '800', flex: 1, marginLeft: 8 }}>
                    @{profile?.username}'s Post
                  </Text>
                  <TouchableOpacity
                    onPress={() => setShareTargetMode({ kind: 'post', postId: selectedPost.id })}
                    style={{ padding: 6 }}
                  >
                    <Ionicons name="paper-plane-outline" size={22} color="#fff" />
                  </TouchableOpacity>
                </View>

                <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
                  {/* Carousel vs. Single Media vs. Text-only Post */}
                  {selectedPost.media_items?.length > 1 ? (
                    <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
                      {selectedPost.media_items.map((m, idx) => (
                        <View key={`${m.url}_${idx}`} style={{ width: SCREEN_WIDTH, height: 420, position: 'relative' }}>
                          {m.mediaType === 'video' ? (
                            <ProfilePostVideo uri={resolveMediaUrl(m.url)} style={{ width: '100%', height: '100%' }} />
                          ) : (
                            <FilteredPhoto
                              uri={resolveMediaUrl(m.url)}
                              filter={selectedPost.filter || 'original'}
                              style={{ width: '100%', height: '100%' }}
                              resizeMode="contain"
                            />
                          )}
                          {idx === 0 && <PostTextOverlays mediaTransform={selectedPost.media_transform} />}
                        </View>
                      ))}
                    </ScrollView>
                  ) : selectedPost.image_url ? (
                    <View style={{ width: SCREEN_WIDTH, height: 420, position: 'relative' }}>
                      {selectedPost.media_type === 'video' ? (
                        <ProfilePostVideo
                          uri={resolveMediaUrl(selectedPost.image_url)}
                          style={{ width: '100%', height: '100%' }}
                        />
                      ) : (
                        <FilteredPhoto
                          uri={resolveMediaUrl(selectedPost.image_url)}
                          filter={selectedPost.filter || 'original'}
                          style={{ width: '100%', height: '100%' }}
                          resizeMode="contain"
                        />
                      )}
                      <PostTextOverlays mediaTransform={selectedPost.media_transform} />
                    </View>
                  ) : null}

                  {/* Post Song, Caption, and Engagement Summary */}
                  <View style={{ padding: 16, gap: 8 }}>
                    {!!selectedPost.song && (
                      <Text style={{ color: '#FDE047', fontSize: 13, fontWeight: '700' }}>
                        🎵 {selectedPost.song}
                      </Text>
                    )}
                    {!!selectedPost.caption && (
                      <Text style={{ color: '#fff', fontSize: 14, lineHeight: 20 }}>
                        <Text style={{ fontWeight: '800' }}>@{profile?.username} </Text>
                        {selectedPost.caption}
                      </Text>
                    )}
                    <Text style={{ color: '#94A3B8', fontSize: 12 }}>
                      ❤️ {selectedPost.likes_count || 0} likes · 💬 {selectedPost.comments_count || 0} comments
                    </Text>
                  </View>
                </ScrollView>
              </>
            )}
          </SafeAreaView>
        </Modal>

        {/* Nested Story Viewer Modal */}
        <StoryViewerModal
          storyUser={
            hasStories
              ? {
                  userId: profile.id,
                  name: profile.name,
                  username: profile.username,
                  avatar_color: profile.avatar_color,
                  avatar_url: profile.avatar_url,
                  items: profile.stories,
                }
              : null
          }
          visible={storyOpen}
          onClose={() => setStoryOpen(false)}
        />

        {/* Nested Full-size Avatar Preview Modal */}
        <AvatarPreviewModal
          visible={pfpPreviewOpen}
          user={profile}
          onClose={() => setPfpPreviewOpen(false)}
        />

        {/* Nested Followers / Following List Modal */}
        <ConnectionsModal
          visible={Boolean(connectionsTab)}
          userId={profile?.id}
          userName={profile?.name}
          initialTab={connectionsTab || 'followers'}
          onClose={() => setConnectionsTab(null)}
          onSelectUser={(nextId) => {
            if (nextId && nextId !== profile?.id) {
              setActiveUserId(nextId);
            }
          }}
          onChanged={() => {
            if (activeUserId) {
              apiFetch(`/api/friends/user/${activeUserId}`, { token })
                .then((d) => setProfile(d.user))
                .catch(() => {});
            }
            onChanged?.();
          }}
        />

        {/* Nested In-App Share Modal for Profile or Selected Post */}
        <ShareTargetModal
          visible={Boolean(shareTargetMode)}
          onClose={() => setShareTargetMode(null)}
          title={
            shareTargetMode?.kind === 'post'
              ? `Share @${profile?.username}'s Post`
              : `Share @${profile?.username}'s Profile`
          }
          onSendToTarget={async (targetType, targetId, note) => {
            if (shareTargetMode?.kind === 'post') {
              await apiFetch(`/api/posts/${shareTargetMode.postId}/share`, {
                method: 'POST',
                token,
                body: { targetType, targetId, note },
              });
            } else {
              await apiFetch(`/api/friends/user/${profile.id}/share`, {
                method: 'POST',
                token,
                body: { targetType, targetId, note },
              });
            }
          }}
        />
      </SafeAreaView>
    </Modal>
  );
}

/**
 * Layout, profile header, 3-column post grid, and fullscreen post viewer styles.
 */
const styles = StyleSheet.create({
  fullPage: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  topHandle: { fontSize: 17, fontWeight: '800' },
  headerShareBtn: { padding: 6 },
  profileSection: { padding: 16, borderBottomWidth: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  dpWrap: { borderRadius: 48 },
  statsWrap: { flex: 1, flexDirection: 'row', justifyContent: 'space-around' },
  statCol: { alignItems: 'center' },
  statNum: { fontSize: 17, fontWeight: '800' },
  statLbl: { fontSize: 11, fontWeight: '600', marginTop: 2 },
  name: { fontSize: 16, fontWeight: '800', marginTop: 12 },
  bio: { fontSize: 13, marginTop: 4, lineHeight: 19 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 14 },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
  },
  actionBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  shareProfileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  gridTabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 2 },
  gridTile: { width: GRID_SIZE, height: GRID_SIZE, position: 'relative' },
  tileBadgeRight: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.62)',
    borderRadius: 10,
    padding: 3,
  },
  tileBadgeLeft: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(0,0,0,0.62)',
    borderRadius: 10,
    padding: 4,
  },
  emptyBox: { alignItems: 'center', paddingVertical: 48, gap: 8 },
  privateBox: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 28, gap: 10 },
  lockCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  postModalBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
