import React, { useEffect, useRef, useState } from 'react';
import { X, Upload, Music, Sparkles, Check, Play, Square } from 'lucide-react';
import { apiFetch, getWebFilterCss, getWebOverlayStyle, resolveMediaUrl, TEXT_STYLE_LIST, WEB_FILTERS } from '../api';

export default function WebCreateModal({
  open,
  initialMode = 'story',
  repostStory = null,
  onClose,
  onCreated,
}) {
  const [mode, setMode] = useState(initialMode); // 'story' | 'post'
  const [files, setFiles] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [filter, setFilter] = useState('original');
  const [caption, setCaption] = useState('');
  const [commentsDisabled, setCommentsDisabled] = useState(false);

  // Text Overlay
  const [overlayText, setOverlayText] = useState('');
  const [overlayStyle, setOverlayStyle] = useState('calligraphy');
  const [overlayColor, setOverlayColor] = useState('#FFFFFF');

  // Friends (Mentions / Close Friends / Collaborator)
  const [friends, setFriends] = useState([]);
  const [closeFriendIds, setCloseFriendIds] = useState([]);
  const [isPrivateStory, setIsPrivateStory] = useState(false);
  const [mentionIds, setMentionIds] = useState([]);
  const [collaboratorId, setCollaboratorId] = useState('');

  // Song search + single-bar start trimmer
  const [songQuery, setSongQuery] = useState('');
  const [songs, setSongs] = useState([]);
  const [selectedSong, setSelectedSong] = useState(null);
  const [songStart, setSongStart] = useState(0);
  const [songDuration, setSongDuration] = useState(20);
  const [playingPreview, setPlayingPreview] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const audioRef = useRef(null);

  useEffect(() => {
    if (!open) {
      if (audioRef.current) audioRef.current.pause();
      setPlayingPreview(false);
      return;
    }
    setMode(repostStory ? 'story' : initialMode);
    setFiles([]);
    setPreviews([]);
    setFilter('original');
    setCaption('');
    setCommentsDisabled(false);
    setOverlayText(repostStory ? `@${repostStory.ownerUsername}` : '');
    setCollaboratorId('');
    setSelectedSong(null);
    setMentionIds(repostStory?.ownerId ? [repostStory.ownerId] : []);
    apiFetch('/api/friends').then((d) => setFriends(d.friends || [])).catch(() => {});
    fetchSongs('chill indie');
  }, [open, initialMode, repostStory]);

  async function fetchSongs(q) {
    try {
      const url = q.trim()
        ? `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(q.trim())}&app_name=CircleSpace`
        : `https://api.audius.co/v1/tracks/trending?app_name=CircleSpace&limit=15`;
      const res = await fetch(url).then((r) => r.json());
      const list = (res?.data || [])
        .filter((t) => t?.id && Number(t.duration || 180) >= 20 && Number(t.duration || 180) <= 600)
        .slice(0, 10)
        .map((t) => ({
          id: t.id,
          title: t.title,
          artist: t.user?.name || 'Artist',
          durationSec: Math.round(Number(t.duration || 180)),
          previewUrl: `https://api.audius.co/v1/tracks/${t.id}/stream?app_name=CircleSpace`,
        }));
      setSongs(list);
    } catch {
      setSongs([]);
    }
  }

  function handleFilesChange(e) {
    const picked = Array.from(e.target.files || []).slice(0, mode === 'story' ? 1 : 10);
    setFiles(picked);
    setPreviews(
      picked.map((f) => ({
        url: URL.createObjectURL(f),
        isVideo: f.type.startsWith('video/'),
      }))
    );
  }

  function toggleSongPreview(song) {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (playingPreview && selectedSong?.id === song.id) {
      setPlayingPreview(false);
      return;
    }
    const audio = new Audio(song.previewUrl);
    audio.currentTime = songStart;
    audio.play().catch(() => {});
    audioRef.current = audio;
    setPlayingPreview(true);
  }

  async function handleSubmit() {
    try {
      setSubmitting(true);
      const tfJson = JSON.stringify({
        scale: 1,
        x: 0,
        y: 0,
        rotation: 0,
        textOverlays: overlayText.trim()
          ? [{ id: `txt_${Date.now()}`, text: overlayText.trim(), styleId: overlayStyle, color: overlayColor, x: 0, y: 0, scale: 1, rotation: 0 }]
          : [],
      });

      if (mode === 'story') {
        const mentionObjs = friends
          .filter((f) => mentionIds.includes(f.id) || overlayText.toLowerCase().includes(`@${f.username.toLowerCase()}`))
          .map((f) => ({ id: f.id, username: f.username, name: f.name }));

        if (repostStory && files.length === 0) {
          await apiFetch('/api/posts/stories', {
            method: 'POST',
            body: {
              repostStoryId: repostStory.id,
              caption,
              filter,
              isPrivate: isPrivateStory,
              recipientIds: isPrivateStory ? closeFriendIds : [],
              song: selectedSong ? `${selectedSong.title} — ${selectedSong.artist}` : '',
              songPreviewUrl: selectedSong?.previewUrl || '',
              songStartSec: songStart,
              songDurationSec: songDuration,
              mediaTransform: tfJson,
              commentsDisabled,
              mentions: mentionObjs,
            },
          });
        } else {
          if (!files.length) return alert('Select a photo or video for your story.');
          const form = new FormData();
          form.append('photo', files[0]);
          form.append('mediaType', files[0].type.startsWith('video/') ? 'video' : 'image');
          form.append('caption', caption);
          form.append('filter', filter);
          form.append('isPrivate', String(isPrivateStory));
          if (isPrivateStory) form.append('recipientIds', JSON.stringify(closeFriendIds));
          if (selectedSong) {
            form.append('song', `${selectedSong.title} — ${selectedSong.artist}`);
            form.append('songPreviewUrl', selectedSong.previewUrl || '');
            form.append('songStartSec', String(songStart));
            form.append('songDurationSec', String(songDuration));
          }
          form.append('mediaTransform', tfJson);
          form.append('commentsDisabled', String(commentsDisabled));
          if (mentionObjs.length) form.append('mentions', JSON.stringify(mentionObjs));
          await apiFetch('/api/posts/stories', { method: 'POST', body: form, isFormData: true });
        }
      } else {
        if (!files.length && !caption.trim()) return alert('Add photos/videos or write a caption.');
        const form = new FormData();
        files.forEach((f) => form.append('media', f));
        form.append('caption', caption);
        form.append('filter', filter);
        form.append('mediaTransform', tfJson);
        form.append('commentsDisabled', String(commentsDisabled));
        if (collaboratorId) form.append('collaboratorId', collaboratorId);
        if (selectedSong) {
          form.append('song', `${selectedSong.title} — ${selectedSong.artist}`);
          form.append('songPreviewUrl', selectedSong.previewUrl || '');
          form.append('songStartSec', String(songStart));
          form.append('songDurationSec', String(songDuration));
        }
        await apiFetch('/api/posts', { method: 'POST', body: form, isFormData: true });
      }

      onCreated?.();
      onClose();
    } catch (err) {
      alert(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  if (!open) return null;

  const previewUrl = previews[0]?.url || (repostStory?.image_url ? resolveMediaUrl(repostStory.image_url) : '');
  const previewIsVid = previews[0]?.isVideo || repostStory?.media_type === 'video';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 660 }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className={mode === 'story' ? 'btn-primary' : 'btn-ghost'} onClick={() => setMode('story')}>
              <Sparkles size={15} /> Create Story
            </button>
            {!repostStory && (
              <button className={mode === 'post' ? 'btn-primary' : 'btn-ghost'} onClick={() => setMode('post')}>
                <Upload size={15} /> Create Post
              </button>
            )}
          </div>
          <button className="btn-ghost" onClick={onClose} style={{ padding: 6 }}><X size={18} /></button>
        </div>

        {/* Media Picker & Live Preview */}
        <label className="btn-ghost" style={{ width: '100%', justifyContent: 'center', marginBottom: 12, cursor: 'pointer' }}>
          <Upload size={16} />
          {mode === 'story' ? 'Choose Photo or Video for Story' : 'Choose Photos / Videos (up to 10)'}
          <input type="file" accept="image/*,video/*" multiple={mode === 'post'} style={{ display: 'none' }} onChange={handleFilesChange} />
        </label>

        {previewUrl && (
          <div className="media-box" style={{ marginBottom: 12, minHeight: 240 }}>
            {previewIsVid ? (
              <video src={previewUrl} controls style={{ maxHeight: 300 }} />
            ) : (
              <img src={previewUrl} alt="Preview" style={{ maxHeight: 300, filter: getWebFilterCss(filter) }} />
            )}
            {!!overlayText.trim() && (
              <div style={{ position: 'absolute', pointerEvents: 'none', ...getWebOverlayStyle({ text: overlayText, styleId: overlayStyle, color: overlayColor }) }}>
                {overlayText}
              </div>
            )}
          </div>
        )}

        {/* Filter Chips */}
        <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 8, marginBottom: 10 }}>
          {WEB_FILTERS.map((f) => (
            <button
              key={f.id}
              className={filter === f.id ? 'btn-primary' : 'btn-ghost'}
              style={{ fontSize: 12, padding: '6px 10px', whiteSpace: 'nowrap' }}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Calligraphy / MS Word Text Overlay */}
        <div className="card" style={{ background: 'var(--surface-2)', padding: 12, marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <input
              className="input"
              placeholder="Add screen text (@username to mention)..."
              value={overlayText}
              onChange={(e) => setOverlayText(e.target.value)}
            />
            <input type="color" value={overlayColor} onChange={(e) => setOverlayColor(e.target.value)} style={{ width: 44, height: 42, border: 'none', background: 'transparent', cursor: 'pointer' }} />
          </div>
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
            {TEXT_STYLE_LIST.map((st) => (
              <button
                key={st.id}
                className={overlayStyle === st.id ? 'btn-primary' : 'btn-ghost'}
                style={{ fontSize: 12, padding: '5px 10px', whiteSpace: 'nowrap', fontFamily: st.css.fontFamily }}
                onClick={() => setOverlayStyle(st.id)}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>

        {/* Music Search + Single Scrubber */}
        <div className="card" style={{ background: 'var(--surface-2)', padding: 12, marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <input
              className="input"
              placeholder="Search 3-5 min songs..."
              value={songQuery}
              onChange={(e) => setSongQuery(e.target.value)}
            />
            <button className="btn-ghost" onClick={() => fetchSongs(songQuery)}>Search</button>
          </div>
          <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 6 }}>
            {songs.map((s) => (
              <button
                key={s.id}
                className={selectedSong?.id === s.id ? 'btn-primary' : 'btn-ghost'}
                style={{ fontSize: 12, whiteSpace: 'nowrap' }}
                onClick={() => {
                  setSelectedSong(s);
                  setSongStart(0);
                }}
              >
                <Music size={13} /> {s.title}
              </button>
            ))}
          </div>
          {selectedSong && (
            <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 10 }}>
              <button className="btn-ghost" onClick={() => toggleSongPreview(selectedSong)} style={{ padding: 6 }}>
                {playingPreview ? <Square size={14} /> : <Play size={14} />}
              </button>
              <input
                type="range"
                min={0}
                max={Math.max(0, selectedSong.durationSec - songDuration)}
                value={songStart}
                onChange={(e) => setSongStart(Number(e.target.value))}
                style={{ flex: 1 }}
              />
              <select className="input" style={{ width: 84, padding: 6 }} value={songDuration} onChange={(e) => setSongDuration(Number(e.target.value))}>
                {[15, 20, 30, 45, 60].map((d) => <option key={d} value={d}>{d}s</option>)}
              </select>
            </div>
          )}
        </div>

        <input className="input" placeholder="Write caption..." value={caption} onChange={(e) => setCaption(e.target.value)} style={{ marginBottom: 10 }} />

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={commentsDisabled} onChange={(e) => setCommentsDisabled(e.target.checked)} />
            Turn Off Comments
          </label>

          {mode === 'story' ? (
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={isPrivateStory} onChange={(e) => setIsPrivateStory(e.target.checked)} />
              Close Friends Only
            </label>
          ) : (
            <select className="input" style={{ width: 220, padding: 7 }} value={collaboratorId} onChange={(e) => setCollaboratorId(e.target.value)}>
              <option value="">No Collaborator</option>
              {friends.map((f) => (
                <option key={f.id} value={f.id}>Collaborate with @{f.username}</option>
              ))}
            </select>
          )}
        </div>

        {mode === 'story' && isPrivateStory && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            {friends.map((f) => (
              <button
                key={f.id}
                className={closeFriendIds.includes(f.id) ? 'btn-download' : 'btn-ghost'}
                style={{ fontSize: 12, padding: '5px 10px' }}
                onClick={() =>
                  setCloseFriendIds((p) => (p.includes(f.id) ? p.filter((x) => x !== f.id) : [...p, f.id]))
                }
              >
                {f.name}
              </button>
            ))}
          </div>
        )}

        <button className="btn-primary" style={{ width: '100%', justifyContent: 'center', padding: 13 }} onClick={handleSubmit} disabled={submitting}>
          <Check size={17} /> {submitting ? 'Publishing...' : mode === 'story' ? 'Share Story' : 'Publish Post'}
        </button>
      </div>
    </div>
  );
}
