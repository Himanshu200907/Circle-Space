import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, AnimatePresence } from 'framer-motion';
import {
  ArrowUpRight,
  ArrowRight,
  Download,
  Heart,
  Music2,
  Camera,
  ChevronLeft,
  ChevronRight,
  Globe2,
  Check,
  Smartphone,
  LogIn,
  Loader2,
  QrCode,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import roadtrip from '@/assets/roadtrip.asset.json';
import friends from '@/assets/friends.asset.json';
import coast from '@/assets/coast.asset.json';
import concert from '@/assets/concert.asset.json';
import { StatsBar } from '@/components/landing/stats-bar';
import { WeeklyJournal } from '@/components/landing/weekly-journal';
import { FeatureBento, MentionRibbon } from '@/components/landing/feature-bento';
import { TestimonialsWall } from '@/components/landing/testimonials-wall';
import { CommonQuestions } from '@/components/landing/common-questions';
import { ClosingInvitation } from '@/components/landing/closing-invitation';
import '../landing.css';

const TOKEN_KEY = 'circlespace_web_token';

function navigateTo(to: string, onNavigate?: (path: string) => void) {
  if (typeof window !== 'undefined' && window.location.pathname !== to) {
    window.history.pushState({}, '', to);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  onNavigate?.(to);
}

function RouterLink({
  to,
  onNavigate,
  children,
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & {
  to: string;
  onNavigate?: (path: string) => void;
}) {
  return (
    <a
      href={to}
      onClick={(e) => {
        e.preventDefault();
        navigateTo(to, onNavigate);
      }}
      {...props}
    >
      {children}
    </a>
  );
}

export const memories = [
  {
    image: roadtrip.url,
    title: 'The detour was the best part.',
    caption: 'a little adventure ☀',
    location: 'Somewhere along the coast',
    className: 'photo-roadtrip',
  },
  {
    image: friends.url,
    title: 'My kind of golden hour.',
    caption: 'my favorite people ♡',
    location: 'Rooftop evenings',
    className: 'photo-friends',
  },
  {
    image: coast.url,
    title: 'Out of office. Into the moment.',
    caption: 'wish you were here',
    location: 'Amalfi, Italy',
    className: 'photo-coast',
  },
  {
    image: concert.url,
    title: 'One more song. Always.',
    caption: 'nights we won’t forget',
    location: 'In the front row',
    className: 'photo-concert',
  },
];

export function Brand() {
  return (
    <span className="brand">
      <img
        src="/favicon.png"
        alt="FriendSpace"
        className="brand-mark-img"
        style={{ width: 30, height: 30, borderRadius: 9, objectFit: 'cover', flexShrink: 0 }}
      />
      FriendSpace<span className="text-primary">.</span>
    </span>
  );
}

export function Header({
  onDownload,
  onAuth,
  onNavigate,
}: {
  onDownload: () => void;
  onAuth: () => void;
  onNavigate?: (path: string) => void;
}) {
  return (
    <header className="site-header">
      <RouterLink to="/" onNavigate={onNavigate} aria-label="FriendSpace home">
        <Brand />
      </RouterLink>
      <nav className="nav-links" aria-label="Main navigation">
        <a
          href="/#journal"
          onClick={(e) => {
            if (window.location.pathname !== '/') {
              e.preventDefault();
              navigateTo('/', onNavigate);
              setTimeout(() => document.getElementById('journal')?.scrollIntoView({ behavior: 'smooth' }), 80);
            }
          }}
        >
          Weekly journal
        </a>
        <a
          href="/#features"
          onClick={(e) => {
            if (window.location.pathname !== '/') {
              e.preventDefault();
              navigateTo('/', onNavigate);
              setTimeout(() => document.getElementById('features')?.scrollIntoView({ behavior: 'smooth' }), 80);
            }
          }}
        >
          Features
        </a>
        <a
          href="/#reviews"
          onClick={(e) => {
            if (window.location.pathname !== '/') {
              e.preventDefault();
              navigateTo('/', onNavigate);
              setTimeout(() => document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' }), 80);
            }
          }}
        >
          Reviews
        </a>
        <RouterLink to="/experience" onNavigate={onNavigate}>
          The experience
        </RouterLink>
      </nav>
      <div className="nav-actions">
        <Button variant="quiet" onClick={onAuth}>
          <LogIn size={14} /> Sign in
        </Button>
        <Button variant="hero" className="nav-download" onClick={onDownload}>
          Get the app <ArrowUpRight />
        </Button>
      </div>
    </header>
  );
}

interface DownloadInfo {
  version?: string;
  size_mb?: number;
  apkSizeMb?: number;
  apk_url?: string;
  apkUrl?: string;
  apkFilename?: string;
  expo_url?: string;
  expoUrl?: string;
  apkAvailable?: boolean;
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

export function DownloadPortal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [webUrl, setWebUrl] = useState('');
  const [info, setInfo] = useState<DownloadInfo | null>(null);
  const [infoState, setInfoState] = useState<'loading' | 'ready' | 'offline'>('loading');
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    const capture = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', capture);
    return () => window.removeEventListener('beforeinstallprompt', capture);
  }, []);

  useEffect(() => {
    if (!open) return;
    setWebUrl(window.location.origin);
    const token = window.localStorage.getItem(TOKEN_KEY);
    let cancelled = false;
    setInfoState('loading');
    fetch('/api/app-download/info', {
      ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data: DownloadInfo) => {
        if (!cancelled) {
          setInfo(data);
          setInfoState('ready');
        }
      })
      .catch(() => {
        if (!cancelled) setInfoState('offline');
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const DIRECT_APK_URL = 'https://friends-space.onrender.com/downloads/FriendSpace.apk';
  const apkHref = info?.apkUrl || info?.apk_url || DIRECT_APK_URL;
  const apkSize = info?.apkSizeMb ?? info?.size_mb;
  const apkLabel = info?.apkFilename || 'FriendSpace.apk';
  const qrValue = DIRECT_APK_URL;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="download-modal">
        <div className="download-logo">
          <Brand />
        </div>
        <DialogTitle>Your circle. In your pocket.</DialogTitle>
        <DialogDescription>Keep your people close, wherever life takes you.</DialogDescription>

        <div className="download-options">
          <Button variant="hero" className="download-apk" asChild>
            <a href={apkHref} download={apkLabel}>
              <Download /> Download {apkLabel}
              {apkSize ? <small>{apkSize} MB</small> : null}
            </a>
          </Button>
          {installEvent && (
            <Button variant="quiet" onClick={() => void installEvent.prompt()}>
              <Smartphone /> Install as app (PWA)
            </Button>
          )}
        </div>

        {infoState === 'ready' && info?.version && (
          <p className="download-meta">v{info.version} · direct APK, no store needed</p>
        )}

        <div className="qr-preview">{qrValue ? <QRCodeSVG value={qrValue} size={132} /> : null}</div>
        <div className="download-status">
          {infoState === 'loading' ? (
            <>
              <Loader2 size={14} className="spin" /> Checking the download desk…
            </>
          ) : infoState === 'ready' ? (
            <>
              <QrCode size={14} /> Scan QR to download FriendSpace.apk directly on your phone
            </>
          ) : (
            <>
              <Globe2 size={14} /> Scan QR or tap Download to get FriendSpace.apk
            </>
          )}
        </div>
        <p className="download-note">
          Scan the QR code with your phone camera to download and install FriendSpace.apk directly.
        </p>
        <Button variant="hero" onClick={() => onOpenChange(false)}>
          Back to FriendSpace <ArrowRight />
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function AuthDialog({
  open,
  onOpenChange,
  onAuthSuccess,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAuthSuccess?: (user: any, token: string) => void;
}) {
  const [mode, setMode] = useState<'signin' | 'join'>('signin');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [emailOrUsername, setEmailOrUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const endpoint = mode === 'signin' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'signin'
          ? { emailOrUsername: emailOrUsername.trim(), password }
          : {
              name: name.trim(),
              username: username.trim(),
              email: emailOrUsername.trim(),
              password,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      if (data.token) {
        window.localStorage.setItem(TOKEN_KEY, data.token);
      }
      onOpenChange(false);
      if (onAuthSuccess && data.token) {
        onAuthSuccess(data.user, data.token);
      }
    } catch (err: any) {
      setError(
        err?.message ||
          "Couldn't reach the FriendSpace server right now. Make sure the backend is running on port 4000.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="download-modal auth-modal">
        <div className="download-logo">
          <Brand />
        </div>
        <DialogTitle>{mode === 'signin' ? 'Welcome back.' : 'Join your circle.'}</DialogTitle>
        <DialogDescription>
          {mode === 'signin'
            ? 'Your week is exactly where you left it.'
            : 'A minute to sign up, a lifetime of Sundays saved.'}
        </DialogDescription>
        <form
          className="auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {mode === 'join' && (
            <>
              <input
                type="text"
                required
                placeholder="Full Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="Full Name"
              />
              <input
                type="text"
                required
                placeholder="Username (e.g. rahul_99)"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                aria-label="Username"
              />
            </>
          )}
          <input
            type={mode === 'join' ? 'email' : 'text'}
            required
            placeholder={mode === 'signin' ? 'Email or Username' : 'you@yourcircle.com'}
            value={emailOrUsername}
            onChange={(e) => setEmailOrUsername(e.target.value)}
            aria-label={mode === 'signin' ? 'Email or Username' : 'Email'}
          />
          <input
            type="password"
            required
            minLength={4}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-label="Password"
          />
          {error && <p className="auth-error">{error}</p>}
          <Button variant="hero" type="submit" disabled={busy}>
            {busy ? <Loader2 className="spin" /> : <LogIn />}
            {mode === 'signin' ? 'Sign in to FriendSpace' : 'Create my space'}
          </Button>
        </form>
        <button
          type="button"
          className="auth-switch"
          onClick={() => {
            setError(null);
            setMode(mode === 'signin' ? 'join' : 'signin');
          }}
        >
          {mode === 'signin' ? 'New here? Join your circle →' : 'Already have a space? Sign in →'}
        </button>
      </DialogContent>
    </Dialog>
  );
}

const cityArcs = ['MUMBAI', 'TOKYO', 'LONDON', 'NEW YORK', 'BERLIN', 'SYDNEY'];

export function MemoryStage({ onStory }: { onStory: (index: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  return (
    <div
      className="memory-stage"
      onPointerMove={(event) => {
        if (!ref.current || reduced || event.pointerType === 'touch') return;
        const rect = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = (event.clientY - rect.top) / rect.height - 0.5;
        ref.current.style.transform = `rotateY(${x * 8}deg) rotateX(${-y * 6}deg)`;
      }}
      onPointerLeave={() => {
        if (ref.current) ref.current.style.transform = '';
      }}
    >
      <div className="stage-inner" ref={ref}>
        <div className="orbit" />
        <div className="globe">
          <div className="globe-dots" />
          <svg viewBox="0 0 200 200">
            <ellipse cx="100" cy="100" rx="47" ry="96" />
            <ellipse cx="100" cy="100" rx="92" ry="35" />
            <path d="M25 112 Q90 15 160 75 M56 157 Q130 48 177 106" />
          </svg>
        </div>
        {cityArcs.map((city, i) => (
          <span key={city} className={`city-label city-label--${i}`}>
            ↗ {city}
          </span>
        ))}
        <span className="world-label">MAKING FRIENDS AROUND THE WORLD</span>
        <div className="vinyl" aria-hidden="true">
          <span />
        </div>
        <div className="shutter-flash" aria-hidden="true" />
        {memories.map((memory, index) => (
          <motion.div
            key={memory.className}
            className={`photo ${memory.className}`}
            animate={reduced ? {} : { y: [0, -7, 0] }}
            transition={{ duration: 5 + index, repeat: Infinity, ease: 'easeInOut' }}
          >
            <Button
              variant="ghost"
              className="absolute inset-0 z-10 h-full w-full rounded-none p-0"
              aria-label={`View memory: ${memory.caption}`}
              onClick={() => onStory(index)}
            />
            {index === 0 && <span className="tape" />}
            <img src={memory.image} alt={memory.title} />
            <div className="photo-caption">
              {memory.caption}
              <Heart />
            </div>
          </motion.div>
        ))}
        <div className="glass-label memory-label">
          <Camera />
          <div>
            A moment worth keeping.
            <br />
            <span className="text-muted-foreground text-[8px]">Just shared with close friends</span>
          </div>
        </div>
        <div className="glass-label music-label">
          <Music2 />
          <div>Life has a soundtrack.</div>
          <div className="wave">
            {Array.from({ length: 9 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
        </div>
        <span className="stage-star">✳</span>
        <span className="stage-cross">+</span>
      </div>
    </div>
  );
}

const taglines = [
  'Your Circle. Your World. Zero Noise.',
  'Snap weekly moments, lock the memories, stay close without the feed anxiety.',
  'From campus hallways to every corner of the world.',
];

function RotatingTagline() {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setIndex((i) => (i + 1) % taglines.length), 4000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <p className="hero-tagline" aria-live="polite">
      <AnimatePresence mode="wait">
        <motion.span
          key={index}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.4 }}
        >
          {taglines[index]}
        </motion.span>
      </AnimatePresence>
    </p>
  );
}

export function StoryViewer({
  index,
  setIndex,
}: {
  index: number | null;
  setIndex: (index: number | null) => void;
}) {
  const [liked, setLiked] = useState(false);
  const memory = index === null ? undefined : memories[index];
  return (
    <Dialog
      open={index !== null}
      onOpenChange={(open) => {
        if (!open) setIndex(null);
      }}
    >
      <DialogContent className="story-modal">
        <DialogTitle className="sr-only">{memory?.title ?? 'FriendSpace memory'}</DialogTitle>
        <DialogDescription className="sr-only">
          Explore sample memories from FriendSpace.
        </DialogDescription>
        {memory && (
          <>
            <img className="story-image" src={memory.image} alt={memory.title} />
            <div className="story-overlay">
              <div>
                <div className="story-progress">
                  {memories.map((_, i) => (
                    <i key={i} className={index !== null && i <= index ? 'active' : ''} />
                  ))}
                </div>
                <p className="mt-4 text-xs">{memory.location} · Sample memory</p>
              </div>
              <div>
                <p className="story-title">{memory.title}</p>
                <div className="story-controls">
                  <Button
                    variant="quiet"
                    size="icon"
                    aria-label="Previous memory"
                    onClick={() => {
                      setIndex(((index ?? 0) + 3) % 4);
                      setLiked(false);
                    }}
                  >
                    <ChevronLeft />
                  </Button>
                  <Button variant="quiet" onClick={() => setLiked(!liked)} aria-pressed={liked}>
                    {liked ? <Check /> : <Heart />}
                    {liked ? 'Loved' : 'Love this moment'}
                  </Button>
                  <Button
                    variant="quiet"
                    size="icon"
                    aria-label="Next memory"
                    onClick={() => {
                      setIndex(((index ?? 0) + 1) % 4);
                      setLiked(false);
                    }}
                  >
                    <ChevronRight />
                  </Button>
                </div>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export function Features() {
  return (
    <div className="feature-grid">
      <article className="feature">
        <div className="feature-art stories-art">
          <div className="story-tile">
            <img src={coast.url} alt="A summer story on the Italian coast" />
            <span>slow days.</span>
          </div>
          <div className="story-tile">
            <img src={friends.url} alt="Friends sharing a golden-hour story" />
            <span>good people.</span>
          </div>
        </div>
        <div className="feature-copy">
          <span className="feature-number">01 / SNAP THE MOMENT</span>
          <h3>Here today. Yours forever.</h3>
          <p>
            24-hour stories, made your way. A little text, your favorite track, and the people who
            get it.
          </p>
        </div>
      </article>
      <article className="feature">
        <div className="feature-art music-art">
          <div className="music-player">
            <div className="music-song">
              <img src={concert.url} alt="Live music" />
              <div>
                Our kind of night<small>Original moments · Your soundtrack</small>
              </div>
              <Music2 className="ml-auto text-signal" size={16} />
            </div>
            <div className="audio-bars">
              {Array.from({ length: 35 }, (_, i) => (
                <i key={i} />
              ))}
            </div>
            <div className="audio-time">
              <span>0:12</span>
              <span>0:30</span>
            </div>
          </div>
        </div>
        <div className="feature-copy">
          <span className="feature-number">02 / SET THE VIBE</span>
          <h3>Every memory has a song.</h3>
          <p>
            Find your track. Pick your favorite part. Give that little moment a whole lot of
            feeling.
          </p>
        </div>
      </article>
      <article className="feature">
        <div className="feature-art chat-art">
          <div className="chat-bubble">
            <img src={friends.url} alt="Friend avatar" />
            same time, same rooftop? ☀
          </div>
          <div className="chat-bubble">you already know. bringing the camera 📸</div>
          <div className="chat-bubble">
            <span className="chat-dots">•••</span> Your people are here
          </div>
        </div>
        <div className="feature-copy">
          <span className="feature-number">03 / KEEP THEM CLOSE</span>
          <h3>Less followers. More friends.</h3>
          <p>
            Private messages and your own little circles. Real conversations, without the noise.
          </p>
        </div>
      </article>
    </div>
  );
}

export function Footer({ onNavigate }: { onNavigate?: (path: string) => void }) {
  return (
    <footer className="footer">
      <RouterLink to="/" onNavigate={onNavigate}>
        <Brand />
      </RouterLink>
      <p>
        © 2026 FriendSpace.
        <br />
        Made for real connections.
      </p>
    </footer>
  );
}

export function LandingExperience({
  onAuthSuccess,
}: {
  onAuthSuccess: (user: any, token: string) => void;
}) {
  const [route, setRoute] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/',
  );
  const [download, setDownload] = useState(false);
  const [auth, setAuth] = useState(false);
  const [story, setStory] = useState<number | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const detailKind =
    route === '/experience' || route === '/circles' || route === '/about'
      ? (route.slice(1) as 'experience' | 'circles' | 'about')
      : null;

  const detailContent = detailKind
    ? {
        experience: {
          eyebrow: 'THE FRIENDSPACE EXPERIENCE',
          title: 'Snap the moment. Keep your people close.',
          description:
            'Stories with a little personality. Music that takes you back. Conversations that keep going long after the night ends. All together, in your own space.',
        },
        circles: {
          eyebrow: 'YOUR CIRCLE. YOUR RULES.',
          title: 'For your people. Not the whole internet.',
          description:
            'The road-trip crew. The friends from home. The ones who know your coffee order. FriendSpace brings your little worlds together, with private circles and real conversations.',
        },
        about: {
          eyebrow: 'WHY WE’RE HERE',
          title: 'More connection. Less performance.',
          description:
            'We believe the best moments aren’t made for an audience. They’re made with friends. FriendSpace is a place for real memories, spontaneous stories, and the people who make life feel like yours.',
        },
      }[detailKind]
    : null;

  return (
    <div className="landing-root dark">
      <Header
        onDownload={() => setDownload(true)}
        onAuth={() => setAuth(true)}
        onNavigate={setRoute}
      />

      {detailContent ? (
        <main className="subpage">
          <div className="eyebrow">
            <span className="signal-dot" />
            {detailContent.eyebrow}
          </div>
          <h1 className="subpage-title">{detailContent.title}</h1>
          <p className="subpage-description">{detailContent.description}</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button variant="hero" onClick={() => setDownload(true)}>
              Get FriendSpace <ArrowUpRight />
            </Button>
            <Button variant="quiet" onClick={() => setAuth(true)}>
              <LogIn size={14} /> Open Web App
            </Button>
          </div>
          <Features />
        </main>
      ) : (
        <main>
          <section className="hero">
            <motion.div
              className="hero-text"
              initial={reduced ? false : { y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7 }}
            >
              <div className="film-stamp hero-stamp">WEEK 49 · DEC 2026 · 35MM</div>
              <div className="eyebrow">
                <span className="signal-dot" /> A LITTLE CLOSER. A LOT MORE YOU.
              </div>
              <h1>
                Create <em>memories</em>
                <br />
                with us and
                <br />
                your friends<span className="text-primary">.</span>
              </h1>
              <RotatingTagline />
              <p className="hero-description">
                The unfiltered laughs. The late-night plans.
                <br />
                The moments that deserve more than a camera roll.
                <br />A space for you, and your kind of people.
              </p>
              <div className="hero-actions">
                <Button variant="hero" onClick={() => setDownload(true)}>
                  <Download />
                  Download FriendSpace App <ArrowUpRight />
                </Button>
                <Button variant="quiet" onClick={() => setAuth(true)}>
                  <LogIn size={14} />
                  Sign In / Join Your Circle
                </Button>
              </div>
              <div className="hero-community">
                <div className="avatar-stack">
                  {[friends, roadtrip, concert, coast].map((asset, i) => (
                    <img key={i} src={asset.url} alt="FriendSpace community" />
                  ))}
                </div>
                <div>
                  <div className="stars">★★★★★</div>
                  <p>
                    Your people. <strong>Your place.</strong>
                  </p>
                </div>
              </div>
            </motion.div>
            <MemoryStage onStory={setStory} />
          </section>
          <StatsBar />
          <p className="stats-note">A glimpse of our vision · showcase figures</p>
          <WeeklyJournal />
          <MentionRibbon />
          <FeatureBento />
          <TestimonialsWall />
          <section className="manifesto">
            <h2>
              Your circle. Your world.
              <br />
              <em>Zero noise.</em>
            </h2>
            <div>
              <p>
                Some things aren’t for everyone. They’re for the friends who were there, the people
                who get you, and the memories you’re still making.
              </p>
              <Button variant="hero" onClick={() => setDownload(true)}>
                Find your people <ArrowUpRight />
              </Button>
            </div>
          </section>
          <CommonQuestions />
          <ClosingInvitation onDownload={() => setDownload(true)} />
        </main>
      )}

      <Footer onNavigate={setRoute} />
      <DownloadPortal open={download} onOpenChange={setDownload} />
      <AuthDialog open={auth} onOpenChange={setAuth} onAuthSuccess={onAuthSuccess} />
      <StoryViewer index={story} setIndex={setStory} />
    </div>
  );
}
