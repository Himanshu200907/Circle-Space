import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { io } from 'socket.io-client';
import { apiFetch } from '../api';
import { getServerUrl, initServerUrl } from '../config';

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
} catch {
  // Ignore if notifications handler unsupported on platform
}

const TOKEN_KEY = 'circlespace_jwt_token';
const USER_CACHE_KEY = 'circlespace_cached_user';
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [stats, setStats] = useState({ friendsCount: 0, groupsCount: 0, photosCount: 0, bestStreak: 0 });
  const [pendingRequests, setPendingRequests] = useState([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [notifBadgeCount, setNotifBadgeCount] = useState(0);
  const [pendingGameInvite, setPendingGameInvite] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  // Prevents stale in-flight API calls from restoring user after 1-tap logout
  const activeTokenRef = useRef(null);
  const activeChatRef = useRef(null); // { kind: 'dm' | 'group', id }
  const seenMsgKeysRef = useRef(new Set());
  const globalSocketRef = useRef(null);

  const setActiveChat = useCallback((chatObj) => {
    activeChatRef.current = chatObj || null;
  }, []);

  const triggerLocalChatBanner = useCallback(async ({ key, title, body }) => {
    if (!key || seenMsgKeysRef.current.has(key)) return;
    seenMsgKeysRef.current.add(key);
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: title || 'New Message',
          body: body || 'Sent you a message',
          sound: 'default',
        },
        trigger: null,
      });
    } catch {
      // Ignore permission/emulator notification error
    }
  }, []);

  const fetchNotifications = useCallback(async (explicitToken) => {
    const tk = explicitToken || activeTokenRef.current;
    if (!tk) return;
    try {
      const [frData, summaryData, notifData] = await Promise.allSettled([
        apiFetch('/api/friends', { token: tk }),
        apiFetch('/api/dm/unread-summary', { token: tk }),
        apiFetch('/api/posts/notifications', { token: tk }),
      ]);
      if (activeTokenRef.current !== tk) return;
      if (frData.status === 'fulfilled') {
        setPendingRequests(frData.value.incomingRequests || []);
      }
      if (summaryData.status === 'fulfilled') {
        const s = summaryData.value;
        setUnreadChatCount(Number(s?.unreadConversationsCount || 0));
      }
      if (notifData.status === 'fulfilled') {
        setNotifBadgeCount(Number(notifData.value?.unreadCount || 0));
      }
    } catch {
      // Ignore background poll error
    }
  }, []);

  const persistUser = useCallback(async (nextUser) => {
    setUser(nextUser || null);
    try {
      if (nextUser) {
        await AsyncStorage.setItem(USER_CACHE_KEY, JSON.stringify(nextUser));
      } else {
        await AsyncStorage.removeItem(USER_CACHE_KEY);
      }
    } catch {
      // ignore cache write error
    }
  }, []);

  useEffect(() => {
    let retryTimer = null;
    (async () => {
      try {
        await initServerUrl();
        const [savedToken, cachedUserRaw] = await Promise.all([
          AsyncStorage.getItem(TOKEN_KEY),
          AsyncStorage.getItem(USER_CACHE_KEY),
        ]);
        if (savedToken) {
          activeTokenRef.current = savedToken;
          let parsedCachedUser = null;
          if (cachedUserRaw) {
            try {
              const cachedUser = JSON.parse(cachedUserRaw);
              if (cachedUser && cachedUser.id) parsedCachedUser = cachedUser;
            } catch {
              // ignore corrupt cache
            }
          }

          const hydrateMe = async () => {
            try {
              const data = await apiFetch('/api/auth/me', { token: savedToken });
              if (activeTokenRef.current !== savedToken) return;
              setToken(savedToken);
              await persistUser(data.user);
              if (data.stats) setStats(data.stats);
              setLoading(false);
              fetchNotifications(savedToken);
            } catch (err) {
              if (err?.status === 401 || err?.status === 403) {
                activeTokenRef.current = null;
                setToken(null);
                await persistUser(null);
                await AsyncStorage.removeItem(TOKEN_KEY);
                setLoading(false);
              } else if (activeTokenRef.current === savedToken) {
                // Only show cached user on offline/cold-start once token exists, and retry verification shortly
                if (parsedCachedUser) {
                  setToken(savedToken);
                  setUser(parsedCachedUser);
                  setLoading(false);
                }
                retryTimer = setTimeout(() => {
                  if (activeTokenRef.current === savedToken) hydrateMe();
                }, 4000);
              }
            }
          };

          await hydrateMe();
        }
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [fetchNotifications, persistUser]);

  useEffect(() => {
    (async () => {
      try {
        await Notifications.requestPermissionsAsync();
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'FriendSpace Messages',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 200, 120, 200],
            sound: 'default',
          });
        }
      } catch {
        // Ignore if user declined or unsupported
      }
    })();
  }, []);

  useEffect(() => {
    if (!token) {
      if (globalSocketRef.current) {
        globalSocketRef.current.disconnect();
        globalSocketRef.current = null;
      }
      return;
    }

    const socket = io(getServerUrl(), {
      auth: { token },
      transports: ['websocket', 'polling'],
    });
    globalSocketRef.current = socket;

    socket.on('notify_chat', (payload) => {
      if (!payload) return;
      const act = activeChatRef.current;
      const inSameChat =
        act && act.kind === payload.kind && Number(act.id) === Number(payload.chatId);
      if (!inSameChat) {
        fetchNotifications(token);
        const title =
          payload.kind === 'group'
            ? `${payload.chatName} • ${payload.senderName}`
            : payload.senderName || payload.chatName;
        triggerLocalChatBanner({
          key: `${payload.kind}_${payload.chatId}_${payload.messageId || Date.now()}`,
          title,
          body: payload.body,
        });
      }
    });

    socket.on('memory_game_invite', (payload) => {
      if (!payload || !payload.groupId) return;
      setPendingGameInvite(payload);
      triggerLocalChatBanner({
        key: `game_invite_${payload.inviteId || Date.now()}`,
        title: `${payload.groupName || 'Group'} • ${payload.gameName || 'Dive into Old Memories'}`,
        body: `${payload.hostName || 'A friend'} invited you to play live!`,
      });
    });

    const interval = setInterval(() => {
      fetchNotifications(token);
    }, 25000);

    return () => {
      clearInterval(interval);
      socket.disconnect();
      globalSocketRef.current = null;
    };
  }, [token, fetchNotifications, triggerLocalChatBanner]);

  async function login(emailOrUsername, password) {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { emailOrUsername, password },
    });
    activeTokenRef.current = data.token;
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    await persistUser(data.user);
    await fetchNotifications(data.token);
  }

  async function register(name, username, email, password, birthday = '') {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name, username, email, password, birthday },
    });
    activeTokenRef.current = data.token;
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    await persistUser(data.user);
  }

  async function loginWithGoogle(email, name, avatarUrl = '', accessToken = '') {
    const data = await apiFetch('/api/auth/google', {
      method: 'POST',
      body: { email, name, avatarUrl, accessToken },
    });
    activeTokenRef.current = data.token;
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    await persistUser(data.user);
    await fetchNotifications(data.token);
    return data;
  }

  async function completeGoogleSignup(jwtToken, { name, username, birthday, password }) {
    await apiFetch('/api/auth/complete-google-signup', {
      method: 'POST',
      token: jwtToken,
      body: { name, username, birthday, password },
    });
    await loginWithToken(jwtToken);
  }

  async function loginWithToken(jwtToken) {
    activeTokenRef.current = jwtToken;
    const data = await apiFetch('/api/auth/me', { token: jwtToken });
    if (activeTokenRef.current !== jwtToken) return;
    await AsyncStorage.setItem(TOKEN_KEY, jwtToken);
    setToken(jwtToken);
    await persistUser(data.user);
    if (data.stats) setStats(data.stats);
    await fetchNotifications(jwtToken);
  }

  async function refreshUser() {
    const tk = activeTokenRef.current;
    if (!tk) return;
    try {
      const data = await apiFetch('/api/auth/me', { token: tk });
      if (activeTokenRef.current !== tk) return;
      await persistUser(data.user);
      if (data.stats) setStats(data.stats);
      await fetchNotifications(tk);
    } catch {
      // ignore if token invalidated
    }
  }

  async function updateProfile(fields) {
    const data = await apiFetch('/api/auth/profile', {
      method: 'PUT',
      token: activeTokenRef.current,
      body: fields,
    });
    await persistUser(data.user);
    return data;
  }

  async function uploadAvatar(asset) {
    const tk = activeTokenRef.current;
    let data;
    if (asset.base64) {
      data = await apiFetch('/api/auth/avatar', {
        method: 'POST',
        token: tk,
        body: { base64: asset.base64 },
      });
    } else {
      const form = new FormData();
      form.append('avatar', {
        uri: asset.uri,
        name: `dp_${Date.now()}.jpg`,
        type: asset.mimeType || 'image/jpeg',
      });
      data = await apiFetch('/api/auth/avatar', {
        method: 'POST',
        token: tk,
        body: form,
        isFormData: true,
      });
    }
    await persistUser(data.user);
    return data;
  }

  async function changePassword(currentPassword, newPassword) {
    return apiFetch('/api/auth/password', {
      method: 'POST',
      token: activeTokenRef.current,
      body: { currentPassword, newPassword },
    });
  }

  async function setSubscriptionTier(tier) {
    const data = await apiFetch('/api/auth/subscription', {
      method: 'POST',
      token: activeTokenRef.current,
      body: { tier },
    });
    await persistUser(data.user);
    return data;
  }

  async function logout() {
    // Clear synchronously first so UI switches to Login immediately in 1 tap
    activeTokenRef.current = null;
    setToken(null);
    await persistUser(null);
    setPendingRequests([]);
    setUnreadChatCount(0);
    setNotifBadgeCount(0);
    setPendingGameInvite(null);
    setStats({ friendsCount: 0, groupsCount: 0, photosCount: 0, bestStreak: 0 });
    await AsyncStorage.removeItem(TOKEN_KEY);
  }

  function clearPendingGameInvite() {
    setPendingGameInvite(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        stats,
        pendingRequests,
        unreadChatCount,
        notifBadgeCount,
        pendingGameInvite,
        clearPendingGameInvite,
        token,
        loading,
        login,
        register,
        loginWithGoogle,
        completeGoogleSignup,
        loginWithToken,
        refreshUser,
        fetchNotifications,
        setActiveChat,
        updateProfile,
        uploadAvatar,
        changePassword,
        setSubscriptionTier,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
