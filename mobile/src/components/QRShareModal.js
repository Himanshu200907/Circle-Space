// HINGLISH SUMMARY (FE-A): Profile par "Share Profile" dabane par user ke username aur invite code ka scannable SVG QR card banati hai.

/**
 * @file QRShareModal.js
 * @description Modal presenting the user's scannable QR card, invite code, and in-app or OS-level profile sharing options.
 *
 * Layer / Owner: Mobile Social / Growth & Discovery UI (`src/components`)
 * Key Symbols:
 *   - `QRShareModal` (default export) — Generates a `circlespace://add/<username>` QR code card and handles native Share sheet dispatch.
 *
 * Data / Render Flow:
 *   1. Returns `null` if `user` is not yet hydrated.
 *   2. Encodes `circlespace://add/${user.username}` into an SVG `<QRCode>` inside a high-contrast white box so dark mode doesn't invert scanner readability.
 *   3. Offers optional `onShareInApp` (forwarding profile to FriendSpace chat/circle) and `handleExternalShare` (React Native `Share.share`).
 */
import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { useTheme } from '../context/ThemeContext';
import Avatar from './Avatar';

/**
 * Displays a modal card containing the user's FriendSpace QR code, invite code, and share actions.
 * @param {object} props
 * @param {object|null} props.user - User object containing `id`, `name`, `username`, `invite_code`, `avatar_url`, `avatar_color`.
 * @param {boolean} props.visible - Controls modal visibility.
 * @param {() => void} props.onClose - Closes the modal.
 * @param {() => void} [props.onShareInApp] - Optional handler to open the in-app chat/circle share picker.
 * @returns {JSX.Element|null}
 */
export default function QRShareModal({ user, visible, onClose, onShareInApp }) {
  const { theme } = useTheme();
  if (!user) return null;

  // Deep-link URI format parsed by `QRScannerModal` and friend-lookup endpoints
  const qrPayload = `circlespace://add/${user.username}`;

  /**
   * Opens the native OS share sheet with user handle, ID, invite code, and deep link.
   */
  async function handleExternalShare() {
    try {
      await Share.share({
        message: `Connect with me on FriendSpace!\nName: ${user.name}\nUsername: @${user.username}\nUser ID: #${user.id}\nInvite code: ${user.invite_code}\nProfile link: ${qrPayload}`,
      });
    } catch {
      // user cancelled share sheet
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          {/* Dismiss button */}
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={22} color={theme.textMuted} />
          </TouchableOpacity>

          {/* Identity Summary */}
          <Avatar name={user.name} avatarUrl={user.avatar_url} color={user.avatar_color} size={64} />
          <Text style={[styles.name, { color: theme.ink }]}>{user.name}</Text>
          <Text style={[styles.handle, { color: theme.accentText }]}>
            @{user.username} · ID #{user.id}
          </Text>

          {/* Always render QR on pure #FFFFFF backing for reliable camera contrast across dark/light themes */}
          <View style={styles.qrBox}>
            <QRCode value={qrPayload} size={172} color="#111827" backgroundColor="#FFFFFF" />
          </View>

          {/* Invite Code Pill */}
          {!!user.invite_code && (
            <View style={[styles.codePill, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
              <Text style={{ color: theme.textMuted, fontSize: 11, fontWeight: '700' }}>Invite Code: </Text>
              <Text style={{ color: theme.ink, fontSize: 12, fontWeight: '800', letterSpacing: 1 }}>
                {user.invite_code}
              </Text>
            </View>
          )}

          <Text style={[styles.hint, { color: theme.textMuted }]}>
            Friends can scan this QR code inside FriendSpace or search @{user.username} / #{user.id}.
          </Text>

          {/* In-App & External Share Buttons */}
          <View style={{ width: '100%', gap: 9 }}>
            {onShareInApp && (
              <TouchableOpacity
                style={[styles.shareBtn, { backgroundColor: theme.accent }]}
                onPress={() => {
                  onClose();
                  onShareInApp();
                }}
              >
                <Ionicons name="paper-plane-outline" size={18} color="#fff" />
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 14 }}>
                  Send Profile in FriendSpace Chat
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.shareBtn, { backgroundColor: theme.primary }]}
              onPress={handleExternalShare}
            >
              <Ionicons name="share-social-outline" size={18} color={theme.primaryText || '#fff'} />
              <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700', fontSize: 14 }}>
                Share via WhatsApp / Apps
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Centered modal card, QR backing box, and full-width share button styles.
 */
const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 24 },
  card: { borderRadius: 24, padding: 24, alignItems: 'center', borderWidth: 1 },
  closeBtn: { position: 'absolute', right: 16, top: 16, padding: 4 },
  name: { fontSize: 19, fontWeight: '800', marginTop: 10 },
  handle: { fontSize: 13, fontWeight: '700', marginTop: 2, marginBottom: 14 },
  qrBox: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 18,
    marginBottom: 12,
  },
  codePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 10,
  },
  hint: { fontSize: 12, textAlign: 'center', lineHeight: 17, marginBottom: 14 },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    paddingVertical: 13,
    borderRadius: 12,
  },
});
