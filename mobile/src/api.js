import { getServerUrl } from './config';

function uploadWithXhr(url, { method = 'POST', body, token }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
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

    xhr.onerror = () => {
      reject(new Error('Network error during upload. Check server connection.'));
    };

    xhr.send(body);
  });
}

export async function apiFetch(path, { method = 'GET', body, token, isFormData = false } = {}) {
  const baseUrl = getServerUrl();
  const fullUrl = `${baseUrl}${path}`;

  if (isFormData) {
    return uploadWithXhr(fullUrl, { method, body, token });
  }

  const headers = { Accept: 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (body) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(fullUrl, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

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
