// HINGLISH SUMMARY (FE-A): Kisi bhi public ya private user ki DP par hold (long-press) karne par sirf uski DP full-screen zoom hokar is modal me khulti hai.

/**
 * @file AvatarPreviewModal.js
 * @description Lightbox modal for inspecting a user's full-size profile photo (typically triggered by avatar tap or long-press).
 *
 * Layer / Owner: Mobile UI Overlay (`src/components`)
 * Key Symbols:
 *   - `AvatarPreviewModal` (default export) — Dark translucent backdrop displaying a 220px framed `Avatar`, name, `@username`, and privacy badge.
 *
 * Data / Render Flow:
 *   1. Returns `null` when `user` is falsy so callers can keep the modal mounted conditionally.
 *   2. Normalizes field names across both standard user objects (`name`, `avatar_url`, `avatar_color`, `username`) and post/story creator objects (`creator_name`, `creator_avatar`, `creator_color`, `creator_username`).
 *   3. Tapping anywhere on the backdrop or the top-right close icon invokes `onClose`.
 */
import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Avatar from './Avatar';

/**
 * Full-screen dimmed lightbox previewing a user's profile picture and account visibility badge.
 * @param {object} props
 * @param {boolean} props.visible - Controls modal visibility.
 * @param {object|null} props.user - User or post-creator object providing avatar and handle fields.
 * @param {() => void} props.onClose - Dismisses the preview modal.
 * @returns {JSX.Element|null}
 */
export default function AvatarPreviewModal({ visible, user, onClose }) {
  if (!user) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* Tapping outside the image card dismisses the lightbox */}
      <TouchableOpacity activeOpacity={1} style={styles.backdrop} onPress={onClose}>
        <View style={styles.card}>
          {/* Explicit close button positioned above the avatar ring */}
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color="#fff" />
          </TouchableOpacity>

          {/* Frosted circular frame supporting both standard user keys and creator_* aliases */}
          <View style={styles.ring}>
            <Avatar
              name={user.name || user.creator_name || '?'}
              avatarUrl={user.avatar_url || user.creator_avatar}
              color={user.avatar_color || user.creator_color || '#6366F1'}
              size={220}
            />
          </View>

          {/* User Display Name, Handle, and Optional Public/Private Indicator */}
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

/**
 * Lightbox backdrop, avatar ring border, and caption styles.
 */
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
