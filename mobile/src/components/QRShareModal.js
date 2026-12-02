import React from 'react';
import { View, Text, Modal, TouchableOpacity, StyleSheet, Share } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QRCode from 'react-native-qrcode-svg';
import { useTheme } from '../context/ThemeContext';
import Avatar from './Avatar';

export default function QRShareModal({ user, visible, onClose }) {
  const { theme } = useTheme();
  if (!user) return null;

  const qrPayload = `circlespace://add/${user.username}`;

  async function handleExternalShare() {
    await Share.share({
      message: `Connect with me on CircleSpace!\nUsername: @${user.username}\nInvite code (for external apps): ${user.invite_code}\nProfile link: ${qrPayload}`,
    });
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={22} color={theme.textMuted} />
          </TouchableOpacity>

          <Avatar name={user.name} avatarUrl={user.avatar_url} color={user.avatar_color} size={64} />
          <Text style={[styles.name, { color: theme.ink }]}>{user.name}</Text>
          <Text style={[styles.handle, { color: theme.accentText }]}>@{user.username}</Text>

          <View style={styles.qrBox}>
            <QRCode value={qrPayload} size={176} color="#111827" backgroundColor="#FFFFFF" />
          </View>

          <Text style={[styles.hint, { color: theme.textMuted }]}>
            Friends can scan this QR code inside CircleSpace or search @{user.username}.
          </Text>

          <TouchableOpacity
            style={[styles.shareBtn, { backgroundColor: theme.primary }]}
            onPress={handleExternalShare}
          >
            <Ionicons name="share-social-outline" size={18} color={theme.primaryText || '#fff'} />
            <Text style={{ color: theme.primaryText || '#fff', fontWeight: '700', fontSize: 14 }}>
              Share via WhatsApp / Insta
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 24 },
  card: { borderRadius: 24, padding: 24, alignItems: 'center', borderWidth: 1 },
  closeBtn: { position: 'absolute', right: 16, top: 16, padding: 4 },
  name: { fontSize: 19, fontWeight: '800', marginTop: 10 },
  handle: { fontSize: 14, fontWeight: '700', marginTop: 2, marginBottom: 16 },
  qrBox: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderRadius: 18,
    marginBottom: 14,
  },
  hint: { fontSize: 12, textAlign: 'center', lineHeight: 17, marginBottom: 16 },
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
