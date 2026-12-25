# Ideas

Unless it says so, nothing here is built yet. This is a parking lot for the 30+ minute version.

## Similar games, and how ours differs

A short search on 24 December 2026, store pages and articles only. None of these were played.

| Game | What it does | How ours differs |
| --- | --- | --- |
| [God Mode](https://www.meta.com/experiences/god-mode/1372334239292772/) (Meta Quest) | Closest idea. Hands shape the land; a listing says wolves and raiders can be picked up and thrown into the ocean | Needs a VR headset. Ours opens from a link and needs a webcam or a mouse |
| [Tiny Castles](https://developers.meta.com/horizon/blog/hand-tracking-in-tiny-castles/) (Meta Quest) | A god with tracked hands. The blog describes objects flying off when hands push into them | VR. We avoid that problem: a pinch either holds or does not, hands never push physics objects |
| [How to God](https://www.uploadvr.com/how-to-god-early-access-review/) (Quest) | A long god game with villagers, faith and miracles | VR and slow-paced. Ours is short nights under pressure |
| [Catch These Hands](https://store.steampowered.com/app/3953190/Catch_These_Hands) (Steam) | A webcam fighting game on MediaPipe | Same technology, but strikes only. Ours is about choosing what one hand does next |
| [THE EYE PROTOCOL](https://sohampawar.itch.io/pyromancer) (itch.io jam) | Browser prototype with a fist push and a pinch grab | A jam prototype, no village to protect |
| [Handborne](https://arques-studios.itch.io/handborne) (itch.io) | A platformer: two fingers walk | Another genre |

We found no browser god game played with a webcam hand. That does not prove there is none.

**Our angle:** one real hand, too many problems. The player's own hand is on screen, so every clip looks personal.

## The 30-minute version

- 10 nights of about 3 minutes.
- Every third night has a boss that needs a combination: smash the shell, then throw what is left.
- Morning is a calm minute without enemies: rebuild, place villagers, rest the arm.

### Powers

Built on 25 December 2026: ten powers, one of three after every night won (`src/game/powers.ts`). Not built yet:

- Rubber villagers: they bounce back and hit imps on the way. Long arm: thrown enemies knock down more.
- A net on the shore, a bell that calls villagers home.
- Tear the giant apart, as a rare one.

Simulated players with random powers, five nights each: the average one still wins about night 9, then loses often around night 12. After that the powers catch up with the enemies, so nights 16 to 20 are not harder than night 12. New kinds of enemies would fix this better than bigger numbers. Three came on 26 December 2026: bomb, crystal and jelly, each beaten by one gesture. A simulated player who only slaps now loses houses from night 2 and often the whole game around night 5.

### Strike gesture: what was measured

First player's verdict: pinch, let go and grab all feel good, the fist punch does not. It shares the closed hand with grab all, and a downward punch leaves the camera picture.

Measured on the drawn hand at 30 fps (`bench.strikes()`, no motion blur). Growth is how much bigger the hand gets in 0.23 s, as a logarithm.

| Movement | Growth | Verdict |
| --- | --- | --- |
| Open palm pushed to the camera | 0.34 to 0.53 | Best candidate: nothing else looks like it, and an open hand holds nothing |
| Fist pushed to the camera | 0.34 to 0.54 | Seen just as well, but the closed hand already means grab all |
| Swinging, tilting, opening, closing, pinching | up to 0.11 | No confusion with a push |

The slap replaced the punch on 25 December 2026. Its one trap was found by simulation: reaching forward while closing the hand looked like a slap in 36 of 60 tries. Now fingers that draw in cancel it: 0 of 60, and 59 of 60 real slaps still count.

A flick is not reliable: fingertips part at 6 to 15 palms per second after a pinch, and at 10 to 19 when the whole hand opens. It lasts one or two frames.

Google's ready-made Gesture Recognizer knows still poses only (fist, open palm, thumbs, victory), no pinch, flick or push. A smarter step would be a small model of our own, trained on recorded points.

### Gestures

- **Tear the giant apart.** Instead of the last push, grab it with both hands and spread them. Could be a rare upgrade. The push fight itself was built on 25 December 2026.
- **Edge of the hand as a broom.** In the Playground as an experiment. The model sees the edge only when the hand turns one way, not the other. Decide after a test on real hands whether it joins the nights.
- Flick a finger to shoot one imp. Rub the palm to put out a fire. Wave to make wind for boats.
- Only add a gesture if it is big, obvious and cannot be confused with a pinch or a fist.

### Enemies and events

- Shield imps: smash first, then throw. Balloon imps: grab them in the air. Thieves that carry a villager to the sea.
- A boat you can lift and shake out. A whale that throws things back.
- Swing a held enemy as a club.

### Villager jobs

- Now: guard on the tower, repair a house. Later: fisher (healing), smith (stronger rocks), priest (slows time).

## Phone as a camera for the computer

For people whose computer has no camera. Planned after the main idea is proven.

- The computer shows a QR code. The phone opens a page and starts its camera.
- **Send points, not video.** The phone recognises the hand and sends 21 points over a WebRTC data channel: about 1 to 3 KB per frame, less delay, and no video leaves the phone. `HandEngine.ingest()` already takes exactly this.
- Needs a small signalling step to connect the two devices, and HTTPS on the phone.
- Open question: guest and office Wi-Fi often block devices from seeing each other. A TURN server fixes that but costs money.
- The hand on the computer would be the clay one, unless small hand cut-outs are sent too.

## Recognition

- Compare points recorded from real hands (debug panel, "Record points 10 s") and turn them into test fixtures.
- "Screen lamp" for dark rooms: a white frame around the game that lights the hand.
- Phones: ask for a longer exposure where the browser allows it.
- Two hands, or two players on one island.

## Look and sound

- Better models, animation and music later. Free packs (for example CC0) only after source, licence and size are agreed.
- Replays: save the last 8 seconds of a great throw as a vertical clip for TikTok.
