import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

const SERVER_URL_KEY = 'circlespace_server_url';
const GOOGLE_CLIENT_KEY = 'circlespace_google_client_id';

// Production Render backend URL (used automatically by standalone APK when Expo Go hostUri is absent)
const DEPLOYED_FALLBACK_URL = 'https://friends-space.onrender.com';

function getDefaultServerUrl() {
  const hostUri =
    Constants.expoConfig?.hostUri ||
    Constants.manifest2?.extra?.expoGo?.debuggerHost ||
    '';

  if (hostUri) {
    const host = hostUri.split(':')[0];
    if (host) {
      return `http://${host}:4000`;
    }
  }
  return DEPLOYED_FALLBACK_URL || 'http://localhost:4000';
}

let cachedUrl = getDefaultServerUrl();
let cachedGoogleClientId = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID || '';

export async function initServerUrl() {
  const [savedUrl, savedGoogleId] = await Promise.all([
    AsyncStorage.getItem(SERVER_URL_KEY),
    AsyncStorage.getItem(GOOGLE_CLIENT_KEY),
  ]);
  const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
  cachedUrl = isDev && savedUrl ? savedUrl.replace(/\/$/, '') : getDefaultServerUrl();
  cachedGoogleClientId = savedGoogleId || process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID || '';
  return cachedUrl;
}

export function getServerUrl() {
  return cachedUrl;
}

export async function setServerUrl(url) {
  const clean = (url || '').trim().replace(/\/$/, '');
  if (!clean) {
    await AsyncStorage.removeItem(SERVER_URL_KEY);
    cachedUrl = getDefaultServerUrl();
  } else {
    await AsyncStorage.setItem(SERVER_URL_KEY, clean);
    cachedUrl = clean;
  }
  return cachedUrl;
}

export function getGoogleClientId() {
  return cachedGoogleClientId;
}

export async function setGoogleClientId(clientId) {
  const clean = (clientId || '').trim();
  if (!clean) {
    await AsyncStorage.removeItem(GOOGLE_CLIENT_KEY);
    cachedGoogleClientId = '';
  } else {
    await AsyncStorage.setItem(GOOGLE_CLIENT_KEY, clean);
    cachedGoogleClientId = clean;
  }
  return cachedGoogleClientId;
}
