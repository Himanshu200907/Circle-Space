import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  RefreshControl,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ScreenBackground from '../components/ScreenBackground';
import Avatar from '../components/Avatar';

export default function ChatsScreen({ navigation }) {
  const { token, user } = useAuth();
  const { theme } = useTheme();
  const [segment, setSegment] = useState('direct'); // 'direct' | 'groups'
  const [dms, setDms] = useState([]);
  const [groups, setGroups] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadChats = useCallback(async () => {
    try {
      const [dmData, grpData] = await Promise.all([
        apiFetch('/api/dm/conversations', { token }),
        apiFetch('/api/groups', { token }),
      ]);
      setDms(dmData.conversations || []);
      setGroups(grpData.groups || []);
    } catch (err) {
      console.log('Load chats error:', err.message);
    }
  }, [token]);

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
      {/* Insta / WhatsApp style 2-space switch: Direct vs Groups */}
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
            <Text
              style={[
                styles.segmentText,
                { color: segment === 'direct' ? theme.ink : theme.textMuted },
              ]}
            >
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
            <Text
              style={[
                styles.segmentText,
                { color: segment === 'groups' ? theme.ink : theme.textMuted },
              ]}
            >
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
              <Text style={[styles.emptyTitle, { color: theme.ink }]}>No direct chats yet</Text>
              <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                Add friends in the Friends tab to start 1-on-1 conversations.
              </Text>
              <TouchableOpacity
                style={[styles.ctaBtn, { backgroundColor: theme.primary }]}
                onPress={() => navigation.navigate('Friends')}
              >
                <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>
                  Find Friends
                </Text>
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
                  <Text style={{ color: theme.textMuted, fontSize: 11 }}>@{item.username}</Text>
                </View>
                <Text style={[styles.rowSub, { color: theme.textMuted }]} numberOfLines={1}>
                  {item.last_message
                    ? `${item.last_sender_id === user.id ? 'You: ' : ''}${item.last_message}`
                    : item.status_text || 'Tap to message'}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.placeholder} />
            </TouchableOpacity>
          )}
        />
      ) : (
        <FlatList
          data={groups}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 14, paddingBottom: 28 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="people-outline" size={38} color={theme.placeholder} />
              <Text style={[styles.emptyTitle, { color: theme.ink }]}>No group chats yet</Text>
              <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                Create a space for your school or college group first.
              </Text>
              <TouchableOpacity
                style={[styles.ctaBtn, { backgroundColor: theme.primary }]}
                onPress={() => navigation.navigate('CreateGroup')}
              >
                <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>
                  Create Group
                </Text>
              </TouchableOpacity>
            </View>
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[styles.chatRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() =>
                navigation.navigate('GroupDetail', { groupId: item.id, groupName: item.name })
              }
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
                  <Text style={{ color: theme.textMuted, fontSize: 11 }}>{item.category}</Text>
                </View>
                <Text style={[styles.rowSub, { color: theme.textMuted }]} numberOfLines={1}>
                  {item.last_message
                    ? item.last_message_type === 'voice'
                      ? 'Voice message'
                      : item.last_message
                    : `${item.member_count} members • Tap to chat`}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={theme.placeholder} />
            </TouchableOpacity>
          )}
        />
      )}
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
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
  rowSub: { fontSize: 13, marginTop: 2 },
  emptyBox: { alignItems: 'center', marginTop: 60, paddingHorizontal: 28, gap: 8 },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  emptySub: { textAlign: 'center', fontSize: 13, lineHeight: 19 },
  ctaBtn: { marginTop: 10, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 11 },
});
