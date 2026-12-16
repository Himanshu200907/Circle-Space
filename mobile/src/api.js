import { getServerUrl } from './config';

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
      let data = {};
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = {};
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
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

export async function apiFetch(path, { method = 'GET', body, token, isFormData = false, timeoutMs = 18000 } = {}) {
  const baseUrl = getServerUrl();
  const fullUrl = `${baseUrl}${path}`;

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

export function resolveMediaUrl(relativePath) {
  if (!relativePath) return null;
  if (relativePath.startsWith('http')) return relativePath;
  return `${getServerUrl()}${relativePath}`;
}
