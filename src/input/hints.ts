import type { HandState } from './gestures.ts';
import type { LightLevel } from './light.ts';

export interface Hint { id: string; text: string; urgent: boolean }

/** The single most useful thing to tell the player about the camera right now, or null. */
export function cameraHint(s: HandState, light: LightLevel): Hint | null {
  const m = s.metrics;
  if (!s.present) {
    if (light === 'dark') return { id: 'dark', text: 'Too dark to see your hand. Turn on a lamp in front of you.', urgent: true };
    if (light === 'dim') return { id: 'dim-lost', text: "I can't see your hand. Some light on it would help.", urgent: true };
    return { id: 'lost', text: 'Show your hand to the camera.', urgent: true };
  }
  if (m && m.size > 0.42) return { id: 'close', text: 'Your hand is too close. Move back a little.', urgent: false };
  if (m && m.size < 0.075) return { id: 'far', text: 'Your hand is far away. Come closer.', urgent: false };
  if (m && (m.palm.x < 0.07 || m.palm.x > 0.93 || m.palm.y < 0.07 || m.palm.y > 0.93)) {
    return { id: 'edge', text: 'Your hand is leaving the picture. Move it to the middle.', urgent: false };
  }
  if (light === 'dark') return { id: 'dark', text: 'Very dark. A lamp in front of you will help a lot.', urgent: false };
  if (light === 'backlit') return { id: 'backlit', text: 'Bright light behind you. Turn so it falls on your hand.', urgent: false };
  if (light === 'dim') return { id: 'dim', text: 'A bit dark. More light makes the hand steadier.', urgent: false };
  return null;
}
