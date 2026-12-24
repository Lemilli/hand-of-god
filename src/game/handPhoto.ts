import * as THREE from 'three';
import { BONES, type Pt } from '../input/landmarks.ts';

const RADII = BONES.map(([a, b]) => (a === 0 || b === 17 || (a > 4 && b % 4 === 1) ? 0.17 : b <= 4 ? 0.135 : 0.115));

/**
 * The player's real hand, cut out of the camera picture. There is no segmentation model:
 * the mask is a soft shape around the 21 points, and its border is refined by skin colour.
 */
export class HandPhoto {
  mesh: THREE.Mesh;
  private texture = new THREE.Texture();
  private u: Record<string, THREE.IUniform>;
  private bitmap: ImageBitmap | null = null;

  constructor() {
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.flipY = false;
    this.u = {
      map: { value: this.texture },
      pts: { value: Array.from({ length: 21 }, () => new THREE.Vector2()) },
      rect: { value: new THREE.Vector4(0, 0, 1, 1) },
      tint: { value: new THREE.Color(1, 1, 1) },
      glow: { value: 0 },
    };
    const caps = BONES.map(([a, b], i) => `d = min(d, cap(p, pts[${a}], pts[${b}]) - ${RADII[i].toFixed(3)});`).join('\n');
    const taps = [0, 5, 9, 13, 17, 6, 10, 2].map((i) => `c += texture2D(map, toUv(pts[${i}])).rgb;`).join('\n');
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, depthTest: false,
      vertexShader: /* glsl */ `
        varying vec2 p;
        void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D map; uniform vec2 pts[21]; uniform vec4 rect; uniform vec3 tint; uniform float glow;
        varying vec2 p;
        float cap(vec2 q, vec2 a, vec2 b) {
          vec2 pa = q - a, ba = b - a;
          return length(pa - ba * clamp(dot(pa, ba) / max(dot(ba, ba), 1e-5), 0., 1.));
        }
        // rect: x at left, y at top, width (negative when mirrored), height, in palm lengths
        vec2 toUv(vec2 q) { return vec2((q.x - rect.x) / rect.z, (rect.y - q.y) / rect.w); }
        vec2 chroma(vec3 c) { float s = c.r + c.g + c.b + .04; return vec2(c.r, c.b) / s; }
        void main() {
          float d = 1e3;
          ${caps}
          // Fill the palm between the bones.
          d = min(d, cap(p, mix(pts[0], pts[5], .3), pts[9]) - .24);
          d = min(d, cap(p, mix(pts[0], pts[17], .3), pts[13]) - .24);
          if (d > .13) discard;
          vec2 uv = toUv(p);
          vec4 t = texture2D(map, clamp(uv, 0., 1.));
          vec3 c = vec3(0.);
          ${taps}
          c /= 8.;
          // Sure inside; near the border keep only pixels that look like this hand's skin.
          float same = 1. - smoothstep(.035, .1, distance(chroma(t.rgb), chroma(c)));
          float light = dot(t.rgb, vec3(.33)), skin = dot(c, vec3(.33));
          same *= smoothstep(.12, .4, light / max(skin, .02));
          float a = max(1. - smoothstep(-.06, -.02, d), same * (1. - smoothstep(.0, .06, d)));
          // Fade out below the wrist, the cloud covers the cut.
          vec2 down = normalize(pts[0] - pts[9]);
          a *= 1. - smoothstep(.02, .3, dot(p - pts[0], down));
          if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1. || t.a < .5) a = 0.;
          // Lift the camera picture a little, it is usually dull next to a cartoon world.
          vec3 col = mix(vec3(dot(t.rgb, vec3(.3, .59, .11))), t.rgb, 1.15) * tint * (1. + glow);
          // Pull very dark or very bright skin part of the way to a normal exposure.
          col *= mix(1., clamp(.4 / max(skin, .02), .8, 2.2), .6);
          // White sticker border, touching the hand wherever the refined edge ends.
          float rim = (1. - smoothstep(.045, .065, d)) * (1. - a);
          rim *= 1. - smoothstep(-.1, .2, dot(p - pts[0], down));
          gl_FragColor = vec4(mix(col, vec3(1., .97, .88), rim), max(a, rim));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.mesh.frustumCulled = false;
  }

  setImage(b: ImageBitmap) {
    // A texture keeps its size on the GPU: a new bitmap has the same 320x320, so it can be reused.
    this.bitmap?.close();
    this.bitmap = b;
    this.texture.image = b;
    this.texture.needsUpdate = true;
  }

  /** @param rect left, top, width (negative when mirrored), height in palm lengths, y up */
  update(pts: Pt[], rect: [number, number, number, number]) {
    (this.u.pts.value as THREE.Vector2[]).forEach((v, i) => v.set(pts[i].x, pts[i].y));
    (this.u.rect.value as THREE.Vector4).set(...rect);
    const [x, y, w, h] = rect;
    const pos = (this.mesh.geometry as THREE.PlaneGeometry).attributes.position;
    const x0 = Math.min(x, x + w), x1 = Math.max(x, x + w);
    pos.setXYZ(0, x0, y, 0); pos.setXYZ(1, x1, y, 0); pos.setXYZ(2, x0, y - h, 0); pos.setXYZ(3, x1, y - h, 0);
    pos.needsUpdate = true;
  }

  setLook(tint: THREE.Color, glow: number) { (this.u.tint.value as THREE.Color).copy(tint); this.u.glow.value = glow; }
}
