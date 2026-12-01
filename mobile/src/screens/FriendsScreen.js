import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Share,
  Alert,
  RefreshControl,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ScreenBackground from '../components/ScreenBackground';
import Avatar from '../components/Avatar';
import UserProfileModal from '../components/UserProfileModal';

export default function FriendsScreen({ navigation }) {
  const { user, token, fetchNotifications } = useAuth();
  const { theme } = useTheme();
  const [friends, setFriends] = useState([]);
  const [incoming, setIncoming] = useState([]);
  const [outgoing, setOutgoing] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const [inspectUserId, setInspectUserId] = useState(null);

  const loadFriends = useCallback(async () => {
    try {
      const data = await apiFetch('/api/friends', { token });
      setFriends(data.friends || []);
      setIncoming(data.incomingRequests || []);
      setOutgoing(data.outgoingRequests || []);
      fetchNotifications(token);
    } catch (err) {
      console.log('Load friends error:', err.message);
    }
  }, [token, fetchNotifications]);

  useFocusEffect(
    useCallback(() => {
      loadFriends();
    }, [loadFriends])
  );

  async function onRefresh() {
    setRefreshing(true);
    await loadFriends();
    setRefreshing(false);
  }

  async function handleShareInvite() {
    const message = `Add me on CircleSpace! Search @${user.username} or use my invite code: ${user.invite_code}`;
    await Share.share({ message });
  }

  async function handleJoinByCode() {
    const code = inviteCodeInput.trim();
    if (!code) return;
    try {
      const cleanCode = code.includes('/') ? code.split('/').pop() : code;
      const data = await apiFetch(`/api/friends/invite/${cleanCode}`, {
        method: 'POST',
        token,
      });
      Alert.alert('Connected', data.message);
      setInviteCodeInput('');
      loadFriends();
    } catch (err) {
      Alert.alert('Invalid Code', err.message);
    }
  }

  async function handleSearch(text) {
    setSearchQuery(text);
    if (!text.trim()) {
      setSearchResults([]);
      return;
    }
    try {
      const data = await apiFetch(`/api/friends/search?q=${encodeURIComponent(text)}`, { token });
      setSearchResults(data.users || []);
    } catch (err) {
      console.log('Search error:', err.message);
    }
  }

  async function sendRequest(targetUserId) {
    try {
      const data = await apiFetch('/api/friends/request', {
        method: 'POST',
        token,
        body: { targetUserId },
      });
      Alert.alert('Request Sent', data.message);
      handleSearch(searchQuery);
      loadFriends();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  async function respondRequest(friendshipId, action) {
    try {
      await apiFetch('/api/friends/respond', {
        method: 'POST',
        token,
        body: { friendshipId, action },
      });
      loadFriends();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  return (
    <ScreenBackground>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
      >
        {incoming.length > 0 && (
          <View style={[styles.notifBanner, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}>
            <Ionicons name="notifications" size={18} color={theme.accentText} />
            <Text style={[styles.notifText, { color: theme.accentText }]}>
              You have {incoming.length} new friend {incoming.length === 1 ? 'request' : 'requests'}!
            </Text>
          </View>
        )}

        {/* Search Friends in App */}
        <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>Find Friends by Name or Username</Text>
        <View style={[styles.searchWrap, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Ionicons name="search" size={18} color={theme.textMuted} />
          <TextInput
            style={[styles.searchInput, { color: theme.ink }]}
            placeholder="Tap a result to view their profile & bio..."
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

        {searchResults.map((item) => (
          <TouchableOpacity
            key={item.id}
            style={[styles.userRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
            onPress={() => setInspectUserId(item.id)}
          >
            <Avatar name={item.name} avatarUrl={item.avatar_url} color={item.avatar_color} size={42} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.userName, { color: theme.ink }]}>{item.name}</Text>
              <Text style={[styles.userHandle, { color: theme.textMuted }]}>
                @{item.username} • Tap to inspect
              </Text>
              {!!item.bio && (
                <Text style={{ color: theme.textMuted, fontSize: 11, marginTop: 2 }} numberOfLines={1}>
                  {item.bio}
                </Text>
              )}
            </View>
            {item.relationStatus === 'none' && (
              <TouchableOpacity
                style={[styles.addBtn, { backgroundColor: theme.accent }]}
                onPress={() => sendRequest(item.id)}
              >
                <Text style={styles.addBtnText}>Add</Text>
              </TouchableOpacity>
            )}
            {item.relationStatus === 'sent' && (
              <Text style={[styles.badgeMuted, { color: theme.textMuted }]}>Requested</Text>
            )}
            {item.relationStatus === 'friends' && (
              <Text style={[styles.badgeSuccess, { color: theme.success }]}>Friends</Text>
            )}
          </TouchableOpacity>
        ))}

        {/* Incoming Requests */}
        {incoming.length > 0 && (
          <>
            <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>
              Pending Requests ({incoming.length})
            </Text>
            {incoming.map((req) => (
              <TouchableOpacity
                key={req.friendship_id}
                style={[styles.userRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
                onPress={() => setInspectUserId(req.id)}
              >
                <Avatar name={req.name} avatarUrl={req.avatar_url} color={req.avatar_color} size={42} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.userName, { color: theme.ink }]}>{req.name}</Text>
                  <Text style={[styles.userHandle, { color: theme.textMuted }]}>@{req.username}</Text>
                </View>
                <TouchableOpacity
                  style={[styles.acceptBtn, { backgroundColor: theme.accent }]}
                  onPress={() => respondRequest(req.friendship_id, 'accept')}
                >
                  <Text style={styles.acceptText}>Accept</Text>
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

        {/* Shareable Invite Code Card */}
        <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>Invite via Link / Code</Text>
        <View style={[styles.inviteCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.inviteEyebrow, { color: theme.accentText }]}>YOUR INVITE CODE</Text>
            <Text style={[styles.inviteCode, { color: theme.ink }]}>{user?.invite_code}</Text>
            <Text style={[styles.inviteHint, { color: theme.textMuted }]}>
              Share to connect instantly — groups stay isolated.
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.shareBtn, { backgroundColor: theme.primary }]}
            onPress={handleShareInvite}
          >
            <Ionicons name="share-outline" size={16} color={theme.primaryText || '#fff'} />
            <Text style={[styles.shareBtnText, { color: theme.primaryText || '#fff' }]}>Share</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.codeRow}>
          <TextInput
            style={[
              styles.codeInput,
              { backgroundColor: theme.surface, color: theme.ink, borderColor: theme.border },
            ]}
            placeholder="Paste friend's invite code..."
            placeholderTextColor={theme.placeholder}
            autoCapitalize="characters"
            value={inviteCodeInput}
            onChangeText={setInviteCodeInput}
          />
          <TouchableOpacity
            style={[styles.connectBtn, { backgroundColor: theme.accent }]}
            onPress={handleJoinByCode}
          >
            <Text style={styles.connectBtnText}>Connect</Text>
          </TouchableOpacity>
        </View>

        {/* Friends List */}
        <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>My Friends ({friends.length})</Text>
        {friends.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Ionicons name="people-outline" size={28} color={theme.placeholder} />
            <Text style={[styles.emptyText, { color: theme.textMuted }]}>
              No friends yet. Search by username above or share your invite code.
            </Text>
          </View>
        ) : (
          friends.map((f) => (
            <TouchableOpacity
              key={f.id}
              style={[styles.userRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() => setInspectUserId(f.id)}
            >
              <Avatar name={f.name} avatarUrl={f.avatar_url} color={f.avatar_color} size={42} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[styles.userName, { color: theme.ink }]}>{f.name}</Text>
                  {f.subscription_tier === 'pro' && (
                    <View style={[styles.proPill, { backgroundColor: theme.proBg }]}>
                      <Text style={[styles.proPillText, { color: theme.proText }]}>PRO</Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.userHandle, { color: theme.textMuted }]} numberOfLines={1}>
                  @{f.username} {f.bio ? `• ${f.bio}` : f.status_text ? `• ${f.status_text}` : ''}
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.dmBtn, { backgroundColor: theme.surfaceMuted }]}
                onPress={() => navigation.navigate('DirectChat', { friend: f })}
              >
                <Ionicons name="chatbubble-outline" size={16} color={theme.accent} />
              </TouchableOpacity>
            </TouchableOpacity>
          ))
        )}

        {outgoing.length > 0 && (
          <>
            <Text style={[styles.sectionTitle, { color: theme.inkSoft }]}>
              Sent Requests ({outgoing.length})
            </Text>
            {outgoing.map((o) => (
              <View
                key={o.friendship_id}
                style={[styles.userRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
              >
                <Avatar name={o.name} avatarUrl={o.avatar_url} color={o.avatar_color} size={40} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.userName, { color: theme.ink }]}>{o.name}</Text>
                  <Text style={[styles.userHandle, { color: theme.textMuted }]}>@{o.username}</Text>
                </View>
                <Text style={[styles.badgeMuted, { color: theme.textMuted }]}>Pending</Text>
              </View>
            ))}
          </>
        )}
      </ScrollView>

      <UserProfileModal
        userId={inspectUserId}
        visible={Boolean(inspectUserId)}
        onClose={() => setInspectUserId(null)}
        onChanged={() => {
          loadFriends();
          if (searchQuery) handleSearch(searchQuery);
        }}
        onMessagePress={(friend) => navigation.navigate('DirectChat', { friend })}
      />
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 32 },
  notifBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 14,
  },
  notifText: { fontSize: 13, fontWeight: '700', flex: 1 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 10,
    marginBottom: 8,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  searchInput: { flex: 1, paddingVertical: 11, paddingLeft: 8, fontSize: 14 },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    marginBottom: 8,
    gap: 12,
    borderWidth: 1,
  },
  userName: { fontWeight: '700', fontSize: 15 },
  userHandle: { fontSize: 12, marginTop: 1 },
  addBtn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 9 },
  addBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  acceptBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  acceptText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  rejectBtn: { padding: 7, borderRadius: 8 },
  dmBtn: { padding: 9, borderRadius: 10 },
  badgeMuted: { fontSize: 12, fontWeight: '600' },
  badgeSuccess: { fontSize: 12, fontWeight: '700' },
  inviteCard: {
    borderRadius: 15,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  inviteEyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 0.8 },
  inviteCode: { fontSize: 20, fontWeight: '800', marginVertical: 2, letterSpacing: 1 },
  inviteHint: { fontSize: 11 },
  shareBtn: {
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  shareBtnText: { fontSize: 13, fontWeight: '700' },
  codeRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  codeInput: {
    flex: 1,
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    borderWidth: 1,
  },
  connectBtn: { paddingHorizontal: 18, justifyContent: 'center', borderRadius: 11 },
  connectBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  proPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  proPillText: { fontSize: 10, fontWeight: '800' },
  emptyCard: { borderRadius: 14, padding: 22, alignItems: 'center', borderWidth: 1, gap: 8 },
  emptyText: { textAlign: 'center', fontSize: 13, lineHeight: 18 },
});
