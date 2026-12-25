import * as THREE from 'three';

const quad = new THREE.PlaneGeometry(2, 2);
const vertexShader = 'varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const MIPS = 5;

/**
 * The final picture: soft glow around everything bright, a miniature blur at the top and the bottom,
 * and gentle colour. The world is drawn into a float image first, so light can be brighter than white.
 */
export class Look {
  /** Off on slow devices: then the world is drawn straight to the screen. */
  on = true;
  /** 0..1, how strong the miniature blur is. */
  blur = 1;
  /** Where the picture is sharp, 0 bottom, 1 top. */
  focus = 0.5;
  /** 0..1, night: colder shadows, stronger glow. */
  night = 0;
  private target: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mesh = new THREE.Mesh(quad);
  private down: THREE.ShaderMaterial;
  private up: THREE.ShaderMaterial;
  private final: THREE.ShaderMaterial;
  private size = new THREE.Vector2();

  constructor(samples: number) {
    const o = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.target = new THREE.WebGLRenderTarget(4, 4, { ...o, samples, stencilBuffer: false });
    for (let i = 0; i < MIPS; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, { ...o, depthBuffer: false }));
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    const mat = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, more: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...more });
    this.down = mat({ map: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } }, `
      uniform sampler2D map; uniform vec2 px; uniform float first; varying vec2 v;
      vec3 s(float x, float y) { vec3 c = texture2D(map, v + px * vec2(x, y)).rgb; return first > .5 ? min(c, vec3(14.)) : c; }
      // One very bright pixel must not flicker as a big square.
      vec3 calm(vec3 c) { return first > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .25) : c; }
      void main() {
        vec3 a = calm((s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.)) * .25);
        vec3 b = calm((s(-2., 0.) + s(2., 0.) + s(0., -2.) + s(0., 2.)) * .25), c = calm((s(-2., -2.) + s(2., -2.) + s(-2., 2.) + s(2., 2.)) * .25), d = calm(s(0., 0.));
        gl_FragColor = vec4(a * .5 + b * .25 + c * .125 + d * .125, 1.);
      }`);
    this.up = mat({ map: { value: null }, px: { value: new THREE.Vector2() }, k: { value: 1 } }, `
      uniform sampler2D map; uniform vec2 px; uniform float k; varying vec2 v;
      vec3 s(float x, float y) { return texture2D(map, v + px * vec2(x, y)).rgb; }
      void main() {
        vec3 c = s(0., 0.) * 4. + (s(-1., 0.) + s(1., 0.) + s(0., -1.) + s(0., 1.)) * 2. + s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.);
        gl_FragColor = vec4(c / 16., k);
      }`, { transparent: true, blending: THREE.NormalBlending });
    this.final = mat({
      map: { value: null }, glow: { value: null }, soft: { value: null }, blur: { value: 1 }, focus: { value: 0.5 }, night: { value: 0 }, time: { value: 0 }, aspect: { value: 1 },
    }, `
      uniform sampler2D map, glow, soft; uniform float blur, focus, night, time, aspect; varying vec2 v;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        // Miniature: only a wide band in the middle is sharp, like in a photo of a tiny model.
        float far = smoothstep(.27, .62, abs(v.y - focus)) * blur;
        vec3 c = mix(texture2D(map, v).rgb, texture2D(soft, v).rgb, far);
        vec3 g = texture2D(glow, v).rgb;
        c += g * (.1 + night * .07) + max(g - .75, 0.) * (.5 + night * .35);
        // Cold shadows, warm lights, a little more colour.
        float l = dot(c, vec3(.2126, .7152, .0722));
        c = mix(vec3(l), c, 1.14 + night * .1);
        c *= mix(mix(vec3(1.03, 1., .97), vec3(.9, .98, 1.16), night), vec3(1.05, 1.01, .95), smoothstep(.15, .9, l));
        vec2 q = (v - .5) * vec2(min(aspect, 1.25), 1.);
        c *= 1. - smoothstep(.32, .86, length(q)) * (.34 + night * .16);
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (hash(v * 917. + time) - .5) / 170.;
      }`, { toneMapped: true });
  }

  resize(w: number, h: number) {
    this.size.set(w, h);
    this.target.setSize(w, h);
    this.mips.forEach((m, i) => m.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }

  private pass(gl: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) {
    this.mesh.material = m;
    gl.setRenderTarget(to);
    gl.render(this.scene, this.cam);
  }

  draw(gl: THREE.WebGLRenderer, world: THREE.Scene, camera: THREE.Camera, time: number) {
    if (!this.on) { gl.setRenderTarget(null); gl.clear(); gl.render(world, camera); return; }
    gl.setRenderTarget(this.target);
    gl.clear();
    gl.render(world, camera);
    let from: THREE.WebGLRenderTarget = this.target;
    this.mips.forEach((m, i) => {
      this.down.uniforms.map.value = from.texture;
      (this.down.uniforms.px.value as THREE.Vector2).set(1 / from.width, 1 / from.height);
      this.down.uniforms.first.value = i ? 0 : 1;
      this.pass(gl, this.down, m);
      from = m;
    });
    // Back up: every level mixes with the wider one below it. The first stays sharp enough for the blur.
    for (let i = MIPS - 1; i > 1; i--) {
      this.up.uniforms.map.value = this.mips[i].texture;
      (this.up.uniforms.px.value as THREE.Vector2).set(1 / this.mips[i].width, 1 / this.mips[i].height);
      this.up.uniforms.k.value = 0.62;
      this.pass(gl, this.up, this.mips[i - 1]);
    }
    const u = this.final.uniforms;
    u.map.value = this.target.texture; u.glow.value = this.mips[1].texture; u.soft.value = this.mips[0].texture;
    u.blur.value = this.blur; u.focus.value = this.focus; u.night.value = this.night; u.time.value = time % 10; u.aspect.value = this.size.x / this.size.y;
    this.pass(gl, this.final, null);
  }
}
