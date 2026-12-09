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
  const [friends, setFriends] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');
  const [sentMap, setSentMap] = useState({});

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

  async function handleSend(targetType, targetId, targetName) {
    const key = `${targetType}_${targetId}`;
    if (sentMap[key]) return;
    setSentMap((prev) => ({ ...prev, [key]: 'sending' }));
    try {
      await onSendToTarget(targetType, targetId, note.trim(), targetName);
      setSentMap((prev) => ({ ...prev, [key]: 'sent' }));
    } catch (err) {
      setSentMap((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      Alert.alert('Share Error', err.message);
    }
  }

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
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="paper-plane" size={18} color={theme.accent} />
              <Text style={[styles.title, { color: theme.ink }]}>{title}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={22} color={theme.ink} />
            </TouchableOpacity>
          </View>

          <TextInput
            style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
            placeholder={placeholder}
            placeholderTextColor={theme.placeholder}
            value={note}
            onChangeText={setNote}
          />

          <TextInput
            style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink, borderColor: theme.border }]}
            placeholder="Search friends or groups..."
            placeholderTextColor={theme.placeholder}
            value={search}
            onChangeText={setSearch}
          />

          {loading ? (
            <ActivityIndicator size="small" color={theme.accent} style={{ marginVertical: 20 }} />
          ) : filteredFriends.length === 0 && filteredGroups.length === 0 ? (
            <Text style={{ color: theme.textMuted, textAlign: 'center', marginVertical: 18, fontSize: 13 }}>
              No friends or groups found.
            </Text>
          ) : (
            <ScrollView style={{ maxHeight: 310 }}>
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
