import * as THREE from 'three';
import { Scenery } from './scenery.ts';
import { ball, box, cone, gable, merge, paintedFlat, piece, tube, eyeGlow } from './shapes.ts';
import { seeded } from './waves.ts';

export const ISLAND = { flat: 9, bottom: 12, depth: 1.3, sea: -0.62 };
/** Where the ground goes under water. */
export const SHORE = ISLAND.flat + (-ISLAND.sea / ISLAND.depth) * (ISLAND.bottom - ISLAND.flat);

export function groundY(x: number, z: number) {
  const r = Math.hypot(x, z);
  return r < ISLAND.flat ? 0 : -((r - ISLAND.flat) / (ISLAND.bottom - ISLAND.flat)) * ISLAND.depth;
}

export interface House {
  x: number; z: number; r: number; hp: number; maxHp: number;
  group: THREE.Group; roof: THREE.Mesh; rubble: THREE.Mesh; standing: THREE.Group;
  windows: THREE.Mesh; bar: THREE.Group; fill: THREE.Mesh;
  /** Shown while a villager is carried and this house needs a builder. */
  call: THREE.Mesh;
  shake: number; smoke: number;
}

const HOUSES: [number, number, number, number, number][] = [
  // x, z, turn, size, roof colour
  [-0.2, -1.2, 0.1, 1.25, 0xd9573f],
  [-4.6, -2.6, 0.7, 1, 0xe08a3a],
  [4.1, -3.4, -0.5, 1, 0x4f8fc0],
  [5, 1.9, -1.1, 1, 0xd9573f],
  [-3.7, 2.9, 0.9, 1.05, 0x7a6bc4],
];
/** How far from the wall a villager can be dropped and still start repairing. */
export const REPAIR_REACH = 2;
export const TOWER = { x: 1, z: 4.2, top: 2.3, r: 0.9 };
/** The second one is built only with the power of the same name. */
export const TOWERS = [TOWER, { x: 0.9, z: -5.9, top: 2.3, r: 0.9 }];

/** The part of the beach that gets sticky. */
export const STICKY = { from: 8.4, to: SHORE - 0.25 };

const RED = new THREE.Color(0xff4a22);

export class World {
  private scenery: Scenery;
  scene = new THREE.Scene();
  houses: House[] = [];
  sun = new THREE.DirectionalLight(0xffffff, 2);
  private hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 1);
  private seaU = {
    time: { value: 0 }, shallow: { value: new THREE.Color() }, deep: { value: new THREE.Color() },
    foam: { value: new THREE.Color() }, shore: { value: SHORE }, haze: { value: new THREE.Color() }, night: { value: 0 }, sunset: { value: 0 },
  };
  /** 0..1, a giant is coming: the whole world turns red. */
  menace = 0;
  /** 0..1, everything goes dark for the finale. */
  dark = 0;
  /** 0..1, for a moment it is broad daylight. */
  blaze = 0;
  private towers: { mesh: THREE.Mesh; call: THREE.Mesh }[] = [];
  /** How many towers stand. */
  towerCount = 1;
  private walls: THREE.Mesh[] = [];
  private sticky!: THREE.Mesh;
  private windowMat = new THREE.MeshBasicMaterial({ color: 0xffc65c });

  constructor() {
    this.scene.add(this.hemi, this.sun, this.sun.target);
    const s = this.sun.shadow;
    this.sun.castShadow = true;
    s.mapSize.set(2048, 2048);
    Object.assign(s.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 70 });
    s.bias = -0.0006; s.normalBias = 0.04; s.radius = 3;
    this.island();
    this.sea();
    HOUSES.forEach((h) => this.house(...h));
    TOWERS.forEach((t) => this.tower(t.x, t.z));
    this.extras();
    this.scenery = new Scenery(this.scene, groundY, HOUSES.map(([x, z, turn, size]) => ({ x, z, turn, size })), ISLAND.sea);
    this.setPowers(1, 0, 0);
    this.setNight(0);
  }

  private island() {
    const rings = 40, seg = 120, r = seeded(11);
    const g = new THREE.RingGeometry(0.01, ISLAND.bottom + 0.6, seg, rings).rotateX(-Math.PI / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
    const grass = new THREE.Color(0x86bf57), grass2 = new THREE.Color(0x5f9f48), sand = new THREE.Color(0xffd382), wet = new THREE.Color(0xd99a5e), path = new THREE.Color(0xd6b27c);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), d = Math.hypot(x, z), a = Math.atan2(z, x);
      const n = Math.sin(x * 1.3 + 1) * Math.sin(z * 1.1 + 2) + Math.sin(x * 0.45 - z * 0.6);
      p.setY(i, groundY(x, z) + (d > 8 ? 0 : Math.max(0, n) * 0.012));
      const edge = 8.5 + Math.sin(a * 5) * 0.22 + Math.sin(a * 11 + 1) * 0.14;
      c.copy(grass).lerp(grass2, THREE.MathUtils.smoothstep(n + (r() - 0.5) * 0.5, -0.6, 1.2));
      const toHouse = Math.min(...HOUSES.map(([hx, hz]) => segment(x, z, hx, hz, 0.6, 1.1)));
      c.lerp(path, 0.75 * (1 - THREE.MathUtils.smoothstep(toHouse + n * 0.06, 0.3, 0.55)));
      c.lerp(path, 0.75 * (1 - THREE.MathUtils.smoothstep(Math.hypot(x - 0.6, z - 1.1), 1, 1.4)));
      if (d > edge) c.copy(sand);
      if (d > SHORE - 0.35) c.lerp(wet, 0.75);
      c.toArray(col, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    m.receiveShadow = true;
    this.scene.add(m);

    const parts: THREE.BufferGeometry[] = [];
    const free = (x: number, z: number, gap: number) => HOUSES.every(([hx, hz]) => Math.hypot(x - hx, z - hz) > gap) && TOWERS.every((t) => Math.hypot(x - t.x, z - t.z) > 1.6);
    for (let i = 0, n = 0; i < 600 && n < 16; i++) {
      const a = r() * 6.28, d = 5.2 + r() * 2.7, x = Math.cos(a) * d, z = Math.sin(a) * d, k = 0.75 + r() * 0.5;
      // Nothing tall in front: there it would hide whoever walks behind it.
      if (!free(x, z, 2) || z > 3.6) continue;
      n++;
      const green = [0x2f8f6a, 0x3f9a5a, 0x267a62][n % 3];
      parts.push(piece(tube(0.09, 0.13, 0.6, 6), 0x8a5a3a, { at: [x, 0.25 * k, z], scale: k }));
      // Every second tree is in bloom.
      if (n % 2) {
        const pink = [0xffa9b8, 0xffc4c4, 0xff94a4, 0xffe0d8];
        parts.push(piece(tube(0.08, 0.1, 0.5, 6), 0x7a4b3a, { at: [x, 0.7 * k, z], scale: k }));
        for (let j = 0; j < 8; j++) { const t = r() * 6.28, d = j ? 0.36 + r() * 0.16 : 0; parts.push(piece(new THREE.IcosahedronGeometry(0.4 + r() * 0.14, 1), pink[j % 4], { at: [x + Math.cos(t) * d * k, (1.12 + r() * 0.5 + (j ? 0 : 0.35)) * k, z + Math.sin(t) * d * k], scale: k }, 0.1)); }
        continue;
      }
      for (const [y, w] of [[0.75, 0.62], [1.2, 0.48], [1.6, 0.32]]) parts.push(piece(cone(w, 0.75, 7), green, { at: [x, y * k, z], scale: k, rot: [0, r() * 3, 0] }, 0.12));
    }
    for (let i = 0; i < 34; i++) {
      const a = r() * 6.28, d = 8.9 + r() * 2.2, x = Math.cos(a) * d, z = Math.sin(a) * d;
      parts.push(piece(new THREE.DodecahedronGeometry(0.12 + r() * 0.24), 0x9aa0a6, { at: [x, groundY(x, z), z], rot: [r() * 3, r() * 3, 0] }, 0.2));
    }
    for (let i = 0; i < 130; i++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * 8.2, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (!free(x, z, 1.5)) continue;
      if (i % 4) parts.push(piece(cone(0.05, 0.22, 4), 0xa4dc6a, { at: [x, 0.1, z], rot: [r() * 0.4, r() * 3, r() * 0.4] }));
      else parts.push(piece(ball(0.07, 6), [0xffe27a, 0xff9fb0, 0xffffff][i % 3], { at: [x, 0.14, z] }));
    }
    const deco = new THREE.Mesh(merge(parts), paintedFlat);
    deco.castShadow = deco.receiveShadow = true;
    this.scene.add(deco);

    // Village well in the middle of the square.
    const well = new THREE.Mesh(merge([
      piece(tube(0.42, 0.46, 0.42, 12), 0xb9b4ac, { at: [0, 0.21, 0] }, 0.15), piece(tube(0.32, 0.32, 0.02, 12), 0x2a6d9a, { at: [0, 0.43, 0] }),
      piece(box(0.07, 0.9, 0.07), 0x7a4d30, { at: [-0.4, 0.6, 0] }), piece(box(0.07, 0.9, 0.07), 0x7a4d30, { at: [0.4, 0.6, 0] }),
      piece(gable(1.05, 0.32, 0.7), 0xd9573f, { at: [0, 1.02, 0] }),
    ]), paintedFlat);
    well.position.set(0.6, 0, 1.1);
    well.castShadow = well.receiveShadow = true;
    this.scene.add(well);
  }

  private sea() {
    const g = new THREE.CircleGeometry(140, 64).rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: this.seaU,
      vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position,1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: /* glsl */ `
        uniform float time, shore, night, sunset; uniform vec3 shallow, deep, foam, haze; varying vec3 w;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec2 p = w.xz; float r = length(p);
          float n = noise(p * .9 + time * .25) * .6 + noise(p * 2.1 - time * .35) * .4;
          float d = r - shore + (n - .5) * .7;
          vec3 c = mix(shallow, deep, smoothstep(.2, 7., d));
          // Bands of soft light, like painted water.
          float band = noise(p * vec2(.55, 1.5) + vec2(time * .3, time * .12));
          c += foam * .07 * smoothstep(.62, .68, band);
          c += foam * .5 * smoothstep(.8, .83, noise(p * vec2(1.4, 4.) + vec2(-time * .5, time * .2))) * smoothstep(1., 5., d) * .35;
          // Waves rolling onto the beach.
          float wave = fract(d * .42 + time * .16);
          float line = smoothstep(.86, .95, wave) * (1. - smoothstep(1.2, 4.6, d)) + (1. - smoothstep(.12, .3, d));
          // By day white foam, by night the waves glow blue by themselves.
          vec3 light = mix(foam, vec3(.12, .85, 1.25) * (1.1 + .5 * sin(time * 1.2 + n * 9.)), night * .85);
          c = mix(c, light, clamp(line, 0., 1.) * .85);
          // Living sparks in the dark water near the beach.
          vec2 cell = floor(p * 3.2); float h = hash(cell), sp = smoothstep(.2, .02, length(fract(p * 3.2) - .5 - (vec2(h, hash(cell + 7.)) - .5) * .5));
          c += vec3(.15, .9, 1.2) * sp * step(.82, h) * pow(.5 + .5 * sin(time * (1. + h * 2.) + h * 60.), 6.) * night * (1. - smoothstep(2., 11., d)) * 1.6;
          // The road of light: gold from the low sun, silver from the moon.
          float road = exp(-pow((p.x - 5. - sin(p.y * .3) * .6) / (3. + max(0., -p.y) * .16), 2.)) * smoothstep(-6., -13., p.y);
          float glitter = smoothstep(.6, .8, noise(p * vec2(1.6, 6.) + vec2(time * .4, -time * .9))) + smoothstep(.74, .8, noise(p * vec2(4., 13.) - time * .8)) * .8;
          c += mix(vec3(1.3, .62, .28), vec3(.62, .78, 1.15), night) * road * glitter * (.35 + max(night, sunset) * .75);
          c = mix(c, haze, smoothstep(26., 90., r));
          gl_FragColor = vec4(c, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const m = new THREE.Mesh(g, mat);
    m.position.y = ISLAND.sea;
    this.scene.add(m);
  }

  private house(x: number, z: number, turn: number, size: number, roofColor: number) {
    const group = new THREE.Group(), standing = new THREE.Group();
    const walls = new THREE.Mesh(merge([
      piece(box(1.9, 0.16, 1.6), 0x9d968c, { at: [0, 0.08, 0] }, 0.1),
      piece(box(1.75, 1.05, 1.45), 0xf6e7cb, { at: [0, 0.65, 0] }, 0.05),
      ...[-0.85, 0.85].flatMap((px) => [-0.7, 0.7].map((pz) => piece(box(0.12, 1.1, 0.12), 0x8a5a3a, { at: [px, 0.68, pz] }))),
      piece(box(1.8, 0.1, 0.1), 0x8a5a3a, { at: [0, 1.15, 0.72] }), piece(box(1.8, 0.1, 0.1), 0x8a5a3a, { at: [0, 1.15, -0.72] }),
      piece(gable(1.7, 0.72, 1.4), 0xf6e7cb, { at: [0, 1.17, 0] }),
      piece(box(0.42, 0.72, 0.06), 0x7a4426, { at: [0, 0.5, 0.74] }), piece(ball(0.04, 6), 0xffd76a, { at: [0.13, 0.5, 0.79] }),
    ]), paintedFlat);
    const slope = Math.atan2(0.85, 0.95);
    const roof = new THREE.Mesh(merge([
      ...[1, -1].map((s) => piece(box(2.1, 0.13, 1.32), roofColor, { at: [0, 1.52, s * 0.46], rot: [s * slope, 0, 0] }, 0.1)),
      piece(box(2.14, 0.14, 0.2), 0xffffff, { at: [0, 1.98, 0] }),
      piece(box(0.28, 0.6, 0.28), 0xa8705a, { at: [0.55, 2, -0.3] }, 0.1),
    ]), paintedFlat);
    const windows = new THREE.Mesh(merge([[-0.55, 0.78, 0.735], [0.55, 0.78, 0.735]].map(([a, b, c]) => piece(box(0.3, 0.32, 0.04), 0xffffff, { at: [a, b, c] }))
      .concat([1, -1].map((s) => piece(box(0.04, 0.32, 0.34), 0xffffff, { at: [s * 0.885, 0.78, 0] })))), this.windowMat);
    const rubble = new THREE.Mesh(merge(Array.from({ length: 16 }, (_, i) => piece(box(0.3 + (i % 3) * 0.2, 0.2, 0.25 + (i % 4) * 0.12), [0xf6e7cb, 0x8a5a3a, roofColor, 0x6a6460][i % 4],
      { at: [Math.cos(i * 2.4) * (i / 16) * 0.95, 0.1 + (1 - i / 16) * 0.35, Math.sin(i * 2.4) * (i / 16) * 0.85], rot: [i, i * 2, i * 0.7] }))), paintedFlat);
    rubble.visible = false;
    standing.add(walls, roof, windows);
    for (const m of [walls, roof, rubble]) m.castShadow = m.receiveShadow = true;
    const bar = new THREE.Group();
    const flat = (color: number, w: number, h: number, order: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false }));
      m.renderOrder = order;
      return m;
    };
    const fill = flat(0x7be06a, 1.5, 0.14, 11);
    bar.add(flat(0x1a2030, 1.62, 0.26, 10), fill);
    bar.position.y = 2.75;
    bar.visible = false;
    group.add(standing, rubble);
    group.position.set(x, 0, z);
    group.rotation.y = turn;
    group.scale.setScalar(size);
    bar.position.set(x, 2.75 * size, z);
    const call = this.jobRing(x, z, 1.15 * size + REPAIR_REACH);
    this.scene.add(group, bar);
    this.houses.push({ x, z, r: 1.15 * size, hp: 100, maxHp: 100, group, standing, roof, rubble, windows, bar, fill, call, shake: 0, smoke: 0 });
  }

  private jobRing(x: number, z: number, r: number) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.16, r, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8df07a, transparent: true, opacity: 0.8, depthWrite: false, toneMapped: false }));
    m.position.set(x, 0.05, z);
    m.visible = false;
    this.scene.add(m);
    return m;
  }

  /** Lights up every place where the carried villager is useful. */
  showJobs(on: boolean, free: boolean[]) {
    const pulse = 0.55 + Math.sin(this.seaU.time.value * 7) * 0.3;
    for (const h of this.houses) { h.call.visible = on && h.hp > 0 && h.hp < h.maxHp; (h.call.material as THREE.MeshBasicMaterial).opacity = pulse; }
    this.towers.forEach((t, i) => { t.call.visible = on && i < this.towerCount && free[i]; (t.call.material as THREE.MeshBasicMaterial).opacity = pulse * 0.7; });
  }

  /** Things that only show up with a power: stone walls around the houses and dark sticky sand. */
  private extras() {
    for (const h of this.houses) {
      const n = 22, parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2, r = h.r + 0.12;
        // A gap in front of the door.
        if (Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) < 0.3) continue;
        for (let k = 0; k < 2; k++) parts.push(piece(box(0.36, 0.24, 0.24), [0xaeb3bd, 0x969ca8, 0xc2c6cd][(i + k) % 3], { at: [Math.cos(a + k * 0.14) * r, 0.12 + k * 0.23, Math.sin(a + k * 0.14) * r], rot: [0, -a + Math.PI / 2, 0] }, 0.12));
      }
      const m = new THREE.Mesh(merge(parts), paintedFlat);
      m.position.set(h.x, 0, h.z);
      m.rotation.y = h.group.rotation.y;
      m.castShadow = m.receiveShadow = true;
      this.scene.add(m);
      this.walls.push(m);
    }
    // Follows the slope of the beach, just above it.
    const g = new THREE.RingGeometry(STICKY.from, STICKY.to, 120, 10).rotateX(-Math.PI / 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, groundY(p.getX(i), p.getZ(i)) + 0.035);
    this.sticky = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { time: this.seaU.time, level: { value: 0 }, from: { value: STICKY.from }, to: { value: STICKY.to } },
      vertexShader: 'varying vec3 p; void main() { p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float time, level, from, to; varying vec3 p;
        void main() {
          float r = length(p.xz), a = atan(p.z, p.x), k = (r - from) / (to - from);
          float edge = smoothstep(0., .16, k + sin(a * 9.) * .03) * (1. - smoothstep(.82, 1., k));
          // Slow swirls, like wet mud.
          float swirl = sin(a * 26. + sin(r * 5. + time * .7) * 1.6) * sin(r * 9. - time * .5 + sin(a * 7.) * 2.);
          gl_FragColor = vec4(mix(vec3(.36, .23, .12), vec3(.62, .42, .22), smoothstep(.1, .9, swirl)), edge * (.42 + level * .16));
          #include <colorspace_fragment>
        }`,
    }));
    this.sticky.renderOrder = 1;
    this.scene.add(this.sticky);
  }

  /** Shows what the powers have built. */
  setPowers(towers: number, walls: number, sand: number) {
    this.towerCount = towers;
    this.towers.forEach((t, i) => { t.mesh.visible = i < towers; });
    this.wallLevel = walls;
    this.walls.forEach((w) => { w.visible = walls > 0; w.scale.y = 0.6 + walls * 0.4; });
    this.sticky.visible = sand > 0;
    ((this.sticky.material as THREE.ShaderMaterial).uniforms.level).value = sand;
  }
  private wallLevel = 0;

  private tower(x: number, z: number) {
    const call = this.jobRing(x, z, 1.35);
    const parts = [
      ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => piece(box(0.14, 2.3, 0.14), 0x8a5a3a, { at: [a * 0.52, 1.12, b * 0.52], rot: [b * 0.07, 0, -a * 0.07] })),
      ...[0.7, 1.5].flatMap((y) => [1, -1].map((s) => piece(box(1.1, 0.09, 0.09), 0x9b6b45, { at: [0, y, s * 0.5] }))),
      piece(box(1.5, 0.14, 1.5), 0xb98556, { at: [0, 2.25, 0] }, 0.1),
      ...[1, -1].flatMap((s) => [piece(box(1.5, 0.09, 0.09), 0x8a5a3a, { at: [0, 2.6, s * 0.7] }), piece(box(0.09, 0.09, 1.5), 0x8a5a3a, { at: [s * 0.7, 2.6, 0] })]),
      piece(tube(0.02, 0.02, 1.2, 5), 0x6b4a30, { at: [0.68, 3, -0.68] }), piece(box(0.5, 0.3, 0.03), 0xffd34d, { at: [0.94, 3.42, -0.68] }),
    ];
    const m = new THREE.Mesh(merge(parts), paintedFlat);
    m.position.set(x, 0, z);
    m.castShadow = m.receiveShadow = true;
    this.scene.add(m);
    this.towers.push({ mesh: m, call });
  }

  /** @param k 0 sunset, 0.5 deep night, 1 sunrise */
  /** 0..1, how dark it is now. */
  darkness = 0;
  setNight(k: number) {
    const night = (Math.sin(Math.PI * THREE.MathUtils.clamp(k, 0, 1)) ** 0.55) * (1 - Math.min(1, this.blaze * 1.6));
    this.darkness = night;
    eyeGlow.value = night;
    // Pink evening, blue night, golden morning.
    const evening = k < 0.5, warm = new THREE.Color(evening ? 0xffa06a : 0xffcf86);
    const c = (day: number, dark: number) => new THREE.Color(day).lerp(new THREE.Color(dark), night);
    this.sun.color.copy(warm).lerp(new THREE.Color(0xa2acff), night);
    this.sun.intensity = 3.5 - night * 1.75;
    const a = -0.9 + k * 1.8;
    this.sun.position.set(Math.sin(a) * 16, 22, 9 + Math.cos(a) * 3);
    this.hemi.color.copy(c(evening ? 0xffcfd8 : 0xffe8c8, 0x8c80ee));
    this.hemi.groundColor.copy(c(evening ? 0x9a6a78 : 0x9a8a58, 0x5a3a92));
    this.hemi.intensity = 1.5 - night * 0.4;
    this.seaU.shallow.value.copy(c(evening ? 0x4fd0c4 : 0x5fdcc8, 0x1a86a6));
    this.seaU.deep.value.copy(c(evening ? 0x3f7fc0 : 0x2f98bd, 0x0f2f72));
    this.seaU.foam.value.copy(c(evening ? 0xffe6dc : 0xfff6e4, 0xa9d4ff));
    this.seaU.haze.value.copy(c(evening ? 0xff9f9a : 0xffcf98, 0x1a2560));
    this.seaU.night.value = night;
    this.seaU.sunset.value = 1 - night;
    this.scene.background = this.seaU.haze.value;
    this.windowMat.color.set(0xffb648).multiplyScalar(0.8 + night * 2.2);
    if (this.blaze > 0.01) { this.sun.intensity += this.blaze * 2.2; this.hemi.intensity += this.blaze * 0.8; }
    if (this.dark > 0.01) {
      const k2 = 1 - this.dark * 0.86;
      this.sun.intensity *= k2; this.hemi.intensity *= k2;
      for (const c of [this.seaU.shallow.value, this.seaU.deep.value, this.seaU.foam.value, this.seaU.haze.value]) c.multiplyScalar(1 - this.dark * 0.8);
      this.windowMat.color.multiplyScalar(1 - this.dark * 0.5);
    }
    if (this.menace > 0.01) {
      this.sun.color.lerp(RED, this.menace * 0.6);
      this.hemi.color.lerp(RED, this.menace * 0.45);
      this.seaU.haze.value.lerp(RED, this.menace * 0.35);
      this.seaU.shallow.value.lerp(RED, this.menace * 0.22);
    }
  }

  resetHouses() {
    for (const h of this.houses) { h.hp = h.maxHp; h.shake = h.smoke = 0; h.standing.visible = true; h.rubble.visible = false; }
  }

  /** @param real the sea keeps moving even when time stands still */
  update(dt: number, camera: THREE.Camera, real = dt) {
    this.seaU.time.value += Math.max(dt, real * 0.5);
    this.scenery.update(Math.max(dt, real * 0.4), this.darkness);
    this.houses.forEach((h, i) => { this.walls[i].visible = this.wallLevel > 0 && h.hp > 0; });
    for (const h of this.houses) {
      h.shake = Math.max(0, h.shake - dt * 3);
      const hurt = 1 - h.hp / h.maxHp, t = this.seaU.time.value;
      h.standing.rotation.z = Math.sin(t * 45) * 0.05 * h.shake + hurt * 0.09;
      h.standing.scale.set(1 + h.shake * 0.05, 1 - h.shake * 0.08, 1 + h.shake * 0.05);
      h.roof.rotation.z = hurt > 0.5 ? (hurt - 0.5) * 0.3 : 0;
      h.bar.visible = h.hp > 0 && h.hp < h.maxHp;
      if (h.bar.visible) {
        h.bar.quaternion.copy(camera.quaternion);
        const k = Math.max(0.001, h.hp / h.maxHp);
        h.fill.scale.x = k;
        h.fill.position.x = -0.75 * (1 - k);
        (h.fill.material as THREE.MeshBasicMaterial).color.setHSL(0.33 * k, 0.75, 0.58);
      }
    }
  }
}

function segment(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const dx = bx - ax, dz = bz - az, k = THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(px - ax - dx * k, pz - az - dz * k);
}

