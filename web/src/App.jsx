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
import { LandingExperience } from './components/LandingPortal';

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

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
        <div>Loading FriendSpace Web...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <LandingExperience
        onAuthSuccess={(loggedInUser, token) => {
          if (token) setToken(token);
          setUser(loggedInUser);
          syncBadges();
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-wrap">
          <img
            src="/favicon.png"
            alt="FriendSpace"
            className="brand-badge"
            style={{ padding: 0, objectFit: 'cover' }}
          />
          <span>FriendSpace</span>
        </div>

        <nav className="nav-links">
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

          <button className="btn-download" onClick={() => setDownloadOpen(true)}>
            <Download size={15} /> Download App
          </button>

          <button className="btn-ghost" onClick={handleLogout} title="Sign Out">
            <LogOut size={15} />
          </button>
        </nav>
      </header>

      <main className="container">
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
