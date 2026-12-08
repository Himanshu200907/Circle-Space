import React, { useEffect, useState } from 'react';
import { Globe, Lock, Save, Upload } from 'lucide-react';
import { apiFetch, getWebFilterCss, resolveMediaUrl } from '../api';
import Avatar from './Avatar';

export default function ProfileView({ user, onRefreshUser, onOpenMyStories }) {
  const [posts, setPosts] = useState([]);
  const [stories, setStories] = useState([]);
  const [name, setName] = useState(user?.name || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [isPublic, setIsPublic] = useState(Boolean(user?.is_public ?? 1));
  const [saving, setSaving] = useState(false);

  async function loadMe() {
    const data = await apiFetch('/api/posts/me');
    setPosts(data.posts || []);
    setStories(data.stories || []);
  }

  useEffect(() => {
    loadMe().catch(() => {});
  }, []);

  async function saveProfile(e) {
    e.preventDefault();
    try {
      setSaving(true);
      await apiFetch('/api/auth/profile', {
        method: 'PUT',
        body: { name, bio, isPublic },
      });
      await onRefreshUser?.();
      alert('Profile updated!');
    } finally {
      setSaving(false);
    }
  }

  async function uploadAvatar(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const form = new FormData();
    form.append('avatar', file);
    await apiFetch('/api/auth/avatar', { method: 'POST', body: form, isFormData: true });
    await onRefreshUser?.();
  }

  return (
    <div style={{ maxWidth: 820, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card" style={{ display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <Avatar name={user?.name} avatarUrl={user?.avatar_url} color={user?.avatar_color} size={84} />
          <label className="btn-ghost" style={{ marginTop: 8, fontSize: 11, padding: '5px 8px', cursor: 'pointer', justifyContent: 'center' }}>
            <Upload size={12} /> Photo
            <input type="file" accept="image/*" style={{ display: 'none' }} onChange={uploadAvatar} />
          </label>
        </div>

        <form onSubmit={saveProfile} style={{ flex: 1, minWidth: 240, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <strong style={{ fontSize: 18 }}>@{user?.username}</strong>
            <button type="button" className="btn-ghost" onClick={() => setIsPublic((v) => !v)} style={{ fontSize: 12 }}>
              {isPublic ? <Globe size={14} /> : <Lock size={14} />}
              {isPublic ? 'Public Account' : 'Private Account'}
            </button>
          </div>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
          <input className="input" value={bio} onChange={(e) => setBio(e.target.value)} placeholder="Bio..." />
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="btn-primary" type="submit" disabled={saving}>
              <Save size={15} /> {saving ? 'Saving...' : 'Save Profile'}
            </button>
            {stories.length > 0 && (
              <button
                type="button"
                className="btn-download"
                onClick={() =>
                  onOpenMyStories({
                    userId: user.id,
                    name: user.name,
                    username: user.username,
                    avatar_color: user.avatar_color,
                    avatar_url: user.avatar_url,
                    items: stories,
                  })
                }
              >
                View My Active Stories ({stories.length})
              </button>
            )}
          </div>
        </form>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>My Posts &amp; Collaborations ({posts.length})</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
          {posts.map((p) => (
            <div key={p.id} style={{ borderRadius: 12, overflow: 'hidden', background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
              {p.image_url && (
                p.media_type === 'video' ? (
                  <video src={resolveMediaUrl(p.image_url)} style={{ width: '100%', height: 180, objectFit: 'cover' }} />
                ) : (
                  <img src={resolveMediaUrl(p.image_url)} alt={p.caption || 'Post'} style={{ width: '100%', height: 180, objectFit: 'cover', filter: getWebFilterCss(p.filter) }} />
                )
              )}
              <div style={{ padding: 8, fontSize: 12 }}>
                <div style={{ color: 'var(--muted)' }}>
                  {p.collab_username ? `@${p.creator_username} & @${p.collab_username}` : `@${p.creator_username || user?.username}`}
                </div>
                {!!p.caption && <div style={{ marginTop: 3 }}>{p.caption}</div>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
