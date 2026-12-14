import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";

export function CommonQuestions() {
  return (
    <section className="questions-section extended-inner">
      <div className="editorial-copy">
        <div className="eyebrow text-muted-foreground">A FEW THINGS YOU MIGHT BE WONDERING</div>
        <h2>
          Good question.
          <br />
          <em>Glad you asked.</em>
        </h2>
        <span className="question-doodle">?</span>
      </div>
      <Accordion type="single" collapsible className="landing-faq">
        {[
          [
            "What makes FriendSpace different?",
            "FriendSpace is designed around your real friendships — private circles, shared stories, and memories that don't need a public audience. Less performing for a feed. More being yourself with your people.",
          ],
          [
            "How does the weekly journal work?",
            "Every week, the snaps and stories from your circle get bound into a tactile film strip you can revisit anytime — like Retro's calm weekly digests, but with your own people in every frame.",
          ],
          [
            "Can I really lock a photo before adding text?",
            "Yes. Drag, zoom and tilt your photo freely in the story studio — the moment you start typing, the position locks so your caption always lands exactly where you planned.",
          ],
          [
            "Who can see my memories?",
            "You control the audience: private circles, close-friends-only stories, and co-authored posts that belong to exactly the people who were there.",
          ],
          [
            "Can we share a post together?",
            "Collaborative posts are built in: two friends, both handles on top, and a shared collection of photos and videos from the same moment — with a Comments Off toggle if you'd rather keep it between you.",
          ],
          [
            "Is the app free?",
            "Yes — FriendSpace is free to join, with the APK download, PWA install, and this web preview all included. No ads, no algorithmic feed.",
          ],
        ].map(([q, a], i) => (
          <AccordionItem value={`q-${i}`} key={q}>
            <AccordionTrigger>{q}</AccordionTrigger>
            <AccordionContent>{a}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
