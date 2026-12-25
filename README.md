# Hand of God

**Play now: https://lemilli.github.io/hand-of-god/** (no sign-up, no download)

![A tiny glowing island at night with a giant hand above it](public/cover.jpg)

A browser 3D game where your real hand becomes the giant hand of a god. The webcam sees your hand, and it appears over a tiny island. Pinch to grab one, close the whole hand to grab everyone in the circle, open to throw, slap with an open palm to smash. No camera? A mouse or a finger works too.

A short tutorial, then numbered nights of 2.5 minutes, each harder than the last. Three kinds of enemies that need one exact gesture, meteors, a giant meteor for two hands, and ten powers to pick between the nights. Twelve nights take about half an hour.

Best with a computer, a webcam and Chrome. The camera picture never leaves your device.

## Run it

Needs Node.js 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. No account, no server, no internet needed after install. Every push to `main` publishes the game through GitHub Pages, see `.github/workflows/pages.yml`.

### On a phone

The browser only gives the camera to HTTPS pages, so there is a separate command:

```bash
npm run phone
```

1. Connect the phone to the same Wi-Fi as the computer.
2. Scan the QR code in the terminal, or type the `https://...:5174` address printed there.
3. The browser warns about the certificate, because it is made on your computer. Choose "Advanced" or "Show details" and continue to the page.
4. Allow the camera. The 🔄 button switches between the front and rear camera.

If the page does not open, check that the computer's firewall allows Node.js, and that the Wi-Fi is not a guest network.

## Controls

| Action | Camera | Mouse | Touch |
| --- | --- | --- | --- |
| Grab one | Pinch thumb and index finger | Hold the left button | Hold a finger |
| Grab everyone in the big circle | Close the whole hand | Hold the right button | Add a second finger |
| Throw | Swing and part the fingers a little | Let go while moving | Let go while moving |
| Shield against meteors | Hold the open palm under it, both palms for a giant | Hold the button on the circle | Hold a finger on the circle |
| Push a giant meteor away | Move your palms back, then push them to the camera | Let go for a moment, then press again | Lift the finger for a moment, then press again |
| Slap | Push the open palm towards the camera, fast | Quick right click, Space or a quick click | Tap, or the red button |

Green rings show where a carried villager is useful. On the tower they throw rocks. In the ring of a damaged house they become a builder: they repair it and then run to the next damaged house by themselves.

The yellow ring sits on whoever a pinch would take, and that enemy freezes in fear, so there is no need to aim exactly. **Meteors.** A red circle shows where one will land. An open palm above it raises a shield. A slap in the last half second is a perfect hit and knocks it into the sky. 

**New enemies, one gesture each.** The first time one of them comes, time almost stops, and the game shows what to do.

| Enemy | What works | What does not |
| --- | --- | --- |
| Bomb imp | Pinch it and throw it: it flies to the thickest crowd and blows up | A fist or a slap sets it off in your hand |
| Crystal imp | Slap: the shell breaks | Fingers slip off, by pinch and by fist |
| Jelly | Close the whole hand, throw it into the sea | A slap splits it into four, a pinch slips |

Slaps in a row get weaker until you grab somebody or rest. Three different gestures within eight seconds pay a "Divine mix" bonus.

**Photo.** After each night the game shows a picture of the best moment, in 4:5 with a title. It stays in memory, a file is made only when you press "Save photo". With a camera your hand is in it, cut out of the video.

**The giant.** From night 2 a giant meteor comes. With a camera it takes both hands: two glowing palms show where they go, and each one turns gold when the game sees your hand. With one hand the giant tips over the open side, the game says "Too heavy", and the shield breaks in about 9 seconds. Catch it with both palms, then pump it: pull your hands back to gather light, push them to the camera to hit. Three good pushes break its fall. A push right when it lands on the shield counts double. Then the world goes dark and one last push sends it into space and every enemy off the island. A small move of the hands is enough. If you only hold, the shield breaks after about 16 seconds. One hand can still win with about ten quick pushes, for people who play with one. A mouse or a finger counts as both hands.

**Powers.** After every night won you pick one of three powers, and the next night starts at once. With a camera, grab a card with a pinch or a fist, or hold your palm over it for about two seconds. There are ten powers with 1 to 3 levels: a wider slap, a bigger grip, thrown enemies that explode, a slap that freezes, lightning from a blocked meteor, a second tower, guards, stone walls, builders and sticky sand. They are kept on this device. "Start over from night 1" clears them. Seven of them can be tried in the Playground.

**Rest.** With a camera, time stands still whenever your hand is down. The game says "Rest your hand" between waves, when nothing attacks, but you can lower it at any moment. Raise it again to go on.

**Experiment, only in the Playground:** turn your hand with its edge to the camera, like raising a hand at school, and sweep everyone away. With a mouse hold Shift.

Every night you survive makes the next one harder. The night number is remembered on this device.

**Playground** (main menu or pause) has no timer and no losing. Its two big buttons (keys 1 and 2) drop a meteor or a giant right away. With a camera it shows live bars for each gesture and sliders to make them easier or harder. The sliders are remembered on this device.

Keys: `D` debug panel, `P` pause, `S` sound, `R` restart the night, `C` calibrate again, `M` switch to the mouse.

## Recording gestures

Only when the game runs on your own computer. In the Playground with a camera, "Record my gestures" is a guided test at your own pace, 9 short tasks. Each one waits for Start and a drawn hand shows the movement: pinch, throw, grab all, slap, carry, and moving with no gesture at all. At the end it shows how many gestures were understood and how many happened by mistake.

It saves only 21 points per camera frame into `recordings/`, with no picture. The file is saved after every task, so "Stop" or a closed tab keeps what is already done. The folder is ignored by git. After any change to the gesture code,

```bash
npm run replay
```

runs the new code over every saved recording and prints the same score. It also works out what the hand really did, so practice gestures and late reactions do not count as mistakes. `node scripts/inspect.ts carry 3000 6000` shows one task frame by frame. If there are recordings, `npm test` checks them too: at least 95% understood and at most one false event per minute.

## Privacy

The second hand is looked for only while a giant falls, because it doubles the work. Recognition runs on the device with [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js) (Apache-2.0). Video is never saved or sent. On your own computer the model and the runtime are served by the game itself. The published page takes the big ready-made parts (three.js, Rapier, MediaPipe and the model) from the [jsDelivr](https://www.jsdelivr.com) CDN, because GitHub Pages is slow from some networks. The libraries are checked by hash, and if the CDN does not answer, the copies next to the game are used. "Record my gestures" and "Record points" save only 21 points per frame, only when you press them, and only on this computer.

## How recognition is made steady

- Cursor from the palm, not the fingertips, so opening the fingers does not spoil the throw.
- One Euro filter and a small prediction to hide the delay.
- Letting go is relative: a pinch ends when the fingertips part from where they were while holding. A clear opening counts at once, a tiny one (about 1.5 cm) after 0.17 s, because a real held pinch wobbles. The next pinch needs a real closing, so it does not flicker.
- The gap between the fingertips is taken almost entirely from the picture. On real hands the model's 3D depth swings too much. The gap itself drifts too, so the code looks for sudden steps, not for a fixed distance.
- A pinch and a closed hand differ by the index finger, so folded other fingers do not confuse them.
- A slap is the open hand quickly growing in the picture. It lands where the push began. Fingers that draw in at the same time mean a grab, not a slap.
- Everything is tested down to 10 camera frames per second, because webcams slow down in the dark.
- A held item survives half a second without the hand. If the hand vanishes in a fast swing, it counts as a throw.
- Brightness is measured on the hand, and dark frames are brightened before recognition.
- If the hand is lost or lowered during a night, time stands still until it is back.

## Code

| Folder | What is inside |
| --- | --- |
| `src/input` | Camera, recognition worker, gestures, calibration, light. No game code |
| `src/game` | Island, creatures, physics, hand, sound, waves |
| `src/ui` | Menus, tutorial, debug panel |
| `src/dev` | Drawn-hand webcam, recognition bench, mouse bot. Not in the build |

```bash
npm run check
```

runs type checking, tests and the build.

While the dev server runs, `/?fake` replaces the webcam with a drawn hand, and `/bench.html` measures speed and accuracy on that hand. These check the code path, not real hands.

Ideas for later are in [docs/ideas.md](docs/ideas.md).

## Made with

[three.js](https://threejs.org) (MIT), [Rapier](https://rapier.rs) (Apache-2.0), [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) (Apache-2.0) with Google's [Hand Landmarker model](https://huggingface.co/litert-community/MediaPipe-HandLandmarker-Full) (Apache-2.0). All 3D models, effects and sounds are made in code. Built by one person with the help of AI (Claude Code).
