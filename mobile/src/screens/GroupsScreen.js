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

export default function GroupsScreen({ navigation }) {
  const { user, token, pendingRequests, fetchNotifications } = useAuth();
  const { theme } = useTheme();
  const [groups, setGroups] = useState([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const gData = await apiFetch('/api/groups', { token });
      setGroups(gData.groups || []);
      fetchNotifications(token);
    } catch (err) {
      console.log('Load groups error:', err.message);
    }
  }, [token, fetchNotifications]);

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData])
  );

  async function onRefresh() {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  }

  return (
    <ScreenBackground>
      <View style={[styles.subHeader, { backgroundColor: theme.surface, borderBottomColor: theme.border }]}>
        <View>
          <Text style={[styles.taglineMini, { color: theme.accentText }]}>
            Create memories with us and your friends
          </Text>
          <Text style={[styles.subHeaderText, { color: theme.textMuted }]}>
            {user?.subscription_tier === 'pro'
              ? 'Pro Account • Unlimited Spaces'
              : `Free Plan • ${groups.length}/3 spaces`}
          </Text>
        </View>
        <TouchableOpacity
          style={[styles.newPillBtn, { backgroundColor: theme.primary }]}
          onPress={() => navigation.navigate('CreateGroup')}
        >
          <Ionicons name="add" size={16} color={theme.primaryText || '#fff'} />
          <Text style={[styles.newPillText, { color: theme.primaryText || '#fff' }]}>New Space</Text>
        </TouchableOpacity>
      </View>

      {pendingRequests.length > 0 && (
        <TouchableOpacity
          style={[styles.notifBar, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
          onPress={() => navigation.navigate('Friends')}
        >
          <Ionicons name="notifications-outline" size={18} color={theme.accentText} />
          <Text style={[styles.notifBarText, { color: theme.accentText }]}>
            {pendingRequests[0].name} (@{pendingRequests[0].username})
            {pendingRequests.length > 1 ? ` + ${pendingRequests.length - 1} more` : ''} sent you a friend request!
          </Text>
          <Text style={[styles.notifAction, { color: theme.accentText }]}>View</Text>
        </TouchableOpacity>
      )}

      <FlatList
        data={groups}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.accent} />}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <View style={[styles.emptyIconWrap, { backgroundColor: theme.accentSoft }]}>
              <Ionicons name="albums-outline" size={32} color={theme.accent} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.ink }]}>No spaces yet</Text>
            <Text style={[styles.emptySub, { color: theme.textMuted }]}>
              Create separate spaces for your School friends, College batch, or Trips so conversations and memories never mix.
            </Text>
            <TouchableOpacity
              style={[styles.emptyCta, { backgroundColor: theme.primary }]}
              onPress={() => navigation.navigate('CreateGroup')}
            >
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700' }}>
                Create your first space
              </Text>
            </TouchableOpacity>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.groupCard, { backgroundColor: theme.surface, borderColor: theme.border }]}
            activeOpacity={0.75}
            onPress={() => navigation.navigate('GroupDetail', { groupId: item.id, groupName: item.name })}
          >
            <Avatar
              name={item.name}
              avatarUrl={item.avatar_url}
              color={theme.accent}
              size={50}
              borderRadius={14}
            />
            <View style={{ flex: 1 }}>
              <View style={styles.cardTopRow}>
                <Text style={[styles.groupName, { color: theme.ink }]} numberOfLines={1}>
                  {item.name}
                </Text>
                {item.streak_count > 0 && (
                  <View style={[styles.streakBadge, { backgroundColor: theme.warningSoft }]}>
                    <Text style={[styles.streakText, { color: theme.warning }]}>
                      🔥 {item.streak_count}d
                    </Text>
                  </View>
                )}
              </View>
              <Text style={[styles.lastMsg, { color: theme.textMuted }]} numberOfLines={1}>
                {item.last_message
                  ? item.last_message_type === 'voice'
                    ? 'Voice message'
                    : item.last_message
                  : item.description || 'Tap to chat, post photos & plan'}
              </Text>
              <View style={styles.metaRow}>
                <View style={[styles.catBadge, { backgroundColor: theme.surfaceMuted }]}>
                  <Text style={[styles.catBadgeText, { color: theme.inkSoft }]}>{item.category}</Text>
                </View>
                <View style={styles.metaItem}>
                  <Ionicons name="people-outline" size={13} color={theme.textMuted} />
                  <Text style={[styles.metaText, { color: theme.textMuted }]}>{item.member_count}</Text>
                </View>
                <View style={styles.metaItem}>
                  <Ionicons name="images-outline" size={13} color={theme.textMuted} />
                  <Text style={[styles.metaText, { color: theme.textMuted }]}>{item.photo_count}</Text>
                </View>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={theme.placeholder} />
          </TouchableOpacity>
        )}
      />
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  subHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  taglineMini: { fontSize: 11, fontWeight: '700' },
  subHeaderText: { fontSize: 12, fontWeight: '500', marginTop: 1 },
  newPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 4,
  },
  newPillText: { fontWeight: '700', fontSize: 12 },
  notifBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 12,
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  notifBarText: { flex: 1, fontSize: 12, fontWeight: '600' },
  notifAction: { fontSize: 12, fontWeight: '800' },
  groupCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    gap: 12,
    borderWidth: 1,
  },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  groupName: { fontSize: 16, fontWeight: '700', flex: 1 },
  streakBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  streakText: { fontSize: 11, fontWeight: '800' },
  lastMsg: { fontSize: 13, marginTop: 2 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  catBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 },
  catBadgeText: { fontSize: 11, fontWeight: '600' },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  metaText: { fontSize: 12, fontWeight: '500' },
  emptyBox: { alignItems: 'center', marginTop: 52, paddingHorizontal: 28 },
  emptyIconWrap: { width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTitle: { fontSize: 18, fontWeight: '700' },
  emptySub: { textAlign: 'center', marginTop: 6, fontSize: 13, lineHeight: 19 },
  emptyCta: { marginTop: 18, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 11 },
});
