import { useState } from "react";
import { motion } from "framer-motion";
import { Dices, LockKeyhole, Camera, Music2, MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { photos, type Photo } from "@/lib/photos";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";

/* ------------------------- film-strip weeks ------------------------- */

const weeks = [
  {
    label: "This Week",
    stamp: "WEEK 49 · DEC 2026",
    note: "the week in 24 frames",
    photos: [
      photos.campfire,
      photos.rooftopSelfie,
      photos.cafeGroup,
      photos.concertCrowd,
      photos.roadtripNight,
      photos.beachGolden,
    ],
  },
  {
    label: "Last Week",
    stamp: "WEEK 48 · NOV 2026",
    note: "no plans, all memories",
    photos: [
      photos.campfireGuitar,
      photos.cafeWarm,
      photos.highwayBlur,
      photos.sunlitParty,
      photos.beachSilhouette,
      photos.rooftopSnacks,
    ],
  },
  {
    label: "Autumn Trip",
    stamp: "OCT 12 — 19, 2026",
    note: "a field journal",
    photos: [
      photos.beachWalk,
      photos.campfireBeach,
      photos.concertStage,
      photos.roadtripNight,
      photos.cafeWarm,
      photos.rooftopSelfie,
    ],
  },
];

function WeekStrip({
  week,
  onPhoto,
}: {
  week: (typeof weeks)[number];
  onPhoto: (photo: Photo) => void;
}) {
  return (
    <div className="film-week">
      <span className="film-sprockets" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <i key={i} />
        ))}
      </span>
      <div className="film-frames">
        {week.photos.map((photo, i) => (
          <figure
            key={photo.src + i}
            className="film-frame"
            style={{ ["--tilt" as string]: `${((i % 3) - 1) * 2.2}deg` }}
          >
            <Button
              variant="ghost"
              className="film-photo-trigger"
              onClick={() => onPhoto(photo)}
              aria-label={`Read the backstory of ${photo.caption}`}
            >
              <img src={photo.src} alt={photo.alt} loading="lazy" />
            </Button>
            <figcaption>{photo.caption}</figcaption>
          </figure>
        ))}
      </div>
      <div className="film-footer">
        <span>{week.stamp}</span>
        <span className="film-title-note">{week.note}</span>
        <span>CIRCLESPACE · 400 ISO</span>
      </div>
      <span className="film-sprockets" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => (
          <i key={i} />
        ))}
      </span>
    </div>
  );
}

/* ------------------------- time-capsule dice ------------------------- */

const diceMemories = [
  {
    photo: photos.campfire,
    location: "GOA · INDIA",
    note: "we swore we'd do this every year.",
    week: "WEEK 12 · MAR 2025",
  },
  {
    photo: photos.rooftopSelfie,
    location: "MUMBAI · INDIA",
    note: "the sky matched the mood.",
    week: "WEEK 40 · OCT 2025",
  },
  {
    photo: photos.concertCrowd,
    location: "TOKYO · JAPAN",
    note: "loudest night of our lives.",
    week: "WEEK 31 · AUG 2025",
  },
  {
    photo: photos.roadtripNight,
    location: "NH-48 HIGHWAY",
    note: "somewhere before sunrise.",
    week: "WEEK 18 · MAY 2025",
  },
  {
    photo: photos.cafeWarm,
    location: "BANGALORE · INDIA",
    note: "two coffees, three hours.",
    week: "WEEK 44 · NOV 2025",
  },
  {
    photo: photos.beachGolden,
    location: "SYDNEY · AUS",
    note: "salt, sand, and the usual suspects.",
    week: "WEEK 06 · FEB 2025",
  },
];

function Dice() {
  const [roll, setRoll] = useState(0);
  const [memory, setMemory] = useState(diceMemories[0]);
  const [rolling, setRolling] = useState(false);
  const throwDice = () => {
    if (rolling) return;
    setRolling(true);
    const next = diceMemories[Math.floor(Math.random() * diceMemories.length)];
    window.setTimeout(() => {
      setMemory(next);
      setRoll((r) => r + 1);
      setRolling(false);
    }, 550);
  };
  return (
    <div className="dice-zone">
      <div className="dice-card" key={roll}>
        <img src={memory.photo.src} alt={memory.photo.alt} loading="lazy" />
        <div className="dice-card-meta">
          <span className="film-stamp">{memory.week}</span>
          <p className="dice-note">“{memory.note}”</p>
          <span className="dice-location">
            <MapPin size={10} /> {memory.location}
          </span>
        </div>
      </div>
      <Button variant="hero" className="dice-button" onClick={throwDice} aria-live="polite">
        <Dices size={17} /> {rolling ? "Rewinding…" : "Roll the rewind dice"}
      </Button>
    </div>
  );
}

/* ------------------------- live story studio ------------------------- */

const filters = [
  {
    id: "sunlit",
    name: "Sunlit Glow",
    css: "saturate(1.25) contrast(1.05) brightness(1.08) hue-rotate(-6deg)",
  },
  { id: "beauty", name: "Soft Beauty", css: "saturate(0.92) contrast(0.95) brightness(1.1)" },
  { id: "kodak", name: "35mm Kodak", css: "sepia(0.32) contrast(1.12) saturate(1.15)" },
] as const;

const headlineFonts = [
  { id: "script", name: "Calligraphy", css: "'Caveat', cursive" },
  { id: "poster", name: "Poster", css: "'Syne', sans-serif" },
] as const;

function StudioPreviewer() {
  const [filter, setFilter] = useState<(typeof filters)[number]["id"]>("sunlit");
  const [font, setFont] = useState<(typeof headlineFonts)[number]["id"]>("script");
  const [scrub, setScrub] = useState(38);
  const active = filters.find((f) => f.id === filter) ?? filters[0];
  return (
    <div className="studio-zone">
      <div className="studio-polaroid">
        <img
          src={photos.rooftopSnacks.src}
          alt="Story preview on a rooftop"
          style={{ filter: active.css }}
        />
        <p
          className="studio-headline"
          style={{ fontFamily: headlineFonts.find((f) => f.id === font)?.css }}
        >
          our kind of night
        </p>
        <div className="studio-wave" aria-hidden="true">
          {Array.from({ length: 26 }, (_, i) => (
            <i
              key={i}
              style={{
                height: `${14 + ((i * 37) % 20) + scrub / 6}px`,
                opacity: (i / 26) * 0.4 + scrub / 130,
              }}
            />
          ))}
        </div>
        <span className="film-stamp studio-stamp">
          {scrub < 40 ? "GLOW — 0:12" : "DROP — 0:48"} · 3:24
        </span>
      </div>
      <div className="studio-controls">
        <div className="studio-group" role="group" aria-label="Camera filter">
          {filters.map((f) => (
            <Button
              key={f.id}
              variant="nav"
              size="sm"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.name}
            </Button>
          ))}
        </div>
        <div className="studio-group" role="group" aria-label="Headline font">
          {headlineFonts.map((f) => (
            <Button
              key={f.id}
              variant="nav"
              size="sm"
              aria-pressed={font === f.id}
              onClick={() => setFont(f.id)}
            >
              {f.name}
            </Button>
          ))}
        </div>
        <label className="studio-scrub">
          <Music2 size={13} />
          <input
            type="range"
            min={4}
            max={96}
            value={scrub}
            onChange={(e) => setScrub(Number(e.target.value))}
            aria-label="Music scrubber"
          />
          <span>{scrub < 40 ? "0:12" : "0:48"}</span>
        </label>
      </div>
    </div>
  );
}

/* ------------------------- postcard board ------------------------- */

const albums = [
  {
    title: "Goa, again 🌴",
    members: 5,
    snaps: 84,
    photo: photos.beachWalk,
    tilt: -6,
    x: "2%",
    y: "4%",
  },
  {
    title: "Fest week recap",
    members: 9,
    snaps: 132,
    photo: photos.concertCrowd,
    tilt: 4,
    x: "36%",
    y: "0%",
  },
  {
    title: "Hostel exit trip",
    members: 4,
    snaps: 57,
    photo: photos.roadtripNight,
    tilt: -2,
    x: "14%",
    y: "44%",
  },
  {
    title: "Cafe crawl S2",
    members: 3,
    snaps: 41,
    photo: photos.cafeWarm,
    tilt: 7,
    x: "52%",
    y: "48%",
  },
];

function PostcardBoard() {
  const [zTop, setZTop] = useState(0);
  return (
    <div className="postcard-board" aria-label="Shared trip albums">
      {albums.map((album, i) => (
        <motion.article
          key={album.title}
          className="postcard"
          style={{
            left: album.x,
            top: album.y,
            ["--tilt" as string]: `${album.tilt}deg`,
            zIndex: zTop === i ? 10 : 1,
          }}
          whileHover={{ rotate: 0, scale: 1.05 }}
          onMouseEnter={() => setZTop(i)}
        >
          <img src={album.photo.src} alt={album.photo.alt} loading="lazy" />
          <div className="postcard-meta">
            <strong>{album.title}</strong>
            <span>
              {album.members} friends · {album.snaps} snaps
            </span>
          </div>
          <span className="postcard-pin" aria-hidden="true" />
        </motion.article>
      ))}
    </div>
  );
}

/* ------------------------- section ------------------------- */

export function WeeklyJournal() {
  const [active, setActive] = useState(0);
  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
  const week = weeks[active] ?? weeks[0];
  return (
    <section className="journal-section" id="journal">
      <div className="extended-inner">
        <div className="journal-heading">
          <div>
            <div className="eyebrow">
              <span className="signal-dot" /> WEEKLY PHOTO JOURNAL
            </div>
            <h2>
              The weekly <em>scrapbook.</em>
            </h2>
            <p className="journal-sub">
              Every Sunday, your week gets bound into a strip you keep forever — like{" "}
              <span className="script-accent">a shoebox of film</span>, minus the shoebox.
            </p>
          </div>
          <div className="week-tabs" role="group" aria-label="Week selection">
            {weeks.map((item, i) => (
              <Button
                key={item.label}
                variant="nav"
                aria-pressed={i === active}
                onClick={() => setActive(i)}
              >
                {item.label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      <div className="journal-strip-wrap extended-inner">
        <WeekStrip week={week} onPhoto={setSelectedPhoto} />
        <div className="film-stamp film-stamp-corner">SNAP · PIN · REMINISCE</div>
      </div>

      <div className="journal-interactives extended-inner">
        <div className="interactive-block">
          <span className="interactive-index">01 · TIME-CAPSULE DICE</span>
          <h3>Feeling lucky? Rewind somewhere.</h3>
          <Dice />
        </div>
        <div className="interactive-block">
          <span className="interactive-index">02 · STORY STUDIO, LIVE</span>
          <h3>Play before you post.</h3>
          <StudioPreviewer />
        </div>
        <div className="interactive-block interactive-block--wide">
          <span className="interactive-index">03 · SHARED TRIP ALBUMS</span>
          <h3>The postcard board.</h3>
          <p className="interactive-note">
            Collaborative albums pinned up like a shared corkboard — hover to tilt, everyone's snaps
            in one frame.
          </p>
          <PostcardBoard />
        </div>
      </div>

      <div className="journal-lock extended-inner">
        <LockKeyhole size={13} />
        <span>Just you and your close friends · {week.stamp}</span>
        <Camera size={13} />
      </div>
      <Dialog
        open={selectedPhoto !== null}
        onOpenChange={(open) => {
          if (!open) setSelectedPhoto(null);
        }}
      >
        <DialogContent className="scrapbook-backstory">
          {selectedPhoto && (
            <>
              <img className="backstory-photo" src={selectedPhoto.src} alt={selectedPhoto.alt} />
              <div className="backstory-copy">
                <span className="backstory-label">
                  <Camera size={14} /> BEHIND THE FRAME
                </span>
                <DialogTitle className="backstory-title">{selectedPhoto.caption}</DialogTitle>
                <DialogDescription className="backstory-text">
                  {selectedPhoto.backstory}
                </DialogDescription>
                <p className="backstory-credit">
                  Captured by {selectedPhoto.capturedBy} <span>· Fictional sample story</span>
                </p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
