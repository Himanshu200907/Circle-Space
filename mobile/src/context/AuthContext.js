import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiFetch } from '../api';
import { initServerUrl } from '../config';

const TOKEN_KEY = 'circlespace_jwt_token';
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [stats, setStats] = useState({ friendsCount: 0, groupsCount: 0, photosCount: 0, bestStreak: 0 });
  const [pendingRequests, setPendingRequests] = useState([]);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchNotifications = useCallback(async (activeToken) => {
    const tk = activeToken || token;
    if (!tk) return;
    try {
      const data = await apiFetch('/api/friends', { token: tk });
      setPendingRequests(data.incomingRequests || []);
    } catch {
      // Ignore background poll error
    }
  }, [token]);

  useEffect(() => {
    (async () => {
      try {
        await initServerUrl();
        const savedToken = await AsyncStorage.getItem(TOKEN_KEY);
        if (savedToken) {
          const data = await apiFetch('/api/auth/me', { token: savedToken });
          setToken(savedToken);
          setUser(data.user);
          if (data.stats) setStats(data.stats);
          await fetchNotifications(savedToken);
        }
      } catch {
        await AsyncStorage.removeItem(TOKEN_KEY);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Poll incoming friend requests every 10s for in-app notification banner
  useEffect(() => {
    if (!token) return;
    const interval = setInterval(() => {
      fetchNotifications(token);
    }, 10000);
    return () => clearInterval(interval);
  }, [token, fetchNotifications]);

  async function login(emailOrUsername, password) {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: { emailOrUsername, password },
    });
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.user);
    await fetchNotifications(data.token);
  }

  async function register(name, username, email, password) {
    const data = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: { name, username, email, password },
    });
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.user);
  }

  async function loginWithGoogle(email, name, avatarUrl = '') {
    const data = await apiFetch('/api/auth/google', {
      method: 'POST',
      body: { email, name, avatarUrl },
    });
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.user);
    await fetchNotifications(data.token);
  }

  async function refreshUser() {
    if (!token) return;
    const data = await apiFetch('/api/auth/me', { token });
    setUser(data.user);
    if (data.stats) setStats(data.stats);
    await fetchNotifications(token);
  }

  async function updateProfile(fields) {
    const data = await apiFetch('/api/auth/profile', {
      method: 'PUT',
      token,
      body: fields,
    });
    setUser(data.user);
    return data;
  }

  async function uploadAvatar(asset) {
    let data;
    if (asset.base64) {
      data = await apiFetch('/api/auth/avatar', {
        method: 'POST',
        token,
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
        token,
        body: form,
        isFormData: true,
      });
    }
    setUser(data.user);
    return data;
  }

  async function changePassword(currentPassword, newPassword) {
    return apiFetch('/api/auth/password', {
      method: 'POST',
      token,
      body: { currentPassword, newPassword },
    });
  }

  async function setSubscriptionTier(tier) {
    const data = await apiFetch('/api/auth/subscription', {
      method: 'POST',
      token,
      body: { tier },
    });
    setUser(data.user);
    return data;
  }

  async function logout() {
    await AsyncStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setPendingRequests([]);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        stats,
        pendingRequests,
        token,
        loading,
        login,
        register,
        loginWithGoogle,
        refreshUser,
        fetchNotifications,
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
