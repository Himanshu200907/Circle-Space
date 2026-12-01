import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Avatar from './Avatar';

export default function UserProfileModal({ userId, visible, onClose, onChanged, onMessagePress }) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);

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
      setProfile((prev) => ({ ...prev, relationStatus: 'friends' }));
      onChanged?.();
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }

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
            <View style={{ alignItems: 'center' }}>
              <Avatar
                name={profile.name}
                avatarUrl={profile.avatar_url}
                color={profile.avatar_color}
                size={84}
              />

              <View style={styles.nameRow}>
                <Text style={[styles.name, { color: theme.ink }]}>{profile.name}</Text>
                {profile.subscription_tier === 'pro' && (
                  <View style={[styles.proPill, { backgroundColor: theme.proBg }]}>
                    <Text style={[styles.proText, { color: theme.proText }]}>PRO</Text>
                  </View>
                )}
              </View>

              <Text style={[styles.handle, { color: theme.textMuted }]}>@{profile.username}</Text>

              {/* Bio right below Name & Username */}
              <Text style={[styles.bio, { color: profile.bio ? theme.inkSoft : theme.placeholder }]}>
                {profile.bio || 'No bio added yet.'}
              </Text>

              <View style={styles.metaRow}>
                {!!profile.status_text && (
                  <View style={[styles.chip, { backgroundColor: theme.accentSoft }]}>
                    <Text style={{ color: theme.accentText, fontSize: 12, fontWeight: '700' }}>
                      {profile.status_text}
                    </Text>
                  </View>
                )}
                {!!profile.birthday && (
                  <View style={[styles.chip, { backgroundColor: theme.surfaceMuted }]}>
                    <Ionicons name="gift-outline" size={13} color={theme.inkSoft} />
                    <Text style={{ color: theme.inkSoft, fontSize: 12, fontWeight: '600' }}>
                      {profile.birthday}
                    </Text>
                  </View>
                )}
              </View>

              {/* Action Button below */}
              {profile.relationStatus === 'none' && (
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                  onPress={handleAddFriend}
                >
                  <Ionicons name="person-add-outline" size={17} color="#fff" />
                  <Text style={styles.actionBtnText}>Add Friend</Text>
                </TouchableOpacity>
              )}

              {profile.relationStatus === 'sent' && (
                <View style={[styles.actionBtn, { backgroundColor: theme.surfaceMuted }]}>
                  <Text style={{ color: theme.textMuted, fontWeight: '700', fontSize: 14 }}>
                    Friend Request Sent
                  </Text>
                </View>
              )}

              {profile.relationStatus === 'received' && (
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                  onPress={handleAccept}
                >
                  <Ionicons name="checkmark" size={18} color="#fff" />
                  <Text style={styles.actionBtnText}>Accept Friend Request</Text>
                </TouchableOpacity>
              )}

              {profile.relationStatus === 'friends' && (
                <TouchableOpacity
                  style={[styles.actionBtn, { backgroundColor: theme.primary }]}
                  onPress={() => {
                    onClose();
                    onMessagePress?.(profile);
                  }}
                >
                  <Ionicons name="chatbubble-outline" size={17} color={theme.primaryText || '#fff'} />
                  <Text style={[styles.actionBtnText, { color: theme.primaryText || '#fff' }]}>
                    Send Message
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 22,
  },
  card: {
    borderRadius: 22,
    padding: 22,
    borderWidth: 1,
  },
  closeBtn: { position: 'absolute', right: 16, top: 16, zIndex: 10, padding: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  name: { fontSize: 21, fontWeight: '800' },
  proPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  proText: { fontSize: 10, fontWeight: '800' },
  handle: { fontSize: 14, marginTop: 2 },
  bio: { fontSize: 14, textAlign: 'center', marginTop: 10, lineHeight: 20, paddingHorizontal: 8 },
  metaRow: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap', justifyContent: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    paddingVertical: 13,
    borderRadius: 12,
    marginTop: 18,
  },
  actionBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
