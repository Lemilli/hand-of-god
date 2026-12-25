import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type V3 = [number, number, number];
export interface Place { at?: V3; rot?: V3; scale?: V3 | number }

/** Colours a shape and moves it, so many shapes can be merged into one mesh. */
export function piece(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, { at = [0, 0, 0], rot = [0, 0, 0], scale = 1 }: Place = {}, shade = 0) {
  const out = g.index ? g.toNonIndexed() : g.clone();
  out.deleteAttribute('uv');
  const s: V3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
  out.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...s)));
  const n = out.attributes.position.count, col = new Float32Array(n * 3), c = new THREE.Color(color);
  for (let i = 0; i < n; i += 3) {
    const k = 1 + (Math.random() - 0.5) * shade;
    for (let j = 0; j < 3; j++) col.set([c.r * k, c.g * k, c.b * k], (i + j) * 3);
  }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

export const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts)!;

export const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
export const ball = (r: number, detail = 14) => new THREE.SphereGeometry(r, detail, Math.max(6, Math.round(detail * 0.7)));
export const pill = (r: number, h: number) => new THREE.CapsuleGeometry(r, h, 4, 10);
export const cone = (r: number, h: number, n = 8) => new THREE.ConeGeometry(r, h, n);
export const tube = (a: number, b: number, h: number, n = 10) => new THREE.CylinderGeometry(a, b, h, n);

/** Gable roof: a triangle prism, ridge along x. */
export function gable(w: number, h: number, d: number) {
  const shape = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
  return new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2);
}

export const painted = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, flatShading: false });
/** A thin edge of light, so small figures stay readable in the dark. */
painted.onBeforeCompile = (s) => {
  s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', `
    float edge = pow(1. - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.6);
    totalEmissiveRadiance += (vColor.rgb * .9 + vec3(.12, .14, .2)) * edge * .85 + vColor.rgb * .07;`);
};
/** Eyes that glow at night. */
export const shining = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3 });
export const eyeGlow = { value: 0 };
shining.onBeforeCompile = (s) => {
  s.uniforms.glow = eyeGlow;
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float glow;')
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * vColor.rgb * (.15 + glow * 1.5);');
};
export const paintedFlat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });

/** White dot that fades to nothing: for glows and sparks. */
export function softDisc() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
