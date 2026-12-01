import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { io } from 'socket.io-client';
import { apiFetch } from '../api';
import { getServerUrl } from '../config';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import ScreenBackground from '../components/ScreenBackground';
import Avatar from '../components/Avatar';

function formatTime(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr.replace(' ', 'T') + (dateStr.includes('Z') ? '' : 'Z'));
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export default function DirectChatScreen({ route, navigation }) {
  const { friend } = route.params;
  const { user, token } = useAuth();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();

  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const socketRef = useRef(null);
  const flatListRef = useRef(null);

  useEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Avatar name={friend.name} avatarUrl={friend.avatar_url} color={friend.avatar_color} size={32} />
          <View>
            <Text style={{ color: theme.ink, fontWeight: '700', fontSize: 15 }}>{friend.name}</Text>
            <Text style={{ color: theme.textMuted, fontSize: 11 }}>@{friend.username}</Text>
          </View>
        </View>
      ),
    });
  }, [friend, navigation, theme]);

  const loadHistory = useCallback(async () => {
    try {
      const data = await apiFetch(`/api/dm/${friend.id}`, { token });
      setMessages(data.messages || []);
    } catch (err) {
      Alert.alert('Error', err.message);
    }
  }, [friend.id, token]);

  useEffect(() => {
    loadHistory();

    const socket = io(getServerUrl(), {
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('join_dm', friend.id);
    });

    socket.on('receive_dm', (msg) => {
      const relevant =
        (msg.sender_id === user.id && msg.receiver_id === friend.id) ||
        (msg.sender_id === friend.id && msg.receiver_id === user.id);
      if (relevant) {
        setMessages((prev) => [...prev, msg]);
      }
    });

    return () => {
      socket.emit('leave_dm', friend.id);
      socket.disconnect();
    };
  }, [friend.id, token, user.id, loadHistory]);

  function handleSend() {
    if (!text.trim() || !socketRef.current) return;
    socketRef.current.emit('send_dm', { friendId: friend.id, content: text.trim() });
    setText('');
  }

  return (
    <ScreenBackground>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={90}
      >
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 14, paddingBottom: 16 }}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
          ListEmptyComponent={
            <Text style={{ color: theme.textMuted, textAlign: 'center', marginTop: 40, fontSize: 13 }}>
              Start a private 1-on-1 chat with {friend.name}.
            </Text>
          }
          renderItem={({ item }) => {
            const isMe = item.sender_id === user.id;
            return (
              <View
                style={[
                  styles.bubble,
                  isMe
                    ? { alignSelf: 'flex-end', backgroundColor: theme.bubbleMe, borderBottomRightRadius: 4 }
                    : {
                        alignSelf: 'flex-start',
                        backgroundColor: theme.bubbleOther,
                        borderBottomLeftRadius: 4,
                        borderWidth: 1,
                        borderColor: theme.border,
                      },
                ]}
              >
                <Text style={{ color: isMe ? '#fff' : theme.ink, fontSize: 15, lineHeight: 20 }}>
                  {item.content}
                </Text>
                <Text
                  style={{
                    color: isMe ? 'rgba(255,255,255,0.75)' : theme.textMuted,
                    fontSize: 10,
                    alignSelf: 'flex-end',
                    marginTop: 3,
                  }}
                >
                  {formatTime(item.created_at)}
                </Text>
              </View>
            );
          }}
        />

        <View
          style={[
            styles.inputBar,
            {
              backgroundColor: theme.surface,
              borderTopColor: theme.border,
              paddingBottom: Math.max(insets.bottom, 10),
            },
          ]}
        >
          <TextInput
            style={[styles.input, { backgroundColor: theme.surfaceMuted, color: theme.ink }]}
            placeholder={`Message ${friend.name}...`}
            placeholderTextColor={theme.placeholder}
            value={text}
            onChangeText={setText}
          />
          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: theme.primary }, !text.trim() && { opacity: 0.4 }]}
            onPress={handleSend}
            disabled={!text.trim()}
          >
            <Ionicons name="arrow-up" size={18} color={theme.primaryText || '#fff'} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </ScreenBackground>
  );
}

const styles = StyleSheet.create({
  bubble: { maxWidth: '78%', paddingHorizontal: 13, paddingVertical: 9, borderRadius: 16, marginBottom: 8 },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 8,
    gap: 8,
    borderTopWidth: 1,
  },
  input: { flex: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14 },
  sendBtn: { padding: 10, borderRadius: 20 },
});
