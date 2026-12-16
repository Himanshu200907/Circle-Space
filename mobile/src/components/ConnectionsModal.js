// HINGLISH SUMMARY (FE-A): Profile ke Followers ya Following par tap karne par ye list khulti hai — yahan se pending requests Accept/Reject, Unfollow ya Remove Follower kar sakte hain.

/**
 * @file ConnectionsModal.js
 * @description Full-screen Followers / Following / Follow Requests modal for inspecting and managing social graph connections.
 *
 * Layer / Owner: Mobile Social / Graph Management UI (`src/components`)
 * Key Symbols:
 *   - `ConnectionsModal` (default export) — Tabbed modal (`followers` | `following`) supporting incoming/outgoing request management, follower removal, unfollowing, and profile drill-down.
 *
 * Data / Render Flow:
 *   1. Opens on `initialTab` and calls `GET /api/friends/user/:id/connections`.
 *   2. Enforces backend `canView` privacy gate: displays a lock screen if inspecting an unfollowed private account.
 *   3. When `isOwn` is true, renders `pendingIncoming` (Accept/Reject) in the Followers tab and `pendingOutgoing` (Cancel) in the Following tab, plus Remove/Unfollow controls with confirmation prompts.
 *   4. Tapping any user row closes this modal and triggers `onSelectUser(id)` so the parent opens or navigates to that user's profile; long-pressing an avatar opens `AvatarPreviewModal`.
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Avatar from './Avatar';
import AvatarPreviewModal from './AvatarPreviewModal';

/**
 * Displays followers, following, and (for the logged-in user) pending follow requests.
 * @param {object} props
 * @param {boolean} props.visible - Controls modal visibility.
 * @param {number|string|null} props.userId - Target user ID whose connections are queried.
 * @param {string} [props.userName] - Display name shown in header when viewing someone else's connections.
 * @param {'followers'|'following'} [props.initialTab='followers'] - Tab selected when modal opens.
 * @param {() => void} props.onClose - Closes the modal.
 * @param {(userId: number) => void} [props.onSelectUser] - Invoked when tapping a listed user row.
 * @param {() => void} [props.onChanged] - Invoked after any follow/unfollow/remove/request mutation succeeds.
 * @returns {JSX.Element}
 */
export default function ConnectionsModal({
  visible,
  userId,
  userName,
  initialTab = 'followers',
  onClose,
  onSelectUser,
  onChanged,
}) {
  const { user, token } = useAuth();
  const { theme } = useTheme();
  const [tab, setTab] = useState(initialTab);
  const [loading, setLoading] = useState(false);
  const [canView, setCanView] = useState(true);
  const [followers, setFollowers] = useState([]);
  const [following, setFollowing] = useState([]);
  const [pendingIncoming, setPendingIncoming] = useState([]);
  const [pendingOutgoing, setPendingOutgoing] = useState([]);
  // Holds user object for long-press full-size avatar preview
  const [pfpPreviewUser, setPfpPreviewUser] = useState(null);

  // Determines whether management actions (accept/reject/remove/cancel) are unlocked
  const isOwn = Number(userId) === Number(user?.id);

  // Fetch privacy-aware followers/following lists and pending requests from backend
  const loadConnections = useCallback(async () => {
    if (!userId || !token) return;
    setLoading(true);
    try {
      const data = await apiFetch(`/api/friends/user/${userId}/connections`, { token });
      setCanView(Boolean(data.canView));
      setFollowers(data.followers || []);
      setFollowing(data.following || []);
      setPendingIncoming(data.pendingIncoming || []);
      setPendingOutgoing(data.pendingOutgoing || []);
    } catch (err) {
      Alert.alert('Error', err.message);
    } finally {
      setLoading(false);
    }
  }, [userId, token]);

  // Reset active tab to caller's requested tab and refresh data each time modal becomes visible
  useEffect(() => {
    if (visible) {
      setTab(initialTab || 'followers');
      loadConnections();
    }
  }, [visible, initialTab, loadConnections]);

  /**
   * Accepts or rejects an incoming follow/friend request.
   * @param {number} friendshipId - Row ID in `friendships` table.
   * @param {'accept'|'reject'} action - Resolution action sent to backend.
   */
  async function handleRespond(friendshipId, action) {
    try {
      await apiFetch('/api/friends/respond', {
        method: 'POST',
        token,
        body: { friendshipId, action },
      });
      await loadConnections();
      onChanged?.();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Prompts for confirmation before removing a follower or unfollowing a user.
   * @param {object} targetUser - User row being removed or unfollowed.
   */
  async function handleRemoveOrUnfollow(targetUser) {
    const label = tab === 'followers' ? 'Remove Follower' : 'Unfollow';
    Alert.alert(
      label,
      `${tab === 'followers' ? 'Remove' : 'Unfollow'} @${targetUser.username}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: label,
          style: 'destructive',
          onPress: async () => {
            try {
              const mode = tab === 'followers' ? 'remove_follower' : 'unfollow';
              await apiFetch(`/api/friends/${targetUser.id}?mode=${mode}`, { method: 'DELETE', token });
              await loadConnections();
              onChanged?.();
            } catch (err) {
              Alert.alert('Error', err.message);
            }
          },
        },
      ]
    );
  }

  /**
   * Cancels an outgoing pending follow/friend request initiated by the current user.
   * @param {object} targetUser - Recipient user of the pending request.
   */
  async function handleCancelRequest(targetUser) {
    try {
      await apiFetch(`/api/friends/${targetUser.id}`, { method: 'DELETE', token });
      await loadConnections();
      onChanged?.();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  /**
   * Sends a follow request to another user directly from someone else's connections list.
   * @param {object} targetUser - User row to follow.
   */
  async function handleFollow(targetUser) {
    try {
      await apiFetch('/api/friends/request', {
        method: 'POST',
        token,
        body: { targetUserId: targetUser.id },
      });
      await loadConnections();
      onChanged?.();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  const activeList = tab === 'followers' ? followers : following;

  return (
    <Modal visible={visible} transparent={false} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={['top', 'bottom']}>
        {/* Header Bar */}
        <View style={[styles.topBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
          <TouchableOpacity onPress={onClose} style={{ padding: 6 }}>
            <Ionicons name="arrow-back" size={23} color={theme.ink} />
          </TouchableOpacity>
          <Text style={[styles.topTitle, { color: theme.ink }]} numberOfLines={1}>
            {isOwn ? 'My Connections' : userName || 'Connections'}
          </Text>
          <View style={{ width: 35 }} />
        </View>

        {/* Followers / Following Segmented Tabs */}
        <View style={[styles.tabRow, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
          <TouchableOpacity
            style={[styles.tabBtn, tab === 'followers' && { borderBottomColor: theme.accent, borderBottomWidth: 2.5 }]}
            onPress={() => setTab('followers')}
          >
            <Text style={[styles.tabText, { color: tab === 'followers' ? theme.ink : theme.textMuted }]}>
              Followers ({followers.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, tab === 'following' && { borderBottomColor: theme.accent, borderBottomWidth: 2.5 }]}
            onPress={() => setTab('following')}
          >
            <Text style={[styles.tabText, { color: tab === 'following' ? theme.ink : theme.textMuted }]}>
              Following ({following.length})
            </Text>
          </TouchableOpacity>
        </View>

        {/* Loading, Private Lock State, or Scrollable Connection Lists */}
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={theme.accent} />
          </View>
        ) : !canView ? (
          <View style={styles.center}>
            <Ionicons name="lock-closed-outline" size={44} color={theme.placeholder} />
            <Text style={[styles.emptyTitle, { color: theme.ink }]}>Private Account</Text>
            <Text style={[styles.emptySub, { color: theme.textMuted }]}>
              Follow this user to see their genuine followers and following list.
            </Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 32 }}>
            {/* Incoming Follow Requests (only shown on own account's Followers tab) */}
            {isOwn && tab === 'followers' && pendingIncoming.length > 0 && (
              <View style={{ marginBottom: 14 }}>
                <Text style={[styles.sectionLabel, { color: theme.inkSoft }]}>
                  Follow Requests ({pendingIncoming.length})
                </Text>
                {pendingIncoming.map((reqItem) => (
                  <TouchableOpacity
                    key={`inc_${reqItem.friendship_id}`}
                    style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}
                    onPress={() => {
                      onClose();
                      onSelectUser?.(reqItem.id);
                    }}
                  >
                    <TouchableOpacity onLongPress={() => setPfpPreviewUser(reqItem)}>
                      <Avatar
                        name={reqItem.name}
                        avatarUrl={reqItem.avatar_url}
                        color={reqItem.avatar_color}
                        size={42}
                      />
                    </TouchableOpacity>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.name, { color: theme.ink }]}>{reqItem.name}</Text>
                      <Text style={[styles.handle, { color: theme.textMuted }]}>@{reqItem.username}</Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: theme.accent }]}
                      onPress={() => handleRespond(reqItem.friendship_id, 'accept')}
                    >
                      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Accept</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: theme.surfaceMuted }]}
                      onPress={() => handleRespond(reqItem.friendship_id, 'reject')}
                    >
                      <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700' }}>Reject</Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* Primary Followers or Following List */}
            {activeList.length === 0 ? (
              <View style={styles.centerEmpty}>
                <Ionicons name="people-outline" size={38} color={theme.placeholder} />
                <Text style={[styles.emptyTitle, { color: theme.ink }]}>
                  {tab === 'followers' ? 'No Followers Yet' : 'Not Following Anyone Yet'}
                </Text>
                <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                  {isOwn
                    ? 'Search @usernames or accept friend requests to grow your circle!'
                    : 'Only genuine accepted connections appear here.'}
                </Text>
              </View>
            ) : (
              activeList.map((person) => (
                <TouchableOpacity
                  key={`${tab}_${person.id}`}
                  style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}
                  onPress={() => {
                    if (person.id === user?.id) return;
                    onClose();
                    onSelectUser?.(person.id);
                  }}
                >
                  <TouchableOpacity onLongPress={() => setPfpPreviewUser(person)}>
                    <Avatar
                      name={person.name}
                      avatarUrl={person.avatar_url}
                      color={person.avatar_color}
                      size={44}
                    />
                  </TouchableOpacity>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.name, { color: theme.ink }]}>
                      {person.name}
                      {person.id === user?.id ? ' (You)' : ''}
                    </Text>
                    <Text style={[styles.handle, { color: theme.textMuted }]} numberOfLines={1}>
                      @{person.username} · {Number(person.is_public) === 0 ? 'Private' : 'Public'}
                    </Text>
                  </View>

                  {isOwn ? (
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: theme.surfaceMuted }]}
                      onPress={() => handleRemoveOrUnfollow(person)}
                    >
                      <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>
                        {tab === 'followers' ? 'Remove' : 'Unfollow'}
                      </Text>
                    </TouchableOpacity>
                  ) : person.relationStatus === 'none' ? (
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: theme.accent }]}
                      onPress={() => handleFollow(person)}
                    >
                      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700' }}>Follow</Text>
                    </TouchableOpacity>
                  ) : person.relationStatus === 'sent' ? (
                    <View style={[styles.smallBtn, { backgroundColor: theme.surfaceMuted }]}>
                      <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700' }}>Requested</Text>
                    </View>
                  ) : person.relationStatus === 'friends' ? (
                    <View style={[styles.smallBtn, { backgroundColor: theme.surfaceMuted }]}>
                      <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '700' }}>Following</Text>
                    </View>
                  ) : null}
                </TouchableOpacity>
              ))
            )}

            {/* Outgoing Pending Requests (only shown on own account's Following tab) */}
            {isOwn && tab === 'following' && pendingOutgoing.length > 0 && (
              <View style={{ marginTop: 14 }}>
                <Text style={[styles.sectionLabel, { color: theme.inkSoft }]}>
                  Requested ({pendingOutgoing.length})
                </Text>
                {pendingOutgoing.map((sentItem) => (
                  <TouchableOpacity
                    key={`out_${sentItem.friendship_id}`}
                    style={[styles.row, { backgroundColor: theme.surface, borderColor: theme.border }]}
                    onPress={() => {
                      onClose();
                      onSelectUser?.(sentItem.id);
                    }}
                  >
                    <TouchableOpacity onLongPress={() => setPfpPreviewUser(sentItem)}>
                      <Avatar
                        name={sentItem.name}
                        avatarUrl={sentItem.avatar_url}
                        color={sentItem.avatar_color}
                        size={42}
                      />
                    </TouchableOpacity>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.name, { color: theme.ink }]}>{sentItem.name}</Text>
                      <Text style={[styles.handle, { color: theme.textMuted }]}>@{sentItem.username}</Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.smallBtn, { backgroundColor: theme.surfaceMuted }]}
                      onPress={() => handleCancelRequest(sentItem)}
                    >
                      <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '700' }}>Cancel</Text>
                    </TouchableOpacity>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </ScrollView>
        )}

        {/* Long-press Profile Photo Preview Modal */}
        <AvatarPreviewModal
          visible={Boolean(pfpPreviewUser)}
          user={pfpPreviewUser}
          onClose={() => setPfpPreviewUser(null)}
        />
      </SafeAreaView>
    </Modal>
  );
}

/**
 * Layout, tab bar, connection card, and empty/locked state styles.
 */
const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  topTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800' },
  tabRow: { flexDirection: 'row', borderBottomWidth: 1 },
  tabBtn: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  tabText: { fontSize: 13, fontWeight: '800' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30, gap: 8 },
  centerEmpty: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 28, gap: 8 },
  emptyTitle: { fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptySub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  sectionLabel: { fontSize: 12, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
  },
  name: { fontSize: 14, fontWeight: '800' },
  handle: { fontSize: 12, marginTop: 2 },
  smallBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9 },
});
