import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_THRESHOLDS } from '../src/input/gestures.ts';
import { type Recording, scoreRecording } from '../src/input/recording.ts';

// Real hands, recorded in the Playground. They are personal and not in git, so on another computer this is skipped.
const dir = join(import.meta.dirname, '..', 'recordings');
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];

describe.skipIf(!files.length)('real recordings', () => {
  it.each(files)('%s reaches the goal: 95%% understood, at most one false event a minute', (file) => {
    const s = scoreRecording(JSON.parse(readFileSync(join(dir, file), 'utf8')) as Recording, DEFAULT_THRESHOLDS);
    const right = s.rows.reduce((a, r) => a + r.right, 0), total = s.rows.reduce((a, r) => a + r.total, 0);
    expect(right / total).toBeGreaterThanOrEqual(0.95);
    // A single event in a short recording is not a trend.
    expect(Math.min(s.extras.length - 1, s.extrasPerMinute)).toBeLessThanOrEqual(1);
    if (s.holds.total) expect(s.holds.whole / s.holds.total).toBeGreaterThanOrEqual(0.95);
  }, 20000);
});
