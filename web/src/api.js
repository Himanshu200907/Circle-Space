const TOKEN_KEY = 'circlespace_web_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(tk) {
  if (tk) localStorage.setItem(TOKEN_KEY, tk);
  else localStorage.removeItem(TOKEN_KEY);
}

export function resolveMediaUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:') || url.startsWith('data:')) {
    return url;
  }
  return url.startsWith('/') ? url : `/${url}`;
}

export async function apiFetch(endpoint, { method = 'GET', token, body, isFormData = false } = {}) {
  const headers = {};
  const tk = token || getToken();
  if (tk) headers.Authorization = `Bearer ${tk}`;
  if (body && !isFormData) headers['Content-Type'] = 'application/json';

  const res = await fetch(endpoint, {
    method,
    headers,
    body: body ? (isFormData ? body : JSON.stringify(body)) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const TEXT_STYLE_LIST = [
  { id: 'classic', label: 'Classic', css: { fontFamily: 'Inter, sans-serif', fontWeight: 700 } },
  { id: 'calligraphy', label: 'Calligraphy', css: { fontFamily: '"Great Vibes", cursive', fontSizeMul: 1.35 } },
  { id: 'cursive', label: 'Cursive', css: { fontFamily: '"Dancing Script", cursive', fontSizeMul: 1.25 } },
  { id: 'signature', label: 'Signature', css: { fontFamily: '"Sacramento", cursive', fontSizeMul: 1.35, textDecoration: 'underline' } },
  { id: 'brush', label: 'Brush', css: { fontFamily: '"Pacifico", cursive', fontSizeMul: 1.15 } },
  { id: 'retro_script', label: 'Retro Script', css: { fontFamily: '"Lobster", cursive', fontSizeMul: 1.2 } },
  { id: 'handwriting', label: 'Handwriting', css: { fontFamily: '"Caveat", cursive', fontSizeMul: 1.25 } },
  { id: 'doodle', label: 'Journal Pen', css: { fontFamily: '"Indie Flower", cursive', fontSizeMul: 1.2 } },
  { id: 'italian', label: 'Italian Serif', css: { fontFamily: '"Playfair Display", serif', fontStyle: 'italic', fontWeight: 700 } },
  { id: 'times_bold', label: 'Editorial', css: { fontFamily: '"Playfair Display", serif', fontWeight: 900 } },
  { id: 'roman', label: 'Roman Gold', css: { fontFamily: '"Cinzel", serif', fontWeight: 800, textTransform: 'uppercase', letterSpacing: 2, boxed: 'royal' } },
  { id: 'bold', label: 'Impact Bold', css: { fontFamily: '"Anton", sans-serif', textTransform: 'uppercase', letterSpacing: 1.2 } },
  { id: 'poster', label: 'Poster', css: { fontFamily: '"Bebas Neue", sans-serif', textTransform: 'uppercase', letterSpacing: 2.2, fontSizeMul: 1.25 } },
  { id: 'comic_poster', label: 'Comic Pop', css: { fontFamily: '"Bangers", cursive', letterSpacing: 1.5, textShadow: '2px 2px 0 #000' } },
  { id: 'groovy', label: 'Groovy 80s', css: { fontFamily: '"Righteous", sans-serif', boxed: 'retro' } },
  { id: 'futuristic', label: 'Sci-Fi', css: { fontFamily: '"Orbitron", sans-serif', textTransform: 'uppercase', letterSpacing: 1.8 } },
  { id: 'typewriter', label: 'Typewriter', css: { fontFamily: '"Space Mono", monospace', boxed: 'paper' } },
  { id: 'pixel', label: 'Arcade 8-Bit', css: { fontFamily: '"Press Start 2P", monospace', fontSizeMul: 0.78, boxed: 'cyber' } },
  { id: 'neon', label: 'Neon Glow', css: { fontFamily: 'Inter, sans-serif', fontWeight: 800, neon: true } },
  { id: 'highlight', label: 'Highlight Box', css: { fontFamily: 'Inter, sans-serif', fontWeight: 800, boxed: 'solid' } },
];

export const WEB_FILTERS = [
  { id: 'original', label: 'Original', cssFilter: 'none' },
  { id: 'sunlit', label: '☀️ Sunlit Glow', cssFilter: 'brightness(1.08) saturate(1.22) sepia(0.18)' },
  { id: 'peachskin', label: '🍑 Soft Beauty', cssFilter: 'brightness(1.06) contrast(0.95) saturate(1.12)' },
  { id: 'weekday', label: '✍️ Day Stamp', cssFilter: 'brightness(1.03) sepia(0.15)', stamp: true },
  { id: 'doodle', label: '🤍 White Doodles', cssFilter: 'brightness(1.04) saturate(1.1)' },
  { id: 'sunset', label: '🌅 Sunset Haze', cssFilter: 'sepia(0.32) saturate(1.45) contrast(1.05)' },
  { id: 'kodak', label: '🎞️ 35mm Kodak', cssFilter: 'sepia(0.28) contrast(1.14) saturate(1.1)' },
  { id: 'moody', label: '🌑 Dark Moody', cssFilter: 'brightness(0.84) contrast(1.2) saturate(0.85)' },
  { id: 'paris', label: '🥐 Paris Matte', cssFilter: 'brightness(1.08) contrast(0.88) saturate(0.92)' },
  { id: 'midnight', label: '🌃 Blue Hour', cssFilter: 'hue-rotate(15deg) contrast(1.12) brightness(0.92) saturate(1.2)' },
  { id: 'dior', label: '💎 Studio Crisp', cssFilter: 'contrast(1.18) brightness(1.03) saturate(1.05)' },
  { id: 'y2k', label: '💿 DigiCam 05', cssFilter: 'contrast(1.14) saturate(1.28) brightness(1.05)' },
  { id: 'vhs', label: '📼 Retro Cam', cssFilter: 'contrast(1.15) saturate(0.85) hue-rotate(-10deg)' },
  { id: 'noir', label: '🎬 B&W Film', cssFilter: 'grayscale(1) contrast(1.25)' },
];

export function getWebFilterCss(id) {
  return WEB_FILTERS.find((f) => f.id === id)?.cssFilter || 'none';
}

export function getWebOverlayStyle(ov) {
  const st = TEXT_STYLE_LIST.find((s) => s.id === ov?.styleId) || TEXT_STYLE_LIST[0];
  const color = ov?.color || '#FFFFFF';
  const base = {
    fontFamily: st.css.fontFamily,
    fontWeight: st.css.fontWeight || 700,
    fontStyle: st.css.fontStyle || 'normal',
    textTransform: st.css.textTransform || 'none',
    letterSpacing: st.css.letterSpacing || 0,
    textDecoration: st.css.textDecoration || 'none',
    fontSize: `${Math.round(22 * (st.css.fontSizeMul || 1))}px`,
    color,
    textShadow: st.css.neon
      ? `0 0 14px ${color}, 0 0 24px ${color}`
      : st.css.textShadow || '0 2px 6px rgba(0,0,0,0.72)',
    padding: '4px 10px',
    borderRadius: '10px',
    whiteSpace: 'pre-wrap',
    textAlign: 'center',
  };
  if (st.css.boxed === 'solid') {
    base.background = color;
    base.color = '#111827';
    base.textShadow = 'none';
  } else if (st.css.boxed === 'retro') {
    base.background = 'rgba(253, 230, 138, 0.94)';
    base.color = '#78350F';
    base.textShadow = 'none';
  } else if (st.css.boxed === 'paper') {
    base.background = 'rgba(255, 255, 255, 0.94)';
    base.color = '#111827';
    base.textShadow = 'none';
  } else if (st.css.boxed === 'royal') {
    base.background = 'rgba(30, 27, 75, 0.85)';
    base.color = '#FEF3C7';
    base.border = '1.5px solid #FDE047';
  } else if (st.css.boxed === 'cyber') {
    base.background = 'rgba(15, 23, 42, 0.86)';
    base.border = `1.5px solid ${color}`;
  }
  return base;
}
