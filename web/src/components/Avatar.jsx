import React from 'react';
import { resolveMediaUrl } from '../api';

export default function Avatar({ name = '?', avatarUrl = '', color = '#6366f1', size = 40 }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return (
    <div
      className="avatar"
      style={{
        width: size,
        height: size,
        backgroundColor: color || '#6366f1',
        fontSize: Math.round(size * 0.42),
      }}
    >
      {avatarUrl ? <img src={resolveMediaUrl(avatarUrl)} alt={name} /> : initial}
    </div>
  );
}
