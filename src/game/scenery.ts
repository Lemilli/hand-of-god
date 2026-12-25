import * as THREE from 'three';
import { ball, box, merge, painted, paintedFlat, piece, softDisc, tube } from './shapes.ts';
import { seeded } from './waves.ts';

interface Shared { time: { value: number }; night: { value: number } }

/** Lamp posts stand along the paths, away from walls. */
const LAMPS: [number, number][] = [[-1.9, 1.2], [2.6, -1.1], [2.9, 2.4], [-2.3, -2.7], [-1.2, 3.7], [1.5, -3.2]];

/** Everything that is only there to be beautiful. Nothing here can be touched. */
export class Scenery {
  private u: Shared = { time: { value: 0 }, night: { value: 0 } };
  private lampMat = new THREE.MeshBasicMaterial({ color: 0xffc36a, toneMapped: false });
  private pools: THREE.InstancedMesh;
  private clouds: { mesh: THREE.Mesh; x: number; speed: number }[] = [];
  private cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.93, emissive: 0x8a93c8, emissiveIntensity: 0.25 });
  private boat: THREE.Mesh;

  constructor(scene: THREE.Scene, ground: (x: number, z: number) => number, doors: { x: number; z: number; turn: number; size: number }[], sea: number) {
    // Lamps.
    const posts = LAMPS.flatMap(([x, z]) => [
      piece(tube(0.05, 0.075, 1.5, 8), 0x3b3550, { at: [x, 0.75, z] }), piece(tube(0.13, 0.17, 0.12, 8), 0x3b3550, { at: [x, 0.06, z] }),
      piece(box(0.34, 0.05, 0.05), 0x3b3550, { at: [x, 1.46, z] }), piece(tube(0.02, 0.16, 0.12, 8), 0x3b3550, { at: [x, 1.78, z] }),
    ]);
    const post = new THREE.Mesh(merge(posts), paintedFlat);
    post.castShadow = true;
    scene.add(post, new THREE.Mesh(merge(LAMPS.map(([x, z]) => piece(ball(0.17, 12), 0xffffff, { at: [x, 1.62, z] }))), this.lampMat));

    // Warm light on the grass: under every lamp and in front of every door.
    const spots = [...LAMPS.map(([x, z]) => [x, z, 2.5]), ...doors.map((d) => [d.x + Math.sin(d.turn) * 1.35 * d.size, d.z + Math.cos(d.turn) * 1.35 * d.size, 2])];
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: softDisc(), color: 0xff9a3c, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), spots.length);
    const m = new THREE.Matrix4();
    spots.forEach(([x, z, r], i) => this.pools.setMatrixAt(i, m.makeScale(r, 1, r).setPosition(x, 0.03, z)));
    this.pools.renderOrder = 1;
    this.pools.frustumCulled = false;
    scene.add(this.pools);

    this.points(scene, 70, 'fireflies');
    this.points(scene, 42, 'petals');
    this.sky(scene);
    this.beach(scene, ground);
    this.boat = this.rowboat(scene, sea);
  }

  private points(scene: THREE.Scene, n: number, what: 'fireflies' | 'petals') {
    const g = new THREE.BufferGeometry(), r = seeded(what === 'petals' ? 5 : 9), p = new Float32Array(n * 3), s = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = r() * 6.283, d = Math.sqrt(r()) * 8.6; p.set([Math.cos(a) * d, r(), Math.sin(a) * d], i * 3); s[i] = r(); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(s, 1));
    const fly = what === 'fireflies';
    const m = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, blending: fly ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { time: this.u.time, night: this.u.night },
      vertexShader: `attribute float seed; uniform float time, night; varying float a; varying float s;
        void main() {
          vec3 p = position; s = seed; float t = time * ${fly ? '.5' : '.35'} + seed * 60.;
          ${fly ? `p += vec3(sin(t * 1.3 + seed * 9.) * 1.1, .35 + position.y * 1.5 + sin(t * 2.1) * .25, cos(t * 1.1 + seed * 5.) * 1.1);
          a = night * smoothstep(.15, .7, sin(t * 3.7 + seed * 40.) * .5 + .5);`
            : `float f = fract(t * .13 + seed); p = vec3(position.x + f * 5. - 2.5 + sin(t * 2.) * .5, 4.2 * (1. - f), position.z + sin(t * 1.4 + seed * 20.) * .7);
          a = smoothstep(0., .1, f) * (1. - smoothstep(.88, 1., f)) * .95;`}
          vec4 v = modelViewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * v;
          gl_PointSize = projectionMatrix[1][1] * ${fly ? '300.' : '150.'} / -v.z * (.6 + seed * .6);
        }`,
      fragmentShader: `varying float a; varying float s; uniform float time;
        void main() {
          vec2 q = gl_PointCoord - .5; float r = length(q);
          ${fly ? 'float k = smoothstep(.5, 0., r); gl_FragColor = vec4(mix(vec3(.75, 1., .3), vec3(1., .85, .35), s) * (k * k * .8 + smoothstep(.12, .04, r) * 2.4) * a, 1.);'
            : 'float t = time * 2. + s * 30.; q = mat2(cos(t), -sin(t), sin(t), cos(t)) * q; float d = length(q * vec2(1., 2.2 + sin(t * 1.7))); if (d > .42) discard; gl_FragColor = vec4(mix(vec3(1., .55, .68), vec3(1., .82, .88), s), a);'}
          #include <colorspace_fragment>
        }`,
    }));
    m.frustumCulled = false;
    m.renderOrder = 3;
    scene.add(m);
  }

  /** The player looks down from the sky: soft clouds pass by at the edges, never over the island. */
  private sky(scene: THREE.Scene) {
    const r = seeded(21);
    for (const [x, z, k, speed] of [[-17, -9, 1.5, 0.16], [16, -13, 1.9, 0.12], [-19, 9, 1.7, 0.1], [19, 6, 1.4, 0.15], [3, -19, 2, 0.13], [-6, 17.5, 1.3, 0.11], [12, 16, 1.5, 0.14]]) {
      const puffs = Array.from({ length: 9 }, (_, i) => piece(ball(0.75 + r() * 0.75, 12), 0xffffff, { at: [(i - 4) * 0.75 + r() * 0.5, r() * 0.5, (r() - 0.5) * 1.5], scale: [1.15, 0.62, 1] }));
      const mesh = new THREE.Mesh(merge(puffs), this.cloudMat);
      mesh.position.set(x, 3.5 + r() * 1.5, z);
      mesh.scale.setScalar(k);
      scene.add(mesh);
      this.clouds.push({ mesh, x, speed });
    }
  }

  private beach(scene: THREE.Scene, ground: (x: number, z: number) => number) {
    const parts: THREE.BufferGeometry[] = [];
    // Leaning palms.
    for (const [a, lean] of [[2.62, 0.5], [2.8, 0.3], [0.62, -0.5], [5.35, 0.45], [4.05, -0.4]] as const) {
      const x = Math.cos(a) * 9.5, z = Math.sin(a) * 9.5, y = ground(x, z), n = 7;
      let px = x, py = y;
      for (let i = 0; i < n; i++) {
        const k = i / n, dx = Math.cos(a) * 0.1 + lean * 0.16 * k * 2, w = 0.15 - k * 0.055;
        parts.push(piece(tube(w * 0.86, w, 0.42, 7), i % 2 ? 0x9a6d44 : 0x87593a, { at: [px + dx / 2, py + 0.19, z], rot: [0, 0, -Math.atan2(dx, 0.38)] }));
        px += dx; py += 0.38;
      }
      for (let i = 0; i < 7; i++) {
        const t = (i / 7) * 6.283 + a;
        for (let j = 0; j < 3; j++) parts.push(piece(box(0.56, 0.05, 0.3 - j * 0.07), [0x3fa45a, 0x58bd62, 0x2f8f57][(i + j) % 3], { at: [px + Math.cos(t) * (0.28 + j * 0.42), py + 0.08 - j * j * 0.13, z + Math.sin(t) * (0.28 + j * 0.42)], rot: [0, -t, -0.12 - j * 0.36] }, 0.12));
      }
      for (let i = 0; i < 3; i++) parts.push(piece(ball(0.1, 8), 0x7a4a2c, { at: [px + Math.cos(i * 2.1) * 0.14, py - 0.06, z + Math.sin(i * 2.1) * 0.14] }));
    }
    // Shells and starfish.
    const r = seeded(33);
    for (let i = 0; i < 16; i++) {
      const a = r() * 6.283, d = 9.1 + r() * 0.9, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (i % 3) parts.push(piece(ball(0.1, 7), [0xffc9b8, 0xfff2e0, 0xffa9b9][i % 3], { at: [x, ground(x, z) + 0.03, z], scale: [1.2, 0.5, 1] }));
      else for (let k = 0; k < 5; k++) parts.push(piece(box(0.17, 0.05, 0.07), 0xff7d5c, { at: [x + Math.cos(k * 1.257) * 0.09, ground(x, z) + 0.03, z + Math.sin(k * 1.257) * 0.09], rot: [0, -k * 1.257, 0] }));
    }
    const m = new THREE.Mesh(merge(parts), paintedFlat);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
  }

  private rowboat(scene: THREE.Scene, sea: number) {
    const parts = [
      piece(ball(0.6, 16), 0xe2574c, { scale: [1.75, 0.62, 0.78] }), piece(ball(0.52, 16), 0xf3d9b1, { at: [0, 0.14, 0], scale: [1.72, 0.45, 0.74] }),
      piece(box(0.16, 0.06, 0.8), 0x9b6b45, { at: [0.25, 0.32, 0] }), piece(box(0.16, 0.06, 0.8), 0x9b6b45, { at: [-0.4, 0.32, 0] }),
      piece(tube(0.03, 0.03, 1.5, 6), 0x7a4d30, { at: [0.1, 1, 0] }), piece(box(0.03, 0.85, 0.62), 0xfff6e2, { at: [0.12, 1.15, 0.33] }),
    ];
    const m = new THREE.Mesh(merge(parts), painted);
    m.position.set(-9.4, sea + 0.12, 8.4);
    m.rotation.y = 0.7;
    m.castShadow = true;
    scene.add(m);
    return m;
  }

  update(dt: number, night: number) {
    const t = (this.u.time.value += dt);
    this.u.night.value = night;
    // Lamps and windows breathe a little, like fire.
    const fire = 1 + Math.sin(t * 7.3) * 0.03 + Math.sin(t * 12.7) * 0.02;
    this.lampMat.color.setRGB(1, 0.72, 0.36).multiplyScalar(0.8 + night * 3.6 * fire);
    const pool = this.pools.material as THREE.MeshBasicMaterial;
    pool.opacity = night * 0.42 * fire;
    this.pools.visible = night > 0.03;
    for (const c of this.clouds) { c.x += dt * c.speed; if (c.x > 26) c.x = -26; const z = c.mesh.position.z; c.mesh.position.x = Math.abs(z) < 15 && Math.abs(c.x) < 15 ? Math.sign(c.x || 1) * 15 : c.x; }
    this.cloudMat.opacity = 0.93 - night * 0.2;
    this.boat.position.y += (Math.sin(t * 1.3) * 0.05 - 0.5 - this.boat.position.y) * Math.min(1, dt * 4);
    this.boat.rotation.z = Math.sin(t * 1.1) * 0.06; this.boat.rotation.x = Math.sin(t * 0.9 + 1) * 0.05;
  }
}
