import { Camera, Music2, Users, MessageCircle, LockKeyhole, BadgeCheck } from "lucide-react";
import { photos } from "@/lib/photos";

const bento = [
  {
    icon: Camera,
    index: "01",
    title: "24h Interactive Stories",
    copy: "Drag, zoom and tilt photos freely — position locks the moment you add text. 20 fonts including calligraphy, a custom color picker, and close-friends-only sharing.",
    chips: ["Lock-before-text", "20 fonts", "Close friends"],
    art: (
      <div className="bento-art bento-art--stories">
        <img src={photos.sunlitParty.src} alt="Story being created" loading="lazy" />
        <span className="bento-story-text bento-story-text--script">golden hour ♡</span>
        <span className="bento-story-text bento-story-text--mention">@mia</span>
        <span className="bento-lock-badge">
          <LockKeyhole size={10} /> photo locked
        </span>
      </div>
    ),
  },
  {
    icon: Music2,
    index: "02",
    title: "Smart Music Scrubber",
    copy: "Vibe-recommended 3–5 minute songs with one Instagram-style glowing waveform window. Scrub to the exact beat that matches the memory.",
    chips: ["Vibe match", "3–5 min", "One-window trim"],
    art: (
      <div className="bento-art bento-art--music">
        <div className="bento-wave">
          {Array.from({ length: 30 }, (_, i) => (
            <i key={i} style={{ height: `${10 + ((i * 53) % 34)}px` }} />
          ))}
          <span className="bento-wave-handle" style={{ left: "38%" }} />
          <span className="bento-wave-time">0:47 / 3:24</span>
        </div>
      </div>
    ),
  },
  {
    icon: Users,
    index: "03",
    title: "Co-Author Collab Posts",
    copy: "Overlapping dual avatars and dual handles on shared friend posts. Comments Off toggle, @tagged comments, and one memory that belongs to both of you.",
    chips: ["Dual handles", "Comments Off", "@tagged"],
    art: (
      <div className="bento-art bento-art--collab">
        <div className="bento-collab-head">
          <div className="dual-avatars">
            <img src={photos.cafeGroup.src} alt="" />
            <img src={photos.rooftopSelfie.src} alt="" />
          </div>
          <div>
            <strong>@aarav & @mia</strong>
            <small>co-authored memory</small>
          </div>
          <span className="bento-comments-off">
            <MessageCircle size={11} /> Off
          </span>
        </div>
        <img
          className="bento-collab-photo"
          src={photos.beachSilhouette.src}
          alt="Shared beach memory"
          loading="lazy"
        />
      </div>
    ),
  },
  {
    icon: MessageCircle,
    index: "04",
    title: "Real-Time DM & Private Circles",
    copy: "Multi-photo and video gallery picker, distinct unread badges per conversation, mutual-friend suggestions, and forwarded story cards that stay friend-only.",
    chips: ["Gallery picker", "Unread badges", "Forward lock"],
    art: (
      <div className="bento-art bento-art--chat">
        <div className="bento-chat-row">
          <img src={photos.cafeWarm.src} alt="" />
          <div>
            <strong>rooftop crew</strong>
            <span>3 unread · 2 new snaps</span>
          </div>
          <i className="bento-badge">3</i>
        </div>
        <div className="bento-chat-row bento-chat-row--mine">
          <img src={photos.campfire.src} alt="" />
          <div>
            <strong>dev + hana</strong>
            <span>forwarded story 🔒</span>
          </div>
          <i className="bento-badge bento-badge--muted">1</i>
        </div>
        <div className="bento-suggest">
          <BadgeCheck size={12} /> 4 mutual friends · add to circle?
        </div>
      </div>
    ),
  },
];

export function FeatureBento() {
  return (
    <section className="bento-section" id="features">
      <div className="extended-inner">
        <div className="section-heading">
          <div>
            <div className="eyebrow">
              <span className="signal-dot" /> EVERYTHING INSIDE
            </div>
            <h2>
              Built for the way
              <br />
              friends actually <em>share.</em>
            </h2>
          </div>
          <p>
            Every detail, from a locked photo to a forwarded story, designed to disappear so the
            moment stays center.
          </p>
        </div>
        <div className="bento-grid">
          {bento.map((item) => (
            <article className="bento-card" key={item.index}>
              {item.art}
              <div className="bento-copy">
                <span className="feature-number">
                  <item.icon size={12} /> {item.index}
                </span>
                <h3>{item.title}</h3>
                <p>{item.copy}</p>
                <div className="bento-chips">
                  {item.chips.map((chip) => (
                    <span key={chip}>{chip}</span>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

export function MentionRibbon() {
  const items = [
    "hidden mentions",
    "repost chains",
    "calligraphy on",
    "close friends only",
    "vinyl on repeat",
    "gallery picker",
  ];
  return (
    <div className="mention-ribbon" aria-hidden="true">
      {[0, 1].map((r) => (
        <span key={r}>
          {items.map((t, i) => (
            <em key={i}>{t}</em>
          ))}
        </span>
      ))}
    </div>
  );
}
