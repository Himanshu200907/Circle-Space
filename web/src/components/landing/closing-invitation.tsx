import { ArrowRight, Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import friends from "@/assets/friends.asset.json";

export function ClosingInvitation({ onDownload }: { onDownload: () => void }) {
  return (
    <section className="closing-invitation">
      <div className="closing-photo-backdrop">
        <img src={friends.url} alt="Friends together at golden hour" loading="lazy" />
      </div>
      <div className="closing-copy">
        <div className="eyebrow">
          <Camera size={13} /> HERE'S TO WHAT'S NEXT
        </div>
        <h2>
          The best part of life?
          <br />
          <em>The people in it.</em>
        </h2>
        <p>
          Keep the moments. Keep the connection.
          <br />
          Make a little space for your circle.
        </p>
        <Button variant="hero" onClick={onDownload}>
          Get FriendSpace <ArrowRight />
        </Button>
        <span className="closing-note">
          Mobile app · APK, PWA & Expo Go · Your next chapter starts here
        </span>
      </div>
    </section>
  );
}
