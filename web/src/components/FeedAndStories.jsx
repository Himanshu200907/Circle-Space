import React, { useEffect, useRef, useState } from 'react';
import {
  Heart,
  MessageCircle,
  Music,
  PauseCircle,
  PlayCircle,
  Trash2,
  Plus,
  ChevronLeft,
  ChevronRight,
  Users,
  AtSign,
  Ban,
  X,
} from 'lucide-react';
import { apiFetch, getWebFilterCss, getWebOverlayStyle, resolveMediaUrl } from '../api';
import Avatar from './Avatar';

export default function FeedAndStories({
  user,
  onOpenStory,
  onOpenCreate,
  onOpenRepost,
  refreshKey,
}) {
  const [storyUsers, setStoryUsers] = useState([]);
  const [mentionedStories, setMentionedStories] = useState([]);
  const [posts, setPosts] = useState([]);
  const [pendingCollabs, setPendingCollabs] = useState([]);
  const [playingPostId, setPlayingPostId] = useState(null);
  const [slideIdxMap, setSlideIdxMap] = useState({});
  const [commentPost, setCommentPost] = useState(null);
  const [postComments, setPostComments] = useState([]);
  const [commentText, setCommentText] = useState('');
  const audioRef = useRef(null);

  async function loadAll() {
    try {
      const [stData, fdData] = await Promise.all([
        apiFetch('/api/posts/stories/feed'),
        apiFetch('/api/posts/feed'),
      ]);
      setStoryUsers(stData.storyUsers || []);
      setMentionedStories(stData.mentionedStories || []);
      setPosts(fdData.posts || []);
      setPendingCollabs(fdData.pendingCollabs || []);
    } catch {}
  }

  useEffect(() => {
    loadAll();
    return () => {
      if (audioRef.current) audioRef.current.pause();
    };
  }, [refreshKey]);

  function toggleSong(post) {
    if (!post.song_preview_url) return;
    if (playingPostId === post.id) {
      audioRef.current?.pause();
      setPlayingPostId(null);
      return;
    }
    if (audioRef.current) audioRef.current.pause();
    const audio = new Audio(resolveMediaUrl(post.song_preview_url));
    audio.currentTime = Number(post.song_start_sec || 0);
    audio.play().catch(() => {});
    audioRef.current = audio;
    setPlayingPostId(post.id);
    audio.onended = () => setPlayingPostId(null);
  }

  async function toggleLike(postId) {
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              liked_by_me: p.liked_by_me ? 0 : 1,
              likes_count: Math.max(0, (p.likes_count || 0) + (p.liked_by_me ? -1 : 1)),
            }
          : p
      )
    );
    await apiFetch(`/api/posts/${postId}/like`, { method: 'POST' }).catch(() => loadAll());
  }

  async function deletePost(postId) {
    if (!window.confirm('Delete this post?')) return;
    await apiFetch(`/api/posts/${postId}`, { method: 'DELETE' });
    setPosts((prev) => prev.filter((p) => p.id !== postId));
  }

  async function respondCollab(postId, action) {
    await apiFetch(`/api/posts/${postId}/collab-respond`, {
      method: 'POST',
      body: { action },
    });
    loadAll();
  }

  async function openComments(post) {
    setCommentPost(post);
    const data = await apiFetch(`/api/posts/${post.id}/comments`);
    setPostComments(data.comments || []);
  }

  async function submitComment(e) {
    e.preventDefault();
    if (!commentText.trim() || !commentPost) return;
    try {
      const data = await apiFetch(`/api/posts/${commentPost.id}/comments`, {
        method: 'POST',
        body: { text: commentText.trim() },
      });
      if (data.comment) {
        setPostComments((prev) => [...prev, data.comment]);
        setPosts((prev) =>
          prev.map((p) =>
            p.id === commentPost.id ? { ...p, comments_count: (p.comments_count || 0) + 1 } : p
          )
        );
      }
      setCommentText('');
    } catch (err) {
      alert(err.message);
    }
  }

  async function toggleCommentsDisabled(postId) {
    const data = await apiFetch(`/api/posts/${postId}/comments-toggle`, { method: 'PATCH' });
    setPosts((prev) =>
      prev.map((p) => (p.id === postId ? { ...p, comments_disabled: data.comments_disabled } : p))
    );
    if (commentPost?.id === postId) {
      setCommentPost((p) => (p ? { ...p, comments_disabled: data.comments_disabled } : null));
    }
  }

  return (
    <div className="feed-layout">
      {/* Stories Strip */}
      <div className="card stories-strip" style={{ padding: '12px 14px' }}>
        <button className="story-pill" onClick={() => onOpenCreate('story')}>
          <div style={{ position: 'relative' }}>
            <Avatar name={user?.name} avatarUrl={user?.avatar_url} color={user?.avatar_color} size={56} />
            <div style={{ position: 'absolute', bottom: 0, right: 0, width: 20, height: 20, borderRadius: 99, background: 'var(--accent)', display: 'grid', placeItems: 'center', border: '2px solid var(--surface)' }}>
              <Plus size={12} color="#fff" />
            </div>
          </div>
          <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>Add Story</span>
        </button>

        {storyUsers.map((su) => (
          <button key={su.userId} className="story-pill" onClick={() => onOpenStory(su)}>
            <div className={`story-ring ${su.hasPrivateStory ? 'private' : ''}`}>
              <div style={{ background: 'var(--surface)', padding: 2, borderRadius: 999 }}>
                <Avatar name={su.name} avatarUrl={su.avatar_url} color={su.avatar_color} size={52} />
              </div>
            </div>
            <span style={{ fontSize: 11, fontWeight: 600, maxWidth: 68, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {Number(su.userId) === Number(user?.id) ? 'My Story' : su.name.split(' ')[0]}
            </span>
          </button>
        ))}
      </div>

      {/* Story Mentions */}
      {mentionedStories.map((ms) => (
        <div key={`m_${ms.id}`} className="card" style={{ display: 'flex', alignItems: 'center', gap: 10, borderColor: 'rgba(99,102,241,0.45)' }}>
          <AtSign size={18} color="#818cf8" />
          <span style={{ flex: 1, fontSize: 13 }}><strong>@{ms.username}</strong> mentioned you in their story</span>
          <button
            className="btn-primary"
            onClick={() =>
              onOpenRepost({
                id: ms.id,
                image_url: ms.image_url,
                media_type: ms.media_type,
                ownerId: ms.user_id,
                ownerUsername: ms.username,
              })
            }
          >
            Add to Your Story
          </button>
        </div>
      ))}

      {/* Pending Collab Invites */}
      {pendingCollabs.map((pc) => (
        <div key={`c_${pc.id}`} className="card" style={{ display: 'flex', alignItems: 'center', gap: 10, borderColor: 'rgba(34,197,94,0.45)' }}>
          <Users size={18} color="#22c55e" />
          <span style={{ flex: 1, fontSize: 13 }}><strong>@{pc.creator_username}</strong> invited you to collaborate on a post</span>
          <button className="btn-download" onClick={() => respondCollab(pc.id, 'accept')}>Accept</button>
          <button className="btn-ghost" onClick={() => respondCollab(pc.id, 'decline')}>Decline</button>
        </div>
      ))}

      {/* Feed Posts */}
      {posts.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: 40 }}>
          <h3 style={{ margin: '0 0 8px' }}>Welcome to CircleSpace</h3>
          <p style={{ color: 'var(--muted)', fontSize: 14, margin: '0 0 16px' }}>
            Post your first photo/video, share a 24h story, or connect with friends!
          </p>
          <button className="btn-primary" onClick={() => onOpenCreate('post')}>
            <Plus size={16} /> Create First Post
          </button>
        </div>
      ) : (
        posts.map((item) => {
          const mediaList = item.media_items?.length
            ? item.media_items
            : item.image_url
            ? [{ url: item.image_url, mediaType: item.media_type || 'image' }]
            : [];
          const activeSlide = slideIdxMap[item.id] || 0;
          const activeMedia = mediaList[activeSlide];
          let textOverlays = [];
          try {
            const parsed = item.media_transform ? JSON.parse(item.media_transform) : null;
            if (Array.isArray(parsed?.textOverlays)) textOverlays = parsed.textOverlays;
          } catch {}
          const isPostMod =
            Number(item.user_id) === Number(user?.id) || Number(item.collab_user_id) === Number(user?.id);

          return (
            <div key={item.id} className="card" style={{ padding: 14 }}>
              {/* Creator / Dual Collaborator Header */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {item.collab_user_id ? (
                    <div style={{ display: 'flex', alignItems: 'center' }}>
                      <Avatar name={item.creator_name} avatarUrl={item.creator_avatar} color={item.creator_color} size={34} />
                      <div style={{ marginLeft: -10, border: '2px solid var(--surface)', borderRadius: 999 }}>
                        <Avatar name={item.collab_name} avatarUrl={item.collab_avatar} color={item.collab_color} size={34} />
                      </div>
                    </div>
                  ) : (
                    <Avatar name={item.creator_name} avatarUrl={item.creator_avatar} color={item.creator_color} size={38} />
                  )}
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>
                      {item.collab_user_id ? `${item.creator_name} & ${item.collab_name}` : item.creator_name}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      {item.collab_user_id
                        ? `@${item.creator_username} & @${item.collab_username}`
                        : `@${item.creator_username}`}
                    </div>
                  </div>
                </div>

                {isPostMod && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn-ghost"
                      title={item.comments_disabled ? 'Turn On Comments' : 'Turn Off Comments'}
                      onClick={() => toggleCommentsDisabled(item.id)}
                      style={{ padding: 6 }}
                    >
                      <Ban size={15} color={item.comments_disabled ? '#ef4444' : '#94a3b8'} />
                    </button>
                    {Number(item.user_id) === Number(user?.id) && (
                      <button className="btn-ghost" onClick={() => deletePost(item.id)} style={{ padding: 6 }}>
                        <Trash2 size={15} color="#f87171" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Media Carousel */}
              {activeMedia && (
                <div className="media-box">
                  {activeMedia.mediaType === 'video' ? (
                    <video src={resolveMediaUrl(activeMedia.url)} controls playsInline />
                  ) : (
                    <img
                      src={resolveMediaUrl(activeMedia.url)}
                      alt={item.caption || 'Post'}
                      style={{ filter: getWebFilterCss(item.filter) }}
                    />
                  )}

                  {activeSlide === 0 &&
                    textOverlays.map((ov, i) => (
                      <div
                        key={ov.id || i}
                        style={{
                          position: 'absolute',
                          pointerEvents: 'none',
                          ...getWebOverlayStyle(ov),
                          transform: `translate(${(ov.x || 0) * 0.85}px, ${(ov.y || 0) * 0.55}px) scale(${ov.scale || 1}) rotate(${ov.rotation || 0}deg)`,
                        }}
                      >
                        {ov.text}
                      </div>
                    ))}

                  {mediaList.length > 1 && (
                    <>
                      <span style={{ position: 'absolute', top: 10, right: 10, background: 'rgba(0,0,0,0.65)', padding: '3px 9px', borderRadius: 99, fontSize: 11, fontWeight: 700 }}>
                        {activeSlide + 1} / {mediaList.length}
                      </span>
                      {activeSlide > 0 && (
                        <button
                          className="btn-ghost"
                          style={{ position: 'absolute', left: 8, padding: 6, borderRadius: 99 }}
                          onClick={() => setSlideIdxMap((m) => ({ ...m, [item.id]: activeSlide - 1 }))}
                        >
                          <ChevronLeft size={16} />
                        </button>
                      )}
                      {activeSlide + 1 < mediaList.length && (
                        <button
                          className="btn-ghost"
                          style={{ position: 'absolute', right: 8, padding: 6, borderRadius: 99 }}
                          onClick={() => setSlideIdxMap((m) => ({ ...m, [item.id]: activeSlide + 1 }))}
                        >
                          <ChevronRight size={16} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}

              {!!item.song && (
                <button
                  className="btn-ghost"
                  style={{ marginTop: 10, fontSize: 12, padding: '6px 10px' }}
                  onClick={() => toggleSong(item)}
                  disabled={!item.song_preview_url}
                >
                  {item.song_preview_url ? (
                    playingPostId === item.id ? <PauseCircle size={15} /> : <PlayCircle size={15} />
                  ) : (
                    <Music size={15} />
                  )}
                  {item.song}
                </button>
              )}

              {/* Actions */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 10 }}>
                <button className="btn-ghost" onClick={() => toggleLike(item.id)} style={{ padding: '6px 10px' }}>
                  <Heart size={16} color={item.liked_by_me ? '#ef4444' : '#e2e8f0'} fill={item.liked_by_me ? '#ef4444' : 'none'} />
                  {item.likes_count || 0}
                </button>
                <button className="btn-ghost" onClick={() => openComments(item)} style={{ padding: '6px 10px' }}>
                  <MessageCircle size={16} />
                  {item.comments_disabled ? 'Off' : item.comments_count || 0}
                </button>
              </div>

              {!!item.caption && (
                <div style={{ marginTop: 8, fontSize: 13.5, color: '#e2e8f0' }}>
                  <strong>@{item.creator_username}</strong> {item.caption}
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Post Comments Modal */}
      {commentPost && (
        <div className="modal-backdrop" onClick={() => setCommentPost(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong>Post Comments</strong>
              <button className="btn-ghost" onClick={() => setCommentPost(null)} style={{ padding: 6 }}><X size={16} /></button>
            </div>
            <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 12 }}>
              {postComments.map((c) => (
                <div key={c.id} style={{ display: 'flex', gap: 8 }}>
                  <Avatar name={c.name} avatarUrl={c.avatar_url} color={c.avatar_color} size={30} />
                  <div style={{ fontSize: 13 }}><strong>@{c.username}</strong> {c.text}</div>
                </div>
              ))}
              {!postComments.length && <div style={{ color: 'var(--muted)', fontSize: 13 }}>No comments yet.</div>}
            </div>
            {commentPost.comments_disabled ? (
              <div style={{ color: 'var(--muted)', textAlign: 'center', fontSize: 12 }}>Comments are turned off for this post.</div>
            ) : (
              <form onSubmit={submitComment} style={{ display: 'flex', gap: 8 }}>
                <input className="input" placeholder="Comment (@username to tag)..." value={commentText} onChange={(e) => setCommentText(e.target.value)} />
                <button className="btn-primary" type="submit">Post</button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
