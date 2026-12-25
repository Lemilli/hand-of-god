import * as THREE from 'three';
import { drawDemoHand } from '../ui/demoHand.ts';
import { merge, piece } from './shapes.ts';
import type { SpecialKind } from './waves.ts';

/** Shared clock of the glowing skins. */
export const skinTime = { value: 0 };

/** A crown of crystals over the back and the head. The colours go from deep violet to bright cyan at the tips. */
export function gems() {
  const spikes: [number, number, number, number, number][] = [
    // tilt from up, turn (0 is the front), length, thickness, height of the root
    [0.08, 3.1, 0.86, 0.21, 0.9], [0.5, 0.9, 0.62, 0.17, 0.92], [0.5, -0.9, 0.66, 0.17, 0.92], [0.62, 2.5, 0.74, 0.19, 0.84], [0.62, -2.5, 0.7, 0.19, 0.84],
    [0.95, 1.6, 0.58, 0.16, 0.82], [0.95, -1.6, 0.6, 0.16, 0.82], [1, 3.14, 0.66, 0.18, 0.66], [1.2, 2.2, 0.56, 0.16, 0.5], [1.2, -2.2, 0.56, 0.16, 0.5], [1.35, 3.14, 0.5, 0.16, 0.38],
    [1.15, 1.35, 0.4, 0.13, 0.52], [1.15, -1.35, 0.4, 0.13, 0.52],
  ];
  const root = new THREE.Color(0x8a3cff), tip = new THREE.Color(0x7df2ff), c = new THREE.Color();
  return merge(spikes.map(([tilt, turn, len, w, y]) => {
    // A six-sided crystal: a column with a pointed end.
    const g = new THREE.CylinderGeometry(w * 0.86, w * 0.62, len * 0.68, 6, 1).translate(0, len * 0.34, 0), top = new THREE.ConeGeometry(w * 0.86, len * 0.32, 6).translate(0, len * 0.84, 0);
    const shape = merge([piece(g, 0xffffff), piece(top, 0xffffff)]), p = shape.attributes.position, col = shape.attributes.color;
    for (let i = 0; i < p.count; i++) { const k = THREE.MathUtils.clamp(p.getY(i) / len, 0, 1); c.copy(root).lerp(tip, k * k); col.setXYZ(i, c.r, c.g, c.b); }
    shape.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt * Math.cos(turn), 0, -tilt * Math.sin(turn))));
    return shape.translate(Math.sin(turn) * Math.sin(tilt) * 0.2, y - 0.02, Math.cos(turn) * Math.sin(tilt) * 0.2 - 0.02);
  }));
}

/** Facets that catch the light one after another. */
export const gemMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.12, metalness: 0.15 });
gemMat.onBeforeCompile = (s) => {
  s.uniforms.time = skinTime;
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float time;')
    .replace('#include <emissivemap_fragment>', `
      vec3 eye = normalize(vViewPosition);
      float edge = pow(1. - abs(dot(normal, eye)), 2.);
      float glint = pow(max(0., sin(dot(normal, vec3(7., 11., 5.)) + time * 1.7)), 24.);
      totalEmissiveRadiance += vColor.rgb * (.75 + edge * 1.5) + vec3(.75, .95, 1.) * glint * 2.2;`);
};

/** A hot glow around the bomb, beating like a heart. */
export const bombSkin = () => new THREE.SphereGeometry(0.47, 24, 18).translate(0, 0.6, 0);
export const bombMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending, uniforms: { time: skinTime },
  vertexShader: 'varying vec3 n; varying vec3 e; varying vec3 p; void main() { p = position; vec4 v = modelViewMatrix * vec4(position, 1.); n = normalize(normalMatrix * normal); e = normalize(-v.xyz); gl_Position = projectionMatrix * v; }',
  fragmentShader: `uniform float time; varying vec3 n, e, p;
    void main() {
      float rim = pow(1. - abs(dot(n, e)), 1.6), beat = .55 + .45 * pow(.5 + .5 * sin(time * 7.), 3.);
      // Glowing seams, as if it could burst any moment.
      float seam = smoothstep(.035, .0, abs(sin(p.x * 7. + sin(p.y * 9.) * 1.3) * .12)) * .55 + smoothstep(.03, .0, abs(sin(p.y * 8. + sin(p.z * 8.) * 1.5) * .12)) * .4;
      gl_FragColor = vec4(mix(vec3(1., .16, .03), vec3(1., .6, .15), rim * beat) * (rim * 1.7 + seam) * (.5 + beat), 1.);
      #include <colorspace_fragment>
    }`,
});

export function jellySkin() {
  const g = new THREE.SphereGeometry(0.5, 28, 20), p = g.attributes.position;
  // A gumdrop: flat and wide at the bottom.
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = y < 0 ? 0.62 : 1.12; p.setXYZ(i, p.getX(i) * (y < 0 ? 1.08 : 1), y * k, p.getZ(i) * (y < 0 ? 1.08 : 1)); }
  g.computeVertexNormals();
  return g.translate(0, 0.33, 0);
}

export const jellyMat = new THREE.MeshStandardMaterial({ color: 0x12c98f, transparent: true, depthWrite: false, roughness: 0.16 });
jellyMat.onBeforeCompile = (s) => {
  s.uniforms.time = skinTime;
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float time;')
    .replace('#include <emissivemap_fragment>', `
      float rim = pow(1. - abs(dot(normalize(vNormal), normalize(vViewPosition))), 1.7);
      totalEmissiveRadiance += mix(vec3(0., .2, .13), vec3(.12, 1., .62), rim) * (.6 + rim * .8);
      diffuseColor.a = .56 + rim * .4;`);
};

/** Pieces of the shell flying around. */
export const SHARDS = [0x8ff4ff, 0xb9a2ff, 0x5a7bff, 0xffffff];
export const DROPS = [0x59f0c0, 0xc8fff0, 0x1fae90];

/** What to do with it, drawn: a little hand in a white bubble. */
const signs = new Map<SpecialKind, THREE.SpriteMaterial>();
export const POSE: Record<SpecialKind, { fist: number; pinch: number }> = { bomb: { fist: 0, pinch: 1 }, crystal: { fist: 0, pinch: 0 }, jelly: { fist: 1, pinch: 0 } };
export function signFor(kind: SpecialKind) {
  let m = signs.get(kind);
  if (!m) {
    const c = document.createElement('canvas'), hand = document.createElement('canvas');
    c.width = c.height = 256;
    drawDemoHand(hand, { ...POSE[kind], x: 0.5, y: 0.5, size: kind === 'jelly' ? 0.34 : 0.27, roll: 0, tilt: 0 }, false);
    const g = c.getContext('2d')!, back = { bomb: '#ffcf4a', crystal: '#8fdcff', jelly: '#7df0c0' }[kind];
    g.fillStyle = '#1d2340'; g.beginPath(); g.arc(128, 116, 112, 0, 7); g.fill(); g.beginPath(); g.moveTo(98, 212); g.lineTo(158, 212); g.lineTo(128, 254); g.fill();
    g.fillStyle = back; g.beginPath(); g.arc(128, 116, 100, 0, 7); g.fill();
    g.drawImage(hand, 24, kind === 'jelly' ? 4 : 14, 208, 208);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    m = new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, toneMapped: false, transparent: true });
    signs.set(kind, m);
  }
  return m;
}

