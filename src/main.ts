import * as THREE from 'three';
import { Game } from './game/game.ts';
import { DAWN, SPECIALS, waveAt } from './game/waves.ts';
import { Camera, CAMERA_ERROR_TEXT, CameraFailure } from './input/camera.ts';
import { HandEngine, type HandState } from './input/gestures.ts';
import { cameraHint } from './input/hints.ts';
import { BONES, type HandFrame } from './input/landmarks.ts';
import { measureHand } from './input/metrics.ts';
import { PointerInput } from './input/pointer.ts';
import { PushSensor } from './input/push.ts';
import type { Crop, ProcessResult } from './input/processor.ts';
import { Tracker } from './input/tracker.ts';
import { Debug } from './ui/debug.ts';
import { $, banner, card, popup } from './ui/dom.ts';
import { type Recording, scoreRecording } from './input/recording.ts';
import { Recorder, saveRecording } from './ui/recorder.ts';
import { clean, offer, owed, type PowerInfo, type Powers } from './game/powers.ts';
import { type Result, showChoice, showMine } from './ui/choose.ts';
import { showFight } from './ui/fight.ts';
import { drawLessonHand } from './ui/lessonHand.ts';
import { drawMeet, endMeet, showMeet } from './ui/meet.ts';
import { Photo } from './ui/photo.ts';
import { HandPicker } from './ui/picker.ts';
import { loadTuning, Playground } from './ui/playground.ts';
import { type InputMode, Tutorial } from './ui/tutorial.ts';

const stage = $<HTMLCanvasElement>('stage');
const gl = new THREE.WebGLRenderer({ canvas: stage, antialias: true, stencil: true, powerPreference: 'high-performance' });
gl.toneMapping = THREE.ACESFilmicToneMapping;
gl.toneMappingExposure = 1.05;
gl.shadowMap.enabled = true;
gl.shadowMap.type = THREE.PCFShadowMap;

const game = await Game.create();
const camera = new Camera($<HTMLVideoElement>('video'));
const tracker = new Tracker();
const engine = new HandEngine();
/** The second hand can only hold a shield. */
const engine2 = new HandEngine();
/** Feels the hands pumping during a giant fight. A new one for every fight. */
let pump: PushSensor | null = null;
const pointer = new PointerInput(stage);
const debug = new Debug();
const photo = new Photo();
const touchDevice = matchMedia('(pointer: coarse)').matches;

let input: InputMode = touchDevice ? 'touch' : 'mouse';
let scene: 'menu' | 'loading' | 'lesson' | 'play' | 'record' | 'night' | 'over' | 'choose' = 'menu';
/** Where calibration and lessons lead. */
let goal: 'night' | 'play' = 'night';
let paused = false;
let lesson: Tutorial | null = null;
let play: Playground | null = null;
let recorder: Recorder | null = null;
let crop2: Crop | null = null;
let lastResult: ProcessResult | null = null;
let crop: Crop | null = null;
let recording: HandFrame[] | null = null;
let pixelRatio = Math.min(devicePixelRatio, 2);

// ------------------------------------------------------------------ camera

tracker.onResult = (r, t) => {
  lastResult = r;
  engine.mirror = camera.facing === 'user';
  engine.ingest(r.frame, t);
  recorder?.frame(r.frame, t);
  engine2.mirror = engine.mirror;
  engine2.calibration = engine.calibration;
  engine2.ingest(r.second?.frame ?? null, t);
  engine2.drain();
  if (pump) {
    pump.feed(t, [r.frame && measureHand(r.frame), r.second ? measureHand(r.second.frame) : null]);
    for (const p of pump.drain()) game.shove(p);
  }
  if (r.second?.crop) { game.otherHand.setPhoto(r.second.crop); crop2 = r.second.cropRect; }
  game.hand.tooDark = game.otherHand.tooDark = r.light === 'dark';
  if (r.crop) { game.hand.setPhoto(r.crop); crop = r.cropRect; }
  if (r.frame && recording) recording.push(r.frame);
  drawBones(r.frame);
};
camera.onEnded = () => { if (input === 'camera') cameraProblem('The camera was disconnected. Reconnect it, or play with mouse or touch right now.'); };

function drawBones(f: HandFrame | null) {
  const c = $<HTMLCanvasElement>('bones'), v = camera.video, w = v.videoWidth, h = v.videoHeight;
  if (!w) return;
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, w, h);
  if (!f) return;
  g.lineWidth = w / 70; g.lineCap = 'round'; g.strokeStyle = '#ffcf4a'; g.fillStyle = '#fff';
  g.beginPath();
  for (const [a, b] of BONES) { g.moveTo(f.lm[a].x * w, f.lm[a].y * h); g.lineTo(f.lm[b].x * w, f.lm[b].y * h); }
  g.stroke();
  for (const p of f.lm) { g.beginPath(); g.arc(p.x * w, p.y * h, w / 85, 0, 7); g.fill(); }
}

async function startCamera(facing: 'user' | 'environment' = camera.facing) {
  scene = 'loading'; paused = false;
  game.sound.unlock();
  card({ title: 'Waking up', busy: true, text: 'Allow the camera when the browser asks. The video never leaves this device.' });
  try {
    const model = tracker.init();
    model.catch(() => {});
    await camera.open(facing);
    card({ title: 'Almost there', busy: true, text: 'Loading hand recognition. This happens once.' });
    await model;
  } catch (e) {
    camera.close();
    cameraProblem(e instanceof CameraFailure ? CAMERA_ERROR_TEXT[e.kind] : 'Hand recognition did not start on this device. You can play with mouse or touch.');
    return;
  }
  // The player may have picked the mouse while the camera was starting.
  if (scene !== 'loading') { camera.close(); return; }
  setInput('camera');
  tracker.attach(camera.video);
  startLesson();
}

Object.assign(engine.thresholds, loadTuning());

function cameraProblem(warn: string) {
  closeChoice();
  scene = 'menu';
  lesson = null; play = null; recorder = null;
  setInput(touchDevice ? 'touch' : 'mouse');
  game.calm();
  card({
    title: 'No camera, no problem', warn,
    buttons: [{ label: touchDevice ? 'Play with touch' : 'Play with mouse', main: true, run: startPointer }, { label: 'Try the camera again', run: () => void startCamera() }],
  });
}

function setInput(mode: InputMode) {
  input = mode;
  const cam = mode === 'camera';
  if (!cam) { tracker.detach(); camera.close(); game.hand.forgetPhoto(); crop = null; }
  engine.drain(); pointer.drain();
  game.hand.reset();
  game.reach = cam ? 1.75 : mode === 'touch' ? 1.6 : 1.2;
  $('eye').hidden = !cam;
  $('btnFlip').hidden = !(cam && touchDevice);
  for (const el of [$('video'), $('bones')]) el.classList.toggle('mirror', camera.facing === 'user');
}

function startPointer() {
  game.sound.unlock();
  setInput(touchDevice ? 'touch' : 'mouse');
  startLesson();
}

// ------------------------------------------------------------------ flow

function menu() {
  closeChoice();
  scene = 'menu'; paused = false; lesson = null; play = null; recorder = null; goal = 'night';
  game.calm();
  setInput(touchDevice ? 'touch' : 'mouse');
  card({
    title: 'Hand of God',
    text: 'Your hand floats over a tiny village. Grab, throw and smash until the sun comes up.',
    buttons: [
      { label: '🖐️ Play with my hand', main: true, run: () => void startCamera() },
      { label: touchDevice ? '👆 Play with touch' : '🖱️ Play with mouse', run: startPointer },
      { label: '🧪 Playground with my hand', run: () => { goal = 'play'; void startCamera(); } },
      ...(night > 1 ? [{ label: 'Start over from night 1', run: () => { setNight(1); setPowers({}); for (const k of SPECIALS) game.known[k] = 0; try { localStorage.removeItem(KNOWN_KEY); } catch { /* private mode */ } menu(); } }] : []),
    ],
    ...(night > 1 ? { text: `Welcome back. Next up: night ${night}. Every night is harder than the last.` } : {}),
    small: 'The camera is optional. Video stays on this device: it is not saved and not sent anywhere.',
  });
}

/** A phone would dim the screen, because the player waves a hand and never touches it. */
function keepAwake() { void navigator.wakeLock?.request('screen').catch(() => {}); }

function startLesson() {
  card(null);
  closeChoice();
  game.setPowers({});
  keepAwake();
  scene = 'lesson'; paused = false; play = null;
  game.practice();
  const box = $('lesson');
  lesson = new Tutorial(game, input === 'camera' ? engine : null, goal === 'play' ? ['palm'] : undefined);
  const show = () => {
    const s = lesson?.step;
    if (!s) return;
    box.classList.remove('done');
    $('lessonIcon').textContent = s.icon;
    // With a camera the gesture is shown, not only described.
    $('lessonIcon').hidden = input === 'camera';
    $('lessonHand').hidden = input !== 'camera';
    $('lessonTitle').textContent = s.title[input];
    $('lessonText').textContent = (input === 'camera' && touchDevice && s.phone) || s.text[input];
  };
  lesson.onStep = show;
  lesson.onPraise = () => { box.classList.add('done'); $('lessonTitle').textContent = ['Yes!', 'Nice!', 'Divine!'][Math.floor(Math.random() * 3)]; };
  show();
}

/** Endless practice: no timer, no losing, live meters. */
function startPlayground() {
  card(null);
  closeChoice();
  keepAwake();
  scene = 'play'; paused = false; lesson = null; recorder = null; goal = 'play';
  game.practice(true);
  play = new Playground(game, engine, input === 'camera');
}

/** A guided recording that shows how well the gestures work for this hand, camera and light. */
function startRecording() {
  if (input !== 'camera') return;
  card(null);
  keepAwake();
  scene = 'record'; play = null;
  game.practice();
  const r = recorder = new Recorder(), now = new Date();
  const id = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace(/[:T]/g, '-');
  recordingId = id;
  r.onCue = () => game.sound.cue();
  // Every finished task is saved at once: a closed tab loses only the current one.
  r.onTake = () => void saveRecording(packRecording(r, id), false);
}

let recordingId = '';

function packRecording(r: Recorder, id: string): Recording {
  const v = camera.video;
  return {
    id, version: 1, date: new Date().toISOString(), aspect: v.videoWidth / v.videoHeight, mirror: engine.mirror,
    light: lastResult?.luma ?? 0, camera: `${cameraInfo()}, ${Math.round(tracker.stats.cameraFps)} fps`,
    calibration: engine.calibration, thresholds: { ...engine.thresholds }, takes: r.takes,
  };
}

async function finishRecording(r: Recorder) {
  recorder = null;
  if (!r.takes.length) { startPlayground(); return; }
  const rec = packRecording(r, recordingId);
  // Save first: nothing after this line may cost the player two minutes of work.
  const file = await saveRecording(rec, true);
  const s = scoreRecording(rec);
  if (scene !== 'record') return;
  card({
    title: r.done ? 'Recorded' : 'Stopped, the finished part is saved',
    nums: [...s.rows.map((q): [string, string] => [q.name, `${q.right}/${q.total}`]), ['Not asked for', String(s.extras.length)]],
    text: 'Thank you! This is how the game understood your hand.',
    ...(s.stalls > 3 ? { warn: `The picture stalled ${s.stalls} times, so this score is not reliable. Keep this tab in front and record again.` } : {}),
    small: `Saved to ${file}. Only points, no video.`,
    buttons: [{ label: 'Back to the playground', main: true, run: startPlayground }, { label: 'Record again', run: startRecording }],
  });
}

const NIGHT_KEY = 'hand-of-god.night';
/** The next night to play. Winning moves it on, and it is remembered on this device. */
let night = 1;
try { night = Math.max(1, Math.min(99, Number(localStorage.getItem(NIGHT_KEY)) || 1)); } catch { /* private mode */ }
function setNight(n: number) { night = n; try { localStorage.setItem(NIGHT_KEY, String(n)); } catch { /* private mode */ } }

/** Which special enemies the player has already learned to beat. */
const KNOWN_KEY = 'hand-of-god.known';
try { const raw = JSON.parse(localStorage.getItem(KNOWN_KEY) ?? '{}') as Record<string, unknown>; for (const k of SPECIALS) if (typeof raw[k] === 'number') game.known[k] = raw[k] as number; } catch { /* private mode or broken */ }

const POWERS_KEY = 'hand-of-god.powers';
let powers: Powers = {};
try { powers = clean(JSON.parse(localStorage.getItem(POWERS_KEY) ?? '{}')); } catch { /* private mode or broken */ }
function setPowers(p: Powers) { powers = p; try { localStorage.setItem(POWERS_KEY, JSON.stringify(p)); } catch { /* private mode */ } }

/** The camera hand on cards and buttons. */
let picker: HandPicker | null = null;
let choices: HTMLElement[] = [];
/** @param again pressing this one does not end the choice */
function pickWith(things: HTMLElement[], again?: HTMLElement) {
  picker?.stop();
  picker = input === 'camera' ? new HandPicker(things, again) : null;
  if (picker) picker.onHover = () => game.sound.tick();
}
function closeChoice() { $('choose').hidden = true; choices = []; picker?.stop(); picker = null; }

/** One power for every night won, then straight to the next night. */
function choosePower(result: Result | null) {
  const cards = offer(powers);
  card(null);
  if (scene !== 'over') game.calm();
  scene = 'choose'; paused = false; lesson = null; play = null; goal = 'night';
  choices = showChoice(cards, powers, input, result, (p: PowerInfo) => {
    setPowers({ ...powers, [p.id]: (powers[p.id] ?? 0) + 1 });
    picker?.stop();
    game.sound.unlock();
    game.sound.power();
    setTimeout(() => { if (scene === 'choose') startNight(); }, 950);
  });
  const print = result && photo.show($('choose'));
  pickWith(print ? [...choices, print] : choices, print || undefined);
}

function startNight() {
  if (owed(night, powers)) { choosePower(null); return; }
  card(null);
  closeChoice();
  game.setPowers(powers);
  showMine(powers);
  scene = 'night'; paused = false; lesson = null; play = null; goal = 'night';
  photo.reset();
  game.startNight(undefined, night);
  const stars = game.meteorPlan, giants = stars.filter((m) => m.kind === 'giant').length, small = stars.length - giants;
  banner(`Night ${night}`, `${small} meteor${small === 1 ? '' : 's'}${giants ? (giants === 1 ? ' and a giant one' : ` and ${giants} giant ones`) : ''}`);
}

function setPaused(on: boolean) {
  if (scene !== 'night' && scene !== 'lesson' && scene !== 'play') return;
  paused = on;
  if (!on) { card(null); game.sound.unlock(); keepAwake(); return; }
  const cam = input === 'camera';
  card({
    title: 'Paused', text: 'Shake your hand loose. The village can wait.',
    buttons: [
      { label: 'Continue', main: true, run: () => setPaused(false) },
      { label: scene === 'night' ? 'Restart the night' : 'Start the night', run: startNight },
      ...(scene === 'play' ? [] : [{ label: 'Playground', run: startPlayground }]),
      cam ? { label: touchDevice ? 'Switch to touch' : 'Switch to mouse', run: () => { setInput(touchDevice ? 'touch' : 'mouse'); setPaused(false); } }
        : { label: 'Switch to the camera', run: () => void startCamera() },
      { label: cam ? 'Calibrate and practise again' : 'Practise again', run: () => { goal = 'night'; startLesson(); } },
    ],
  });
}

game.onPopup = (text, at, kind) => { const p = game.screenOf(at); popup(text, p.x, p.y, kind); };
game.onNews = (n) => {
  lesson?.news(n);
  if (n.type === 'wave') banner(['First wave', 'They brought friends', 'Last wave!'][n.index]);
  if (n.type === 'rest') banner('Rest your hand', input === 'camera' ? 'Lower it: time stands still until you raise it again' : 'A short break before the next wave');
  if (n.type === 'meteor' && scene !== 'lesson') {
    if (!n.giant) banner('Meteor!', input === 'camera' ? 'Open your palm under it' : 'Hold on the red circle');
    // With a camera the big sign about both hands says it all, and it stays.
    else if (input !== 'camera') banner('GIANT METEOR!', 'Press on the red circle and hold');
  }
  if (n.type === 'moment' && scene === 'night') photo.want(n.value, n.title, n.delay);
  if (n.type === 'meet') showMeet(n.kind, input);
  if (n.type === 'met') endMeet(n.done);
  if (n.type === 'beat') { try { localStorage.setItem(KNOWN_KEY, JSON.stringify(game.known)); } catch { /* private mode */ } }
  if (n.type === 'over') {
    scene = 'over';
    const played = game.nightNumber;
    if (n.won) setNight(Math.max(night, played + 1));
    banner(n.won ? 'Sunrise!' : 'The village is gone');
    const t = game.tally;
    setTimeout(() => {
      if (scene !== 'over') return;
      if (n.won && owed(night, powers)) { choosePower({ night: played, stars: n.stars, score: t.score, houses: game.housesStanding }); return; }
      card({
        title: n.won ? `Night ${played} survived` : 'The night won', stars: n.stars,
        nums: [[`Score`, String(t.score)], ['Into the sea', String(t.splashed)], ['Smashed', String(t.squashed)], ['Longest throw', `${t.longest} m`], ['Meteors stopped', String(t.blocked)], ['Houses saved', `${game.housesStanding}/5`]],
        buttons: [
          { label: n.won ? `On to night ${night}` : `Try night ${night} again`, main: true, run: startNight },
          { label: 'Menu', run: menu },
        ],
        ...(input === 'camera' ? { small: 'Grab a button with your hand, or hold your palm over it.' } : {}),
      });
      const print = photo.show($('card'));
      pickWith([...$('card').querySelectorAll('button')], print || undefined);
    }, 2300);
  }
};

// ------------------------------------------------------------------ controls

// Under a small meteor the shield comes first, unless the press is right on somebody. Under a giant, always.
pointer.canGrab = (x, y) => {
  const meteor = game.underMeteor(x, y);
  return scene !== 'over' && meteor !== 'giant' && !!game.pick(x, y, meteor ? 0.45 : 1);
};
$('btnPause').onclick = () => setPaused(!paused);
$('btnSound').onclick = () => toggleSound();
$('btnFlip').onclick = async () => {
  tracker.detach();
  try { await camera.open(camera.facing === 'user' ? 'environment' : 'user'); }
  catch (e) { cameraProblem(e instanceof CameraFailure ? CAMERA_ERROR_TEXT[e.kind] : CAMERA_ERROR_TEXT.other); return; }
  engine.calibration = null;
  setInput('camera');
  tracker.attach(camera.video);
};
$('btnDebug').onclick = () => toggleDebug();
$('skip').onclick = () => (goal === 'play' ? startPlayground() : startNight());
$('playNight').onclick = startNight;
$('playRecord').onclick = startRecording;
$('recStart').onclick = () => { $('recStart').blur(); recorder?.start(); };
$('recAgain').onclick = () => recorder?.again();
$('recStop').onclick = () => { if (recorder) void finishRecording(recorder); };
$('smash').addEventListener('pointerdown', (e) => { e.stopPropagation(); pointer.smash(); });
stage.addEventListener('pointerdown', () => {
  game.sound.unlock();
  if (input === 'camera' && !paused) flashHint(touchDevice ? 'Pause to switch to touch.' : 'Press M to switch to the mouse.');
});

function toggleSound() { game.sound.setMuted(!game.sound.muted); $('btnSound').textContent = game.sound.muted ? '🔇' : '🔊'; }
function toggleDebug() { $('debug').hidden = !$('debug').hidden; }

addEventListener('keydown', (e) => {
  if (e.repeat || e.metaKey || e.ctrlKey) return;
  if (play && !paused && (e.code === 'Digit1' || e.code === 'Digit2')) { play.drop(e.code === 'Digit1' ? 'small' : 'giant'); return; }
  if (scene === 'choose') { const i = ['Digit1', 'Digit2', 'Digit3'].indexOf(e.code); if (i >= 0) choices[i]?.click(); if (e.code === 'KeyS') toggleSound(); return; }
  if (recorder) { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); recorder.start(); } return; }
  if (e.code === 'KeyD' || e.code === 'Backquote') toggleDebug();
  else if (e.code === 'KeyP' || e.code === 'Escape') setPaused(!paused);
  else if (e.code === 'KeyS') toggleSound();
  else if (e.code === 'KeyC' && input === 'camera' && (scene === 'night' || scene === 'lesson' || scene === 'play')) startLesson();
  else if (e.code === 'KeyR' && (scene === 'night' || (scene === 'over' && !$('panel').hidden))) startNight();
  else if (e.code === 'KeyM' && input === 'camera' && (scene === 'night' || scene === 'lesson' || scene === 'play')) { setInput('mouse'); if (scene === 'lesson') startLesson(); else if (scene === 'play') startPlayground(); }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) { setPaused(true); game.sound.suspend(); } });

const labels = () => {
  $('dbgLight').textContent = `Brighten: ${tracker.brighten ? 'on' : 'off'}`;
  $('dbgLook').textContent = `Hand: ${game.hand.look === 'photo' ? 'real' : 'clay'}`;
};
labels();
const cameraInfo = () => `${camera.video.videoWidth}x${camera.video.videoHeight} ${camera.facing === 'user' ? 'front' : 'rear'}`;
const report = (s: HandState) => debug.text(input, s, engine, tracker, lastResult, cameraInfo());
$('dbgReset').onclick = () => debug.reset(tracker);
$('dbgLight').onclick = () => { tracker.brighten = !tracker.brighten; labels(); };
$('dbgLook').onclick = () => { game.hand.look = game.hand.look === 'photo' ? 'clay' : 'photo'; tracker.wantCrop = game.hand.look === 'photo'; labels(); };
$('dbgCopy').onclick = async () => {
  const text = `${report(current(performance.now()))}\nbrowser     ${navigator.userAgent}`;
  try { await navigator.clipboard.writeText(text); flashHint('Report copied.'); } catch { flashHint('Copy is not allowed here.'); }
};
// Saves only the 21 points of each frame, never the picture. Such files can become test fixtures.
$('dbgRecord').onclick = () => {
  if (recording || input !== 'camera') { flashHint('Turn the camera on first.'); return; }
  recording = [];
  flashHint('Recording hand points for 10 seconds.');
  setTimeout(() => {
    const round = (_: string, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(recording, round)], { type: 'application/json' }));
    a.download = 'hand-points.json';
    a.click();
    URL.revokeObjectURL(a.href);
    recording = null;
  }, 10000);
};

// ------------------------------------------------------------------ hints

let hintId = '', hintSince = 0, flashUntil = 0;
const shownAt: Record<string, number> = {};
function flashHint(text: string) { flashUntil = performance.now() + 2500; const h = $('hint'); h.textContent = text; h.className = 'show'; }

/** While time waits, one calm message in the middle says so and why. */
function updateCalm(s: HandState) {
  const on = waiting && !paused && scene === 'night', el = $('calm');
  el.className = on ? 'show' : '';
  if (!on) return;
  const resting = waveAt(game.clock).resting;
  const why = cameraHint({ ...s, present: false }, lastResult?.light ?? 'good');
  $('calmTitle').textContent = resting ? 'Resting' : 'Time stands still';
  $('calmText').textContent = resting ? 'Take as long as you like. Raise your hand to go on.' : `Raise your hand to go on.${why && why.id !== 'lost' ? ` ${why.text}` : ''}`;
}

function updateHint(now: number, s: HandState) {
  if (now < flashUntil) return;
  const el = $('hint');
  // The calm message already explains a missing hand during a night.
  if (scene === 'night' && !s.present) { hintId = ''; el.className = ''; return; }
  const hint = input === 'camera' && !paused && (scene === 'night' || scene === 'lesson' || scene === 'play' || scene === 'record') ? cameraHint(s, lastResult?.light ?? 'good') : null;
  if (!hint) { hintId = ''; el.className = ''; return; }
  if (hint.id !== hintId) { hintId = hint.id; hintSince = now; }
  const wait = hint.urgent ? 800 : 1300;
  // Gentle hints show for 5 s and then stay quiet for a while.
  const fresh = hint.urgent || now - (shownAt[hint.id] ?? -1e9) < 5000 || now - (shownAt[hint.id] ?? -1e9) > 30000;
  if (now - hintSince < wait || !fresh) { el.className = ''; return; }
  if (now - (shownAt[hint.id] ?? -1e9) > 30000) shownAt[hint.id] = now;
  el.textContent = hint.text;
  el.className = hint.urgent ? 'show urgent' : 'show';
}

// ------------------------------------------------------------------ loop

/** More pixels than this cost time and are not seen: the picture is soft at the edges anyway. */
const MOST_PIXELS = 3e6;
function resize() {
  gl.setPixelRatio(Math.min(pixelRatio, Math.max(1, Math.sqrt(MOST_PIXELS / (innerWidth * innerHeight)))));
  gl.setSize(innerWidth, innerHeight, false);
  game.resize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();

const current = (now: number) => (input === 'camera' ? engine.sample(now) : pointer.sample(now));
const SEES: Record<string, string> = { none: '👀 no hand', open: '🖐️ open hand', relaxed: '👋 hand', pinch: '🤏 pinch', fist: '✊ closed hand', blade: '🫲 edge of hand' };
/** Camera only: the hand is down and time stands still. */
let waiting = false, waitingSince = 0;
let last = performance.now(), slowFrames = 0, hud = '';

function frame(now: number) {
  requestAnimationFrame(frame);
  const dtMs = now - last;
  last = now;
  step(Math.min(0.05, dtMs / 1000), now);
  debug.frame(dtMs, performance.now() - now);
  adaptQuality(dtMs);
}

/**
 * Slow device: draw fewer pixels. If that did not help, the limit is elsewhere (for example a
 * battery saver holding 30 fps), so give the pixels back and stop trying.
 */
let trial: { ratio: number; fps: number; frames: number } | null = null, adaptive = true;
function adaptQuality(dtMs: number) {
  if (!adaptive || paused || dtMs > 200) return;
  if (trial) {
    if (++trial.frames < 90) return;
    if (debug.fps < trial.fps * 1.12) { adaptive = false; pixelRatio = trial.ratio; game.look.on = true; resize(); }
    trial = null; slowFrames = 0;
    return;
  }
  slowFrames = dtMs > 24 ? slowFrames + 1 : Math.max(0, slowFrames - 0.5);
  if (slowFrames > 60 && game.look.on) { trial = { ratio: pixelRatio, fps: debug.fps, frames: 0 }; game.look.on = false; }
  else if (slowFrames > 60 && pixelRatio > 1) { trial = { ratio: pixelRatio, fps: debug.fps, frames: 0 }; pixelRatio = Math.max(1, pixelRatio * 0.75); resize(); }
}

let wasPressed = false, letGoAt = 0, giantAt = -1e9;
function fightInput(now: number, s: HandState, other: HandState | null) {
  if (input === 'camera') {
    pump ??= new PushSensor();
    game.meteors.charge = pump.charge;
    // Close to the lens fingers leave the picture, so any hand that is not a fist holds the shield.
    for (const h of [s, other]) if (h?.present && (h.metrics?.fist ?? 0) < 0.5) h.palm = true;
    return;
  }
  // Mouse and touch: letting go winds up, pressing pushes.
  const down = pointer.pressed;
  if (wasPressed && !down) letGoAt = now;
  const charge = Math.min(1, (now - letGoAt) / 450);
  if (!wasPressed && down) game.shove({ charge, two: true });
  wasPressed = down;
  game.meteors.charge = down ? 0 : charge;
  s.palm = down || now - letGoAt < 1100;
}

function step(dt: number, now: number) {
  const s = current(now);
  let events = input === 'camera' ? engine.drain() : pointer.drain();
  const other = tracker.two ? engine2.sample(now) : null;
  if (game.meteors.fight) {
    // Both hands belong to the giant now.
    if (input === 'camera') events = events.filter((e) => e.type === 'found' || e.type === 'lost');
    fightInput(now, s, other);
  } else { pump = null; game.meteors.charge = 0; wasPressed = pointer.pressed; letGoAt = now; }
  for (const e of events) { if (e.type === 'lost') debug.losses++; if ((e.type === 'pinchEnd' || e.type === 'fistEnd') && e.byLoss) debug.drops++; }
  if (picker && (scene === 'choose' || scene === 'over')) {
    picker.update(dt, s, events);
    // The hand is busy with the cards, not with the island.
    events = [];
  }
  engine.carrying = game.held.length > 0;
  if (!paused) play?.events(events);
  if (input !== 'camera' && scene !== 'lesson' && scene !== 'night' && scene !== 'play' && scene !== 'record') s.present = false;
  engine.blades = scene === 'play';
  // A giant is worth the price of looking for the second hand. Both stay to enjoy the launch.
  if (game.meteors.giant) giantAt = now;
  tracker.two = game.meteors.needTwo && now - giantAt < 1800;
  // Where the second hand cannot be seen at all, nobody is asked for it.
  // On a phone one hand is busy holding it, so one hand is enough there.
  game.meteors.needTwo = input === 'camera' && tracker.stats.twoHands && !touchDevice;
  game.meteors.oneHand = input === 'camera' && !game.meteors.needTwo;

  if (!paused) {
    // Without a hand the world waits: losing the camera must not lose the round.
    const lost = input === 'camera' && scene === 'night' && (!s.present || s.lostFor > 900);
    // It stops quickly and comes back gently, so there is a moment to find the hand on the screen.
    game.timeScale += ((lost ? 0 : 1) - game.timeScale) * Math.min(1, dt * (lost ? 8 : 2.2));
    if (lost && game.timeScale < 0.01) game.timeScale = 0;
    // Short gaps, for example in a fast throw, get no message.
    waitingSince = lost ? waitingSince || now : 0;
    waiting = lost && now - waitingSince > 700;
    game.update(dt, picker || scene === 'choose' ? { ...s, present: false } : s, events, engine.mirror, input === 'camera' ? crop : null, other ? { state: other, crop: crop2 } : null);
    lesson?.update(dt, s);
    play?.update(dt, s);
    if (recorder) { const r = recorder; r.update(now, s.present, s.frame?.handed === 'Left'); if (r.done) void finishRecording(r); }
    if (lesson?.done) {
      // What the player set in the playground wins over the calibration.
      Object.assign(engine.thresholds, loadTuning());
      if (goal === 'play') startPlayground(); else startNight();
    }
  }
  gl.toneMappingExposure = 1.05 + Math.min(1.4, game.meteors.flash);
  game.render(gl);
  photo.after(dt, stage);

  const playing = scene === 'night' || scene === 'over';
  $('hud').hidden = !(playing || scene === 'lesson' || scene === 'play');
  $('smash').hidden = !(input === 'touch' && (scene === 'night' || scene === 'lesson' || scene === 'play'));
  // The panel makes room for the fight.
  $('play').hidden = scene !== 'play' || paused || (input === 'camera' && !!game.meteors.giant);
  $('rec').hidden = scene !== 'record' || !recorder;
  $('tools').hidden = scene === 'loading';
  $('btnPause').hidden = scene === 'menu' || scene === 'over' || scene === 'choose';
  $('lesson').hidden = scene !== 'lesson' || paused;
  if (lesson) $('lessonBar').style.width = `${Math.round(lesson.progress * 100)}%`;
  document.querySelector<HTMLElement>('#hud .top')!.hidden = !playing;
  const spot = scene === 'lesson' && !paused ? lesson?.spot : null;
  $('spot').hidden = !spot;
  if (spot) { const p = game.screenOf(new THREE.Vector3(spot.x, spot.y, spot.z)); $('spot').style.left = `${p.x * 100}%`; $('spot').style.top = `${p.y * 100}%`; }

  if (playing) {
    const w = waveAt(game.clock), left = Math.ceil(DAWN - game.clock);
    const label = scene === 'over' ? (game.housesStanding ? 'Sunrise' : 'Night') : left <= 15 ? `Dawn in ${Math.max(0, left)} s` : w.resting ? (game.clock < 5 ? 'Get ready' : 'Rest your hand') : `Night ${game.nightNumber}, wave ${w.index + 1} of 3`;
    const key = `${game.tally.score}|${label}|${game.world.houses.map((h) => +(h.hp > 0)).join('')}`;
    if (key !== hud) {
      hud = key;
      $('score').textContent = String(game.tally.score);
      $('nightLabel').textContent = label;
      $('houses').replaceChildren(...game.world.houses.map((h) => { const e = document.createElement('span'); e.textContent = '🏠'; if (h.hp <= 0) e.className = 'lost'; return e; }));
    }
    $('nightFill').style.width = `${Math.min(100, (game.clock / DAWN) * 100)}%`;
  }
  if (input === 'camera') {
    const el = $('sees'), g = s.present ? s.gesture : 'none';
    // During a giant the only question is how many hands it sees.
    const count = Number(s.present) + Number(!!other?.present), giant = game.meteors.needTwo && !!game.meteors.giant;
    const text = giant ? `Camera sees: ${count} of 2 hands` : `Camera sees: ${SEES[g]}`;
    if (el.textContent !== text) { el.textContent = text; el.className = `sees ${giant ? (count > 1 ? 'open' : 'fist') : g}`; }
  }
  updateHint(now, s);
  updateCalm(s);
  showFight(paused ? null : game.meteors, input === 'camera');
  if (lesson?.step && input === 'camera') drawLessonHand($<HTMLCanvasElement>('lessonHand'), lesson.step.id, now);
  if (game.meeting) drawMeet(now); else if (scene !== 'night') endMeet(false);
  debug.show(now, () => report(s));
}

// ------------------------------------------------------------------ developer helpers

if (import.meta.env.DEV) {
  Object.assign(window, { god: { game, engine, engine2, tracker, pointer, camera, debug, step, startNight, startLesson, get lesson() { return lesson; }, get recorder() { return recorder; }, startRecording, get scene() { return scene; } } });
  const { MouseBot } = await import('./dev/mouseBot.ts');
  const { PLAYERS, randomPowers, simulateNight } = await import('./dev/sim.ts');
  const { AIM } = await import('./game/game.ts');
  const { pickCheck } = await import('./dev/pickCheck.ts');
  const { Still } = await import('./dev/still.ts');
  const { Shots } = await import('./dev/shots.ts');
  const still = new Still(game, gl);
  Object.assign(window, { bot: new MouseBot(game, stage), simulateNight, randomPowers, PLAYERS, AIM, pickCheck: () => pickCheck(game), still, shots: new Shots(game, still) });
  // ?fake replaces the webcam with a drawn hand, see src/dev/fakeCamera.ts
  if (new URLSearchParams(location.search).has('fake')) {
    const { FakeCamera } = await import('./dev/fakeCamera.ts');
    const fake = new FakeCamera();
    camera.source = async () => fake.stream();
    const { FakePlayer } = await import('./dev/fakePlayer.ts');
    const { VirtualCamera } = await import('./dev/virtualCamera.ts');
    Object.assign(window, { fake, hand: new FakePlayer(fake, () => engine.sample(performance.now())), virtual: new VirtualCamera(fake, tracker, step) });
  }
}

menu();
requestAnimationFrame((t) => { last = t; frame(t); });
