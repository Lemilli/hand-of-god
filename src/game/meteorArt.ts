import * as THREE from 'three';
import { paintHand } from './handShape.ts';
import { seeded } from './waves.ts';

const NOISE = /* glsl */ `
  float hash(vec3 p) { p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
    return mix(mix(mix(hash(i), hash(i+vec3(1,0,0)), f.x), mix(hash(i+vec3(0,1,0)), hash(i+vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i+vec3(0,0,1)), hash(i+vec3(1,0,1)), f.x), mix(hash(i+vec3(0,1,1)), hash(i+vec3(1,1,1)), f.x), f.y), f.z); }
  float fbm(vec3 p) { return noise(p) * .55 + noise(p * 2.1) * .3 + noise(p * 4.3) * .15; }
`;

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const;

/** Rock with glowing cracks, a flame around it and a tail behind. Flies along its own -Y. */
export class MeteorBody {
  group = new THREE.Group();
  private rock = new THREE.Group();
  private fire: THREE.ShaderMaterial;
  private lava: THREE.MeshBasicMaterial;

  constructor(seed: number) {
    const r = seeded(seed), g = new THREE.IcosahedronGeometry(1, 3), p = g.attributes.position, v = new THREE.Vector3();
    // Plates of rock with deep gaps between them: the molten core shows through.
    const plates = Array.from({ length: 13 }, () => new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize());
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      const near = plates.map((q) => q.distanceTo(v)).sort((a, b) => a - b), gap = near[1] - near[0];
      const k = gap < 0.1 ? 0.8 : 0.98 + near[0] * 0.16;
      p.setXYZ(i, v.x * k, v.y * k, v.z * k);
    }
    g.computeVertexNormals();
    this.lava = new THREE.MeshBasicMaterial({ color: 0xff7a1c, toneMapped: false });
    this.rock.add(
      new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x40302f, roughness: 0.95, flatShading: true, emissive: 0x4a1004, emissiveIntensity: 0.55 })),
      new THREE.Mesh(new THREE.IcosahedronGeometry(0.88, 3), this.lava),
    );
    this.fire = new THREE.ShaderMaterial({
      ...additive, uniforms: { time: { value: r() * 50 }, heat: { value: 1 } },
      vertexShader: `varying vec3 p; varying float rim; void main() { p = position; vec4 m = modelViewMatrix * vec4(position, 1.); rim = abs(dot(normalize(normalMatrix * normal), normalize(-m.xyz))); gl_Position = projectionMatrix * m; }`,
      fragmentShader: `${NOISE} uniform float time, heat; varying vec3 p; varying float rim;
        void main() {
          // The tail starts at the rock (y 0) and ends far behind it (y 1).
          float back = clamp((p.y + .4) / 5.6, 0., 1.);
          float n = fbm(vec3(p.x * 2.2, p.y * 1.1 - time * 7., p.z * 2.2));
          float a = smoothstep(back * .9 + .1, back * .9 + .5, n + .14) * (1. - back) * smoothstep(.0, .5, rim);
          // In front of the rock only a thin glowing skin, so the rock itself stays visible.
          a *= mix(pow(1. - rim, 2.) * .9, 1., smoothstep(-.4, 1.1, p.y));
          vec3 c = mix(vec3(1., .13, .01), vec3(1., .46, .05), smoothstep(.1, .6, a));
          c = mix(c, vec3(1., .88, .5), smoothstep(.55, .95, a));
          gl_FragColor = vec4(c * a * .95 * heat, 1.);
          #include <colorspace_fragment>
        }`,
    });
    for (const [w, len] of [[1.28, 5.6], [1.75, 4.2]]) {
      const flame = new THREE.SphereGeometry(1, 28, 26), q = flame.attributes.position;
      for (let i = 0; i < q.count; i++) {
        const y = q.getY(i), k = y > 0 ? y * len : y, thin = y > 0 ? 1 - y * 0.35 : 1;
        q.setXYZ(i, q.getX(i) * w * thin, k * (y > 0 ? 1 : w), q.getZ(i) * w * thin);
      }
      flame.computeVertexNormals();
      this.group.add(new THREE.Mesh(flame, this.fire));
    }
    this.group.add(this.rock);
  }

  update(dt: number, heat = 1) {
    this.fire.uniforms.time.value += dt;
    this.fire.uniforms.heat.value = heat;
    this.rock.rotation.x += dt * 2.3;
    this.rock.rotation.z += dt * 1.4;
    this.lava.color.setRGB(1.25 + Math.random() * 0.25, 0.36 + Math.random() * 0.1, 0.04);
  }

  /** @param dir unit vector of flight */
  aim(dir: THREE.Vector3) { this.group.quaternion.setFromUnitVectors(DOWN, dir); }

  dispose() { this.group.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } }); }
}
const DOWN = new THREE.Vector3(0, -1, 0);

/** Warning circle on the ground: fills up until the hit, turns gold while a shield covers it. */
export class TargetMark {
  mesh: THREE.Mesh;
  private u = { time: { value: 0 }, fill: { value: 0 }, safe: { value: 0 }, alpha: { value: 0 } };

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      ...additive, blending: THREE.NormalBlending, depthTest: false, uniforms: this.u,
      vertexShader: 'varying vec2 p; void main() { p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: /* glsl */ `
        uniform float time, fill, safe, alpha; varying vec2 p;
        float band(float r, float at, float w) { return smoothstep(at - w, at - w * .5, r) * (1. - smoothstep(at + w * .5, at + w, r)); }
        void main() {
          float r = length(p), a = atan(p.y, p.x);
          if (r > 1.) discard;
          float dash = smoothstep(.3, .36, abs(fract(a * 16. / 6.2832 + time * .35) - .5) * 1.0 + .06);
          float ring = band(r, .93, .06), inner = band(r, .8, .035) * dash;
          // The disc grows to the ring: when they meet, it hits.
          float disc = (1. - smoothstep(fill * .9 - .03, fill * .9, r)) * .34, edge = band(r, fill * .9, .03);
          float cross = max(band(abs(p.x), 0., .025) , band(abs(p.y), 0., .025)) * step(.86, r) * step(r, 1.);
          float blink = .75 + .25 * sin(time * (6. + fill * 16.));
          vec3 c = mix(vec3(1., .2, .1), vec3(1., .82, .3), safe);
          gl_FragColor = vec4(c, clamp((ring + inner * .7 + edge * .9 + cross) * blink + disc, 0., 1.) * alpha);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.renderOrder = 5;
  }

  update(dt: number, fill: number, safe: boolean, alpha: number) {
    this.u.time.value += dt;
    this.u.fill.value = fill;
    this.u.safe.value += ((safe ? 1 : 0) - this.u.safe.value) * Math.min(1, dt * 12);
    this.u.alpha.value = alpha;
  }
}

/** Half sphere of light under the palm: honeycomb, bright rim, ripples where something hits it. */
export class ShieldDome {
  mesh: THREE.Mesh;
  power = 0;
  private want = 0;
  private lock = 0;
  private radius = 2.7;
  private u = {
    time: { value: 0 }, power: { value: 0 }, lock: { value: 0 }, strain: { value: 0 }, level: { value: 0 }, charge: { value: 0 },
    hit: { value: new THREE.Vector3(0, 1, 0) }, age: { value: 9 },
  };

  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 56, 28, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.ShaderMaterial({
      ...additive, blending: THREE.NormalBlending, uniforms: this.u,
      vertexShader: 'varying vec3 p; varying float rim; void main() { p = position; vec4 m = modelViewMatrix * vec4(position, 1.); rim = 1. - abs(dot(normalize(normalMatrix * normal), normalize(-m.xyz))); gl_Position = projectionMatrix * m; }',
      fragmentShader: /* glsl */ `
        uniform float time, power, lock, strain, age, level, charge; uniform vec3 hit; varying vec3 p; varying float rim;
        // Distance to the nearest honeycomb wall.
        float hex(vec2 q) { const vec2 s = vec2(1., 1.7320508); vec4 c = floor(vec4(q, q - vec2(.5, 1.)) / s.xyxy) + .5;
          vec4 h = vec4(q - c.xy * s, q - (c.zw + .5) * s); vec2 g = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? h.xy : h.zw; g = abs(g);
          return .5 - max(dot(g, s * .5), g.x); }
        void main() {
          vec2 flat2 = p.xz / (1.05 + p.y) * 5.5;
          float wall = 1. - smoothstep(.0, .07, hex(flat2));
          float grow = smoothstep(1. - power * 1.25, 1.12 - power * 1.25, p.y);
          float d = distance(p, hit), wave = exp(-abs(d - age * 2.6) * 7.) * exp(-age * 2.4), spot = exp(-d * 5.) * exp(-age * 5.);
          float scan = .5 + .5 * sin(p.y * 16. - time * 4.);
          vec3 cold = vec3(.3, .8, 1.), gold = vec3(1., .7, .16), c = mix(cold, gold, lock);
          // The shield grows hotter with every push: blue glass, gold, then white light.
          if (level > 0.) c = mix(mix(cold, gold, clamp(level, 0., 1.)), vec3(1., .93, .74), clamp(level - 1., 0., 1.) * .7);
          c = mix(c, vec3(1., .28, .1), smoothstep(.45, 1., strain) * (.55 + .45 * sin(time * 17.)) * .8);
          float glint = pow(max(0., dot(normalize(p), normalize(vec3(-.45, .8, -.35)))), 26.) * .75;
          float a = pow(rim, 2.4) * .8 + wall * (.42 + wave * .6 + lock * .2) * (.35 + rim * .9) + scan * .04 + .09 + glint;
          a += (1. - smoothstep(.0, .05, p.y)) * .75 + wave * .7 + spot + charge * (.12 + wall * .35) * (.7 + .3 * sin(time * 22. - p.y * 14.));
          // Walls and ripples burn towards white, the rest stays coloured glass.
          c = mix(c, vec3(1., .97, .86), clamp(wall * .45 + wave * .9 + spot * 1.5 + glint, 0., 1.));
          gl_FragColor = vec4(c, clamp(a, 0., .92) * power * grow);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.renderOrder = 7;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  set(on: number, lock: boolean, radius: number) { this.want = on; this.radius = radius; this.lock = lock ? 1 : 0; }
  /** @param strain 0..1 how close it is to breaking, @param level 0..3 how far it has grown, @param charge 0..1 wind-up */
  fight(strain: number, level: number, charge: number) {
    this.u.strain.value = strain;
    this.u.level.value += (level - this.u.level.value) * 0.12;
    this.u.charge.value += (charge - this.u.charge.value) * 0.3;
  }

  strike(from: THREE.Vector3) {
    this.u.hit.value.copy(from).sub(this.mesh.position).setY(Math.max(0.1, from.y - this.mesh.position.y)).normalize();
    this.u.age.value = 0;
  }

  update(dt: number, x: number, z: number) {
    this.power += (this.want - this.power) * Math.min(1, dt * (this.want > this.power ? 11 : 7));
    this.u.time.value += dt;
    this.u.age.value += dt;
    this.u.power.value = this.power;
    this.u.lock.value += (this.lock - this.u.lock.value) * Math.min(1, dt * 10);
    this.mesh.visible = this.power > 0.02;
    this.mesh.position.set(x, 0.05, z);
    const bounce = 1 + Math.exp(-this.u.age.value * 9) * Math.sin(this.u.age.value * 38) * -0.09;
    this.mesh.scale.set(this.radius / Math.sqrt(bounce), this.radius * bounce, this.radius / Math.sqrt(bounce));
  }
}

/** Lightning between two shields. */
export class Arc {
  mesh: THREE.Mesh;
  private u = { time: { value: 0 }, power: { value: 0 }, len: { value: 1 } };
  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      ...additive, side: THREE.DoubleSide, depthTest: false, uniforms: this.u,
      vertexShader: 'varying vec2 p; void main() { p = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `${NOISE} uniform float time, power, len; varying vec2 p;
        void main() {
          float a = 0.;
          for (int i = 0; i < 3; i++) {
            float k = float(i), bend = (noise(vec3(p.x * len * 1.3, time * 9. + k * 7., k)) - .5) * .8 + (noise(vec3(p.x * len * 4., time * 17., k * 3.)) - .5) * .3;
            a += .012 / (abs(p.y - .5 - bend * sin(p.x * 3.1416)) + .006);
          }
          gl_FragColor = vec4(vec3(1., .78, .35) * min(a, 2.) * power, 1.);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.visible = false;
    this.mesh.renderOrder = 8;
    scene.add(this.mesh);
  }
  update(dt: number, on: boolean, a: THREE.Vector3, b: THREE.Vector3, camera: THREE.Camera) {
    this.u.time.value += dt;
    this.u.power.value += ((on ? 1 : 0) - this.u.power.value) * Math.min(1, dt * 12);
    this.mesh.visible = this.u.power.value > 0.02;
    if (!this.mesh.visible || !on) return;
    const len = a.distanceTo(b), x = b.clone().sub(a).normalize(), view = camera.getWorldDirection(new THREE.Vector3()).negate();
    const y = view.clone().cross(x).normalize(), z = x.clone().cross(y);
    this.u.len.value = len;
    this.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    this.mesh.position.copy(a).lerp(b, 0.5);
    this.mesh.scale.set(len, 3, 1);
  }
}

/** Burnt ground that fades away. */
export class Scorches {
  private pool: { mesh: THREE.Mesh; life: number }[] = [];
  constructor(scene: THREE.Scene) {
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, uniforms: { life: { value: 0 }, seed: { value: i * 3.7 } },
        vertexShader: 'varying vec2 p; void main() { p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `${NOISE} uniform float life, seed; varying vec2 p;
          void main() {
            float r = length(p) + (fbm(vec3(p * 4., seed)) - .5) * .5, a = (1. - smoothstep(.25, .85, r)) * .8;
            float ember = smoothstep(.55, .75, fbm(vec3(p * 7., seed + life * 1.5))) * smoothstep(.72, 1., life) * (1. - smoothstep(.3, .75, r));
            gl_FragColor = vec4(mix(vec3(.07, .05, .06), vec3(1., .4, .08), ember), a * smoothstep(0., .3, life));
          }`,
      }));
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, life: 0 });
    }
  }
  add(x: number, z: number, r: number) {
    const s = this.pool.reduce((a, b) => (a.life < b.life ? a : b));
    s.life = 1;
    s.mesh.position.set(x, 0.04, z);
    s.mesh.scale.setScalar(r);
  }
  clear() { for (const s of this.pool) s.life = 0; }
  update(dt: number) {
    for (const s of this.pool) {
      s.life = Math.max(0, s.life - dt / 14);
      s.mesh.visible = s.life > 0;
      (s.mesh.material as THREE.ShaderMaterial).uniforms.life.value = s.life;
    }
  }
}

/**
 * Two glowing palms at the sides of a giant: here is where the hands go. An empty one calls,
 * a taken one turns gold and calms down.
 */
export class HandSpots {
  private spots: { mesh: THREE.Mesh; u: Record<string, THREE.IUniform>; taken: number; call: number }[];
  private alpha = 0;
  constructor(scene: THREE.Scene) {
    this.spots = [true, false].map((left) => {
      const canvas = document.createElement('canvas');
      // Red is the border, green is the inside.
      paintHand(canvas, left, '#00ff00', '#ff0000', 20);
      const u = { map: { value: new THREE.CanvasTexture(canvas) }, time: { value: 0 }, taken: { value: 0 }, call: { value: 0 }, alpha: { value: 0 } };
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, depthTest: false, toneMapped: false, uniforms: u,
        vertexShader: 'varying vec2 q; void main() { q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `uniform sampler2D map; uniform float time, taken, call, alpha; varying vec2 q;
          void main() {
            vec4 t = texture2D(map, q);
            float line = t.r * t.a, body = t.g * t.a, beat = .5 + .5 * sin(time * 8.);
            // A band of light runs up the empty hand.
            float run = smoothstep(.75, 1., fract(q.y * 1.2 - time * .9)) * (1. - taken);
            vec3 empty = mix(vec3(1., .22, .1), vec3(1., .5, .1), beat * call), gold = vec3(1., .8, .25);
            vec3 c = mix(mix(empty, vec3(1.), line), mix(gold, vec3(1., .97, .8), line), taken);
            float a = line * mix(.95, .8, taken) + body * mix(.34 + call * (.28 + .3 * beat) + run * .3, .22, taken);
            gl_FragColor = vec4(c, clamp(a, 0., 1.) * alpha);
            #include <colorspace_fragment>
          }`,
      }));
      mesh.renderOrder = 9;
      mesh.visible = false;
      scene.add(mesh);
      return { mesh, u, taken: 0, call: 0 };
    });
  }
  /** @param taken left and right @param call the other hand is already there, only this one is missing */
  update(dt: number, on: boolean, x: number, z: number, taken: boolean[], call: boolean, camera: THREE.Camera, single = false) {
    this.alpha += ((on ? 1 : 0) - this.alpha) * Math.min(1, dt * 8);
    this.spots.forEach((s, i) => {
      const u = s.u, wants = call && !taken[i];
      u.time.value += dt;
      u.taken.value += ((taken[i] ? 1 : 0) - u.taken.value) * Math.min(1, dt * 14);
      s.call += ((wants ? 1 : 0) - s.call) * Math.min(1, dt * 8);
      u.call.value = s.call;
      // The real hand lies on top of a taken one, so only its edge has to stay.
      u.alpha.value = this.alpha * (1 - u.taken.value * 0.7);
      // On a phone one hand holds the phone, so there is one place, in the middle.
      s.mesh.visible = this.alpha > 0.02 && !(single && i === 0);
      if (on) s.mesh.position.set(x + (single ? 0 : (i ? 1 : -1) * 3.1), 1.6, z + 1.5);
      s.mesh.quaternion.copy(camera.quaternion);
      s.mesh.scale.setScalar(5 * (1 + s.call * (0.1 + 0.1 * Math.sin(u.time.value * 8))));
    });
  }
}

/** Ground splitting under the weight of the giant: glowing cracks that grow with the danger. */
export class Cracks {
  mesh: THREE.Mesh;
  private u = { time: { value: 0 }, grow: { value: 0 }, alpha: { value: 0 } };
  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, uniforms: this.u,
      vertexShader: 'varying vec2 p; void main() { p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `${NOISE} uniform float time, grow, alpha; varying vec2 p;
        void main() {
          float r = length(p), a = atan(p.y, p.x) + (noise(vec3(p * 3.2, 1.)) - .5) * 1.5 * r + (noise(vec3(p * 9., 4.)) - .5) * .35;
          // Eleven crooked rays that get thinner outwards, and rings that join them.
          float ray = abs(fract(a * 11. / 6.2832) - .5) * 6.2832 / 11. * r, w = .03 * (1.1 - r);
          float ring = abs(fract(r * 3.1 + noise(vec3(p * 5., 9.)) * .55) - .5) / 3.1, side = step(.52, noise(vec3(p * 4.2, 7.)));
          float line = max(1. - smoothstep(w * .5, w, ray), (1. - smoothstep(.006, .014, ring)) * side);
          line *= 1. - smoothstep(grow * .95, grow, r);
          float glow = max(0., 1. - ray / (w * 6. + .001)) * (1. - smoothstep(grow * .7, grow, r)) * .3;
          float hot = .7 + .3 * sin(time * 9. - r * 14.);
          vec3 c = mix(vec3(1., .25, .03), vec3(1., .82, .4), line * hot);
          gl_FragColor = vec4(c, clamp(line * .95 + glow, 0., 1.) * alpha);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.visible = false;
    this.mesh.renderOrder = 4;
    scene.add(this.mesh);
  }
  update(dt: number, x: number, z: number, size: number, on: boolean, grow: number) {
    this.u.time.value += dt;
    this.u.alpha.value += ((on ? 1 : 0) - this.u.alpha.value) * Math.min(1, dt * (on ? 8 : 1.6));
    if (on) { this.u.grow.value += (0.35 + grow * 0.65 - this.u.grow.value) * Math.min(1, dt * 4); this.mesh.position.set(x, 0.055, z); this.mesh.scale.setScalar(size); }
    else if (this.u.alpha.value < 0.02) this.u.grow.value = 0;
    this.mesh.visible = this.u.alpha.value > 0.02;
  }
}

/** A bright column of light from the ground into space: the way the giant leaves. */
export class Beam {
  private mesh: THREE.Mesh;
  private u = { time: { value: 0 }, life: { value: 0 } };
  constructor(scene: THREE.Scene) {
    this.mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0), new THREE.ShaderMaterial({
      ...additive, side: THREE.DoubleSide, depthTest: false, uniforms: this.u,
      vertexShader: 'varying vec2 q; varying float rim; void main() { q = uv; vec4 m = modelViewMatrix * vec4(position, 1.); rim = abs(dot(normalize(normalMatrix * normal), normalize(-m.xyz))); gl_Position = projectionMatrix * m; }',
      fragmentShader: `${NOISE} uniform float time, life; varying vec2 q; varying float rim;
        void main() {
          float n = fbm(vec3(q.x * 14., q.y * 5. - time * 9., 2.)), a = pow(rim, 1.6) * (.45 + n * .8) * life * (1. - q.y * .7);
          gl_FragColor = vec4(mix(vec3(1., .55, .12), vec3(1., .97, .85), rim * life) * a, 1.);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  fire(x: number, z: number) { this.mesh.position.set(x, 0, z); this.u.life.value = 1; }
  update(dt: number) {
    this.u.time.value += dt;
    this.u.life.value = Math.max(0, this.u.life.value - dt / 1.1);
    const k = this.u.life.value;
    this.mesh.visible = k > 0.01;
    this.mesh.scale.set(1.2 + k * 2.6, 60, 1.2 + k * 2.6);
  }
}
