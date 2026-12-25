import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { holdsOf, type Recording, scoreRecording } from '../src/input/recording.ts';

/** Runs the current gesture code over every saved recording: `npm run replay`. */
const dir = join(import.meta.dirname, '..', 'recordings');
const show = process.argv.includes('--holds');
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort() : [];
if (!files.length) console.log('No recordings yet. Open the Playground and press "Record my gestures".');
for (const file of files) {
  const rec = JSON.parse(readFileSync(join(dir, file), 'utf8')) as Recording;
  const s = scoreRecording(rec);
  console.log(`\n${file}  light ${Math.round(rec.light * 100)}%, ${rec.camera}, hand seen in ${(s.seen * 100).toFixed(1)}% of frames`);
  if (s.stalls) console.log(`  WARNING: the camera stalled ${s.stalls} times`);
  for (const r of s.rows) console.log(`  ${r.name.padEnd(9)} ${`${r.right}/${r.total}`.padStart(5)}   ${r.delay} ms after the request`);
  console.log(`  Holds     ${`${s.holds.whole}/${s.holds.total}`.padStart(5)}   kept without a drop, ${s.holds.drops} drops, lets go ${s.holds.releaseMs} ms after the fingers part`);
  if (s.frozen) console.log(`  ${s.frozen} requests fell into a camera freeze and are not counted`);
  console.log(`  not asked for: ${s.extras.length} (${s.extrasPerMinute.toFixed(1)} per minute)`);
  for (const e of s.extras) console.log(`    ${e.take} at ${(e.t / 1000).toFixed(1)} s: ${e.type}`);
  if (show) for (const t of rec.takes) console.log(`    ${t.id}: ${holdsOf(rec, t).map((h) => `${h.kind} ${(h.from / 1000).toFixed(1)}-${(h.to / 1000).toFixed(1)}`).join(', ')}`);
}
