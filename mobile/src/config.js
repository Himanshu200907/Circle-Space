// HINGLISH SUMMARY (FE-A): Ye file app ko backend server ka address (Release APK me https://friends-space.onrender.com) aur Google OAuth Client IDs deti hai.

/**
 * @file config.js
 * @description Runtime configuration for backend server URL discovery and Google OAuth Client ID.
 *
 * Layer / Owner: Mobile Configuration & Persistence (`src/config.js`).
 * Key Symbols:
 *   - `initServerUrl`: Hydrates cached URL / OAuth client ID from `AsyncStorage` during app boot.
 *   - `getServerUrl` / `setServerUrl`: Synchronous reader and persisted updater for backend base URL.
 *   - `getGoogleClientId` / `setGoogleClientId`: Reader and persisted updater for Google OAuth Client ID.
 *
 * Server URL Resolution Flow:
 *   1. In Expo Go dev mode, `Constants.expoConfig.hostUri` supplies the developer laptop's LAN IP -> `http://<host>:4000`.
 *   2. In standalone production APKs (no `hostUri`), it automatically falls back to `DEPLOYED_FALLBACK_URL`.
 *   3. In `__DEV__` builds, a manually saved AsyncStorage URL overrides the auto-detected host for local Wi-Fi testing.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';

// AsyncStorage keys for persisting developer server overrides and Google OAuth config
const SERVER_URL_KEY = 'circlespace_server_url';
const GOOGLE_CLIENT_KEY = 'circlespace_google_client_id';

// Production Render backend URL (used automatically by standalone APK when Expo Go hostUri is absent)
const DEPLOYED_FALLBACK_URL = 'https://friends-space.onrender.com';

/**
 * Infers the default backend URL from Expo's Metro packager host in development,
 * or falls back to the deployed Render URL in standalone builds.
 *
 * @returns {string} Base server URL without trailing slash.
 */
function getDefaultServerUrl() {
  const hostUri =
    Constants.expoConfig?.hostUri ||
    Constants.manifest2?.extra?.expoGo?.debuggerHost ||
    '';

  if (hostUri) {
    // Strip Metro port (e.g. :8081) and target Express backend on port 4000
    const host = hostUri.split(':')[0];
    if (host) {
      return `http://${host}:4000`;
    }
  }
  return DEPLOYED_FALLBACK_URL || 'http://localhost:4000';
}

// In-memory cached values for fast synchronous reads inside apiFetch and Socket.IO
let cachedUrl = getDefaultServerUrl();
let cachedGoogleClientId = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID || '';

/**
 * Hydrates persisted server URL (dev builds only) and Google Client ID from AsyncStorage.
 * Called once by `AuthProvider` before making `/api/auth/me`.
 *
 * @returns {Promise<string>} Resolved active server URL.
 */
export async function initServerUrl() {
  const [savedUrl, savedGoogleId] = await Promise.all([
    AsyncStorage.getItem(SERVER_URL_KEY),
    AsyncStorage.getItem(GOOGLE_CLIENT_KEY),
  ]);
  const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
  // Ignore any stale dev override in production APK builds so end users always hit production
  cachedUrl = isDev && savedUrl ? savedUrl.replace(/\/$/, '') : getDefaultServerUrl();
  cachedGoogleClientId = savedGoogleId || process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID || '';
  return cachedUrl;
}

/**
 * Returns the currently active backend base URL synchronously.
 */
export function getServerUrl() {
  return cachedUrl;
}

/**
 * Updates and persists a custom backend URL (or resets to default if empty).
 *
 * @param {string} url - New server URL (trailing slash is stripped).
 * @returns {Promise<string>} Active server URL after update.
 */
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

/**
 * Returns the cached Google OAuth Client ID (if configured).
 */
export function getGoogleClientId() {
  return cachedGoogleClientId;
}

/**
 * Saves or clears a runtime Google OAuth Client ID override in AsyncStorage.
 *
 * @param {string} clientId - Google OAuth 2.0 Client ID.
 * @returns {Promise<string>} Updated Client ID.
 */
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
