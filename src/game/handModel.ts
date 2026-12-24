import * as THREE from 'three';
import type { Pt } from '../input/landmarks.ts';

/** Bones with radii in palm lengths. Extra palm bones fill the space between the fingers. */
const PARTS: [number, number, number, number][] = [
  [0, 1, 0.17, 0.17], [1, 2, 0.17, 0.135], [2, 3, 0.13, 0.115], [3, 4, 0.115, 0.095],
  [5, 6, 0.125, 0.108], [6, 7, 0.108, 0.098], [7, 8, 0.098, 0.082],
  [9, 10, 0.13, 0.112], [10, 11, 0.112, 0.1], [11, 12, 0.1, 0.084],
  [13, 14, 0.125, 0.106], [14, 15, 0.106, 0.096], [15, 16, 0.096, 0.08],
  [17, 18, 0.115, 0.094], [18, 19, 0.094, 0.085], [19, 20, 0.085, 0.072],
  [0, 5, 0.19, 0.15], [0, 9, 0.2, 0.15], [0, 13, 0.2, 0.15], [0, 17, 0.19, 0.14],
  [5, 9, 0.15, 0.15], [9, 13, 0.15, 0.15], [13, 17, 0.15, 0.14], [1, 5, 0.15, 0.13],
];

/** Capsule whose ends are moved in the vertex shader: the whole hand is one draw call. */
function capsuleGeometry() {
  const src = new THREE.CapsuleGeometry(1, 1, 6, 14);
  const g = new THREE.InstancedBufferGeometry();
  g.index = src.index;
  const pos = src.attributes.position;
  const end = new Float32Array(pos.count), dir = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    end[i] = y > 0 ? 1 : 0;
    dir.set([pos.getX(i), y - (y > 0 ? 0.5 : -0.5), pos.getZ(i)], i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(dir, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(dir, 3));
  g.setAttribute('end', new THREE.BufferAttribute(end, 1));
  g.instanceCount = PARTS.length;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  return g;
}

const SHAPE = /* glsl */ `
  vec3 axis = bonB - bonA;
  float len = max(length(axis), 1e-4);
  vec3 up = axis / len;
  vec3 side = normalize(abs(up.y) < 0.95 ? cross(up, vec3(0.,1.,0.)) : cross(up, vec3(1.,0.,0.)));
  mat3 basis = mat3(side, up, cross(side, up));
`;

function bendable<T extends THREE.Material>(material: T, grow: number): T {
  material.onBeforeCompile = (s) => {
    s.uniforms.grow = { value: grow };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float end; attribute vec3 bonA; attribute vec3 bonB; attribute vec2 rad; uniform float grow;')
      .replace('#include <beginnormal_vertex>', `${SHAPE}\nvec3 objectNormal = basis * normal;`)
      .replace('#include <begin_vertex>', `${material instanceof THREE.MeshBasicMaterial ? SHAPE : ''}
        vec3 transformed = mix(bonA, bonB, end) + basis * position * (mix(rad.x, rad.y, end) + grow);`);
  };
  material.customProgramCacheKey = () => `hand-${grow}`;
  return material;
}

/** A clay hand built from 21 points, plus its own flat shadow. Units are palm lengths. */
export class HandModel {
  group = new THREE.Group();
  shadow: THREE.Mesh;
  private a: THREE.InstancedBufferAttribute;
  private b: THREE.InstancedBufferAttribute;
  private skin: THREE.MeshStandardMaterial;

  constructor() {
    const g = capsuleGeometry();
    const n = PARTS.length;
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('bonA', this.a);
    g.setAttribute('bonB', this.b);
    g.setAttribute('rad', new THREE.InstancedBufferAttribute(new Float32Array(PARTS.flatMap((p) => [p[2], p[3]])), 2));

    this.skin = bendable(new THREE.MeshStandardMaterial({ color: 0xffc9a0, roughness: 0.62, emissive: 0x7a3418, emissiveIntensity: 0.22 }), 0);
    const outline = bendable(new THREE.MeshBasicMaterial({ color: 0x4a2333, side: THREE.BackSide }), 0.028);
    const body = new THREE.Mesh(g, this.skin), line = new THREE.Mesh(g, outline);
    // Stencil draws every shadow pixel once, so overlapping fingers do not get darker.
    const dark = bendable(new THREE.MeshBasicMaterial({
      color: 0x081428, transparent: true, opacity: 0.34, depthWrite: false,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
    }), 0.02);
    this.shadow = new THREE.Mesh(g, dark);
    for (const m of [body, line, this.shadow]) m.frustumCulled = false;
    this.group.add(line, body);
  }

  /** @param pts 21 points, x right, y up, z to the viewer */
  update(pts: Pt[]) {
    PARTS.forEach(([i, j], k) => {
      this.a.setXYZ(k, pts[i].x, pts[i].y, pts[i].z);
      this.b.setXYZ(k, pts[j].x, pts[j].y, pts[j].z);
    });
    this.a.needsUpdate = this.b.needsUpdate = true;
  }

  flash(v: number) { this.skin.emissiveIntensity = 0.22 + v; }
}
