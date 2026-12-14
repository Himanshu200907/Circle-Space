import { Star } from "lucide-react";
import { photos, type Photo } from "@/lib/photos";

interface Review {
  handle: string;
  city: string;
  quote: string;
  stars: number;
  avatar: Photo;
  tilt: number;
}

const reviews: Review[] = [
  {
    handle: "@aarav_mehta",
    city: "IIIT Naya Raipur",
    quote:
      "Finally an app where my hostel group actually drops unedited candid pics without worrying about likes or random followers.",
    stars: 5,
    avatar: photos.campfireGuitar,
    tilt: -2.5,
  },
  {
    handle: "@hana.sato",
    city: "Tokyo",
    quote:
      "The calligraphy story fonts and single-bar music trimmer feel way cleaner than big social apps. Made 4 pen-pals through mutuals!",
    stars: 5,
    avatar: photos.cafeWarm,
    tilt: 1.8,
  },
  {
    handle: "@dev_sharma",
    city: "Bangalore",
    quote:
      "Collab posts + hidden story mentions saved our college fest recap. Both our handles right on top looks super clean.",
    stars: 5,
    avatar: photos.concertStage,
    tilt: -1.2,
  },
  {
    handle: "@chloe.martin",
    city: "London",
    quote:
      "Feels just like Retro's calm weekly journal combined with real-time group DMs and live stories. Sunday binding is my new ritual.",
    stars: 5,
    avatar: photos.cafeGroup,
    tilt: 2.4,
  },
  {
    handle: "@lucas_weber",
    city: "Berlin",
    quote:
      "Zero brainrot reels, just warm photos from my closest 12 friends and the trips we take. My screen time thanks me.",
    stars: 4,
    avatar: photos.roadtripNight,
    tilt: -2,
  },
  {
    handle: "@ananya.v",
    city: "Mumbai",
    quote:
      "Being able to lock the photo before adjusting text on stories is such a tiny detail that makes editing 10x easier!",
    stars: 5,
    avatar: photos.rooftopSnacks,
    tilt: 1.5,
  },
  {
    handle: "@marco.g",
    city: "Lisbon",
    quote:
      "Our shared trip album looked like a real corkboard by the end of the week. Draggable postcards = dangerously fun.",
    stars: 5,
    avatar: photos.beachWalk,
    tilt: -1.6,
  },
  {
    handle: "@priya.k",
    city: "Sydney",
    quote:
      "The rewind dice pulled up a memory from 8 months ago and the whole group chat cried. Best notification ever.",
    stars: 5,
    avatar: photos.beachGolden,
    tilt: 2.1,
  },
];

export function TestimonialsWall() {
  return (
    <section className="testimonial-section" id="reviews">
      <div className="extended-inner">
        <div className="wall-heading">
          <div className="eyebrow text-primary">LOVED BY REAL CIRCLES WORLDWIDE</div>
          <h2>
            Little notes from
            <br />
            <em>real circles.</em>
          </h2>
          <p>Pinned to the wall, exactly as they arrived.</p>
        </div>
        <div className="testimonial-grid">
          {reviews.map((review) => (
            <article
              className="testimonial-card"
              key={review.handle}
              style={{ ["--tilt" as string]: `${review.tilt}deg` }}
            >
              <span className="testimonial-tape" aria-hidden="true" />
              <div className="testimonial-stars" aria-label={`${review.stars} out of 5 stars`}>
                {Array.from({ length: review.stars }, (_, i) => (
                  <Star key={i} size={12} />
                ))}
              </div>
              <blockquote>“{review.quote}”</blockquote>
              <div className="testimonial-person">
                <img src={review.avatar.src} alt="" loading="lazy" />
                <div>
                  <strong>{review.handle}</strong>
                  <span>{review.city}</span>
                </div>
              </div>
            </article>
          ))}
        </div>
        <p className="sample-review-note">
          Community wall · illustrative quotes from our early test circles.
        </p>
      </div>
    </section>
  );
}
