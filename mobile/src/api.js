// HINGLISH SUMMARY (FE-A): Poori mobile app backend se baat karne ke liye yahi file use karti hai — apiFetch har request me JWT token lagata hai aur Render cold-start ke liye 60s wait karta hai.
// Photo/video/audio bhejne ke liye uploadWithXhr (FormData) use hota hai, aur resolveMediaUrl relative paths ko full HTTPS URL me badalta hai.

/**
 * @file api.js
 * @description Centralized HTTP client and media URL resolver for the mobile app.
 *
 * Layer / Owner: Mobile Networking / API Transport Layer (`src/api.js`).
 * Key Symbols:
 *   - `uploadWithXhr`: Multipart `FormData` upload helper backed by `XMLHttpRequest`.
 *   - `apiFetch`: Unified JSON/multipart request wrapper with bearer auth and timeout handling.
 *   - `resolveMediaUrl`: Normalizes relative server paths (`/uploads/...`) into absolute URLs.
 *
 * Request Flow:
 *   1. Reads the active server base URL from `config.js` (`getServerUrl()`).
 *   2. Routes `isFormData` requests through `XMLHttpRequest` (more reliable than `fetch` for RN file URIs).
 *   3. Routes JSON requests through `fetch` with an `AbortController` timeout (default 60s for Render cold starts).
 *   4. Normalizes non-2xx responses into `Error` objects carrying `.status` and `.upgradeRequired`.
 */
import { getServerUrl } from './config';

/**
 * Executes a multipart `FormData` request using `XMLHttpRequest`.
 * React Native's `fetch` can drop or mis-encode local `file://`/`content://` FormData parts on Android,
 * so XHR is used for photo, video, audio, and avatar uploads.
 *
 * @param {string} url - Fully qualified target URL.
 * @param {object} options - Request method, FormData body, JWT token, and timeout in ms.
 * @returns {Promise<object>} Parsed JSON response payload.
 */
function uploadWithXhr(url, { method = 'POST', body, token, timeoutMs = 45000 }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.timeout = timeoutMs;
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }
    xhr.setRequestHeader('Accept', 'application/json');

    xhr.onload = () => {
      // Safely parse JSON response; fall back to empty object on non-JSON error pages
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        // Preserve HTTP status and Pro-tier upgrade flag so UI can prompt upgrade if limit reached
        const err = new Error(data.error || `Upload failed (${xhr.status})`);
        err.status = xhr.status;
        err.upgradeRequired = Boolean(data.upgradeRequired);
        reject(err);
      }
    };

    xhr.ontimeout = () => {
      reject(new Error('Upload timed out. Check your internet or server connection.'));
    };

    xhr.onerror = () => {
      reject(new Error('Network error during upload. Check server connection.'));
    };

    xhr.send(body);
  });
}

/**
 * Performs an authenticated API request against the configured FriendSpace backend.
 *
 * @param {string} path - API path starting with `/` (e.g., `/api/posts/feed`).
 * @param {object} [options]
 * @param {string} [options.method='GET'] - HTTP method.
 * @param {object|FormData} [options.body] - JSON payload or `FormData` instance.
 * @param {string} [options.token] - Bearer JWT token.
 * @param {boolean} [options.isFormData=false] - Set true to use `uploadWithXhr`.
 * @param {number} [options.timeoutMs=60000] - Request timeout (60s accommodates free-tier server cold starts).
 * @returns {Promise<object>} Parsed JSON response.
 */
export async function apiFetch(path, { method = 'GET', body, token, isFormData = false, timeoutMs = 60000 } = {}) {
  const baseUrl = getServerUrl();
  const fullUrl = `${baseUrl}${path}`;

  // Delegate multipart uploads to XHR helper with at least 45s timeout
  if (isFormData) {
    return uploadWithXhr(fullUrl, { method, body, token, timeoutMs: Math.max(timeoutMs, 45000) });
  }

  const headers = { Accept: 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  // Guard against hung sockets during Render wake-up or dead Wi-Fi using AbortController
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let res;
  try {
    res = await fetch(fullUrl, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller?.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutErr = new Error('Server took too long to respond (waking up or slow network). Try again.');
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.upgradeRequired = Boolean(data.upgradeRequired);
    throw err;
  }

  return data;
}

/**
 * Resolves a stored media path (relative `/uploads/...` or external `http...` URL)
 * into a loadable URI for Image, Video, or Audio players.
 *
 * @param {string|null|undefined} relativePath - Path returned by the backend.
 * @returns {string|null} Full URL or `null` when empty.
 */
export function resolveMediaUrl(relativePath) {
  if (!relativePath) return null;
  if (relativePath.startsWith('http')) return relativePath;
  return `${getServerUrl()}${relativePath}`;
}
