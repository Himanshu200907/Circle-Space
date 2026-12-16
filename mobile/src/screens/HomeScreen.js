// HINGLISH SUMMARY (FE-A): Home Feed screen — upar Stories tray (+ Add Story & dosto ke rings), Notification Bell (tags/mentions/collabs), aur neeche multi-photo/video Posts feed.
// Scroll karte waqt jo post screen par saamne hoti hai sirf usi ka gaana auto-play hota hai; yahin like, threaded comments + GIFs, share aur collab accept/decline hota hai.

/**
 * @file HomeScreen.js
 * @description Primary social feed screen: 24h stories bar, collab/mention banners, media posts,
 * auto-playing post background music, threaded comments with GIFs, and notifications bell sheet.
 *
 * Layer / Owner: Mobile Main Tab Screen (`src/screens/HomeScreen.js`).
 * Key Symbols:
 *   - `FeedVideoCard`: Inline looping video player (`expo-video`) for feed posts and carousels.
 *   - `HomeScreen`: Main feed controller managing stories, posts, likes, comments, shares, and audio.
 *
 * Step-by-Step User & Data Flow:
 *   1. On tab focus (`useFocusEffect`), `loadFeed(false)` throttles redundant reloads (<10s) and fetches
 *      `/api/posts/stories/feed` + `/api/posts/feed` in parallel.
 *   2. FlatList `onViewableItemsChanged` tracks the post occupying >=60% of the viewport (`activeVisiblePostId`).
 *   3. An effect debounced by 420ms starts looping the visible post's song clip (`startSec`..`startSec+clipLen`)
 *      and automatically pauses/cleans up whenever the user mutes, opens a modal, or switches tabs.
 *   4. Users can open `StoryViewerModal`, inspect friend profiles, reply/like comments (with GIFs & author badges),
 *      accept/decline post collaborations, forward posts via `ShareTargetModal`, or manage notifications.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  ScrollView,
  RefreshControl,
  Alert,
  Dimensions,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { VideoView, useVideoPlayer } from 'expo-video';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ScreenBackground from '../components/ScreenBackground';
import BrandLogo, { BrandWordmark } from '../components/BrandLogo';
import Avatar from '../components/Avatar';
import FilteredPhoto from '../components/FilteredPhoto';
import StoryViewerModal from '../components/StoryViewerModal';
import UserProfileModal from '../components/UserProfileModal';
import { PostTextOverlays } from '../components/StoryOverlayRenderer';
import SwipeTabWrapper from '../components/SwipeTabWrapper';
import StickerGifModal from '../components/StickerGifModal';
import StickerBubble from '../components/StickerBubble';
import ShareTargetModal from '../components/ShareTargetModal';
import PostPartialDeleteModal from '../components/PostPartialDeleteModal';
import AvatarPreviewModal from '../components/AvatarPreviewModal';

/**
 * Looping video card rendered inside feed posts and multi-media carousels.
 */
function FeedVideoCard({ uri, style }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
  });
  return (
    <VideoView
      player={player}
      style={style}
      contentFit="cover"
      surfaceType="textureView"
      nativeControls
    />
  );
}

// Slide width leaves 13px horizontal card margins on each side
const FEED_SLIDE_WIDTH = Dimensions.get('window').width - 26;

/**
 * Home feed screen combining Stories, notification banners, multi-media posts,
 * auto-playing feed music, threaded comments, and activity notifications.
 */
export default function HomeScreen({ navigation }) {
  const { user, token, pendingRequests, notifBadgeCount, fetchNotifications } = useAuth();
  const { theme } = useTheme();
  const isFocused = useIsFocused();

  // Feed & story collections
  const [storyUsers, setStoryUsers] = useState([]);
  const [mentionedStories, setMentionedStories] = useState([]);
  const [posts, setPosts] = useState([]);
  const [pendingCollabs, setPendingCollabs] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  // Active modals & media playback state
  const [activeStoryUser, setActiveStoryUser] = useState(null);
  const [inspectUserId, setInspectUserId] = useState(null);
  const [playingPostId, setPlayingPostId] = useState(null);
  const [activeVisiblePostId, setActiveVisiblePostId] = useState(null);
  const [feedMuted, setFeedMuted] = useState(false);

  // Threaded comments sheet state
  const [commentPost, setCommentPost] = useState(null);
  const [postComments, setPostComments] = useState([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [replyToComment, setReplyToComment] = useState(null);
  const [postingComment, setPostingComment] = useState(false);
  const [commentGifOpen, setCommentGifOpen] = useState(false);

  // Sharing, partial deletion, avatar preview & notifications modal state
  const [sharePostTarget, setSharePostTarget] = useState(null);
  const [partialDeletePost, setPartialDeletePost] = useState(null);
  const [pfpPreviewUser, setPfpPreviewUser] = useState(null);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifData, setNotifData] = useState({
    followRequests: [],
    storyMentions: [],
    commentTags: [],
    collabInvites: [],
  });

  // Audio player lifecycle refs & feed throttle/viewability refs
  const playerRef = useRef(null);
  const songLoopRef = useRef(null);
  // Incremented on every stop to cancel stale async audio loads
  const musicNonceRef = useRef(0);
  const lastFeedLoadRef = useRef(0);
  // Consider a post "active" for music playback when at least 60% visible
  const viewabilityConfig = useRef({ itemVisiblePercentThreshold: 60 }).current;
  const onViewableItemsChanged = useRef(({ viewableItems }) => {
    if (viewableItems?.length > 0) {
      setActiveVisiblePostId(viewableItems[0]?.item?.id || null);
    }
  }).current;

  /**
   * Fetches active story rings and feed posts. Throttled to once per 10s unless `force === true`.
   */
  const loadFeed = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && lastFeedLoadRef.current > 0 && now - lastFeedLoadRef.current < 10000) {
      return;
    }
    lastFeedLoadRef.current = now;
    try {
      const [stData, feedData] = await Promise.all([
        apiFetch('/api/posts/stories/feed', { token }),
        apiFetch('/api/posts/feed', { token }),
      ]);
      setStoryUsers(stData.storyUsers || []);
      setMentionedStories(stData.mentionedStories || []);
      setPosts(feedData.posts || []);
      setPendingCollabs(feedData.pendingCollabs || []);
    } catch (err) {
      console.log('Load home feed error:', err.message);
    }
  }, [token]);

  // Reload feed on focus and cleanly pause/release audio when leaving the Home tab
  useFocusEffect(
    useCallback(() => {
      loadFeed(false);
      return () => {
        if (playerRef.current) {
          try {
            playerRef.current.pause();
          } catch {
            // ignore
          }
          try {
            playerRef.current.remove();
          } catch {
            // ignore
          }
          playerRef.current = null;
          setPlayingPostId(null);
        }
      };
    }, [loadFeed])
  );

  // Unmount cleanup for any active audio player instance
  useEffect(() => {
    return () => {
      if (playerRef.current) {
        try {
          playerRef.current.pause();
        } catch {
          // ignore
        }
        try {
          playerRef.current.remove();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
  }, []);

  /** Stops and disposes the currently playing feed song clip and clears its loop timer. */
  const stopFeedMusic = useCallback(() => {
    musicNonceRef.current += 1;
    if (songLoopRef.current) {
      clearInterval(songLoopRef.current);
      songLoopRef.current = null;
    }
    if (playerRef.current) {
      try {
        playerRef.current.pause();
      } catch {}
      try {
        playerRef.current.remove();
      } catch {}
      playerRef.current = null;
    }
    setPlayingPostId(null);
  }, []);

  // Automatically start the visible post's song (debounced so fast scrolling stays smooth)
  useEffect(() => {
    stopFeedMusic();
    if (!isFocused || feedMuted || activeStoryUser || inspectUserId || !posts.length) {
      return undefined;
    }

    const currentPost =
      posts.find((p) => p.id === activeVisiblePostId) || (activeVisiblePostId == null ? posts[0] : null);
    if (!currentPost?.song_preview_url) {
      return undefined;
    }

    const myNonce = musicNonceRef.current;
    const startSec = Math.max(0, Number(currentPost.song_start_sec || 0));
    const clipLen = Math.max(5, Number(currentPost.song_duration_sec || 30));

    const startTimer = setTimeout(async () => {
      try {
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        if (musicNonceRef.current !== myNonce) return;
        const player = createAudioPlayer(resolveMediaUrl(currentPost.song_preview_url));
        if (musicNonceRef.current !== myNonce) {
          try {
            player.pause();
            player.remove();
          } catch {}
          return;
        }
        playerRef.current = player;
        setPlayingPostId(currentPost.id);
        if (startSec > 0 && typeof player.seekTo === 'function') {
          player.seekTo(startSec);
        }
        player.play();

        songLoopRef.current = setInterval(() => {
          if (musicNonceRef.current !== myNonce) return;
          const totalDur = Number(player.duration || 0);
          const safeEnd = totalDur > 2 ? Math.min(totalDur - 0.35, startSec + clipLen) : startSec + clipLen;
          const cur = Number(player.currentTime || 0);
          if (cur >= safeEnd) {
            if (typeof player.seekTo === 'function') player.seekTo(startSec);
            player.play();
          }
        }, 350);
      } catch {
        if (musicNonceRef.current === myNonce) setPlayingPostId(null);
      }
    }, 420);

    return () => {
      clearTimeout(startTimer);
      stopFeedMusic();
    };
  }, [activeVisiblePostId, posts, isFocused, feedMuted, activeStoryUser, inspectUserId, stopFeedMusic]);

  /** Pull-to-refresh handler forcing a fresh feed and story fetch. */
  async function onRefresh() {
    setRefreshing(true);
    await loadFeed(true);
    setRefreshing(false);
  }

  /** Toggles global feed music mute/unmute when tapping a post's song pill. */
  function togglePostSong(post) {
    if (!post.song_preview_url) return;
    if (playingPostId === post.id && !feedMuted) {
      setFeedMuted(true);
      stopFeedMusic();
    } else {
      setFeedMuted(false);
      setActiveVisiblePostId(post.id);
    }
  }

  /** Optimistically toggles post like state and rolls back via `loadFeed()` on API error. */
  async function toggleLike(postId) {
    setPosts((prev) =>
      prev.map((p) => {
        if (p.id !== postId) return p;
        const nextLiked = !p.liked_by_me;
        return {
          ...p,
          liked_by_me: nextLiked ? 1 : 0,
          likes_count: Math.max(0, (p.likes_count || 0) + (nextLiked ? 1 : -1)),
        };
      })
    );
    try {
      await apiFetch(`/api/posts/${postId}/like`, { method: 'POST', token });
    } catch {
      loadFeed();
    }
  }

  /** Loads grouped notifications (friend requests, story mentions, comment tags, collab invites) and marks them read. */
  async function openNotifModal() {
    setNotifOpen(true);
    setNotifLoading(true);
    try {
      const data = await apiFetch('/api/posts/notifications', { token });
      setNotifData({
        followRequests: data.followRequests || [],
        storyMentions: data.storyMentions || [],
        commentTags: data.commentTags || [],
        collabInvites: data.collabInvites || [],
      });
      await apiFetch('/api/posts/notifications/read', { method: 'POST', token });
      fetchNotifications(token);
    } catch (err) {
      Alert.alert('Notifications Error', err.message);
    } finally {
      setNotifLoading(false);
    }
  }

  /** Accepts or rejects a pending friend request directly from the notifications sheet. */
  async function respondFriendReq(friendshipId, action) {
    try {
      await apiFetch('/api/friends/respond', {
        method: 'POST',
        token,
        body: { friendshipId, action },
      });
      openNotifModal();
      loadFeed();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /** Accepts or declines a co-authored post collaboration invite. */
  async function respondCollab(postId, action) {
    try {
      await apiFetch(`/api/posts/${postId}/collab-respond`, {
        method: 'POST',
        token,
        body: { action },
      });
      loadFeed();
    } catch (err) {
      Alert.alert('Collab Error', err.message);
    }
  }

  /** Opens the comments modal and fetches threaded comments for `post`. */
  async function openPostComments(post) {
    setCommentPost(post);
    setCommentDraft('');
    setReplyToComment(null);
    setCommentsLoading(true);
    try {
      const data = await apiFetch(`/api/posts/${post.id}/comments`, { token });
      setPostComments(data.comments || []);
    } catch (err) {
      Alert.alert('Comments Error', err.message);
    } finally {
      setCommentsLoading(false);
    }
  }

  /** Submits a text or GIF comment (optionally nested as a reply) and increments post comment count. */
  async function submitPostComment(gifUrl = '') {
    const clean = gifUrl ? '' : commentDraft.trim();
    const cleanGif = typeof gifUrl === 'string' ? gifUrl.trim() : '';
    if ((!clean && !cleanGif) || !commentPost) return;
    try {
      setPostingComment(true);
      const data = await apiFetch(`/api/posts/${commentPost.id}/comments`, {
        method: 'POST',
        token,
        body: {
          text: clean,
          gifUrl: cleanGif,
          parentCommentId: replyToComment?.id || null,
        },
      });
      if (data?.comment) {
        setPostComments((prev) => [...prev, data.comment]);
        setPosts((prev) =>
          prev.map((p) =>
            p.id === commentPost.id ? { ...p, comments_count: (p.comments_count || 0) + 1 } : p
          )
        );
      }
      if (!cleanGif) setCommentDraft('');
      setReplyToComment(null);
    } catch (err) {
      Alert.alert('Comment Error', err.message);
    } finally {
      setPostingComment(false);
    }
  }

  /** Toggles like on a post comment and updates `liked_by_author` badge status. */
  async function toggleCommentLike(commentId) {
    try {
      const res = await apiFetch(`/api/posts/comments/${commentId}/like`, {
        method: 'POST',
        token,
      });
      setPostComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? {
                ...c,
                liked_by_me: res.liked ? 1 : 0,
                likes_count: res.likesCount,
                liked_by_author: res.likedByAuthor,
              }
            : c
        )
      );
    } catch (err) {
      Alert.alert('Like Error', err.message);
    }
  }

  /** Toggles whether comments are enabled or disabled for a post owned/co-authored by the user. */
  async function togglePostCommentsDisabled(postId) {
    try {
      const data = await apiFetch(`/api/posts/${postId}/comments-toggle`, {
        method: 'PATCH',
        token,
      });
      setPosts((prev) =>
        prev.map((p) => (p.id === postId ? { ...p, comments_disabled: data.comments_disabled } : p))
      );
      if (commentPost?.id === postId) {
        setCommentPost((prev) => (prev ? { ...prev, comments_disabled: data.comments_disabled } : null));
      }
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /** Prompts for single-post deletion or opens `PostPartialDeleteModal` for multi-photo posts. */
  function confirmDeletePost(postObj) {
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
            onPress: () => setPartialDeletePost(postObj),
          },
          {
            text: 'Delete Whole Post',
            style: 'destructive',
            onPress: async () => {
              try {
                await apiFetch(`/api/posts/${postObj.id}`, { method: 'DELETE', token });
                setPosts((prev) => prev.filter((p) => p.id !== postObj.id));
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
            setPosts((prev) => prev.filter((p) => p.id !== postObj.id));
          } catch (err) {
            Alert.alert('Error', err.message);
          }
        },
      },
    ]);
  }

  // FlatList header containing horizontal Stories ring tray & actionable notification banners
  const storiesHeader = (
    <View>
      {/* Horizontal 24-Hour Stories Tray */}
      <View style={[styles.storiesBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 14, gap: 14 }}
        >
          <TouchableOpacity style={styles.storyItem} onPress={() => navigation.navigate('Camera')}>
            <View style={[styles.storyRingAdd, { borderColor: theme.border }]}>
              <Avatar name={user?.name} avatarUrl={user?.avatar_url} color={user?.avatar_color} size={52} />
              <View style={[styles.plusBadge, { backgroundColor: theme.accent }]}>
                <Ionicons name="add" size={12} color="#fff" />
              </View>
            </View>
            <Text style={[styles.storyName, { color: theme.textMuted }]} numberOfLines={1}>
              Your Story
            </Text>
          </TouchableOpacity>

          {storyUsers.map((su) => (
            <TouchableOpacity
              key={su.userId}
              style={styles.storyItem}
              onPress={() => setActiveStoryUser(su)}
              onLongPress={() => setPfpPreviewUser(su)}
            >
              <View
                style={[
                  styles.storyRingActive,
                  { borderColor: su.hasPrivateStory ? '#16A34A' : theme.accent },
                ]}
              >
                <Avatar name={su.name} avatarUrl={su.avatar_url} color={su.avatar_color} size={52} />
              </View>
              <Text style={[styles.storyName, { color: theme.ink }]} numberOfLines={1}>
                {su.userId === user?.id ? 'My Story' : su.name.split(' ')[0]}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Actionable Friend Request, Story Mention & Post Collab Banners */}
      {pendingRequests.length > 0 && (
        <TouchableOpacity
          style={[styles.notifBar, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
          onPress={() => navigation.navigate('Messages', { initialTab: 'add' })}
        >
          <Ionicons name="notifications" size={16} color={theme.accentText} />
          <Text style={[styles.notifText, { color: theme.accentText }]}>
            {pendingRequests[0].name} sent you a friend request!
          </Text>
          <Text style={{ color: theme.accentText, fontWeight: '800', fontSize: 12 }}>View</Text>
        </TouchableOpacity>
      )}

      {mentionedStories.map((ms) => (
        <TouchableOpacity
          key={`mention_${ms.id}`}
          style={[styles.notifBar, { backgroundColor: theme.surface, borderColor: '#2563EB' }]}
          onPress={() =>
            navigation.navigate('Camera', {
              repostStory: {
                id: ms.id,
                image_url: ms.image_url,
                media_type: ms.media_type || 'image',
                ownerId: ms.user_id,
                ownerUsername: ms.username,
                ownerName: ms.name,
              },
            })
          }
        >
          <Ionicons name="at" size={17} color="#2563EB" />
          <Text style={[styles.notifText, { color: theme.ink }]} numberOfLines={1}>
            @{ms.username} mentioned you in their story
          </Text>
          <Text style={{ color: '#2563EB', fontWeight: '800', fontSize: 12 }}>Add to Story</Text>
        </TouchableOpacity>
      ))}

      {pendingCollabs.map((pc) => (
        <View
          key={`collab_${pc.id}`}
          style={[styles.notifBar, { backgroundColor: theme.surface, borderColor: theme.accent }]}
        >
          <Ionicons name="people" size={17} color={theme.accent} />
          <Text style={[styles.notifText, { color: theme.ink }]} numberOfLines={1}>
            @{pc.creator_username} invited you to collaborate on a post
          </Text>
          <TouchableOpacity
            onPress={() => respondCollab(pc.id, 'accept')}
            style={{ backgroundColor: '#16A34A', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 }}
          >
            <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Accept</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => respondCollab(pc.id, 'decline')}
            style={{ backgroundColor: theme.surfaceMuted, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8 }}
          >
            <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '700' }}>No</Text>
          </TouchableOpacity>
        </View>
      ))}
    </View>
  );

  return (
    <ScreenBackground>
      <SwipeTabWrapper nextTab="Camera" navigation={navigation}>
        <SafeAreaView edges={['top']} style={{ flex: 1 }}>
          {/* Top App Header: Brand Wordmark + Search, Quick Create & Notification Bell */}
          <View style={[styles.topHeader, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <BrandLogo size={28} />
              <BrandWordmark compact />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <TouchableOpacity onPress={() => navigation.navigate('Messages', { initialTab: 'add' })}>
                <Ionicons name="search-outline" size={23} color={theme.ink} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => navigation.navigate('Camera')}>
                <Ionicons name="add-circle-outline" size={25} color={theme.ink} />
              </TouchableOpacity>
              <TouchableOpacity onPress={openNotifModal} style={{ position: 'relative' }}>
                <Ionicons name="notifications-outline" size={24} color={theme.ink} />
                {notifBadgeCount > 0 && (
                  <View style={styles.bellBadge}>
                    <Text style={styles.bellBadgeText}>
                      {notifBadgeCount > 9 ? '9+' : notifBadgeCount}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            </View>
          </View>

        {/* Main Virtualized Social Feed */}
        <FlatList
          data={posts}
          keyExtractor={(item) => String(item.id)}
          ListHeaderComponent={storiesHeader}
          viewabilityConfig={viewabilityConfig}
          onViewableItemsChanged={onViewableItemsChanged}
          initialNumToRender={5}
          maxToRenderPerBatch={4}
          windowSize={5}
          removeClippedSubviews
          contentContainerStyle={{ paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="sparkles-outline" size={38} color={theme.placeholder} />
              <Text style={[styles.emptyTitle, { color: theme.ink }]}>Welcome to FriendSpace</Text>
              <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                Share photos from Camera, or add friends to see their latest posts & stories here!
              </Text>
              <TouchableOpacity
                style={[styles.ctaBtn, { backgroundColor: theme.primary }]}
                onPress={() => navigation.navigate('Camera')}
              >
                <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Click First Photo</Text>
              </TouchableOpacity>
            </View>
          }
          renderItem={({ item }) => (
            <View style={[styles.feedCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <TouchableOpacity
                style={styles.creatorRow}
                onPress={() => item.user_id !== user?.id && setInspectUserId(item.user_id)}
                onLongPress={() =>
                  setPfpPreviewUser({
                    name: item.creator_name,
                    username: item.creator_username,
                    avatar_url: item.creator_avatar,
                    avatar_color: item.creator_color,
                  })
                }
              >
                {item.collab_user_id ? (
                  <View style={styles.dualAvatarWrap}>
                    <Avatar
                      name={item.creator_name}
                      avatarUrl={item.creator_avatar}
                      color={item.creator_color}
                      size={32}
                    />
                    <View style={styles.dualAvatarSecond}>
                      <Avatar
                        name={item.collab_name}
                        avatarUrl={item.collab_avatar}
                        color={item.collab_color}
                        size={32}
                      />
                    </View>
                  </View>
                ) : (
                  <Avatar
                    name={item.creator_name}
                    avatarUrl={item.creator_avatar}
                    color={item.creator_color}
                    size={38}
                  />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[styles.creatorName, { color: theme.ink }]} numberOfLines={1}>
                    {item.collab_user_id
                      ? `${item.creator_name} & ${item.collab_name}`
                      : item.creator_name}
                  </Text>
                  <Text style={{ color: theme.textMuted, fontSize: 11 }} numberOfLines={1}>
                    {item.collab_user_id
                      ? `@${item.creator_username} & @${item.collab_username}`
                      : `@${item.creator_username}`}
                  </Text>
                </View>
                {item.user_id === user?.id || item.collab_user_id === user?.id ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <TouchableOpacity
                      onPress={() => togglePostCommentsDisabled(item.id)}
                      hitSlop={8}
                      style={{ padding: 6 }}
                    >
                      <Ionicons
                        name={item.comments_disabled ? 'chatbubble-ellipses-outline' : 'chatbubble-ellipses'}
                        size={17}
                        color={item.comments_disabled ? '#DC2626' : theme.textMuted}
                      />
                    </TouchableOpacity>
                    {item.user_id === user?.id && (
                      <TouchableOpacity
                        onPress={() => confirmDeletePost(item)}
                        hitSlop={8}
                        style={{ padding: 6 }}
                      >
                        <Ionicons name="trash-outline" size={18} color={theme.danger} />
                      </TouchableOpacity>
                    )}
                  </View>
                ) : (
                  <View style={[styles.creatorBtn, { backgroundColor: theme.surfaceMuted }]}>
                    <Text style={{ color: theme.inkSoft, fontSize: 11, fontWeight: '700' }}>View</Text>
                  </View>
                )}
              </TouchableOpacity>

              {item.media_items?.length > 1 ? (
                <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false}>
                  {item.media_items.map((media, idx) => (
                    <View key={`${media.url}_${idx}`} style={{ width: FEED_SLIDE_WIDTH, position: 'relative' }}>
                      {media.mediaType === 'video' ? (
                        <FeedVideoCard uri={resolveMediaUrl(media.url)} style={styles.feedPhoto} />
                      ) : (
                        <FilteredPhoto
                          uri={resolveMediaUrl(media.url)}
                          filter={item.filter || 'original'}
                          style={styles.feedPhoto}
                        />
                      )}
                      {idx === 0 && <PostTextOverlays mediaTransform={item.media_transform} />}
                      <View style={{ position: 'absolute', top: 10, right: 10, backgroundColor: 'rgba(0,0,0,0.62)', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 12 }}>
                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>
                          {idx + 1} / {item.media_items.length}
                        </Text>
                      </View>
                    </View>
                  ))}
                </ScrollView>
              ) : item.image_url ? (
                <View style={{ position: 'relative' }}>
                  {item.media_type === 'video' ? (
                    <FeedVideoCard uri={resolveMediaUrl(item.image_url)} style={styles.feedPhoto} />
                  ) : (
                    <FilteredPhoto
                      uri={resolveMediaUrl(item.image_url)}
                      filter={item.filter || 'original'}
                      style={styles.feedPhoto}
                    />
                  )}
                  <PostTextOverlays mediaTransform={item.media_transform} />
                </View>
              ) : (
                <View style={[styles.blogCardBody, { backgroundColor: theme.surfaceMuted }]}>
                  <Text style={[styles.blogText, { color: theme.ink }]}>{item.caption}</Text>
                </View>
              )}

              {!!item.song && (
                <TouchableOpacity
                  style={[styles.songPill, { backgroundColor: theme.accentSoft }]}
                  onPress={() => togglePostSong(item)}
                  disabled={!item.song_preview_url}
                >
                  <Ionicons
                    name={
                      item.song_preview_url
                        ? playingPostId === item.id
                          ? 'pause-circle'
                          : 'play-circle'
                        : 'musical-notes'
                    }
                    size={15}
                    color={theme.accentText}
                  />
                  <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                    {item.song}
                  </Text>
                </TouchableOpacity>
              )}

              <View style={styles.actionsRow}>
                <TouchableOpacity style={styles.likeBtn} onPress={() => toggleLike(item.id)}>
                  <Ionicons
                    name={item.liked_by_me ? 'heart' : 'heart-outline'}
                    size={22}
                    color={item.liked_by_me ? '#EF4444' : theme.ink}
                  />
                  <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '700' }}>
                    {item.likes_count || 0}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.likeBtn} onPress={() => openPostComments(item)}>
                  <Ionicons
                    name={item.comments_disabled ? 'ban-outline' : 'chatbubble-outline'}
                    size={20}
                    color={item.comments_disabled ? theme.textMuted : theme.ink}
                  />
                  <Text style={{ color: item.comments_disabled ? theme.textMuted : theme.ink, fontSize: 13, fontWeight: '700' }}>
                    {item.comments_disabled ? 'Off' : item.comments_count || 0}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.likeBtn} onPress={() => setSharePostTarget(item)}>
                  <Ionicons name="paper-plane-outline" size={20} color={theme.ink} />
                  <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>Share</Text>
                </TouchableOpacity>

                {item.user_id !== user?.id && (
                  <TouchableOpacity style={styles.likeBtn} onPress={() => setInspectUserId(item.user_id)}>
                    <Ionicons name="person-circle-outline" size={19} color={theme.textMuted} />
                    <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '600' }}>Profile</Text>
                  </TouchableOpacity>
                )}
              </View>

              {!!item.caption && !!item.image_url && (
                <Text style={[styles.caption, { color: theme.inkSoft }]}>
                  <Text style={{ fontWeight: '700', color: theme.ink }}>@{item.creator_username} </Text>
                  {item.caption}
                </Text>
              )}
            </View>
          )}
        />

        {/* Story Viewer, Profile Inspector & Fullscreen Avatar Preview Modals */}
        <StoryViewerModal
          storyUser={activeStoryUser}
          storyUsers={storyUsers}
          onSelectUser={setActiveStoryUser}
          visible={Boolean(activeStoryUser)}
          onClose={() => setActiveStoryUser(null)}
          onDeleted={loadFeed}
        />

        <UserProfileModal
          userId={inspectUserId}
          visible={Boolean(inspectUserId)}
          onClose={() => setInspectUserId(null)}
          onChanged={loadFeed}
          onMessagePress={(friend) => navigation.navigate('DirectChat', { friend })}
        />

        <AvatarPreviewModal
          visible={Boolean(pfpPreviewUser)}
          user={pfpPreviewUser}
          onClose={() => setPfpPreviewUser(null)}
        />

        {/* Feed Post Comments Sheet */}
        <Modal
          visible={Boolean(commentPost)}
          transparent
          animationType="slide"
          onRequestClose={() => setCommentPost(null)}
        >
          <KeyboardAvoidingView style={styles.sheetBackdrop} behavior="padding">
            <View style={[styles.sheetCard, { backgroundColor: theme.surface }]}>
              <View style={styles.sheetHeader}>
                <Text style={{ color: theme.ink, fontSize: 16, fontWeight: '800' }}>Comments</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  {(commentPost?.user_id === user?.id || commentPost?.collab_user_id === user?.id) && (
                    <TouchableOpacity onPress={() => togglePostCommentsDisabled(commentPost.id)}>
                      <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                        {commentPost?.comments_disabled ? 'Turn On' : 'Turn Off'}
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity onPress={() => setCommentPost(null)}>
                    <Ionicons name="close" size={22} color={theme.ink} />
                  </TouchableOpacity>
                </View>
              </View>

              {commentsLoading ? (
                <ActivityIndicator size="small" color={theme.accent} style={{ marginVertical: 20 }} />
              ) : postComments.length === 0 ? (
                <Text style={{ color: theme.textMuted, textAlign: 'center', marginVertical: 20 }}>
                  No comments yet.
                </Text>
              ) : (
                <ScrollView style={{ maxHeight: 280 }}>
                  {(() => {
                    const topLevel = postComments.filter((c) => !c.parent_comment_id);
                    const repliesByParent = {};
                    for (const c of postComments) {
                      if (c.parent_comment_id) {
                        if (!repliesByParent[c.parent_comment_id]) repliesByParent[c.parent_comment_id] = [];
                        repliesByParent[c.parent_comment_id].push(c);
                      }
                    }
                    const ordered = [];
                    for (const p of topLevel) {
                      ordered.push({ ...p, _isReply: false });
                      for (const r of repliesByParent[p.id] || []) {
                        ordered.push({ ...r, _isReply: true });
                      }
                    }
                    // Include any orphaned replies cleanly just in case
                    for (const c of postComments) {
                      if (!ordered.some((o) => o.id === c.id)) {
                        ordered.push({ ...c, _isReply: Boolean(c.parent_comment_id) });
                      }
                    }

                    return ordered.map((c) => (
                      <View
                        key={c.id}
                        style={[
                          styles.commentRow,
                          c._isReply && { marginLeft: 30, paddingLeft: 8, borderLeftWidth: 2, borderLeftColor: theme.border },
                        ]}
                      >
                        <Avatar name={c.name} avatarUrl={c.avatar_url} color={c.avatar_color} size={c._isReply ? 26 : 32} />
                        <View style={{ flex: 1, gap: 3 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                            <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '800' }}>@{c.username}</Text>
                            {c.is_author === 1 && (
                              <View style={{ backgroundColor: theme.accent, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6 }}>
                                <Text style={{ color: '#fff', fontSize: 9.5, fontWeight: '900' }}>Author</Text>
                              </View>
                            )}
                            {!!c.reply_to_username && (
                              <Text style={{ color: theme.textMuted, fontSize: 10.5 }}>
                                ↳ @{c.reply_to_username}
                              </Text>
                            )}
                            {c.liked_by_author === 1 && (
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: 'rgba(239,68,68,0.14)', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 8 }}>
                                <Text style={{ fontSize: 10 }}>❤️</Text>
                                <Text style={{ color: '#EF4444', fontSize: 9.5, fontWeight: '800' }}>Liked by author</Text>
                              </View>
                            )}
                          </View>

                          {!!c.text && <Text style={{ color: theme.inkSoft, fontSize: 13 }}>{c.text}</Text>}
                          {!!c.gif_url && <StickerBubble gifUrl={c.gif_url} size={126} />}

                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 2 }}>
                            <TouchableOpacity onPress={() => setReplyToComment({ id: c.parent_comment_id || c.id, username: c.username })}>
                              <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '700' }}>Reply</Text>
                            </TouchableOpacity>
                          </View>
                        </View>

                        <TouchableOpacity
                          onPress={() => toggleCommentLike(c.id)}
                          style={{ alignItems: 'center', paddingHorizontal: 6, paddingVertical: 4 }}
                        >
                          <Ionicons
                            name={c.liked_by_me ? 'heart' : 'heart-outline'}
                            size={16}
                            color={c.liked_by_me ? '#EF4444' : theme.textMuted}
                          />
                          {(c.likes_count || 0) > 0 && (
                            <Text style={{ color: c.liked_by_me ? '#EF4444' : theme.textMuted, fontSize: 10, fontWeight: '700' }}>
                              {c.likes_count}
                            </Text>
                          )}
                        </TouchableOpacity>
                      </View>
                    ));
                  })()}
                </ScrollView>
              )}

              {commentPost?.comments_disabled ? (
                <Text style={{ color: theme.textMuted, textAlign: 'center', paddingVertical: 12, fontSize: 12, fontWeight: '700' }}>
                  Comments are turned off for this post.
                </Text>
              ) : (
                <View style={{ gap: 6 }}>
                  {replyToComment && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: theme.surfaceMuted, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 }}>
                      <Text style={{ color: theme.inkSoft, fontSize: 11.5, fontWeight: '700' }}>
                        Replying to @{replyToComment.username}
                      </Text>
                      <TouchableOpacity onPress={() => setReplyToComment(null)}>
                        <Ionicons name="close-circle" size={16} color={theme.textMuted} />
                      </TouchableOpacity>
                    </View>
                  )}
                  <View style={[styles.commentInputRow, { borderColor: theme.border, backgroundColor: theme.surfaceMuted }]}>
                    <TouchableOpacity
                      onPress={() => setCommentGifOpen(true)}
                      disabled={postingComment}
                      style={{
                        backgroundColor: theme.accent + '22',
                        borderWidth: 1,
                        borderColor: theme.accent,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderRadius: 8,
                      }}
                    >
                      <Text style={{ color: theme.accent, fontSize: 11, fontWeight: '900' }}>GIF</Text>
                    </TouchableOpacity>
                    <TextInput
                      style={{ flex: 1, color: theme.ink, fontSize: 14, paddingVertical: 8 }}
                      placeholder={replyToComment ? `Reply to @${replyToComment.username}...` : 'Write a comment... (@username to tag)'}
                      placeholderTextColor={theme.placeholder}
                      value={commentDraft}
                      onChangeText={setCommentDraft}
                    />
                    <TouchableOpacity onPress={() => submitPostComment('')} disabled={postingComment || !commentDraft.trim()}>
                      <Ionicons name="send" size={18} color={commentDraft.trim() ? theme.accent : theme.placeholder} />
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </KeyboardAvoidingView>
        </Modal>

        {/* Share Post Modal (Public -> Whole World; Private -> Only Followers Can Open) */}
        <ShareTargetModal
          visible={Boolean(sharePostTarget)}
          onClose={() => setSharePostTarget(null)}
          title={sharePostTarget ? `Share @${sharePostTarget.creator_username}'s Post` : 'Share Post'}
          onSendToTarget={async (targetType, targetId, note) => {
            await apiFetch(`/api/posts/${sharePostTarget.id}/share`, {
              method: 'POST',
              token,
              body: { targetType, targetId, note },
            });
          }}
        />

        {/* Delete Particular Photo(s) Modal for Multi-Photo Posts */}
        <PostPartialDeleteModal
          post={partialDeletePost}
          visible={Boolean(partialDeletePost)}
          token={token}
          onClose={() => setPartialDeletePost(null)}
          onUpdated={(res) => {
            if (res.deletedPost) {
              setPosts((prev) => prev.filter((p) => p.id !== partialDeletePost?.id));
            } else if (res.post) {
              setPosts((prev) => prev.map((p) => (p.id === res.post.id ? res.post : p)));
            }
          }}
        />

        {/* Post Comments GIF-Only Picker */}
        <StickerGifModal
          gifOnly
          visible={commentGifOpen}
          onClose={() => setCommentGifOpen(false)}
          onSelectGif={(gif) => submitPostComment(gif.url)}
          token={token}
        />

        {/* Home Notifications Bell Modal (Follow Requests, Mentions, Comment @Tags, Collabs) */}
        <Modal
          visible={notifOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setNotifOpen(false)}
        >
          <View style={styles.sheetBackdrop}>
            <View style={[styles.sheetCard, { backgroundColor: theme.surface, maxHeight: '78%' }]}>
              <View style={styles.sheetHeader}>
                <Text style={{ color: theme.ink, fontSize: 17, fontWeight: '800' }}>Notifications</Text>
                <TouchableOpacity onPress={() => setNotifOpen(false)}>
                  <Ionicons name="close" size={22} color={theme.ink} />
                </TouchableOpacity>
              </View>

              {notifLoading ? (
                <ActivityIndicator size="small" color={theme.accent} style={{ marginVertical: 24 }} />
              ) : (
                <ScrollView>
                  {notifData.followRequests.length === 0 &&
                    notifData.storyMentions.length === 0 &&
                    notifData.commentTags.length === 0 &&
                    notifData.collabInvites.length === 0 && (
                      <Text style={{ color: theme.textMuted, textAlign: 'center', marginVertical: 24 }}>
                        No notifications yet!
                      </Text>
                    )}

                  {notifData.followRequests.map((fr) => (
                    <View key={`fr_${fr.friendship_id}`} style={styles.commentRow}>
                      <Avatar name={fr.name} avatarUrl={fr.avatar_url} color={fr.avatar_color} size={36} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '700' }}>
                          {fr.name} (@{fr.username})
                        </Text>
                        <Text style={{ color: theme.textMuted, fontSize: 12 }}>sent a friend request</Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => respondFriendReq(fr.friendship_id, 'accept')}
                        style={{ backgroundColor: '#16A34A', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
                      >
                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Accept</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => respondFriendReq(fr.friendship_id, 'reject')}
                        style={{ backgroundColor: theme.surfaceMuted, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8 }}
                      >
                        <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '700' }}>No</Text>
                      </TouchableOpacity>
                    </View>
                  ))}

                  {notifData.collabInvites.map((ci) => (
                    <View key={`ci_${ci.post_id}`} style={styles.commentRow}>
                      <Avatar name={ci.name} avatarUrl={ci.avatar_url} color={ci.avatar_color} size={36} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '700' }}>
                          @{ci.username} invited you to collaborate
                        </Text>
                        <Text style={{ color: theme.textMuted, fontSize: 12 }} numberOfLines={1}>
                          {ci.caption || 'Shared post collaboration'}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => {
                          setNotifOpen(false);
                          respondCollab(ci.post_id, 'accept');
                        }}
                        style={{ backgroundColor: theme.accent, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 }}
                      >
                        <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>Accept</Text>
                      </TouchableOpacity>
                    </View>
                  ))}

                  {notifData.storyMentions.map((sm) => (
                    <TouchableOpacity
                      key={`sm_${sm.id}`}
                      style={styles.commentRow}
                      onPress={() => {
                        setNotifOpen(false);
                        navigation.navigate('Camera', {
                          repostStory: {
                            id: sm.story_id,
                            image_url: sm.image_url,
                            media_type: sm.media_type || 'image',
                            ownerId: sm.user_id,
                            ownerUsername: sm.username,
                            ownerName: sm.name,
                          },
                        });
                      }}
                    >
                      <Avatar name={sm.name} avatarUrl={sm.avatar_url} color={sm.avatar_color} size={36} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '700' }}>
                          @{sm.username} mentioned you in their story
                        </Text>
                        <Text style={{ color: theme.accentText, fontSize: 11, fontWeight: '700' }}>
                          Tap to add to your story
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}

                  {notifData.commentTags.map((ct) => (
                    <TouchableOpacity
                      key={`ct_${ct.id}`}
                      style={styles.commentRow}
                      onPress={() => {
                        setNotifOpen(false);
                        if (ct.kind === 'post_comment_tag') {
                          const targetPost = posts.find((p) => p.id === ct.ref_id);
                          if (targetPost) openPostComments(targetPost);
                        }
                      }}
                    >
                      <Avatar
                        name={ct.actor_name}
                        avatarUrl={ct.actor_avatar}
                        color={ct.actor_color}
                        size={36}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: theme.ink, fontSize: 13, fontWeight: '700' }}>
                          @{ct.actor_username} tagged you in a comment
                        </Text>
                        <Text style={{ color: theme.textMuted, fontSize: 12 }} numberOfLines={2}>
                          {ct.text}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>
        </SafeAreaView>
      </SwipeTabWrapper>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  topHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 1 },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#EF4444',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeText: { color: '#fff', fontSize: 9, fontWeight: '900' },
  appName: { fontSize: 21, fontWeight: '900', letterSpacing: -0.5 },
  storiesBar: { paddingVertical: 12, borderBottomWidth: 1 },
  storyItem: { alignItems: 'center', width: 64 },
  storyRingAdd: { position: 'relative', padding: 2, borderRadius: 30, borderWidth: 1.5 },
  storyRingActive: { padding: 2, borderRadius: 30, borderWidth: 2.5 },
  plusBadge: { position: 'absolute', bottom: 0, right: 0, width: 19, height: 19, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#fff' },
  storyName: { fontSize: 11, fontWeight: '600', marginTop: 4 },
  notifBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 14, marginTop: 10, padding: 10, borderRadius: 11, borderWidth: 1 },
  notifText: { flex: 1, fontSize: 12, fontWeight: '600' },
  feedCard: { marginHorizontal: 12, marginTop: 12, borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  creatorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  dualAvatarWrap: { flexDirection: 'row', alignItems: 'center', width: 50 },
  dualAvatarSecond: { marginLeft: -12, borderWidth: 2, borderColor: '#fff', borderRadius: 18 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: 26 },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  commentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8 },
  commentInputRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 20, borderWidth: 1, paddingHorizontal: 14, marginTop: 10 },
  creatorName: { fontSize: 14, fontWeight: '700' },
  creatorBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  feedPhoto: { width: '100%', height: 320 },
  blogCardBody: { padding: 22, minHeight: 140, justifyContent: 'center' },
  blogText: { fontSize: 17, fontWeight: '600', lineHeight: 24 },
  songPill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, marginHorizontal: 12, marginTop: 10, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 16, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 6 },
  likeBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  caption: { paddingHorizontal: 12, paddingBottom: 14, fontSize: 13, lineHeight: 18 },
  emptyBox: { alignItems: 'center', marginTop: 56, paddingHorizontal: 28, gap: 8 },
  emptyTitle: { fontSize: 18, fontWeight: '800' },
  emptySub: { textAlign: 'center', fontSize: 13, lineHeight: 19 },
  ctaBtn: { marginTop: 10, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 11 },
});
