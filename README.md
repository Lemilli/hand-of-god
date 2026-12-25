# Hand of God

**Your real hand is the hand of a god over a tiny village.** A webcam sees it, and it appears giant above the island. Pinch, grab, throw and slap until the sun comes up.

### [▶ Play in the browser](https://lemilli.github.io/hand-of-god/)

No sign-up, no download. No camera? A mouse or a finger works too.

![Gameplay: a bomb thrown back into the crowd, a handful of imps thrown into the sea, crystal shells broken by a slap, a giant meteor pushed into space with two hands](public/media/gameplay.webp)

<sub>The real game with real recognition. A drawn test hand stands in for the webcam picture. [Watch it as a video](https://cdn.jsdelivr.net/gh/Lemilli/hand-of-god@main/public/media/gameplay.mp4).</sub>

## What you do

| | |
| --- | --- |
| ![Two hands hold a giant meteor on a shield of light](public/media/giant.jpg) | ![The first jelly arrives and the game shows which gesture works](public/media/enemy.jpg) |
| **Push a giant meteor back into space.** It takes both hands (one on a phone): pull back, push to the camera, three times, then one last push. | **Every special enemy gives in to one gesture.** The game stops time and shows it the first time. |
| ![Three cards with powers, one is picked with a hand](public/media/powers.jpg) | ![The island in the morning](public/media/morning.jpg) |
| **Pick a power after every night, with your hand.** Ten powers: exploding throws, freezing slaps, lightning from a blocked meteor. | **Survive until sunrise.** A night takes 2.5 minutes, every next one is harder. Twelve nights are about half an hour. |

| Enemy | What works | What does not |
| --- | --- | --- |
| Bomb imp | Pinch it and throw it: it flies to the thickest crowd | A fist or a slap sets it off in your hand |
| Crystal imp | A slap breaks the shell | Fingers slip off |
| Jelly | The whole hand, then into the sea | A slap splits it into four |

One gesture for everything does not work: slaps in a row get weaker, and three different gestures in a row pay a bonus. After each night the game shows a photo of your best moment.

## Controls

| Action | Camera | Mouse | Touch |
| --- | --- | --- | --- |
| Grab one | Pinch thumb and index finger | Hold the left button | Hold a finger |
| Grab everyone in the big circle | Close the whole hand | Hold the right button | Add a second finger |
| Throw | Swing and part the fingers a little | Let go while moving | Let go while moving |
| Shield against meteors | Hold the open palm under it, both palms for a giant | Hold the button on the circle | Hold a finger on the circle |
| Push a giant meteor away | Move your palms back, then push them to the camera | Let go for a moment, then press again | Lift the finger for a moment, then press again |
| Slap | Push the open palm towards the camera, fast | Quick right click, Space or a quick click | Tap, or the red button |

Raise your hand to play, lower it to rest: time stands still while it is down. Keys: `P` pause, `S` sound, `M` switch to the mouse, `D` debug panel.

<details>
<summary>All the rules</summary>

Green rings show where a carried villager is useful. On the tower they throw rocks. In the ring of a damaged house they become a builder: they repair it and then run to the next damaged house by themselves.

The yellow ring sits on whoever a pinch would take, and that enemy freezes in fear, so there is no need to aim exactly. **Meteors.** A red circle shows where one will land. An open palm above it raises a shield. A slap in the last half second is a perfect hit and knocks it into the sky. 

**New enemies, one gesture each.** The first time one of them comes, time almost stops, and the game shows what to do.

Slaps in a row get weaker until you grab somebody or rest. Three different gestures within eight seconds pay a "Divine mix" bonus.

**Photo.** After each night the game shows a picture of the best moment, in 4:5 with a title. It stays in memory, a file is made only when you press "Save photo". With a camera your hand is in it, cut out of the video.

**The giant.** From night 2 a giant meteor comes. With a camera it takes both hands: two glowing palms show where they go, and each one turns gold when the game sees your hand. With one hand the giant tips over the open side, the game says "Too heavy", and the shield breaks in about 9 seconds. Catch it with both palms, then pump it: pull your hands back to gather light, push them to the camera to hit. Three good pushes break its fall. A push right when it lands on the shield counts double. Then the world goes dark and one last push sends it into space and every enemy off the island. A small move of the hands is enough. If you only hold, the shield breaks after about 16 seconds. With one hand it takes six pushes instead of three. On a phone, where the other hand holds the phone, one hand counts as both. So does a mouse or a finger.

**Powers.** After every night won you pick one of three powers, and the next night starts at once. With a camera, grab a card with a pinch or a fist, or hold your palm over it for about two seconds. There are ten powers with 1 to 3 levels: a wider slap, a bigger grip, thrown enemies that explode, a slap that freezes, lightning from a blocked meteor, a second tower, guards, stone walls, builders and sticky sand. They are kept on this device. "Start over from night 1" clears them. Seven of them can be tried in the Playground.

**Rest.** With a camera, time stands still whenever your hand is down. The game says "Rest your hand" between waves, when nothing attacks, but you can lower it at any moment. Raise it again to go on.

**Experiment, only in the Playground:** turn your hand with its edge to the camera, like raising a hand at school, and sweep everyone away. With a mouse hold Shift.

**Playground** (main menu or pause) has no timer and no losing. Its two big buttons (keys 1 and 2) drop a meteor or a giant right away. With a camera it shows live bars for each gesture and sliders to make them easier or harder. The sliders are remembered on this device.

Keys: `D` debug panel, `P` pause, `S` sound, `R` restart the night, `C` calibrate again, `M` switch to the mouse.

</details>

## Run it yourself

Needs Node.js 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. Nothing is loaded from the internet after the install.

<details>
<summary>On a phone, from your computer</summary>

The browser only gives the camera to HTTPS pages, so there is a separate command:

```bash
npm run phone
```

1. Connect the phone to the same Wi-Fi as the computer.
2. Scan the QR code in the terminal, or type the `https://...:5174` address printed there.
3. The browser warns about the certificate, because it is made on your computer. Choose "Advanced" or "Show details" and continue to the page.
4. Allow the camera. The 🔄 button switches between the front and rear camera.

If the page does not open, check that the computer's firewall allows Node.js, and that the Wi-Fi is not a guest network.

</details>

How recognition is tuned and tested, and where things are in the code: [docs/development.md](docs/development.md). Ideas for later: [docs/ideas.md](docs/ideas.md).

## Privacy

The second hand is looked for only while a giant falls, because it doubles the work. Recognition runs on the device with [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js) (Apache-2.0). Video is never saved or sent. On your own computer the model and the runtime are served by the game itself. The published page takes the big ready-made parts (three.js, Rapier, MediaPipe and the model) from the [jsDelivr](https://www.jsdelivr.com) CDN, because GitHub Pages is slow from some networks. The libraries are checked by hash, and if the CDN does not answer, the copies next to the game are used. "Record my gestures" and "Record points" save only 21 points per frame, only when you press them, and only on this computer.

## Made with

[three.js](https://threejs.org) (MIT), [Rapier](https://rapier.rs) (Apache-2.0), [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) (Apache-2.0) with Google's [Hand Landmarker model](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full) (Apache-2.0). All 3D models, effects and sounds are made in code. Built by one person with the help of AI (Claude Code).

© 2026 Lemilli. The code is open to read. All rights to the game are reserved.
