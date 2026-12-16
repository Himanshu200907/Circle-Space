// HINGLISH SUMMARY (FE-B): Kisi bhi Post, Story ya Profile ko apne dosto (DM) ya Groups me forward karne ke liye ye unified Share sheet khulti hai.

/**
 * @file ShareTargetModal.js
 * @description Bottom-sheet modal for sharing posts, stories, or user profiles into Direct Chats or Groups.
 * @layer Mobile UI Component (mobile/src/components)
 *
 * Key Symbols & API Calls:
 * - `ShareTargetModal` (default): Fetches `GET /api/friends` and `GET /api/groups` when opened.
 * - `handleSend(targetType, targetId, targetName)`: Invokes caller-provided `onSendToTarget` callback
 *   and tracks per-recipient `'sending' | 'sent'` state to prevent duplicate sends.
 *
 * User Flow:
 * User taps Share on a Post/Story/Profile -> modal loads friends & groups -> user optionally types a note
 * or filters recipients -> taps Send on one or more rows -> button updates optimistically to `Sent ✓`.
 */
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Alert,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { apiFetch } from '../api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import Avatar from './Avatar';

/**
 * Reusable share-sheet modal listing the user's accepted friends and joined groups.
 * @param {object} props
 * @param {boolean} props.visible - Controls modal visibility.
 * @param {Function} props.onClose - Closes the share sheet.
 * @param {string} [props.title='Share'] - Header title.
 * @param {string} [props.placeholder='Write a note (optional)...'] - Optional message input placeholder.
 * @param {Function} props.onSendToTarget - Async handler `(targetType, targetId, note, targetName) => Promise<void>`.
 */
export default function ShareTargetModal({
  visible,
  onClose,
  title = 'Share',
  placeholder = 'Write a note (optional)...',
  onSendToTarget,
}) {
  const { token } = useAuth();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  // Recipient lists, search/note inputs, and per-row send status map (`{ dm_5: 'sent', group_2: 'sending' }`)
  const [friends, setFriends] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');
  const [sentMap, setSentMap] = useState({});

  // Reset inputs and fetch fresh friends + groups lists whenever the modal opens
  useEffect(() => {
    if (!visible || !token) return;
    setSearch('');
    setNote('');
    setSentMap({});
    setLoading(true);
    Promise.all([apiFetch('/api/friends', { token }), apiFetch('/api/groups', { token })])
      .then(([frData, grpData]) => {
        setFriends(frData.friends || []);
        setGroups(grpData.groups || []);
      })
      .catch((err) => Alert.alert('Load Error', err.message))
      .finally(() => setLoading(false));
  }, [visible, token]);

  /**
   * Dispatches the share callback for a single DM or Group target while guarding against double-taps.
   */
  async function handleSend(targetType, targetId, targetName) {
    const key = `${targetType}_${targetId}`;
    if (sentMap[key]) return;
    setSentMap((prev) => ({ ...prev, [key]: 'sending' }));
    try {
      await onSendToTarget(targetType, targetId, note.trim(), targetName);
      setSentMap((prev) => ({ ...prev, [key]: 'sent' }));
    } catch (err) {
      // Roll back target state so user can retry on network/permission failure
      setSentMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      Alert.alert('Share Error', err.message);
    }
  }

  // Case-insensitive search across friend names, @usernames, and group names
  const q = search.trim().toLowerCase();
  const filteredFriends = friends.filter(
    (f) => !q || f.name.toLowerCase().includes(q) || f.username.toLowerCase().includes(q)
  );
  const filteredGroups = groups.filter((g) => !q || g.name.toLowerCase().includes(q));

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior="padding">
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.surface, paddingBottom: Math.max(insets.bottom, 18) },
          ]}
        >
          {/* Sheet Header */}
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="paper-plane" size={18} color={theme.accent} />
              <Text style={[styles.title, { color: theme.ink }]}>{title}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={22} color={theme.ink} />
            </TouchableOpacity>
          </View>

          {/* Optional Note Input */}
          <TextInput
            style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
            placeholder={placeholder}
            placeholderTextColor={theme.placeholder}
            value={note}
            onChangeText={setNote}
          />

          {/* Recipient Filter Input */}
          <TextInput
            style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
            placeholder="Search friends or groups..."
            placeholderTextColor={theme.placeholder}
            value={search}
            onChangeText={setSearch}
          />

          {/* Friends & Groups Recipient List */}
          {loading ? (
            <ActivityIndicator size="small" color={theme.accent} style={{ marginVertical: 20 }} />
          ) : filteredFriends.length === 0 && filteredGroups.length === 0 ? (
            <Text style={{ color: theme.textMuted, textAlign: 'center', marginVertical: 18, fontSize: 13 }}>
              No friends or groups found.
            </Text>
          ) : (
            <ScrollView style={{ maxHeight: 310 }}>
              {/* Direct Chat Recipients */}
              {filteredFriends.map((f) => {
                const st = sentMap[`dm_${f.id}`];
                return (
                  <View key={`f_${f.id}`} style={[styles.row, { borderBottomColor: theme.border }]}>
                    <Avatar name={f.name} avatarUrl={f.avatar_url} color={f.avatar_color} size={38} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14 }}>{f.name}</Text>
                      <Text style={{ color: theme.textMuted, fontSize: 11 }}>@{f.username} · Direct Chat</Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => handleSend('dm', f.id, f.name)}
                      disabled={Boolean(st)}
                      style={[
                        styles.sendBtn,
                        { backgroundColor: st === 'sent' ? '#16A34A' : theme.accent },
                      ]}
                    >
                      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>
                        {st === 'sent' ? 'Sent ✓' : st === 'sending' ? '...' : 'Send'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}

              {/* Group Chat Recipients */}
              {filteredGroups.map((g) => {
                const st = sentMap[`group_${g.id}`];
                return (
                  <View key={`g_${g.id}`} style={[styles.row, { borderBottomColor: theme.border }]}>
                    <Avatar
                      name={g.name}
                      avatarUrl={g.avatar_url}
                      color={theme.accent}
                      size={38}
                      borderRadius={11}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 14 }}>{g.name}</Text>
                      <Text style={{ color: theme.textMuted, fontSize: 11 }}>
                        {g.member_count || 1} members · Group
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => handleSend('group', g.id, g.name)}
                      disabled={Boolean(st)}
                      style={[
                        styles.sendBtn,
                        { backgroundColor: st === 'sent' ? '#16A34A' : theme.accent },
                      ]}
                    >
                      <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>
                        {st === 'sent' ? 'Sent ✓' : st === 'sending' ? '...' : 'Send'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  title: { fontSize: 17, fontWeight: '900' },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 10, fontSize: 13 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sendBtn: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 16 },
});
