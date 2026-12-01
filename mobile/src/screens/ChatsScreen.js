import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ScreenBackground from '../components/ScreenBackground';
import Avatar from '../components/Avatar';
import StoryViewerModal from '../components/StoryViewerModal';

export default function ChatsScreen({ navigation }) {
  const { token, user, pendingRequests, fetchNotifications } = useAuth();
  const { theme } = useTheme();
  const [segment, setSegment] = useState('direct'); // 'direct' | 'groups'
  const [dms, setDms] = useState([]);
  const [groups, setGroups] = useState([]);
  const [storyUsers, setStoryUsers] = useState([]);
  const [activeStoryUser, setActiveStoryUser] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const loadChats = useCallback(async () => {
    try {
      const [dmData, grpData, stData] = await Promise.all([
        apiFetch('/api/dm/conversations', { token }),
        apiFetch('/api/groups', { token }),
        apiFetch('/api/posts/stories/feed', { token }),
      ]);
      setDms(dmData.conversations || []);
      setGroups(grpData.groups || []);
      setStoryUsers(stData.storyUsers || []);
      fetchNotifications(token);
    } catch (err) {
      console.log('Load chats error:', err.message);
    }
  }, [token, fetchNotifications]);

  useFocusEffect(
    useCallback(() => {
      loadChats();
    }, [loadChats])
  );

  async function onRefresh() {
    setRefreshing(true);
    await loadChats();
    setRefreshing(false);
  }

  return (
    <ScreenBackground>
      {/* 24-Hour Stories Bar */}
      <View style={[styles.storiesBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 14 }}>
          <TouchableOpacity style={styles.storyItem} onPress={() => navigation.navigate('Camera')}>
            <View style={[styles.storyRingAdd, { borderColor: theme.border }]}>
              <Avatar name={user?.name} avatarUrl={user?.avatar_url} color={user?.avatar_color} size={48} />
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
            >
              <View style={[styles.storyRingActive, { borderColor: theme.accent }]}>
                <Avatar name={su.name} avatarUrl={su.avatar_url} color={su.avatar_color} size={48} />
              </View>
              <Text style={[styles.storyName, { color: theme.ink }]} numberOfLines={1}>
                {su.userId === user?.id ? 'My Story' : su.name.split(' ')[0]}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Friend Request Alert */}
      {pendingRequests.length > 0 && (
        <TouchableOpacity
          style={[styles.notifBar, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
          onPress={() => navigation.navigate('Friends')}
        >
          <Ionicons name="notifications-outline" size={17} color={theme.accentText} />
          <Text style={[styles.notifText, { color: theme.accentText }]}>
            {pendingRequests[0].name} sent you a friend request!
          </Text>
          <Text style={{ color: theme.accentText, fontWeight: '800', fontSize: 12 }}>View</Text>
        </TouchableOpacity>
      )}

      {/* Direct vs Groups Switch + New Group Action */}
      <View style={[styles.switchBar, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View style={[styles.segmentWrap, { backgroundColor: theme.surfaceMuted }]}>
          <TouchableOpacity
            style={[styles.segmentBtn, segment === 'direct' && { backgroundColor: theme.surface }]}
            onPress={() => setSegment('direct')}
          >
            <Ionicons
              name="person-outline"
              size={15}
              color={segment === 'direct' ? theme.accent : theme.textMuted}
            />
            <Text style={[styles.segmentText, { color: segment === 'direct' ? theme.ink : theme.textMuted }]}>
              Direct ({dms.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.segmentBtn, segment === 'groups' && { backgroundColor: theme.surface }]}
            onPress={() => setSegment('groups')}
          >
            <Ionicons
              name="people-outline"
              size={15}
              color={segment === 'groups' ? theme.accent : theme.textMuted}
            />
            <Text style={[styles.segmentText, { color: segment === 'groups' ? theme.ink : theme.textMuted }]}>
              Groups ({groups.length})
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {segment === 'direct' ? (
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
                Search friends or inspect someone's profile to send a message!
              </Text>
              <TouchableOpacity
                style={[styles.ctaBtn, { backgroundColor: theme.primary }]}
                onPress={() => navigation.navigate('Friends')}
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
      ) : (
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

      <StoryViewerModal
        storyUser={activeStoryUser}
        visible={Boolean(activeStoryUser)}
        onClose={() => setActiveStoryUser(null)}
      />
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  storiesBar: { paddingVertical: 10, borderBottomWidth: 1 },
  storyItem: { alignItems: 'center', width: 62 },
  storyRingAdd: { position: 'relative', padding: 2, borderRadius: 28, borderWidth: 1.5 },
  storyRingActive: { padding: 2, borderRadius: 28, borderWidth: 2.5 },
  plusBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  storyName: { fontSize: 11, fontWeight: '600', marginTop: 4 },
  notifBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 14,
    marginTop: 10,
    padding: 10,
    borderRadius: 11,
    borderWidth: 1,
  },
  notifText: { flex: 1, fontSize: 12, fontWeight: '600' },
  switchBar: { paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 1 },
  segmentWrap: { flexDirection: 'row', borderRadius: 11, padding: 3 },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 9,
  },
  segmentText: { fontSize: 13, fontWeight: '700' },
  groupBarHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  newGrpBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
  },
  chatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 13,
    borderRadius: 15,
    borderWidth: 1,
    marginBottom: 9,
  },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  rowTitle: { fontSize: 15, fontWeight: '700', flex: 1 },
  streakPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  rowSub: { fontSize: 13, marginTop: 2 },
  emptyBox: { alignItems: 'center', marginTop: 48, paddingHorizontal: 28, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  emptySub: { textAlign: 'center', fontSize: 13, lineHeight: 19 },
  ctaBtn: { marginTop: 10, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 11 },
});
