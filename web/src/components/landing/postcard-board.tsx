import { useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { photos, type Photo } from "@/lib/photos";
import { boardPosition } from "./postcard-position";

type Postcard = { id: number; title: string; photo: Photo; x: number; y: number };
const initialCards: Postcard[] = [
  { id: 0, title: "Goa, again 🌴", photo: photos.beachWalk, x: 0.04, y: 0.08 },
  { id: 1, title: "Fest week recap", photo: photos.concertCrowd, x: 0.65, y: 0.04 },
  { id: 2, title: "Hostel exit trip", photo: photos.roadtripNight, x: 0.2, y: 0.85 },
  { id: 3, title: "Cafe crawl S2", photo: photos.cafeWarm, x: 0.95, y: 0.8 },
];
const collection = [
  photos.campfire,
  photos.rooftopSelfie,
  photos.beachGolden,
  photos.concertStage,
  photos.sunlitParty,
];

export function PostcardBoard() {
  const board = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    id: number;
    pointer: number;
    startX: number;
    startY: number;
    left: number;
    top: number;
  } | null>(null);
  const nextId = useRef(4);
  const [cards, setCards] = useState(initialCards);
  const [topCard, setTopCard] = useState(3);
  const [dragging, setDragging] = useState<number | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  function place(id: number, left: number, top: number, element: HTMLButtonElement) {
    const surface = board.current;
    if (!surface) return;
    const x = boardPosition(left, surface.clientWidth - element.offsetWidth);
    const y = boardPosition(top, surface.clientHeight - element.offsetHeight);
    setCards((current) => current.map((card) => (card.id === id ? { ...card, x, y } : card)));
  }
  function start(event: PointerEvent<HTMLButtonElement>, id: number) {
    if (event.button !== 0) return;
    const element = event.currentTarget;
    element.setPointerCapture(event.pointerId);
    drag.current = {
      id,
      pointer: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      left: element.offsetLeft,
      top: element.offsetTop,
    };
    setTopCard(id);
    setDragging(id);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    place(
      current.id,
      current.left + event.clientX - current.startX,
      current.top + event.clientY - current.startY,
      event.currentTarget,
    );
  }
  function finish(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    setDragging(null);
  }
  function keyboardMove(event: KeyboardEvent<HTMLButtonElement>, id: number) {
    const directions: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const direction = directions[event.key];
    if (!direction) return;
    event.preventDefault();
    const step = event.shiftKey ? 30 : 10;
    setTopCard(id);
    place(
      id,
      event.currentTarget.offsetLeft + direction[0] * step,
      event.currentTarget.offsetTop + direction[1] * step,
      event.currentTarget,
    );
  }
  function add(photo: Photo) {
    const id = nextId.current++;
    setCards((current) => [...current, { id, title: photo.caption, photo, x: 0.5, y: 0.5 }]);
    setTopCard(id);
    setPickerOpen(false);
  }

  return (
    <>
      <div ref={board} className="postcard-board" role="group" aria-label="Shared trip albums">
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            className="postcard"
            aria-label={`Move postcard: ${card.title}`}
            aria-describedby="postcard-help"
            data-dragging={dragging === card.id}
            style={{
              left: `calc((100% - var(--postcard-width)) * ${card.x})`,
              top: `calc((100% - var(--postcard-height)) * ${card.y})`,
              zIndex: topCard === card.id ? 10 : 1,
            }}
            onPointerDown={(event) => start(event, card.id)}
            onPointerMove={move}
            onPointerUp={finish}
            onPointerCancel={finish}
            onLostPointerCapture={() => {
              drag.current = null;
              setDragging(null);
            }}
            onKeyDown={(event) => keyboardMove(event, card.id)}
            onFocus={() => setTopCard(card.id)}
          >
            <img src={card.photo.src} alt={card.photo.alt} loading="lazy" draggable={false} />
            <div className="postcard-meta">
              <strong>{card.title}</strong>
              <span>drag to rearrange</span>
            </div>
            <span className="postcard-pin" aria-hidden="true" />
          </button>
        ))}
      </div>
      <div className="postcard-toolbar">
        <p id="postcard-help">Drag a photo anywhere · Use arrow keys when selected</p>
        <Button
          variant="hero"
          size="icon"
          className="postcard-add"
          aria-label="Add a postcard"
          onClick={() => setPickerOpen(true)}
        >
          <Plus />
        </Button>
        <span>{cards.length} postcards · Sample board, resets on refresh</span>
      </div>
      <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
        <DialogContent className="postcard-picker">
          <DialogTitle>One more memory.</DialogTitle>
          <DialogDescription>
            Choose a photo to pin on your board, then drag it wherever you like.
          </DialogDescription>
          <div className="postcard-collection">
            {collection.map((photo) => (
              <button
                type="button"
                key={photo.src}
                aria-label={`Add ${photo.caption}`}
                onClick={() => add(photo)}
              >
                <img src={photo.src} alt={photo.alt} loading="lazy" />
                <span>{photo.caption}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
