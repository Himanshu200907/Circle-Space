import React, { useState, useEffect } from 'react';
import { resolveMediaUrl } from '../api';

export default function Avatar({ name = '?', avatarUrl = '', color = '#6366f1', size = 40 }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);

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
      {avatarUrl && !imgFailed ? (
        <img
          src={resolveMediaUrl(avatarUrl)}
          alt={name}
          onError={() => setImgFailed(true)}
        />
      ) : (
        initial
      )}
    </div>
  );
}
