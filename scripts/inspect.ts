import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HandEngine } from '../src/input/gestures.ts';
import { measureHand } from '../src/input/metrics.ts';
import { framesOf, type Recording } from '../src/input/recording.ts';

/** Frame by frame view of one task: `node scripts/inspect.ts carry 3000 6000 [step] [file number]`. */
const [id, from = '0', to = '1e9', step = '1', n = '-1'] = process.argv.slice(2);
const dir = join(import.meta.dirname, '..', 'recordings');
const rec = JSON.parse(readFileSync(join(dir, readdirSync(dir).filter((f) => f.endsWith('.json')).sort().at(Number(n))!), 'utf8')) as Recording;
const take = rec.takes.find((t) => t.id === id)!;
const engine = new HandEngine();
Object.assign(engine, { mirror: rec.mirror, calibration: rec.calibration, thresholds: { ...rec.thresholds } });
let i = 0, cue = 0;
for (const { t, hand } of framesOf(rec, take)) {
  engine.ingest(hand, t + 1000);
  const s = engine.sample(t + 1000);
  engine.carrying = s.gesture === 'pinch' || s.gesture === 'fist';
  const ev = engine.drain().map((e) => (e.type.endsWith('End') ? `${e.type} v${Math.hypot(e.vx, e.vy).toFixed(1)}` : e.type)).join(' ');
  let asked = '';
  while (cue < take.cues.length && take.cues[cue].t <= t) asked += ` <<< ${take.cues[cue++].do}`;
  if (t < Number(from) || t > Number(to) || (i++ % Number(step) && !ev && !asked)) continue;
  if (!hand) { console.log(`${String(t).padStart(6)} no hand ${ev}${asked}`); continue; }
  const m = measureHand(hand), g = m.gaps;
  console.log(`${String(t).padStart(6)} ${s.gesture.padEnd(7)} idx ${g[0].flat.toFixed(2)}/${g[0].deep.toFixed(2)} mid ${g[1].flat.toFixed(2)}/${g[1].deep.toFixed(2)} letGo ${engine.meters.letGo.toFixed(1).padStart(4)} curls ${m.curls.map((c) => c.toFixed(1)).join(' ')} fist ${m.fist.toFixed(2)} bend ${m.bend.toFixed(2)} size ${m.size.toFixed(3)} palm ${m.palm.x.toFixed(2)},${m.palm.y.toFixed(2)} ${ev}${asked}`);
}
