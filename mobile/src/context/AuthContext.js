import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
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

  // Prevents stale in-flight API calls from restoring user after 1-tap logout
  const activeTokenRef = useRef(null);

  const fetchNotifications = useCallback(async (explicitToken) => {
    const tk = explicitToken || activeTokenRef.current;
    if (!tk) return;
    try {
      const data = await apiFetch('/api/friends', { token: tk });
      if (activeTokenRef.current !== tk) return;
      setPendingRequests(data.incomingRequests || []);
    } catch {
      // Ignore background poll error
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await initServerUrl();
        const savedToken = await AsyncStorage.getItem(TOKEN_KEY);
        if (savedToken) {
          activeTokenRef.current = savedToken;
          const data = await apiFetch('/api/auth/me', { token: savedToken });
          if (activeTokenRef.current === savedToken) {
            setToken(savedToken);
            setUser(data.user);
            if (data.stats) setStats(data.stats);
            await fetchNotifications(savedToken);
          }
        }
      } catch {
        activeTokenRef.current = null;
        await AsyncStorage.removeItem(TOKEN_KEY);
      } finally {
        setLoading(false);
      }
    })();
  }, [fetchNotifications]);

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
    activeTokenRef.current = data.token;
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
    activeTokenRef.current = data.token;
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.user);
  }

  async function loginWithGoogle(email, name, avatarUrl = '') {
    const data = await apiFetch('/api/auth/google', {
      method: 'POST',
      body: { email, name, avatarUrl },
    });
    activeTokenRef.current = data.token;
    await AsyncStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.user);
    await fetchNotifications(data.token);
  }

  async function loginWithToken(jwtToken) {
    activeTokenRef.current = jwtToken;
    const data = await apiFetch('/api/auth/me', { token: jwtToken });
    if (activeTokenRef.current !== jwtToken) return;
    await AsyncStorage.setItem(TOKEN_KEY, jwtToken);
    setToken(jwtToken);
    setUser(data.user);
    if (data.stats) setStats(data.stats);
    await fetchNotifications(jwtToken);
  }

  async function refreshUser() {
    const tk = activeTokenRef.current;
    if (!tk) return;
    try {
      const data = await apiFetch('/api/auth/me', { token: tk });
      if (activeTokenRef.current !== tk) return;
      setUser(data.user);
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
    setUser(data.user);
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
    setUser(data.user);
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
    setUser(data.user);
    return data;
  }

  async function logout() {
    // Clear synchronously first so UI switches to Login immediately in 1 tap
    activeTokenRef.current = null;
    setToken(null);
    setUser(null);
    setPendingRequests([]);
    setStats({ friendsCount: 0, groupsCount: 0, photosCount: 0, bestStreak: 0 });
    await AsyncStorage.removeItem(TOKEN_KEY);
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
        loginWithToken,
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
