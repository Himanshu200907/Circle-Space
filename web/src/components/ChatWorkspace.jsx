import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { Send, Image, Users, UserPlus, Sparkles, Search } from 'lucide-react';
import { apiFetch, getToken, resolveMediaUrl } from '../api';
import Avatar from './Avatar';

export default function ChatWorkspace({ user, onOpenSharedStory, onUnreadChange }) {
  const [tab, setTab] = useState('direct'); // 'direct' | 'groups' | 'discover'
  const [dms, setDms] = useState([]);
  const [groups, setGroups] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [incoming, setIncoming] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [activeChat, setActiveChat] = useState(null); // { kind: 'dm' | 'group', id, title, avatar }
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const socketRef = useRef(null);
  const bottomRef = useRef(null);

  async function loadLists() {
    try {
      const [dmData, grpData, frData, sugData] = await Promise.all([
        apiFetch('/api/dm/conversations'),
        apiFetch('/api/groups'),
        apiFetch('/api/friends'),
        apiFetch('/api/friends/suggestions'),
      ]);
      setDms(dmData.conversations || []);
      setGroups(grpData.groups || []);
      setIncoming(frData.incomingRequests || []);
      setSuggestions(sugData.suggestions || []);
      onUnreadChange?.();
    } catch {}
  }

  useEffect(() => {
    loadLists();
    const socket = io({ auth: { token: getToken() }, transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    socket.on('receive_dm', (msg) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      loadLists();
    });
    socket.on('receive_message', (msg) => {
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      loadLists();
    });

    return () => socket.disconnect();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function openDm(peer) {
    if (activeChat?.kind === 'dm') socketRef.current?.emit('leave_dm', activeChat.id);
    if (activeChat?.kind === 'group') socketRef.current?.emit('leave_group', activeChat.id);
    setActiveChat({ kind: 'dm', id: peer.id, title: peer.name, sub: `@${peer.username}` });
    const data = await apiFetch(`/api/dm/${peer.id}`);
    setMessages(data.messages || []);
    socketRef.current?.emit('join_dm', peer.id);
    loadLists();
  }

  async function openGroup(grp) {
    if (activeChat?.kind === 'dm') socketRef.current?.emit('leave_dm', activeChat.id);
    if (activeChat?.kind === 'group') socketRef.current?.emit('leave_group', activeChat.id);
    setActiveChat({ kind: 'group', id: grp.id, title: grp.name, sub: `${grp.member_count} members` });
    const data = await apiFetch(`/api/groups/${grp.id}/messages`);
    setMessages(data.messages || []);
    socketRef.current?.emit('join_group', grp.id);
    loadLists();
  }

  async function sendText(e) {
    e.preventDefault();
    if (!text.trim() || !activeChat) return;
    if (activeChat.kind === 'dm') {
      socketRef.current?.emit('send_dm', { friendId: activeChat.id, content: text.trim() });
    } else {
      socketRef.current?.emit('send_message', { groupId: activeChat.id, content: text.trim() });
    }
    setText('');
  }

  async function handleGalleryUpload(e) {
    const picked = Array.from(e.target.files || []).slice(0, 10);
    if (!picked.length || !activeChat) return;
    for (const file of picked) {
      const isVid = file.type.startsWith('video/');
      const form = new FormData();
      form.append('type', isVid ? 'video' : 'photo');
      form.append('file', file);
      if (activeChat.kind === 'dm') {
        await apiFetch(`/api/dm/${activeChat.id}/attachments`, { method: 'POST', body: form, isFormData: true });
      } else {
        await apiFetch(`/api/groups/${activeChat.id}/file`, { method: 'POST', body: form, isFormData: true });
      }
    }
  }

  async function handleSharedStoryTap(item) {
    try {
      const data = item.shared_story_id
        ? await apiFetch(`/api/posts/stories/${item.shared_story_id}`)
        : await apiFetch(`/api/posts/stories/resolve?fileUrl=${encodeURIComponent(item.file_url || '')}`);
      if (data?.storyUser) onOpenSharedStory(data.storyUser);
    } catch (err) {
      alert(err.message);
    }
  }

  async function searchUsers(q) {
    setSearchQuery(q);
    if (!q.trim()) return setSearchResults([]);
    const data = await apiFetch(`/api/friends/search?q=${encodeURIComponent(q)}`);
    setSearchResults(data.users || []);
  }

  async function sendFriendReq(id) {
    await apiFetch('/api/friends/request', { method: 'POST', body: { targetUserId: id } });
    loadLists();
    if (searchQuery) searchUsers(searchQuery);
  }

  async function respondReq(friendshipId, action) {
    await apiFetch('/api/friends/respond', { method: 'POST', body: { friendshipId, action } });
    loadLists();
  }

  async function createNewGroup() {
    const name = window.prompt('Enter Group Name:');
    if (!name?.trim()) return;
    await apiFetch('/api/groups', { method: 'POST', body: { name: name.trim(), memberIds: dms.filter((d) => d.isFriend).slice(0, 5).map((d) => d.id) } });
    loadLists();
  }

  return (
    <div className="chat-grid">
      {/* Left Sidebar */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className={tab === 'direct' ? 'btn-primary' : 'btn-ghost'} style={{ flex: 1, justifyContent: 'center', padding: 8 }} onClick={() => setTab('direct')}>DM ({dms.length})</button>
          <button className={tab === 'groups' ? 'btn-primary' : 'btn-ghost'} style={{ flex: 1, justifyContent: 'center', padding: 8 }} onClick={() => setTab('groups')}>Groups ({groups.length})</button>
          <button className={tab === 'discover' ? 'btn-primary' : 'btn-ghost'} style={{ flex: 1, justifyContent: 'center', padding: 8 }} onClick={() => setTab('discover')}><UserPlus size={14} /></button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {tab === 'direct' &&
            dms.map((peer) => (
              <button
                key={peer.id}
                className="btn-ghost"
                onClick={() => openDm(peer)}
                style={{ justifyContent: 'flex-start', padding: 10, borderColor: activeChat?.kind === 'dm' && activeChat?.id === peer.id ? 'var(--accent)' : 'var(--border)' }}
              >
                <Avatar name={peer.name} avatarUrl={peer.avatar_url} color={peer.avatar_color} size={36} />
                <div style={{ flex: 1, textAlign: 'left', overflow: 'hidden' }}>
                  <div style={{ fontSize: 13 }}>{peer.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {peer.last_message || `@${peer.username}`}
                  </div>
                </div>
                {peer.unread_count > 0 && <span className="badge-count">{peer.unread_count}</span>}
              </button>
            ))}

          {tab === 'groups' && (
            <>
              <button className="btn-primary" style={{ justifyContent: 'center' }} onClick={createNewGroup}>
                <Users size={15} /> Create Group
              </button>
              {groups.map((g) => (
                <button
                  key={g.id}
                  className="btn-ghost"
                  onClick={() => openGroup(g)}
                  style={{ justifyContent: 'flex-start', padding: 10, borderColor: activeChat?.kind === 'group' && activeChat?.id === g.id ? 'var(--accent)' : 'var(--border)' }}
                >
                  <Avatar name={g.name} avatarUrl={g.avatar_url} color="#6366f1" size={36} />
                  <div style={{ flex: 1, textAlign: 'left' }}>
                    <div style={{ fontSize: 13 }}>{g.name}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>{g.member_count} members</div>
                  </div>
                  {g.unread_count > 0 && <span className="badge-count">{g.unread_count}</span>}
                </button>
              ))}
            </>
          )}

          {tab === 'discover' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Search size={15} color="#94a3b8" />
                <input className="input" placeholder="Search @username, name, ID, or code..." value={searchQuery} onChange={(e) => searchUsers(e.target.value)} />
              </div>
              {searchResults.map((u) => (
                <div key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 8, background: 'var(--surface-2)', borderRadius: 10 }}>
                  <Avatar name={u.name} avatarUrl={u.avatar_url} color={u.avatar_color} size={32} />
                  <div style={{ flex: 1, fontSize: 12 }}><strong>{u.name}</strong><br />@{u.username}</div>
                  {u.relationStatus === 'none' && <button className="btn-primary" onClick={() => sendFriendReq(u.id)}>Add</button>}
                </div>
              ))}
              {incoming.map((req) => (
                <div key={req.friendship_id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 8, background: 'var(--surface-2)', borderRadius: 10 }}>
                  <div style={{ flex: 1, fontSize: 12 }}>{req.name} (@{req.username})</div>
                  <button className="btn-download" onClick={() => respondReq(req.friendship_id, 'accept')}>Accept</button>
                </div>
              ))}
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', marginTop: 6 }}>SUGGESTED &amp; MUTUAL PEOPLE</div>
              {suggestions.map((s) => (
                <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 8, background: 'var(--surface-2)', borderRadius: 10 }}>
                  <Avatar name={s.name} avatarUrl={s.avatar_url} color={s.avatar_color} size={32} />
                  <div style={{ flex: 1, fontSize: 12 }}>
                    <strong>{s.name}</strong>
                    <div style={{ color: 'var(--muted)', fontSize: 11 }}>
                      @{s.username} · {s.mutual_count > 0 ? `${s.mutual_count} mutual friends` : 'Suggested'}
                    </div>
                  </div>
                  <button className="btn-primary" onClick={() => sendFriendReq(s.id)}>Add</button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      {/* Right Chat Thread */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', height: '76vh' }}>
        {!activeChat ? (
          <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--muted)' }}>
            Select a Direct Chat or Group Circle to start messaging in real time!
          </div>
        ) : (
          <>
            <div style={{ borderBottom: '1px solid var(--border)', paddingBottom: 10, marginBottom: 10 }}>
              <div style={{ fontWeight: 800, fontSize: 16 }}>{activeChat.title}</div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>{activeChat.sub}</div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 6 }}>
              {messages.map((m) => {
                const isMe = Number(m.sender_id) === Number(user?.id);
                const isStoryShare = Boolean(m.shared_story_id) || m.type === 'story_share' || /^Shared @[^\s']+'s story/i.test(m.content || '');
                const isVid = m.type === 'video' || /\.(mp4|mov|webm)$/i.test(m.file_url || '');
                const isImg = m.type === 'photo' || /\.(jpg|jpeg|png|webp|gif)$/i.test(m.file_url || '');

                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: isMe ? 'flex-end' : 'flex-start',
                      maxWidth: '72%',
                      background: isMe ? 'var(--accent)' : 'var(--surface-2)',
                      padding: '9px 13px',
                      borderRadius: 14,
                    }}
                  >
                    {!isMe && <div style={{ fontSize: 11, fontWeight: 700, color: '#93c5fd', marginBottom: 2 }}>{m.sender_name}</div>}
                    {isStoryShare ? (
                      <button
                        className="btn-ghost"
                        style={{ background: 'rgba(0,0,0,0.35)', flexDirection: 'column', alignItems: 'flex-start' }}
                        onClick={() => handleSharedStoryTap(m)}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                          <Sparkles size={13} color="#fde047" /> {m.content}
                        </div>
                        <span style={{ fontSize: 11, color: '#93c5fd' }}>Click to view story</span>
                      </button>
                    ) : m.file_url && isVid ? (
                      <video src={resolveMediaUrl(m.file_url)} controls style={{ width: 220, borderRadius: 10 }} />
                    ) : m.file_url && isImg ? (
                      <img src={resolveMediaUrl(m.file_url)} alt="Chat media" style={{ width: 220, borderRadius: 10 }} />
                    ) : (
                      <div style={{ fontSize: 14 }}>{m.content}</div>
                    )}
                  </div>
                );
              })}
              <div ref={bottomRef} />
            </div>

            <form onSubmit={sendText} style={{ display: 'flex', gap: 8, marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
              <label className="btn-ghost" style={{ cursor: 'pointer' }} title="Gallery (Multi Photo/Video)">
                <Image size={17} /> Gallery
                <input type="file" accept="image/*,video/*" multiple style={{ display: 'none' }} onChange={handleGalleryUpload} />
              </label>
              <input className="input" placeholder="Type a message..." value={text} onChange={(e) => setText(e.target.value)} />
              <button className="btn-primary" type="submit"><Send size={16} /></button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
