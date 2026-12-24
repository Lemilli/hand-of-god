# Hand of God

A browser 3D game where your real hand becomes the giant hand of a god. The webcam sees your hand, and it appears over a tiny island. Pinch to grab villagers and enemies, throw them into the sea, close your fist to smash.

This is an early playable version: one tutorial and one night of 2.5 minutes. It exists to answer two questions. Is hand recognition reliable enough? Is grabbing and throwing fun?

## Run it

Needs Node.js 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173. No account, no server, no internet needed after install.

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
| Grab | Pinch thumb and index finger | Hold the left button | Hold a finger |
| Throw | Swing and open the fingers | Let go while moving | Let go while moving |
| Smash | Close the fist | Right click, Space or a quick click | Tap, or the red button |

Put a villager on the tower and they throw rocks at enemies. Put one next to a damaged house and they repair it.

Keys: `D` debug panel, `P` pause, `S` sound, `R` restart the night, `C` calibrate again, `M` switch to the mouse.

## Privacy

Recognition runs on the device with [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker/web_js) (Apache-2.0). The model and the runtime are served by the game itself. Video is never saved or sent. "Record points" in the debug panel saves only 21 coordinates per frame, only when you press it.

## How recognition is made steady

- Cursor from the palm, not the fingertips, so opening the fingers does not spoil the throw.
- One Euro filter and a small prediction to hide the delay.
- Separate start and end thresholds for each gesture, tuned to the player's hand in the tutorial.
- A held item survives half a second without the hand. If the hand vanishes in a fast swing, it counts as a throw.
- Brightness is measured on the hand, and dark frames are brightened before recognition.
- If the hand is lost during a night, time almost stops.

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
