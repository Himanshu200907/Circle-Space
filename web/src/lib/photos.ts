const pexels = (id: number, w = 940) =>
  `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}`;

export interface Photo {
  src: string;
  alt: string;
  caption: string;
  capturedBy: string;
  backstory: string;
}

export const photos = {
  campfire: {
    src: pexels(7149180),
    alt: "Friends around a campfire at night",
    caption: "campfire stories, 2am",
    capturedBy: "Aarav",
    backstory:
      "We were supposed to be asleep an hour ago, but someone asked for one more story. I rested my phone on a backpack and waited for the fire to flare up. Nobody noticed the camera; they were too busy laughing at the ending. That little burst of light did all the work.",
  },
  campfireGuitar: {
    src: pexels(36729458),
    alt: "Friends playing guitar around a campfire",
    caption: "the acoustic hour",
    capturedBy: "Maya",
    backstory:
      "Rohan only knew three chords, and somehow we sang along for an entire evening. I moved to the other side of the fire so the guitar would catch the warm light, then took this between songs. You can't hear the slightly wrong notes in a photo, but I remember every one.",
  },
  campfireBeach: {
    src: pexels(7149165),
    alt: "Friends by a bonfire on the beach",
    caption: "sand in everything",
    capturedBy: "Isha",
    backstory:
      "The wind kept blowing out our matches before we finally got the bonfire going. I stepped back toward the water and held my phone steady with both hands. Just as I clicked, everyone leaned in to warm up. We carried sand home in our shoes and this moment in our camera rolls.",
  },
  rooftopSelfie: {
    src: pexels(36729902),
    alt: "Friends taking a selfie at a rooftop party during sunset",
    caption: "rooftop golden hour",
    capturedBy: "Neha",
    backstory:
      "We went upstairs to escape the noise and found the whole sky turning gold. I stretched my arm out for a selfie while everyone squeezed into the frame. The first two were blurry; this was the one right after someone said, 'Wait, where do I look?' That's why the smiles feel so real.",
  },
  rooftopSnacks: {
    src: pexels(36729900),
    alt: "Friends at a rooftop party with snacks against a city backdrop",
    caption: "snacks & skylines",
    capturedBy: "Kabir",
    backstory:
      "Everyone brought something to eat, but nobody remembered plates. We ended up passing snacks around on the rooftop while the city lights came on. I put my drink down, backed up a couple of steps, and caught the table mid-conversation. Nothing arranged, just our usual beautiful mess.",
  },
  sunlitParty: {
    src: pexels(17801449),
    alt: "Friends capturing a moment during a sunlit party",
    caption: "sunlit and unbothered",
    capturedBy: "Tara",
    backstory:
      "The afternoon playlist had just reached the song everyone knew. Sunlight was spilling through the room, so I turned away from the window and waited. I clicked when our quietest friend started dancing. It was meant to be one quick photo before joining in, and became the day's favorite.",
  },
  cafeGroup: {
    src: pexels(36729511),
    alt: "Friends enjoying coffee at a cozy cafe",
    caption: "the usual table",
    capturedBy: "Dev",
    backstory:
      "We kept saying we'd meet for a quick coffee. Three hours later, we were still at the same table, debating where to go next. I took this from my seat while everyone was distracted by a story. The cups were empty, but none of us was ready to leave.",
  },
  cafeWarm: {
    src: pexels(39910769),
    alt: "Friends laughing over coffee in a cafe",
    caption: "cortado confessions",
    capturedBy: "Anya",
    backstory:
      "Rain changed our plans, so we ducked into the nearest café and claimed the window seats. I lifted my phone just as an old inside joke came back around. The window gave us soft light without a flash. We forgot about the rain until the barista started stacking chairs.",
  },
  concertCrowd: {
    src: pexels(5193526),
    alt: "Outdoor concert crowd under vibrant lights",
    caption: "front row forever",
    capturedBy: "Riya",
    backstory:
      "We arrived early enough to get close, then spent the evening defending our tiny patch of ground. When the chorus hit, every hand went up. I held my phone above my head and clicked between the moving lights. Half my photos were a blur; this one kept the feeling.",
  },
  concertStage: {
    src: pexels(4218027),
    alt: "Live music stage with vibrant lights",
    caption: "one more song",
    capturedBy: "Sam",
    backstory:
      "The stage went dark and we thought it was over. Then the band came back for an encore and the lights lit up the whole crowd. I lowered the brightness on my phone and waited for the next beam to cross the stage. This was the last photo before I put it away and sang.",
  },
  roadtripNight: {
    src: pexels(38427514),
    alt: "View from inside a car driving through the city at night",
    caption: "the 1am detour",
    capturedBy: "Aditya",
    backstory:
      "We missed our turn and decided not to fix it immediately. From the passenger seat, I braced my phone against the dashboard and photographed the road through the windshield. The city lights streaked a little as we moved. Our driver kept their eyes on the road; the rest of us chose the next song.",
  },
  highwayBlur: {
    src: pexels(15560907),
    alt: "Nighttime road with motion blur",
    caption: "windows down, volume up",
    capturedBy: "Zoya",
    backstory:
      "Somewhere between two stops, the conversation faded and the playlist took over. Sitting in the back seat, I pointed my phone through the window without trying to freeze the lights. The motion left those streaks across the frame. It looks exactly like the journey felt: nowhere urgent to be.",
  },
  beachSilhouette: {
    src: pexels(28227381),
    alt: "Friends silhouetted against an ocean sunset",
    caption: "salt & sunset",
    capturedBy: "Leo",
    backstory:
      "We stayed on the beach until the colors started fading. I hung back while everyone walked toward the water and tapped the bright sky on my screen. That turned them into silhouettes. Nobody posed; I just called their names and caught the second before they turned around.",
  },
  beachWalk: {
    src: pexels(1072841),
    alt: "Friends walking along a sunlit beach",
    caption: "barefoot hour",
    capturedBy: "Meera",
    backstory:
      "Our shoes came off almost as soon as we reached the sand. I stopped to shake mine out and saw everyone already walking ahead. I took the photo from where I stood, then ran to catch up. That accidental bit of distance made it feel like a postcard from our own afternoon.",
  },
  beachGolden: {
    src: pexels(34819897),
    alt: "Friends walking on a beach at sunset",
    caption: "golden, all of us",
    capturedBy: "Arjun",
    backstory:
      "We promised ourselves we'd leave before sunset, then kept finding reasons to stay. I walked a few steps behind the group and waited for the sun to slip below the clouds. One quick shot, no countdown. By the time they noticed me, I'd already saved the best part of the evening.",
  },
} satisfies Record<string, Photo>;

export const photoList = Object.values(photos);
