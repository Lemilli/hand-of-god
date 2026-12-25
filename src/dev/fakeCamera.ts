import * as THREE from 'three';
import { HandModel } from '../game/handModel.ts';
import { poseHand } from '../input/syntheticHand.ts';

export interface FakePose {
  fist: number; pinch: number; x: number; y: number; size: number; roll: number; left: boolean;
  /** 1 is a well lit room. */
  light: number;
  /** Sensor noise, 0..1. */
  noise: number;
  visible: boolean;
  others?: number;
  /** Palm leaning to the camera, radians. */
  tilt?: number;
  /** Turned around the forearm, radians. 1.57 shows the edge of the hand. */
  turn?: number;
  /** Show a second, mirrored hand on the other side of the picture. */
  second?: boolean;
}

/**
 * A drawn hand pretending to be a webcam. It checks the whole path from video to gesture
 * without a person. It says nothing about how well real hands are recognised.
 */
export class FakeCamera {
  canvas = document.createElement('canvas');
  pose: FakePose = { fist: 0, pinch: 0, x: 0.5, y: 0.5, size: 0.26, roll: 0, left: false, light: 1, noise: 0, visible: true };
  private ctx: CanvasRenderingContext2D;
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-2 / 3, 2 / 3, 0.5, -0.5, -5, 5);
  private hand = new HandModel();
  private grain: HTMLCanvasElement;
  private pivot = new THREE.Group();

  constructor() {
    this.canvas.width = 640; this.canvas.height = 480;
    this.ctx = this.canvas.getContext('2d')!;
    this.gl = new THREE.WebGLRenderer({ antialias: true });
    this.gl.setSize(640, 480, false);
    this.scene.background = new THREE.Color(0x7d8791);
    const key = new THREE.DirectionalLight(0xfff2e0, 2.6);
    key.position.set(1.5, 2, 2.5);
    this.scene.add(key, new THREE.HemisphereLight(0xdfe8ff, 0x8a6f5e, 1.3), this.pivot);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.27, 1.6, 6, 18), new THREE.MeshStandardMaterial({ color: 0xf2b48c, roughness: 0.7 }));
    arm.position.set(0, -0.95, 0.02);
    this.pivot.add(this.hand.group, arm);
    this.grain = document.createElement('canvas');
    this.grain.width = this.grain.height = 256;
    const g = this.grain.getContext('2d')!, img = g.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      img.data[i] = Math.random() * 255; img.data[i + 1] = Math.random() * 255; img.data[i + 2] = Math.random() * 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.draw();
  }

  draw() {
    const p = this.pose, c = this.ctx;
    this.hand.update(poseHand(p).map((q) => ({ x: p.left ? -q.x : q.x, y: -q.y, z: -q.z })));
    this.pivot.visible = p.visible;
    this.pivot.scale.setScalar(p.size);
    this.pivot.rotation.set(p.tilt ?? 0, p.turn ?? 0, -p.roll);
    this.pivot.position.set((p.x - 0.5) * (4 / 3) - Math.sin(p.roll) * 0.75 * p.size, 0.5 - p.y - Math.cos(p.roll) * 0.75 * p.size, 0);
    this.gl.autoClear = true;
    this.gl.render(this.scene, this.cam);
    if (p.second) {
      // The same hand once more, mirrored to the other half.
      this.hand.update(poseHand(p).map((q) => ({ x: p.left ? q.x : -q.x, y: -q.y, z: -q.z })));
      this.pivot.position.x *= -1;
      this.gl.autoClear = false;
      const bg = this.scene.background;
      this.scene.background = null;
      this.gl.render(this.scene, this.cam);
      this.scene.background = bg;
    }
    c.globalCompositeOperation = 'copy'; c.globalAlpha = 1;
    c.drawImage(this.gl.domElement, 0, 0);
    if (p.light < 1) {
      c.globalCompositeOperation = 'multiply';
      const v = Math.round(p.light * 255);
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(0, 0, 640, 480);
    }
    if (p.noise > 0) {
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = p.noise;
      const ox = Math.random() * 256, oy = Math.random() * 256;
      for (let y = -oy; y < 480; y += 256) for (let x = -ox; x < 640; x += 256) c.drawImage(this.grain, x, y);
    }
  }

  stream(): MediaStream {
    const tick = () => { this.draw(); setTimeout(tick, 1000 / 30); };
    tick();
    return this.canvas.captureStream(30);
  }
}
