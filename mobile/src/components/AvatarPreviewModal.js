import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Avatar from './Avatar';

export default function AvatarPreviewModal({ visible, user, onClose }) {
  if (!user) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity activeOpacity={1} style={styles.backdrop} onPress={onClose}>
        <View style={styles.card}>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>

          <View style={styles.ring}>
            <Avatar
              name={user.name || user.creator_name || '?'}
              avatarUrl={user.avatar_url || user.creator_avatar}
              color={user.avatar_color || user.creator_color || '#6366F1'}
              size={220}
            />
          </View>

          <Text style={styles.name}>{user.name || user.creator_name}</Text>
          <Text style={styles.handle}>@{user.username || user.creator_username}</Text>
          {user.is_public !== undefined && (
            <View style={styles.pill}>
              <Ionicons
                name={user.is_public ? 'earth-outline' : 'lock-closed-outline'}
                size={12}
                color="#CBD5E1"
              />
              <Text style={styles.pillText}>
                {user.is_public ? 'Public Profile Photo' : 'Private Profile Photo'}
              </Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(5, 8, 17, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  card: {
    alignItems: 'center',
    gap: 10,
    width: '100%',
  },
  closeBtn: {
    position: 'absolute',
    top: -46,
    right: 6,
    padding: 8,
  },
  ring: {
    padding: 5,
    borderRadius: 120,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.28)',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  name: { color: '#fff', fontSize: 20, fontWeight: '900', marginTop: 6 },
  handle: { color: '#94A3B8', fontSize: 14, fontWeight: '600' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    marginTop: 2,
  },
  pillText: { color: '#CBD5E1', fontSize: 11.5, fontWeight: '700' },
});
