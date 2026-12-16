// HINGLISH SUMMARY (FE-B): Messages tab screen — upar Joined Groups (daily streak fire badge ke sath) aur neeche Private 1-on-1 DM chats ki list unread badge counts ke sath dikhati hai.

/**
 * @file ChatsScreen.js
 * @description Messages & Friends hub combining Direct Chats, Groups, and Add Friend (Search + QR + Requests + Suggestions).
 * @layer Mobile Screen (mobile/src/screens)
 *
 * Key Symbols & API Calls:
 * - `loadAll(force)`: Parallel-fetches `/api/dm/conversations`, `/api/groups`, `/api/friends`, `/api/friends/suggestions`
 *   with an 8-second focus-throttle (`lastLoadRef`) to avoid redundant reloads on quick tab switches.
 * - `handleSearch(text)` / `runSearch(text)`: Debounced (220ms) user search via `GET /api/friends/search`.
 * - `handleQrScanned(rawData)`: Parses `friendspace://add/<username>`, `circlespace://add/<username>`, numeric `#ID`,
 *   `@username`, or invite codes (`POST /api/friends/invite/:code`).
 * - `handlePfpTap` / `handlePfpHold`: Opens visible stories (with private-account guard) or long-press avatar lightbox.
 *
 * User Flow:
 * Segment switcher toggles Direct Chats | Groups (with Free 7-group cap & streak badges) | Add Friend (search, QR, requests, mutuals).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  ScrollView,
  TextInput,
  Alert,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ScreenBackground from '../components/ScreenBackground';
import Avatar from '../components/Avatar';
import UserProfileModal from '../components/UserProfileModal';
import AvatarPreviewModal from '../components/AvatarPreviewModal';
import StoryViewerModal from '../components/StoryViewerModal';
import QRScannerModal from '../components/QRScannerModal';
import SwipeTabWrapper from '../components/SwipeTabWrapper';

/**
 * Main Messages tab screen with segmented navigation between Direct Chats, Groups, and Friend Discovery.
 * @param {object} props
 * @param {object} props.navigation - React Navigation tab/stack controller.
 * @param {object} props.route - Route params optionally specifying `initialTab` (`'direct' | 'groups' | 'add'`).
 */
export default function ChatsScreen({ navigation, route }) {
  const { token, user, pendingRequests, fetchNotifications } = useAuth();
  const { theme } = useTheme();
  const [segment, setSegment] = useState(route.params?.initialTab || 'direct');

  // Conversation, group, friend request, and search/modal states
  const [dms, setDms] = useState([]);
  const [groups, setGroups] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [incoming, setIncoming] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [inspectUserId, setInspectUserId] = useState(null);
  const [pfpPreviewUser, setPfpPreviewUser] = useState(null);
  const [storyViewerUser, setStoryViewerUser] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Throttle timer for focus reloads and debounce timer for live user search
  const lastLoadRef = useRef(0);
  const searchTimerRef = useRef(null);

  // Respect navigation deep-links that jump directly to a specific segment (e.g. Add Friend)
  useEffect(() => {
    if (route.params?.initialTab) {
      setSegment(route.params.initialTab);
    }
  }, [route.params?.initialTab]);

  /**
   * Loads DM conversations, groups, incoming requests, and mutual suggestions in parallel.
   * Skips reload if called within 8 seconds unless `force === true`.
   */
  const loadAll = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && lastLoadRef.current > 0 && now - lastLoadRef.current < 8000) {
      return;
    }
    lastLoadRef.current = now;
    try {
      const [dmData, grpData, frData, sugData] = await Promise.all([
        apiFetch('/api/dm/conversations', { token }),
        apiFetch('/api/groups', { token }),
        apiFetch('/api/friends', { token }),
        apiFetch('/api/friends/suggestions', { token }),
      ]);
      setDms(dmData.conversations || []);
      setGroups(grpData.groups || []);
      setIncoming(frData.incomingRequests || []);
      setSuggestions(sugData.suggestions || []);
    } catch (err) {
      console.log('Load messages error:', err.message);
    }
  }, [token]);

  // Refresh data whenever the Messages tab gains focus
  useFocusEffect(
    useCallback(() => {
      loadAll(false);
    }, [loadAll])
  );

  /**
   * Pull-to-refresh handler forcing a fresh server sync plus unread notification badge update.
   */
  async function onRefresh() {
    setRefreshing(true);
    await loadAll(true);
    fetchNotifications(token);
    setRefreshing(false);
  }

  /**
   * Long-press on an avatar opens the fullscreen PFP preview modal (allowed even for private accounts).
   */
  function handlePfpHold(person) {
    if (!person) return;
    setPfpPreviewUser(person);
  }

  /**
   * Tap on an avatar opens their active story if visible, enforces private-account story protection,
   * or falls back to opening `UserProfileModal`.
   */
  async function handlePfpTap(person) {
    if (!person) return;
    if (person.hasVisibleStory) {
      try {
        const data = await apiFetch(`/api/friends/user/${person.id}`, { token });
        const u = data.user;
        if (u?.canViewContent && u?.stories?.length > 0) {
          setStoryViewerUser({
            userId: u.id,
            name: u.name,
            username: u.username,
            avatar_color: u.avatar_color,
            avatar_url: u.avatar_url,
            items: u.stories,
          });
          return;
        }
      } catch (err) {
        Alert.alert('Story', err.message);
        return;
      }
    }
    if (Number(person.is_public) === 0 && person.relationStatus !== 'friends') {
      Alert.alert(
        'Private Account',
        "You can't view their story without following. Hold their PFP to see their profile photo."
      );
      return;
    }
    setInspectUserId(person.id);
  }

  /**
   * Queries `GET /api/friends/search` for matching accounts by name, @username, or #ID.
   */
  async function runSearch(text) {
    const trimmed = text.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearching(false);
      setSearchError('');
      return;
    }
    setSearching(true);
    setSearchError('');
    try {
      const data = await apiFetch(`/api/friends/search?q=${encodeURIComponent(trimmed)}`, { token });
      setSearchResults(data.users || []);
    } catch (err) {
      setSearchError(err.message || 'Search failed');
    } finally {
      setSearching(false);
    }
  }

  /**
   * Debounces search input (220ms) so typing smoothly queries the server without spamming requests.
   */
  function handleSearch(text) {
    setSearchQuery(text);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    if (!text.trim()) {
      setSearchResults([]);
      setSearching(false);
      setSearchError('');
      return;
    }
    setSearching(true);
    searchTimerRef.current = setTimeout(() => {
      runSearch(text);
    }, 220);
  }

  /**
   * Parses scanned QR payloads across 4 supported formats:
   * 1) `circlespace://add/` or `friendspace://add/` URLs
   * 2) Numeric `#ID`
   * 3) `@username` handle
   * 4) Shareable invite code (with username fallback)
   */
  async function handleQrScanned(rawData) {
    setScannerOpen(false);
    try {
      const clean = String(rawData || '').trim();
      if (!clean) return;

      // 1) Profile deep link: circlespace://add/<username> or friendspace://add/<username> or URL /add/<username>
      const addMatch = clean.match(/(?:circlespace|friendspace):\/\/add\/([^/?#\s]+)|\/add\/([^/?#\s]+)/i);
      if (addMatch) {
        const uname = decodeURIComponent((addMatch[1] || addMatch[2] || '').replace(/^@/, '')).trim();
        const data = await apiFetch(`/api/friends/by-username/${encodeURIComponent(uname)}`, { token });
        if (data.user?.id) {
          setInspectUserId(data.user.id);
          return;
        }
      }

      // 2) Numeric User ID (#12 or 12)
      if (/^#?\d+$/.test(clean)) {
        const uid = clean.replace('#', '');
        setInspectUserId(Number(uid));
        return;
      }

      // 3) Explicit @username
      if (clean.startsWith('@')) {
        const uname = clean.slice(1).trim();
        const data = await apiFetch(`/api/friends/by-username/${encodeURIComponent(uname)}`, { token });
        if (data.user?.id) {
          setInspectUserId(data.user.id);
          return;
        }
      }

      // 4) Try invite code first, then fallback to username lookup
      const code = clean.includes('/') ? clean.split('/').pop().trim() : clean;
      try {
        const res = await apiFetch(`/api/friends/invite/${encodeURIComponent(code)}`, {
          method: 'POST',
          token,
        });
        Alert.alert('Connected!', res.message);
        loadAll(true);
        if (res.friend?.id) setInspectUserId(res.friend.id);
      } catch {
        const data = await apiFetch(`/api/friends/by-username/${encodeURIComponent(code)}`, { token });
        if (data.user?.id) {
          setInspectUserId(data.user.id);
        }
      }
    } catch (err) {
      Alert.alert('QR / Code Error', err.message || 'Could not recognize this QR code or ID.');
    }
  }

  /**
   * Sends a follow/friend request to `targetUserId` and refreshes search results & badges.
   */
  async function sendRequest(targetUserId) {
    try {
      const data = await apiFetch('/api/friends/request', {
        method: 'POST',
        token,
        body: { targetUserId },
      });
      Alert.alert('Updated', data.message);
      if (searchQuery.trim()) runSearch(searchQuery);
      loadAll(true);
      fetchNotifications(token);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Accepts or rejects an incoming friend request (`friendshipId`) and updates badges.
   */
  async function respondRequest(friendshipId, action) {
    try {
      await apiFetch('/api/friends/respond', {
        method: 'POST',
        token,
        body: { friendshipId, action },
      });
      loadAll(true);
      fetchNotifications(token);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  return (
    <ScreenBackground>
      <SwipeTabWrapper prevTab="Camera" nextTab="Profile" navigation={navigation}>
        {/* Top Segmented Control: Direct | Groups | Add Friend */}
        <View style={[styles.switchBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={[styles.segmentWrap, { backgroundColor: theme.surfaceMuted }]}>
          {[
            { id: 'direct', label: `Direct (${dms.length})`, icon: 'person-outline' },
            { id: 'groups', label: `Groups (${groups.length})`, icon: 'people-outline' },
            {
              id: 'add',
              label: pendingRequests.length > 0 ? `Friends (${pendingRequests.length})` : 'Add Friend',
              icon: 'person-add-outline',
            },
          ].map((tab) => {
            const active = segment === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.segmentBtn, active && { backgroundColor: theme.surface }]}
                onPress={() => setSegment(tab.id)}
              >
                <Ionicons name={tab.icon} size={14} color={active ? theme.accent : theme.textMuted} />
                <Text
                  style={[styles.segmentText, { color: active ? theme.ink : theme.textMuted }]}
                  numberOfLines={1}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* DIRECT */}
      {segment === 'direct' && (
        <FlatList
          data={dms}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 14, paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="chatbubble-ellipses-outline" size={38} color={theme.placeholder} />
              <Text style={[styles.emptyTitle, { color: theme.ink }]}>No direct messages yet</Text>
              <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                Connect via @username or QR code in Add Friend to start messaging!
              </Text>
              <TouchableOpacity
                style={[styles.ctaBtn, { backgroundColor: theme.primary }]}
                onPress={() => setSegment('add')}
              >
                <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Find Friends</Text>
              </TouchableOpacity>
            </View>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.chatRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() => navigation.navigate('DirectChat', { friend: item })}
            >
              <Avatar name={item.name} avatarUrl={item.avatar_url} color={item.avatar_color} size={48} />
              <View style={{ flex: 1 }}>
                <View style={styles.rowTop}>
                  <Text style={[styles.rowTitle, { color: theme.ink }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                  {item.unread_count > 0 && (
                    <View style={[styles.unreadPill, { backgroundColor: theme.accent }]}>
                      <Text style={styles.unreadPillText}>{item.unread_count}</Text>
                    </View>
                  )}
                  {!item.isFriend && (
                    <Text style={{ color: theme.warning, fontSize: 10, fontWeight: '700' }}>INTRO</Text>
                  )}
                </View>
                <Text style={[styles.rowSub, { color: theme.textMuted }]} numberOfLines={1}>
                  {item.last_message
                    ? `${item.last_sender_id === user.id ? 'You: ' : ''}${item.last_message}`
                    : `@${item.username} • Tap to message`}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.placeholder} />
            </TouchableOpacity>
          )}
        />
      )}

      {/* GROUPS */}
      {segment === 'groups' && (
        <View style={{ flex: 1 }}>
          <View style={styles.groupBarHeader}>
            <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '600' }}>
              {user?.subscription_tier === 'pro'
                ? 'Pro • Unlimited Groups'
                : `Free • ${groups.length}/7 groups`}
            </Text>
            <TouchableOpacity
              style={[styles.newGrpBtn, { backgroundColor: theme.primary }]}
              onPress={() => navigation.navigate('CreateGroup')}
            >
              <Ionicons name="add" size={16} color={theme.primaryText || '#fff'} />
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700', fontSize: 12 }}>
                New Group
              </Text>
            </TouchableOpacity>
          </View>

          <FlatList
            data={groups}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: 28 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
            ListEmptyComponent={
              <View style={styles.emptyBox}>
                <Ionicons name="people-outline" size={38} color={theme.placeholder} />
                <Text style={[styles.emptyTitle, { color: theme.ink }]}>No groups yet</Text>
                <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                  Create separate groups for school, college, or trips — up to 7 free!
                </Text>
                <TouchableOpacity
                  style={[styles.ctaBtn, { backgroundColor: theme.primary }]}
                  onPress={() => navigation.navigate('CreateGroup')}
                >
                  <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>Create Group</Text>
                </TouchableOpacity>
              </View>
            }
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[styles.chatRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                onPress={() => navigation.navigate('GroupDetail', { groupId: item.id, groupName: item.name })}
              >
                <Avatar
                  name={item.name}
                  avatarUrl={item.avatar_url}
                  color={theme.accent}
                  size={48}
                  borderRadius={14}
                />
                <View style={{ flex: 1 }}>
                  <View style={styles.rowTop}>
                    <Text style={[styles.rowTitle, { color: theme.ink }]} numberOfLines={1}>
                      {item.name}
                    </Text>
                    {item.unread_count > 0 && (
                      <View style={[styles.unreadPill, { backgroundColor: theme.accent }]}>
                        <Text style={styles.unreadPillText}>{item.unread_count}</Text>
                      </View>
                    )}
                    {item.streak_count > 0 && (
                      <View style={[styles.streakPill, { backgroundColor: theme.warningSoft }]}>
                        <Text style={{ color: theme.warning, fontSize: 10, fontWeight: '800' }}>
                          🔥 {item.streak_count}d
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text style={[styles.rowSub, { color: theme.textMuted }]} numberOfLines={1}>
                    {item.last_message
                      ? item.last_message_type === 'voice'
                        ? 'Voice message'
                        : item.last_message
                      : `${item.category} • ${item.member_count} members • ${item.photo_count} photos`}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={theme.placeholder} />
              </TouchableOpacity>
            )}
          />
        </View>
      )}

      {/* ADD FRIEND: Search Username + Scan QR */}
      {segment === 'add' && (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
        >
          <View style={styles.addTopRow}>
            <View style={[styles.searchWrap, { flex: 1, marginBottom: 0, backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Ionicons name="search" size={18} color={theme.textMuted} />
              <TextInput
                style={[styles.searchInput, { color: theme.ink }]}
                placeholder="Search @username, name, #ID, or code..."
                placeholderTextColor={theme.placeholder}
                autoCapitalize="none"
                value={searchQuery}
                onChangeText={handleSearch}
              />
              {!!searchQuery && (
                <TouchableOpacity onPress={() => handleSearch('')}>
                  <Ionicons name="close-circle" size={18} color={theme.placeholder} />
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              style={[styles.qrScanBtn, { backgroundColor: theme.primary }]}
              onPress={() => setScannerOpen(true)}
            >
              <Ionicons name="qr-code-outline" size={20} color={theme.primaryText || '#fff'} />
            </TouchableOpacity>
          </View>

          {searching && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <ActivityIndicator size="small" color={theme.accent} />
              <Text style={{ color: theme.textMuted, fontSize: 12 }}>Searching...</Text>
            </View>
          )}

          {!!searchError && (
            <Text style={{ color: theme.danger || '#EF4444', fontSize: 12, marginBottom: 10 }}>
              {searchError}
            </Text>
          )}

          {!searching && !searchError && searchQuery.trim().length > 0 && searchResults.length === 0 && (
            <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border, marginBottom: 10 }]}>
              <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 13 }}>No user found</Text>
              <Text style={{ color: theme.textMuted, fontSize: 12, textAlign: 'center' }}>
                No account matched "{searchQuery.trim()}" on the connected server. Check spelling or make sure both devices use the same server.
              </Text>
            </View>
          )}

          {searchResults.map((item) => (
            <TouchableOpacity
              key={item.id}
              style={[styles.chatRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() => setInspectUserId(item.id)}
            >
              <TouchableOpacity
                onPress={() => handlePfpTap(item)}
                onLongPress={() => handlePfpHold(item)}
                delayLongPress={240}
                style={[
                  styles.avatarRingWrap,
                  item.hasVisibleStory && { borderColor: theme.accent, borderWidth: 2.5, padding: 2 },
                ]}
              >
                <Avatar name={item.name} avatarUrl={item.avatar_url} color={item.avatar_color} size={42} />
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: theme.ink }]}>{item.name}</Text>
                <Text style={[styles.rowSub, { color: theme.textMuted }]}>
                  @{item.username} · #{item.id} · {Number(item.is_public) === 0 ? 'Private' : 'Public'}
                </Text>
              </View>
              {(item.relationStatus === 'none' || item.relationStatus === 'follows_you') && (
                <TouchableOpacity
                  style={[styles.addBtn, { backgroundColor: theme.accent }]}
                  onPress={() => sendRequest(item.id)}
                >
                  <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>
                    {item.relationStatus === 'follows_you' ? 'Follow Back' : Number(item.is_public) === 0 ? 'Request' : 'Follow'}
                  </Text>
                </TouchableOpacity>
              )}
              {item.relationStatus === 'sent' && (
                <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '600' }}>Requested</Text>
              )}
              {item.relationStatus === 'received' && item.friendshipId && (
                <TouchableOpacity
                  style={[styles.addBtn, { backgroundColor: theme.accent }]}
                  onPress={() => respondRequest(item.friendshipId, 'accept')}
                >
                  <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Accept</Text>
                </TouchableOpacity>
              )}
              {item.relationStatus === 'following' && (
                <Text style={{ color: theme.accentText || theme.accent, fontSize: 12, fontWeight: '700' }}>Following</Text>
              )}
              {item.relationStatus === 'friends' && (
                <Text style={{ color: theme.success, fontSize: 12, fontWeight: '700' }}>Friends</Text>
              )}
            </TouchableOpacity>
          ))}

          {incoming.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>
                Friend Requests ({incoming.length})
              </Text>
              {incoming.map((req) => (
                <TouchableOpacity
                  key={req.friendship_id}
                  style={[styles.chatRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                  onPress={() => setInspectUserId(req.id)}
                >
                  <Avatar name={req.name} avatarUrl={req.avatar_url} color={req.avatar_color} size={42} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.rowTitle, { color: theme.ink }]}>{req.name}</Text>
                    <Text style={[styles.rowSub, { color: theme.textMuted }]}>@{req.username}</Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.acceptBtn, { backgroundColor: theme.accent }]}
                    onPress={() => respondRequest(req.friendship_id, 'accept')}
                  >
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Accept</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.rejectBtn, { backgroundColor: theme.surfaceMuted }]}
                    onPress={() => respondRequest(req.friendship_id, 'reject')}
                  >
                    <Ionicons name="close" size={16} color={theme.textMuted} />
                  </TouchableOpacity>
                </TouchableOpacity>
              ))}
            </>
          )}

          <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>
            Suggested & Mutual People ({suggestions.length})
          </Text>
          {suggestions.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Ionicons name="people-outline" size={28} color={theme.placeholder} />
              <Text style={{ color: theme.textMuted, textAlign: 'center', fontSize: 13 }}>
                No new suggestions right now — search @username or scan QR above!
              </Text>
            </View>
          ) : (
            suggestions.map((s) => (
              <TouchableOpacity
                key={s.id}
                style={[styles.chatRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                onPress={() => setInspectUserId(s.id)}
              >
                <TouchableOpacity
                  onPress={() => handlePfpTap(s)}
                  onLongPress={() => handlePfpHold(s)}
                  delayLongPress={240}
                  style={[
                    styles.avatarRingWrap,
                    s.hasVisibleStory && { borderColor: theme.accent, borderWidth: 2.5, padding: 2 },
                  ]}
                >
                  <Avatar name={s.name} avatarUrl={s.avatar_url} color={s.avatar_color} size={42} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.rowTitle, { color: theme.ink }]}>{s.name}</Text>
                  <Text style={[styles.rowSub, { color: theme.textMuted }]} numberOfLines={1}>
                    @{s.username} · {Number(s.is_public) === 0 ? 'Private' : 'Public'} ·{' '}
                    {s.mutual_count > 0
                      ? `${s.mutual_count} mutual friend${s.mutual_count > 1 ? 's' : ''}`
                      : 'Suggested for you'}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.addBtn, { backgroundColor: theme.accent }]}
                  onPress={() => sendRequest(s.id)}
                >
                  <Text style={{ color: '#fff', fontWeight: '700', fontSize: 12 }}>Add</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}

      {/* Modals: QR Code Scanner, User Profile Inspector, PFP Lightbox, Story Viewer */}
      <QRScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={handleQrScanned}
      />

      <UserProfileModal
        userId={inspectUserId}
        visible={Boolean(inspectUserId)}
        onClose={() => setInspectUserId(null)}
        onChanged={() => {
          loadAll(true);
          if (searchQuery.trim()) runSearch(searchQuery);
        }}
        onMessagePress={(friend) => navigation.navigate('DirectChat', { friend })}
      />

      <AvatarPreviewModal
        visible={Boolean(pfpPreviewUser)}
        user={pfpPreviewUser}
        onClose={() => setPfpPreviewUser(null)}
      />

      <StoryViewerModal
        storyUser={storyViewerUser}
        visible={Boolean(storyViewerUser)}
        onClose={() => setStoryViewerUser(null)}
      />
      </SwipeTabWrapper>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  switchBar: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1 },
  segmentWrap: { flexDirection: 'row', borderRadius: 11, padding: 3 },
  segmentBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingVertical: 9, borderRadius: 9 },
  segmentText: { fontSize: 12, fontWeight: '700' },
  groupBarHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  newGrpBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18 },
  chatRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: 15, borderWidth: 1, marginBottom: 9 },
  avatarRingWrap: { borderRadius: 28 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowTitle: { fontSize: 15, fontWeight: '700', flex: 1 },
  unreadPill: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadPillText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  streakPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  rowSub: { fontSize: 12, marginTop: 2 },
  emptyBox: { alignItems: 'center', marginTop: 48, paddingHorizontal: 28, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  emptySub: { textAlign: 'center', fontSize: 13, lineHeight: 19 },
  ctaBtn: { marginTop: 10, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 11 },
  addTopRow: { flexDirection: 'row', gap: 10, alignItems: 'center', marginBottom: 12 },
  searchWrap: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, paddingHorizontal: 12, borderWidth: 1 },
  searchInput: { flex: 1, paddingVertical: 11, paddingLeft: 8, fontSize: 14 },
  qrScanBtn: { width: 46, height: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 12, marginBottom: 8 },
  addBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9 },
  acceptBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  rejectBtn: { padding: 7, borderRadius: 8 },
  emptyCard: { borderRadius: 14, padding: 22, alignItems: 'center', borderWidth: 1, gap: 8 },
});
