import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Eye,
  MessageCircle,
  Send,
  Volume2,
  VolumeX,
  Share2,
  Repeat,
  AtSign,
  Ban,
} from 'lucide-react';
import { apiFetch, getWebFilterCss, getWebOverlayStyle, resolveMediaUrl } from '../api';
import Avatar from './Avatar';

const EMOJIS = ['❤️', '😂', '😮', '🔥', '👏'];

export default function StoryViewerModal({
  storyUser,
  user,
  onClose,
  onDeleted,
  onRepostMention,
}) {
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [replyText, setReplyText] = useState('');
  const [comments, setComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const [showComments, setShowComments] = useState(false);
  const [showViews, setShowViews] = useState(false);
  const [viewsData, setViewsData] = useState({ viewers: [], replies: [] });
  const [showForward, setShowForward] = useState(false);
  const [showHiddenMentions, setShowHiddenMentions] = useState(false);
  const [friends, setFriends] = useState([]);
  const [groups, setGroups] = useState([]);
  const [selectedHiddenIds, setSelectedHiddenIds] = useState([]);
  const [toast, setToast] = useState('');
  const [disabledOverride, setDisabledOverride] = useState({});
  const audioRef = useRef(null);

  const items = storyUser?.items || [];
  const current = items[Math.min(index, Math.max(0, items.length - 1))];
  const isOwner = Boolean(user?.id && Number(storyUser?.userId) === Number(user.id));

  function showToastMsg(msg) {
    setToast(msg);
    setTimeout(() => setToast(''), 2000);
  }

  useEffect(() => {
    setIndex(0);
    setProgress(0);
    setShowComments(false);
    setShowViews(false);
    setShowForward(false);
    setShowHiddenMentions(false);
  }, [storyUser?.userId]);

  useEffect(() => {
    if (!current?.id) return;
    apiFetch(`/api/posts/stories/${current.id}/view`, { method: 'POST' }).catch(() => {});
    apiFetch(`/api/posts/stories/${current.id}/comments`)
      .then((d) => setComments(d.comments || []))
      .catch(() => setComments([]));
  }, [current?.id]);

  // Background audio playback
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (!current?.song_preview_url) return;
    const audio = new Audio(resolveMediaUrl(current.song_preview_url));
    audio.muted = muted;
    audio.currentTime = Number(current.song_start_sec || 0);
    audio.play().catch(() => {});
    audioRef.current = audio;
    return () => {
      audio.pause();
    };
  }, [current?.id]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.muted = muted;
  }, [muted]);

  // Auto-advance timer matching song_duration_sec (if song attached) or 5s
  useEffect(() => {
    if (!current || paused || showComments || showViews || showForward || showHiddenMentions) return;
    if (current.media_type === 'video') return;
    const durationMs = current.song_preview_url
      ? Math.max(5, Number(current.song_duration_sec || 15)) * 1000
      : 5000;
    const step = 100;
    let elapsed = 0;
    setProgress(0);
    const t = setInterval(() => {
      elapsed += step;
      setProgress(Math.min(1, elapsed / durationMs));
      if (elapsed >= durationMs) {
        clearInterval(t);
        if (index + 1 < items.length) setIndex((i) => i + 1);
        else onClose();
      }
    }, step);
    return () => clearInterval(t);
  }, [current?.id, index, paused, showComments, showViews, showForward, showHiddenMentions]);

  if (!storyUser || !current) return null;

  let tf = null;
  try {
    tf = current.media_transform ? JSON.parse(current.media_transform) : null;
  } catch {}
  let mentions = [];
  try {
    mentions = current.mentions_json ? JSON.parse(current.mentions_json) : [];
  } catch {}
  const isMentioned = mentions.some((m) => Number(m.id) === Number(user?.id));
  const commentsOff =
    disabledOverride[current.id] !== undefined
      ? Boolean(disabledOverride[current.id])
      : Boolean(current.comments_disabled);

  async function sendReaction(emoji) {
    try {
      await apiFetch(`/api/posts/stories/${current.id}/react`, { method: 'POST', body: { emoji } });
      showToastMsg(`Sent ${emoji}`);
    } catch (err) {
      showToastMsg(err.message);
    }
  }

  async function sendReply(e) {
    e.preventDefault();
    if (!replyText.trim()) return;
    try {
      await apiFetch(`/api/posts/stories/${current.id}/reply`, {
        method: 'POST',
        body: { text: replyText.trim() },
      });
      setReplyText('');
      showToastMsg('DM Reply sent!');
    } catch (err) {
      showToastMsg(err.message);
    }
  }

  async function submitComment(e) {
    e.preventDefault();
    if (!commentText.trim()) return;
    try {
      const data = await apiFetch(`/api/posts/stories/${current.id}/comments`, {
        method: 'POST',
        body: { text: commentText.trim() },
      });
      if (data.comment) setComments((prev) => [...prev, data.comment]);
      setCommentText('');
    } catch (err) {
      showToastMsg(err.message);
    }
  }

  async function toggleCommentsDisabled() {
    try {
      const data = await apiFetch(`/api/posts/stories/${current.id}/comments-toggle`, { method: 'PATCH' });
      setDisabledOverride((p) => ({ ...p, [current.id]: data.comments_disabled }));
      showToastMsg(data.comments_disabled ? 'Comments turned off' : 'Comments enabled');
    } catch (err) {
      showToastMsg(err.message);
    }
  }

  async function openViews() {
    setShowViews(true);
    try {
      const data = await apiFetch(`/api/posts/stories/${current.id}/views`);
      setViewsData({ viewers: data.viewers || [], replies: data.replies || [] });
    } catch {}
  }

  async function openForward() {
    setShowForward(true);
    try {
      const [fr, gr] = await Promise.all([apiFetch('/api/friends'), apiFetch('/api/groups')]);
      setFriends(fr.friends || []);
      setGroups(gr.groups || []);
    } catch {}
  }

  async function forwardTo(targetType, targetId) {
    try {
      await apiFetch(`/api/posts/stories/${current.id}/share`, {
        method: 'POST',
        body: { targetType, targetId },
      });
      showToastMsg('Story forwarded!');
    } catch (err) {
      showToastMsg(err.message);
    }
  }

  async function openHiddenMentions() {
    setShowHiddenMentions(true);
    setSelectedHiddenIds([]);
    try {
      const fr = await apiFetch('/api/friends');
      setFriends(fr.friends || []);
    } catch {}
  }

  async function saveHiddenMentions() {
    try {
      const data = await apiFetch(`/api/posts/stories/${current.id}/mentions`, {
        method: 'POST',
        body: { userIds: selectedHiddenIds },
      });
      setShowHiddenMentions(false);
      showToastMsg(data.message || 'Mentioned secretly!');
    } catch (err) {
      showToastMsg(err.message);
    }
  }

  async function deleteStory() {
    if (!window.confirm('Delete this story?')) return;
    await apiFetch(`/api/posts/stories/${current.id}`, { method: 'DELETE' });
    onDeleted?.();
    onClose();
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="story-modal-stage" onClick={(e) => e.stopPropagation()}>
        {/* Progress bars */}
        <div style={{ display: 'flex', gap: 4, padding: '10px 12px 4px', zIndex: 5 }}>
          {items.map((it, idx) => (
            <div key={it.id} style={{ flex: 1, height: 3, background: 'rgba(255,255,255,0.28)', borderRadius: 2, overflow: 'hidden' }}>
              <div
                style={{
                  height: '100%',
                  background: '#fff',
                  width: idx < index ? '100%' : idx > index ? '0%' : `${Math.round(progress * 100)}%`,
                }}
              />
            </div>
          ))}
        </div>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 12px', zIndex: 5 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Avatar name={storyUser.name} avatarUrl={storyUser.avatar_url} color={storyUser.avatar_color} size={32} />
            <div>
              <div style={{ fontSize: 13, fontWeight: 700 }}>{storyUser.name}</div>
              <div style={{ fontSize: 11, color: '#cbd5e1' }}>@{storyUser.username}</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button className="btn-ghost" style={{ padding: 6 }} onClick={() => setMuted((m) => !m)}>
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            {isOwner && (
              <>
                <button className="btn-ghost" style={{ padding: 6 }} title="Add Hidden Mentions" onClick={openHiddenMentions}>
                  <AtSign size={15} />
                </button>
                <button className="btn-ghost" style={{ padding: 6 }} title="Toggle Comments" onClick={toggleCommentsDisabled}>
                  <Ban size={15} color={commentsOff ? '#ef4444' : '#fff'} />
                </button>
                <button className="btn-ghost" style={{ padding: 6 }} onClick={deleteStory}>
                  <Trash2 size={15} color="#f87171" />
                </button>
              </>
            )}
            <button className="btn-ghost" style={{ padding: 6 }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        {!!current.song && (
          <div style={{ margin: '0 12px 6px', fontSize: 11, color: '#93c5fd', fontWeight: 700 }}>
            🎵 {current.song}
          </div>
        )}

        {/* Media Stage */}
        <div
          style={{ flex: 1, position: 'relative', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onMouseDown={() => setPaused(true)}
          onMouseUp={() => setPaused(false)}
        >
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              transform: tf
                ? `translate(${tf.x || 0}px, ${tf.y || 0}px) scale(${tf.scale || 1}) rotate(${tf.rotation || 0}deg)`
                : undefined,
              filter: getWebFilterCss(current.filter),
            }}
          >
            {current.media_type === 'video' ? (
              <video
                src={resolveMediaUrl(current.image_url)}
                autoPlay
                playsInline
                muted={muted}
                onEnded={() => (index + 1 < items.length ? setIndex((i) => i + 1) : onClose())}
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            ) : (
              <img
                src={resolveMediaUrl(current.image_url)}
                alt="Story"
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
              />
            )}
          </div>

          {/* Text overlays */}
          {Array.isArray(tf?.textOverlays) &&
            tf.textOverlays.map((ov, i) => (
              <div
                key={ov.id || i}
                style={{
                  position: 'absolute',
                  pointerEvents: 'none',
                  ...getWebOverlayStyle(ov),
                  transform: `translate(${ov.x || 0}px, ${ov.y || 0}px) scale(${ov.scale || 1}) rotate(${ov.rotation || 0}deg)`,
                }}
              >
                {ov.text}
              </div>
            ))}

          {isMentioned && !isOwner && onRepostMention && (
            <button
              className="btn-primary"
              style={{ position: 'absolute', top: 14, background: '#fff', color: '#111', zIndex: 10 }}
              onClick={() => {
                onClose();
                onRepostMention({
                  id: current.id,
                  image_url: current.image_url,
                  media_type: current.media_type,
                  ownerId: storyUser.userId,
                  ownerUsername: storyUser.username,
                });
              }}
            >
              <Repeat size={14} /> Add to Your Story
            </button>
          )}

          {/* Left / Right Nav Arrows */}
          {index > 0 && (
            <button
              className="btn-ghost"
              style={{ position: 'absolute', left: 8, padding: 6, borderRadius: 999 }}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
            >
              <ChevronLeft size={20} />
            </button>
          )}
          <button
            className="btn-ghost"
            style={{ position: 'absolute', right: 8, padding: 6, borderRadius: 999 }}
            onClick={() => (index + 1 < items.length ? setIndex((i) => i + 1) : onClose())}
          >
            <ChevronRight size={20} />
          </button>

          {!!toast && (
            <div style={{ position: 'absolute', bottom: 16, background: 'rgba(15,23,42,0.9)', padding: '6px 14px', borderRadius: 20, fontSize: 12, fontWeight: 700 }}>
              {toast}
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: 12, background: 'rgba(15,23,42,0.92)', borderTop: '1px solid var(--border)' }}>
          {!!current.caption && <div style={{ fontSize: 13, marginBottom: 8, textAlign: 'center' }}>{current.caption}</div>}
          {isOwner ? (
            <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
              <button className="btn-ghost" onClick={openViews} style={{ fontSize: 12 }}>
                <Eye size={14} /> Seen ({current.views_count || 0})
              </button>
              <button className="btn-ghost" onClick={() => setShowComments(true)} style={{ fontSize: 12 }}>
                <MessageCircle size={14} /> Comments ({comments.length})
              </button>
              <button className="btn-ghost" onClick={openForward} style={{ fontSize: 12 }}>
                <Share2 size={14} /> Share
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  {EMOJIS.map((em) => (
                    <button key={em} className="btn-ghost" style={{ padding: '4px 8px' }} onClick={() => sendReaction(em)}>
                      {em}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn-ghost" style={{ padding: '6px 9px', fontSize: 12 }} onClick={() => setShowComments(true)}>
                    <MessageCircle size={14} /> {comments.length}
                  </button>
                  <button className="btn-ghost" style={{ padding: '6px 9px', fontSize: 12 }} onClick={openForward}>
                    <Share2 size={14} />
                  </button>
                </div>
              </div>
              <form onSubmit={sendReply} style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input"
                  placeholder={`Reply privately to ${storyUser.name}...`}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                />
                <button className="btn-primary" type="submit"><Send size={15} /></button>
              </form>
            </div>
          )}
        </div>

        {/* Sub-sheets */}
        {showComments && (
          <div className="modal-backdrop" onClick={() => setShowComments(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <strong>Story Comments</strong>
                <button className="btn-ghost" onClick={() => setShowComments(false)}><X size={16} /></button>
              </div>
              <div style={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                {comments.map((c) => (
                  <div key={c.id} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <Avatar name={c.name} avatarUrl={c.avatar_url} color={c.avatar_color} size={28} />
                    <div style={{ fontSize: 13 }}><strong>@{c.username}</strong> {c.text}</div>
                  </div>
                ))}
                {!comments.length && <div style={{ color: 'var(--muted)', fontSize: 13 }}>No comments yet.</div>}
              </div>
              {commentsOff ? (
                <div style={{ textAlign: 'center', color: 'var(--muted)', fontSize: 12 }}>Comments are turned off.</div>
              ) : (
                <form onSubmit={submitComment} style={{ display: 'flex', gap: 8 }}>
                  <input className="input" placeholder="Comment (@username to tag)..." value={commentText} onChange={(e) => setCommentText(e.target.value)} />
                  <button className="btn-primary" type="submit">Post</button>
                </form>
              )}
            </div>
          </div>
        )}

        {showViews && (
          <div className="modal-backdrop" onClick={() => setShowViews(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <strong>Seen &amp; DM Replies</strong>
                <button className="btn-ghost" onClick={() => setShowViews(false)}><X size={16} /></button>
              </div>
              <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {viewsData.viewers.map((v) => (
                  <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Avatar name={v.name} avatarUrl={v.avatar_url} color={v.avatar_color} size={30} />
                    <span style={{ flex: 1, fontSize: 13 }}>{v.name} (@{v.username})</span>
                    <span>{v.reaction || ''}</span>
                  </div>
                ))}
                {viewsData.replies.map((r) => (
                  <div key={r.id} style={{ fontSize: 12, padding: 8, borderRadius: 10, background: 'var(--surface-2)' }}>
                    <strong>@{r.username}</strong>: {r.text}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {showForward && (
          <div className="modal-backdrop" onClick={() => setShowForward(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <strong>Forward Story</strong>
                <button className="btn-ghost" onClick={() => setShowForward(false)}><X size={16} /></button>
              </div>
              <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
                {friends.map((f) => (
                  <div key={`f_${f.id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{f.name} (@{f.username})</span>
                    <button className="btn-primary" onClick={() => forwardTo('dm', f.id)}>Send DM</button>
                  </div>
                ))}
                {groups.map((g) => (
                  <div key={`g_${g.id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{g.name} (Group)</span>
                    <button className="btn-primary" onClick={() => forwardTo('group', g.id)}>Send Group</button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {showHiddenMentions && (
          <div className="modal-backdrop" onClick={() => setShowHiddenMentions(false)}>
            <div className="modal-card" onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10 }}>
                <strong>Add Hidden Mentions</strong>
                <button className="btn-ghost" onClick={() => setShowHiddenMentions(false)}><X size={16} /></button>
              </div>
              <div style={{ maxHeight: 250, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
                {friends.map((f) => {
                  const picked = selectedHiddenIds.includes(f.id);
                  return (
                    <label key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={picked}
                        onChange={() =>
                          setSelectedHiddenIds((prev) =>
                            prev.includes(f.id) ? prev.filter((x) => x !== f.id) : [...prev, f.id]
                          )
                        }
                      />
                      <span>{f.name} (@{f.username})</span>
                    </label>
                  );
                })}
              </div>
              <button className="btn-primary" style={{ width: '100%', justifyContent: 'center' }} onClick={saveHiddenMentions}>
                Mention ({selectedHiddenIds.length})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
