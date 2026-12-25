# Development notes

How the recognition is tuned and checked, and where things are in the code. How to play is in the [README](../README.md).

## Recording gestures

Only when the game runs on your own computer. In the Playground with a camera, "Record my gestures" is a guided test at your own pace, 9 short tasks. Each one waits for Start and a drawn hand shows the movement: pinch, throw, grab all, slap, carry, and moving with no gesture at all. At the end it shows how many gestures were understood and how many happened by mistake.

It saves only 21 points per camera frame into `recordings/`, with no picture. The file is saved after every task, so "Stop" or a closed tab keeps what is already done. The folder is ignored by git. After any change to the gesture code,

```bash
npm run replay
```

runs the new code over every saved recording and prints the same score. It also works out what the hand really did, so practice gestures and late reactions do not count as mistakes. `node scripts/inspect.ts carry 3000 6000` shows one task frame by frame. If there are recordings, `npm test` checks them too: at least 95% understood and at most one false event per minute.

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

Ideas for later are in [docs/ideas.md](ideas.md).
