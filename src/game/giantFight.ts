import type { PushEvent } from '../input/push.ts';

export const FIGHT = {
  /** Power needed to break the giant's fall: three charged pushes with both hands, or two if one is perfect. */
  need: 3.4,
  plain: 0.7, charged: 0.55,
  /** With a camera the giant wants two hands. One hand moves it this much, so it is a hard way, not a wall. */
  oneHand: 0.28, oneRelief: 0.08,
  /** The second hand may leave the picture for a moment, most of all in a push. */
  grace: 0.8,
  /** A push this soon after the giant lands on the shield counts double. */
  perfectWindow: 0.42,
  /** Share of the shield lost per second while just holding, with one hand of two, and without any. */
  strain: 0.055, strainOne: 0.1, strainNone: 0.42,
  landing: 0.05, relief: 0.2,
  gravity: 17,
  catchTime: 0.75,
  /** In the finale the giant goes by itself after this long, so nobody gets stuck. */
  patience: 7,
};

export type FightNews = 'push' | 'perfect' | 'weak' | 'join' | 'land' | 'final' | 'won' | 'lost';

/**
 * The fight with the giant meteor: catch it, pump it up with pushes, then one last push into space.
 * Rules only, no drawing, so it can be tested and balanced.
 */
export class GiantFight {
  stage: 'catch' | 'pump' | 'final' | 'won' | 'lost' = 'catch';
  power = 0;
  /** 1 breaks the shield. */
  danger = 0.1;
  /** Height above the shield, and its speed. */
  h = 0;
  v = 0;
  /** Seconds in this stage. */
  t = 0;
  sinceLand = 9;
  pushes = 0;
  /** The last push was strong enough, but the giant is still in the air. */
  private ready = false;
  /** The finale ended by patience, not by a push. */
  tired = false;
  /** Only one hand holds what needs two. */
  half: boolean;
  /** Seconds since the second hand came to help. */
  sinceJoin = 9;
  private away = 0;
  private hands: 1 | 2;

  /** @param hands how many hands it takes: 2 with a camera, 1 for a mouse or a finger */
  constructor(hands: 1 | 2 = 1) { this.hands = hands; this.half = hands === 2; }

  /** 0, 1, 2, then 3 in the finale: how far the shield has grown. */
  get level() { return this.stage === 'final' || this.stage === 'won' ? 3 : Math.min(2, Math.floor((this.power / FIGHT.need) * 3)); }

  push(p: PushEvent): FightNews | null {
    if (this.stage === 'final') {
      if (this.t < 0.35) return null;
      this.pushes++;
      this.go('won');
      return 'won';
    }
    if (this.stage === 'lost' || this.stage === 'won' || this.ready || (this.stage === 'catch' && this.t < 0.3)) return null;
    if (this.stage === 'catch') this.go('pump');
    const perfect = this.sinceLand < FIGHT.perfectWindow && this.h < 0.4;
    if (this.half && !p.two) {
      this.power += (FIGHT.plain + FIGHT.charged * p.charge) * FIGHT.oneHand;
      this.pushes++;
      this.danger = Math.max(0, this.danger - FIGHT.oneRelief);
      this.v = 3;
      this.ready = this.power >= FIGHT.need;
      return 'weak';
    }
    const gain = (FIGHT.plain + FIGHT.charged * p.charge) * (perfect ? 2 : 1);
    this.power += gain;
    this.pushes++;
    this.danger = Math.max(0, this.danger - FIGHT.relief);
    this.v = 7.5 + Math.min(4.5, gain * 2.4);
    this.ready = this.power >= FIGHT.need;
    return perfect ? 'perfect' : 'push';
  }

  /** @param palms how many open palms hold the shield */
  update(dt: number, palms: number): FightNews[] {
    const news: FightNews[] = [];
    this.t += dt;
    this.sinceLand += dt;
    this.sinceJoin += dt;
    if (this.hands === 2) {
      this.away = palms > 1 ? 0 : this.away + dt;
      if (this.half && palms > 1) {
        this.half = false;
        this.danger = Math.max(0, this.danger - FIGHT.relief);
        // Both were there from the start: nothing to celebrate yet.
        if (this.stage !== 'catch' || this.t > 0.1) { this.sinceJoin = 0; news.push('join'); }
      } else if (this.away > FIGHT.grace) this.half = true;
    }
    if (this.stage === 'catch' && this.t > FIGHT.catchTime) this.go('pump');
    if (this.stage === 'final') {
      // It sinks back and hangs right in front of the hands.
      this.h += (0.9 - this.h) * Math.min(1, dt * 3);
      if (this.t > FIGHT.patience) { this.tired = true; this.go('won'); news.push('won'); }
      return news;
    }
    if (this.stage !== 'pump' && this.stage !== 'catch') return news;
    this.danger += dt * (!palms ? FIGHT.strainNone : this.half ? FIGHT.strainOne : FIGHT.strain);
    if (this.h > 0 || this.v > 0) {
      this.v -= FIGHT.gravity * dt;
      this.h += this.v * dt;
      // The last flight ends at its top: there the world freezes.
      if (this.ready && this.v <= 0) { this.go('final'); news.push('final'); return news; }
      if (this.h <= 0) { this.h = this.v = 0; this.sinceLand = 0; this.danger += FIGHT.landing; news.push('land'); }
    }
    if (this.danger >= 1) { this.go('lost'); news.push('lost'); }
    return news;
  }

  private go(stage: GiantFight['stage']) { this.stage = stage; this.t = 0; }
}
