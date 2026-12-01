import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch, resolveMediaUrl } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Avatar from './Avatar';
import FilteredPhoto from './FilteredPhoto';
import StoryViewerModal from './StoryViewerModal';

function formatJoined(dateStr) {
  if (!dateStr) return 'Recently';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString([], { month: 'short', year: 'numeric' });
}

export default function UserProfileModal({ userId, visible, onClose, onChanged, onMessagePress }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);

  useEffect(() => {
    if (!visible || !userId) return;
    setLoading(true);
    apiFetch(`/api/friends/user/${userId}`, { token })
      .then((data) => setProfile(data.user))
      .catch((err) => Alert.alert('Error', err.message))
      .finally(() => setLoading(false));
  }, [visible, userId, token]);

  async function handleAddFriend() {
    try {
      const data = await apiFetch('/api/friends/request', {
        method: 'POST',
        token,
        body: { targetUserId: profile.id },
      });
      Alert.alert('Sent', data.message);
      setProfile((prev) => ({ ...prev, relationStatus: 'sent' }));
      onChanged?.();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  async function handleAccept() {
    try {
      await apiFetch('/api/friends/respond', {
        method: 'POST',
        token,
        body: { friendshipId: profile.friendshipId, action: 'accept' },
      });
      setProfile((prev) => ({ ...prev, relationStatus: 'friends', canViewContent: true }));
      onChanged?.();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

  const hasStories = Boolean(profile?.canViewContent && profile?.stories?.length > 0);
  const canSendIntro = profile?.relationStatus !== 'friends' && (profile?.dmSentCount || 0) < 1;

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={22} color={theme.textMuted} />
          </TouchableOpacity>

          {loading || !profile ? (
            <ActivityIndicator size="large" color={theme.accent} style={{ marginVertical: 40 }} />
          ) : (
            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 520 }}>
              <View style={{ alignItems: 'center' }}>
                <TouchableOpacity
                  disabled={!hasStories}
                  onPress={() => hasStories && setStoryOpen(true)}
                  style={[
                    styles.dpWrap,
                    hasStories && { borderColor: theme.accent, borderWidth: 2.5, padding: 2 },
                  ]}
                >
                  <Avatar
                    name={profile.name}
                    avatarUrl={profile.avatar_url}
                    color={profile.avatar_color}
                    size={82}
                  />
                </TouchableOpacity>

                <View style={styles.nameRow}>
                  <Text style={[styles.name, { color: theme.ink }]}>{profile.name}</Text>
                  {profile.subscription_tier === 'pro' && (
                    <View style={styles.uniqueProBadge}>
                      <Ionicons name="diamond" size={10} color="#FEF3C7" />
                      <Text style={styles.uniqueProText}>PRO</Text>
                    </View>
                  )}
                </View>

                <Text style={[styles.handle, { color: theme.textMuted }]}>@{profile.username}</Text>

                <Text style={[styles.bio, { color: profile.bio ? theme.inkSoft : theme.placeholder }]}>
                  {profile.bio || 'No bio yet.'}
                </Text>

                {!!profile.profile_song && (
                  <View style={[styles.joinedPill, { backgroundColor: theme.accentSoft, marginTop: 6 }]}>
                    <Ionicons name="musical-notes" size={12} color={theme.accentText} />
                    <Text style={{ color: theme.accentText, fontSize: 11, fontWeight: '700' }}>
                      {profile.profile_song}
                    </Text>
                  </View>
                )}

                {/* Only Joined Date & Privacy Status ("info of account when they join, nothing more") */}
                <View style={[styles.joinedPill, { backgroundColor: theme.surfaceMuted }]}>
                  <Ionicons name="calendar-outline" size={12} color={theme.textMuted} />
                  <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '600' }}>
                    Joined {formatJoined(profile.created_at)} •{' '}
                    {profile.is_public ? 'Public' : 'Private'}
                  </Text>
                </View>

                {/* Action Buttons: Add Friend + 1-Time Intro Message / Unlimited Message */}
                <View style={styles.btnRow}>
                  {profile.relationStatus === 'none' && (
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                      onPress={handleAddFriend}
                    >
                      <Ionicons name="person-add-outline" size={16} color="#fff" />
                      <Text style={styles.actionBtnText}>Add Friend</Text>
                    </TouchableOpacity>
                  )}
                  {profile.relationStatus === 'sent' && (
                    <View style={[styles.actionBtn, { backgroundColor: theme.surfaceMuted }]}>
                      <Text style={{ color: theme.textMuted, fontWeight: '700', fontSize: 13 }}>
                        Requested
                      </Text>
                    </View>
                  )}
                  {profile.relationStatus === 'received' && (
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                      onPress={handleAccept}
                    >
                      <Text style={styles.actionBtnText}>Accept Request</Text>
                    </TouchableOpacity>
                  )}

                  {profile.relationStatus === 'friends' ? (
                    <TouchableOpacity
                      style={[styles.actionBtn, { backgroundColor: theme.primary }]}
                      onPress={() => {
                        onClose();
                        onMessagePress?.(profile);
                      }}
                    >
                      <Ionicons name="chatbubble-outline" size={16} color={theme.primaryText || '#fff'} />
                      <Text style={[styles.actionBtnText, { color: theme.primaryText || '#fff' }]}>
                        Message
                      </Text>
                    </TouchableOpacity>
                  ) : profile.relationStatus !== 'self' ? (
                    <TouchableOpacity
                      style={[
                        styles.actionBtn,
                        {
                          backgroundColor: canSendIntro ? theme.primary : theme.surfaceMuted,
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
                        color={canSendIntro ? theme.primaryText || '#fff' : theme.textMuted}
                      />
                      <Text
                        style={[
                          styles.actionBtnText,
                          { color: canSendIntro ? theme.primaryText || '#fff' : theme.textMuted },
                        ]}
                      >
                        {canSendIntro ? 'Message (1x)' : 'Intro Sent'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                {/* Personal Posts OR Private Lock */}
                <View style={[styles.postsSection, { borderTopColor: theme.border }]}>
                  {profile.canViewContent ? (
                    profile.posts?.length > 0 ? (
                      <View style={styles.miniGrid}>
                        {profile.posts.map((p) => (
                          <FilteredPhoto
                            key={p.id}
                            uri={resolveMediaUrl(p.image_url)}
                            filter={p.filter || 'original'}
                            style={styles.miniTile}
                          />
                        ))}
                      </View>
                    ) : (
                      <Text style={{ color: theme.textMuted, fontSize: 12, textAlign: 'center' }}>
                        No posts shared yet.
                      </Text>
                    )
                  ) : (
                    <View style={styles.privateBox}>
                      <Ionicons name="lock-closed-outline" size={24} color={theme.textMuted} />
                      <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 13 }}>
                        This Account is Private
                      </Text>
                      <Text style={{ color: theme.textMuted, fontSize: 12, textAlign: 'center' }}>
                        Add {profile.name} as a friend to see their posts & 24h stories.
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </ScrollView>
          )}
        </View>
      </View>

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
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 20 },
  card: { borderRadius: 22, padding: 20, borderWidth: 1 },
  closeBtn: { position: 'absolute', right: 14, top: 14, zIndex: 10, padding: 4 },
  dpWrap: { borderRadius: 46 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10 },
  name: { fontSize: 20, fontWeight: '800' },
  uniqueProBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#1E1B4B',
    borderWidth: 1,
    borderColor: '#F59E0B',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  uniqueProText: { color: '#FDE68A', fontSize: 9, fontWeight: '900' },
  handle: { fontSize: 13, marginTop: 2 },
  bio: { fontSize: 13, textAlign: 'center', marginTop: 8, lineHeight: 18, paddingHorizontal: 8 },
  joinedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    marginTop: 10,
  },
  btnRow: { flexDirection: 'row', gap: 8, width: '100%', marginTop: 14 },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 11,
  },
  actionBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  postsSection: { width: '100%', borderTopWidth: 1, marginTop: 16, paddingTop: 14 },
  miniGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  miniTile: { width: '32%', aspectRatio: 1, borderRadius: 6 },
  privateBox: { alignItems: 'center', gap: 5, paddingVertical: 10 },
});
