import React, { useCallback, useEffect, useState } from 'react';
import {
  Home,
  MessageCircle,
  Bell,
  User,
  PlusSquare,
  Download,
  LogOut,
  Sparkles,
  Users,
  Music,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFetch, getToken, setToken } from './api';
import AppDownloadModal from './components/AppDownloadModal';
import FeedAndStories from './components/FeedAndStories';
import StoryViewerModal from './components/StoryViewerModal';
import WebCreateModal from './components/WebCreateModal';
import ChatWorkspace from './components/ChatWorkspace';
import ProfileView from './components/ProfileView';
import Avatar from './components/Avatar';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authTab, setAuthTab] = useState('login'); // 'login' | 'register'
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  const [activeTab, setActiveTab] = useState('feed'); // 'feed' | 'messages' | 'profile'
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [createMode, setCreateMode] = useState(null); // null | 'story' | 'post'
  const [repostStory, setRepostStory] = useState(null);
  const [storyUser, setStoryUser] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [notifBadgeCount, setNotifBadgeCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifData, setNotifData] = useState({
    followRequests: [],
    storyMentions: [],
    commentTags: [],
    collabInvites: [],
  });

  const syncBadges = useCallback(async () => {
    if (!getToken()) return;
    try {
      const [sum, notifs] = await Promise.allSettled([
        apiFetch('/api/dm/unread-summary'),
        apiFetch('/api/posts/notifications'),
      ]);
      if (sum.status === 'fulfilled') setUnreadChatCount(Number(sum.value?.unreadConversationsCount || 0));
      if (notifs.status === 'fulfilled') setNotifBadgeCount(Number(notifs.value?.unreadCount || 0));
    } catch {}
  }, []);

  const loadMe = useCallback(async () => {
    const tk = getToken();
    if (!tk) {
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch('/api/auth/me');
      setUser(data.user);
      syncBadges();
    } catch {
      setToken('');
    } finally {
      setLoading(false);
    }
  }, [syncBadges]);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  useEffect(() => {
    if (!user) return;
    const t = setInterval(syncBadges, 10000);
    return () => clearInterval(t);
  }, [user, syncBadges]);

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError('');
    try {
      if (authTab === 'login') {
        const data = await apiFetch('/api/auth/login', {
          method: 'POST',
          body: { emailOrUsername: email.trim(), password },
        });
        setToken(data.token);
        setUser(data.user);
        syncBadges();
      } else {
        const data = await apiFetch('/api/auth/register', {
          method: 'POST',
          body: { name: name.trim(), username: username.trim(), email: email.trim(), password },
        });
        setToken(data.token);
        setUser(data.user);
        syncBadges();
      }
    } catch (err) {
      setAuthError(err.message);
    }
  }

  function handleLogout() {
    setToken('');
    setUser(null);
    setUnreadChatCount(0);
    setNotifBadgeCount(0);
  }

  async function openNotifications() {
    setNotifOpen(true);
    try {
      const data = await apiFetch('/api/posts/notifications');
      setNotifData({
        followRequests: data.followRequests || [],
        storyMentions: data.storyMentions || [],
        commentTags: data.commentTags || [],
        collabInvites: data.collabInvites || [],
      });
      await apiFetch('/api/posts/notifications/read', { method: 'POST' });
      syncBadges();
    } catch {}
  }

  async function acceptFriend(friendshipId, action) {
    await apiFetch('/api/friends/respond', { method: 'POST', body: { friendshipId, action } });
    openNotifications();
    setRefreshKey((k) => k + 1);
  }

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <div>Loading CircleSpace Web...</div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-wrap">
          <div className="brand-badge">CS</div>
          <span>CircleSpace</span>
        </div>

        <nav className="nav-links">
          {user && (
            <>
              <button className={`nav-btn ${activeTab === 'feed' ? 'active' : ''}`} onClick={() => setActiveTab('feed')}>
                <Home size={16} /> Feed
              </button>
              <button className="nav-btn" onClick={() => { setRepostStory(null); setCreateMode('story'); }}>
                <PlusSquare size={16} /> Create
              </button>
              <button className={`nav-btn ${activeTab === 'messages' ? 'active' : ''}`} onClick={() => setActiveTab('messages')}>
                <MessageCircle size={16} /> Messages
                {unreadChatCount > 0 && <span className="badge-count">{unreadChatCount}</span>}
              </button>
              <button className="nav-btn" onClick={openNotifications}>
                <Bell size={16} />
                {notifBadgeCount > 0 && <span className="badge-count">{notifBadgeCount}</span>}
              </button>
              <button className={`nav-btn ${activeTab === 'profile' ? 'active' : ''}`} onClick={() => setActiveTab('profile')}>
                <User size={16} /> Profile
              </button>
            </>
          )}

          <button className="btn-download" onClick={() => setDownloadOpen(true)}>
            <Download size={15} /> Download App
          </button>

          {user && (
            <button className="btn-ghost" onClick={handleLogout} title="Sign Out">
              <LogOut size={15} />
            </button>
          )}
        </nav>
      </header>

      <main className="container">
        {!user ? (
          <>
            <div className="landing-grid">
              <div>
                <span className="badge-count" style={{ background: 'rgba(99,102,241,0.22)', color: '#a5b4fc', padding: '5px 10px', fontSize: 12 }}>
                  Web &amp; Mobile Synchronized
                </span>
                <h1 className="hero-title">
                  Share Moments with <span className="gradient-text">Your Inner Circle</span>
                </h1>
                <p style={{ color: 'var(--muted)', fontSize: 16, lineHeight: 1.6, maxWidth: 540 }}>
                  Experience CircleSpace directly in your browser OR download the mobile app right here.
                  Real-time DM &amp; Group Circles, 24h Stories with Music Waveform Trimming, Calligraphy Overlays,
                  @Mentions, and Collaborative Posts — all backed by live SQLite &amp; Socket.IO.
                </p>
                <div style={{ display: 'flex', gap: 12, marginTop: 22, flexWrap: 'wrap' }}>
                  <button className="btn-download" onClick={() => setDownloadOpen(true)} style={{ padding: '13px 20px', fontSize: 15 }}>
                    <Download size={18} /> Download Mobile App
                  </button>
                  <button className="btn-ghost" onClick={() => setAuthTab('register')} style={{ padding: '13px 18px', fontSize: 14 }}>
                    Create Web Account
                  </button>
                </div>
              </div>

              <div className="card">
                <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
                  <button className={authTab === 'login' ? 'btn-primary' : 'btn-ghost'} style={{ flex: 1, justifyContent: 'center' }} onClick={() => setAuthTab('login')}>
                    Sign In
                  </button>
                  <button className={authTab === 'register' ? 'btn-primary' : 'btn-ghost'} style={{ flex: 1, justifyContent: 'center' }} onClick={() => setAuthTab('register')}>
                    Register
                  </button>
                </div>

                <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {authTab === 'register' && (
                    <>
                      <input className="input" placeholder="Full Name" value={name} onChange={(e) => setName(e.target.value)} required />
                      <input className="input" placeholder="Username (e.g. rahul_99)" value={username} onChange={(e) => setUsername(e.target.value)} required />
                    </>
                  )}
                  <input
                    className="input"
                    placeholder={authTab === 'login' ? 'Email or Username' : 'Email'}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                  <input
                    className="input"
                    type="password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  {authError && <div style={{ color: '#f87171', fontSize: 13 }}>{authError}</div>}
                  <button className="btn-primary" type="submit" style={{ justifyContent: 'center', padding: 12, marginTop: 4 }}>
                    {authTab === 'login' ? 'Enter CircleSpace Web' : 'Create Account'}
                  </button>
                </form>
              </div>
            </div>

            <div className="feature-grid">
              {[
                { icon: Sparkles, title: '24h Stories + Fonts', desc: '20 Calligraphy/MS Word styles, @mentions, Close Friends, & drag/tilt editor.' },
                { icon: Music, title: 'Music Scrubber', desc: 'Audius & iTunes integration with single waveform cut & vibe suggestions.' },
                { icon: Users, title: 'Collabs & Circles', desc: 'Co-author dual avatar Posts, isolated Group Chats, & Mutual Friend suggestions.' },
                { icon: ShieldCheck, title: 'Real-Time Chat', desc: 'Socket.IO DM & Group chat with multi-media Gallery & Story forward locks.' },
              ].map((f) => {
                const Icon = f.icon;
                return (
                  <div key={f.title} className="card">
                    <Icon size={22} color="#818cf8" />
                    <h4 style={{ margin: '10px 0 6px' }}>{f.title}</h4>
                    <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13, lineHeight: 1.5 }}>{f.desc}</p>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <>
            {activeTab === 'feed' && (
              <FeedAndStories
                user={user}
                refreshKey={refreshKey}
                onOpenStory={setStoryUser}
                onOpenCreate={(mode) => {
                  setRepostStory(null);
                  setCreateMode(mode);
                }}
                onOpenRepost={(rp) => {
                  setRepostStory(rp);
                  setCreateMode('story');
                }}
              />
            )}

            {activeTab === 'messages' && (
              <ChatWorkspace
                user={user}
                onOpenSharedStory={setStoryUser}
                onUnreadChange={syncBadges}
              />
            )}

            {activeTab === 'profile' && (
              <ProfileView
                user={user}
                onRefreshUser={loadMe}
                onOpenMyStories={setStoryUser}
              />
            )}
          </>
        )}
      </main>

      <AppDownloadModal open={downloadOpen} onClose={() => setDownloadOpen(false)} />

      <WebCreateModal
        open={Boolean(createMode)}
        initialMode={createMode || 'story'}
        repostStory={repostStory}
        onClose={() => {
          setCreateMode(null);
          setRepostStory(null);
        }}
        onCreated={() => setRefreshKey((k) => k + 1)}
      />

      <StoryViewerModal
        storyUser={storyUser}
        user={user}
        onClose={() => setStoryUser(null)}
        onDeleted={() => setRefreshKey((k) => k + 1)}
        onRepostMention={(rp) => {
          setRepostStory(rp);
          setCreateMode('story');
        }}
      />

      {notifOpen && (
        <div className="modal-backdrop" onClick={() => setNotifOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <strong>Notifications</strong>
              <button className="btn-ghost" onClick={() => setNotifOpen(false)} style={{ padding: 6 }}><X size={16} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 360, overflowY: 'auto' }}>
              {notifData.followRequests.map((fr) => (
                <div key={`fr_${fr.friendship_id}`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Avatar name={fr.name} avatarUrl={fr.avatar_url} color={fr.avatar_color} size={32} />
                  <span style={{ flex: 1, fontSize: 13 }}><strong>@{fr.username}</strong> sent a friend request</span>
                  <button className="btn-download" onClick={() => acceptFriend(fr.friendship_id, 'accept')}>Accept</button>
                  <button className="btn-ghost" onClick={() => acceptFriend(fr.friendship_id, 'reject')}>No</button>
                </div>
              ))}
              {notifData.storyMentions.map((sm) => (
                <div key={`sm_${sm.id}`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Avatar name={sm.name} avatarUrl={sm.avatar_url} color={sm.avatar_color} size={32} />
                  <span style={{ flex: 1, fontSize: 13 }}><strong>@{sm.username}</strong> mentioned you in their story</span>
                  <button className="btn-primary" onClick={() => { setNotifOpen(false); setRepostStory({ id: sm.story_id, image_url: sm.image_url, media_type: sm.media_type, ownerId: sm.user_id, ownerUsername: sm.username }); setCreateMode('story'); }}>
                    Repost
                  </button>
                </div>
              ))}
              {notifData.commentTags.map((ct) => (
                <div key={`ct_${ct.id}`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Avatar name={ct.actor_name} avatarUrl={ct.actor_avatar} color={ct.actor_color} size={32} />
                  <span style={{ fontSize: 13 }}><strong>@{ct.actor_username}</strong> tagged you: {ct.text}</span>
                </div>
              ))}
              {!notifData.followRequests.length && !notifData.storyMentions.length && !notifData.commentTags.length && !notifData.collabInvites.length && (
                <div style={{ color: 'var(--muted)', textAlign: 'center', padding: 18 }}>No notifications yet!</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
