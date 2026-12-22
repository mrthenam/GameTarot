// Renderer, camera, post-processing and the static room: backdrop, table, candles,
// crystal ball, the witch and the entrance doors.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import roomUrl from '../assets/img/room.webp?url';
import doorUrl from '../assets/img/door.webp?url';
import doorNormalUrl from '../assets/img/door_normal.webp?url';
import doorOrmUrl from '../assets/img/door_orm.webp?url';
import doorRunesUrl from '../assets/img/door_runes.webp?url';
import { Witch } from './witch';
import { clothSideTexture, fadeAlphaTexture, flameTexture, floorTexture, mistTexture, seamTexture, shadowTexture, stoneTexture, tableTopTexture } from './textures';
import { Lightning, Particles, createMotes } from './fx';
import { loadTexture } from '../core/assets';
import { clock, ease } from '../core/time';

export const PLAY_CAM = new THREE.Vector3(0, 1.42, 3.0);
export const PLAY_TARGET = new THREE.Vector3(0, 1.2, 0);
const DOOR_Z = 3.7;
export const INTRO_CAM = new THREE.Vector3(0, 1.45, 8.2);

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.35 },
    uDark: { value: 0 },
    uTime: { value: 0 },
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color(1, 1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uDark;
    uniform float uTime;
    uniform float uFlash;
    uniform vec3 uFlashColor;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      float r = length(d * vec2(1.15, 1.0));
      float vig = 1.0 - smoothstep(0.2, 0.85, r);
      c.rgb *= mix(1.0, vig, uVignette + uDark * 0.55);
      c.rgb += (hash(vUv * 900.0 + uTime) - 0.5) * 0.012;
      c.rgb = mix(c.rgb, uFlashColor * 2.5, uFlash);
      gl_FragColor = vec4(max(c.rgb, 0.0), 1.0);
    }
  `,
};

interface Candle {
  flame: THREE.Sprite;
  light: THREE.PointLight;
  base: number;
  seed: number;
  s: number;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly composer: EffectComposer;
  readonly bloom: UnrealBloomPass;
  readonly grade: ShaderPass;
  readonly witch = new Witch();
  readonly particles = new Particles(3500);
  readonly fxRoot = new THREE.Group();
  private motes = createMotes();
  private backdrop: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private tableMats: THREE.MeshPhysicalMaterial[] = [];
  private candles: Candle[] = [];
  private ball: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private ambient: THREE.HemisphereLight;
  readonly door = new THREE.Group();
  readonly doorLeaves: THREE.Group[] = [];
  private torches: { light: THREE.PointLight; seed: number }[] = [];
  private runeMats: THREE.MeshBasicMaterial[] = [];
  private seam!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private doorOpen = 0;
  readonly camTarget = PLAY_TARGET.clone();
  readonly camBase = INTRO_CAM.clone();
  readonly lookTarget = new THREE.Vector3(0, 1.5, DOOR_Z);
  shake = 0;
  roomDim = 0; // 0..1 darken the room around the reveal
  /** 0..1 the candles go out one after another and the night comes in (big wins only). */
  blackout = 0;
  /** Extra candle flame, 0 = normal: they leap up when the light comes back. */
  flare = 0;
  private moment: 'play' | 'seals' | 'result' = 'play';
  readonly bolts = [new Lightning(), new Lightning(), new Lightning()];
  private key!: THREE.DirectionalLight;
  flicker = 0;
  private mist: { s: THREE.Sprite; base: THREE.Vector3; seed: number; op: number }[] = [];
  /** Darkens the painted floor at the bottom of the backdrop so it meets the 3D floor in shadow. */
  private floorShade!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private parallax = new THREE.Vector2();
  private parallaxTarget = new THREE.Vector2();
  aspect = 1;

  constructor(canvas: HTMLCanvasElement, capture: boolean) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: capture });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 60);
    this.camera.position.copy(INTRO_CAM);

    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.75, 0.55, 0.86);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());

    this.scene.background = new THREE.Color('#07040d');
    this.ambient = new THREE.HemisphereLight(0x9a86ff, 0x1a0c22, 0.9);
    this.scene.add(this.ambient);
    const key = new THREE.DirectionalLight(0xc8b4ff, 0.9);
    key.position.set(-1, 3, 2);
    this.scene.add(key);
    this.key = key;
    for (const b of this.bolts) this.scene.add(b.mesh);

    // Backdrop painting
    const bt = loadTexture(roomUrl, 'room', true, 1);
    this.backdrop = new THREE.Mesh(new THREE.PlaneGeometry(1, 1143 / 2048), new THREE.MeshBasicMaterial({ map: bt }));
    this.backdrop.position.set(0, 1.3, -3.4);
    this.backdrop.renderOrder = -10;
    this.scene.add(this.backdrop);
    this.floorShade = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: 0x05030a, transparent: true, depthWrite: false,
        alphaMap: fadeAlphaTexture([[0, '#000'], [0.35, '#444'], [0.62, '#c8c8c8'], [1, '#f2f2f2']]),
      }),
    );
    this.floorShade.renderOrder = -9;
    this.scene.add(this.floorShade);

    this.buildFloor();
    this.buildTable();
    this.buildCandles();
    this.ball = this.buildCrystalBall();

    this.witch.group.position.set(0, 0.7, -1.25);
    this.scene.add(this.witch.group);

    this.scene.add(this.motes.points);
    this.scene.add(this.particles.points);
    this.scene.add(this.fxRoot);
    this.buildDoor();

    window.addEventListener('pointermove', (e) => {
      this.parallaxTarget.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    });
  }

  private buildTable() {
    const topTex = tableTopTexture();
    const top = new THREE.MeshPhysicalMaterial({
      map: topTex, roughness: 0.85, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color('#b48cff'),
    });
    const sideTex = clothSideTexture();
    sideTex.repeat.set(3, 1);
    const side = new THREE.MeshPhysicalMaterial({
      map: sideTex, roughness: 0.9, sheen: 1, sheenRoughness: 0.5, sheenColor: new THREE.Color('#9a6cff'), side: THREE.DoubleSide,
    });
    this.tableMats.push(top, side);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.15, 96), top);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(0, 0.84, -0.35);
    // the cloth falls to the floor in folds, darker toward the hem
    const skirtGeo = new THREE.CylinderGeometry(1.15, 1.32, 0.84, 128, 8, true);
    const pos = skirtGeo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const t = (0.42 - y) / 0.84; // 0 at the table edge, 1 at the floor
      const a = Math.atan2(z, x);
      const fold = Math.pow(t, 1.6) * (0.035 * Math.sin(a * 14) + 0.018 * Math.sin(a * 23 + 1.3));
      const r = Math.hypot(x, z) + fold;
      pos.setXYZ(i, Math.cos(a) * r, y, Math.sin(a) * r);
      const shade = 1 - 0.55 * Math.pow(t, 1.4) - 0.12 * Math.max(0, -Math.sin(a * 14)) * t;
      col.set([shade, shade, shade], i * 3);
    }
    skirtGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    skirtGeo.computeVertexNormals();
    side.vertexColors = true;
    const skirt = new THREE.Mesh(skirtGeo, side);
    skirt.position.set(0, 0.42, -0.35);
    this.scene.add(disc, skirt);
  }

  /** Floorboards under the table (fading into the painting), a contact shadow and low mist. */
  private buildFloor() {
    const ft = floorTexture();
    ft.repeat.set(5, 3);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 7.1),
      new THREE.MeshStandardMaterial({
        map: ft, transparent: true, color: 0x8c7aa8, roughness: 0.8,
        // solid from the door to just past the table, then gone well before the painting
        alphaMap: fadeAlphaTexture([[0, '#000'], [0.55, '#000'], [0.7, '#fff'], [1, '#fff']]),
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 0.15);
    floor.renderOrder = -8;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.6, 3.2),
      new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, color: 0x000000 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.004, -0.35);
    shadow.renderOrder = -7;
    this.scene.add(floor, shadow);
    // a few drifting wisps of mist that hug the floor and hide where the cloth meets it
    const texs = [mistTexture(5), mistTexture(17), mistTexture(31)];
    const spots: [number, number, number, number][] = [
      [-1.5, 0.3, 0.6, 0.34], [1.4, 0.25, 0.55, 0.32], [0, 0.22, 1.2, 0.3], [-0.6, 0.35, -1.6, 0.26],
      [0.8, 0.3, -1.7, 0.26], [-2.4, 0.4, -0.6, 0.28], [2.3, 0.38, -0.8, 0.28], [-0.9, 0.18, 1.6, 0.22], [1.0, 0.2, 1.7, 0.22],
    ];
    spots.forEach(([x, y, z, op], i) => {
      const m = new THREE.SpriteMaterial({ map: texs[i % 3], color: 0xb8a4e6, transparent: true, opacity: op, depthWrite: false });
      const sp = new THREE.Sprite(m);
      sp.scale.set(3.4, 1.3, 1);
      sp.position.set(x, y, z);
      this.scene.add(sp);
      this.mist.push({ s: sp, base: new THREE.Vector3(x, y, z), seed: i * 1.7, op });
    });
  }

  private buildCandles() {
    const ft = flameTexture();
    const wax = new THREE.MeshStandardMaterial({ color: 0xf2e6cf, roughness: 0.6, emissive: 0x3a2410 });
    const holder = new THREE.MeshStandardMaterial({ color: 0xb98a3c, metalness: 0.85, roughness: 0.3 });
    const spots: [number, number, number, number][] = [
      [-0.88, 0.0, 0.26, 1], [-0.74, 0.12, 0.17, 0], [-1.0, -0.15, 0.12, 0],
      [0.92, -0.55, 0.3, 1], [0.78, -0.72, 0.2, 0], [1.02, -0.32, 0.14, 0],
    ];
    for (const [x, z, h, light] of spots) {
      const g = new THREE.Group();
      g.position.set(x, 0.84, z);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.02, 20), holder);
      base.position.y = 0.01;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.03, h, 16), wax);
      body.position.y = 0.02 + h / 2;
      const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, color: new THREE.Color(2.2, 1.6, 1.0), blending: THREE.AdditiveBlending, depthWrite: false }));
      flame.scale.set(0.05, 0.1, 1);
      flame.position.y = 0.02 + h + 0.04;
      g.add(base, body, flame);
      const pl = new THREE.PointLight(0xffa04a, light ? 1.6 : 0.0, 4, 2);
      pl.position.y = 0.02 + h + 0.08;
      if (light) g.add(pl);
      this.scene.add(g);
      this.candles.push({ flame, light: pl, base: light ? 1.6 : 0, seed: Math.random() * 100, s: 1 });
    }
  }

  private buildCrystalBall() {
    const stand = new THREE.Group();
    stand.position.set(0.66, 0.84, 0.3);
    const gold = new THREE.MeshStandardMaterial({ color: 0xc69a45, metalness: 0.9, roughness: 0.3 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.016, 12, 40), gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.03;
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.035, 24), gold);
    foot.position.y = 0.017;
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 48, 32),
      new THREE.ShaderMaterial({
        transparent: true,
        uniforms: { uTime: { value: 0 }, uPulse: { value: 0 } },
        vertexShader: /* glsl */ `
          varying vec3 vN; varying vec3 vV; varying vec3 vP;
          void main() {
            vP = position;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vN = normalize(normalMatrix * normal);
            vV = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime; uniform float uPulse;
          varying vec3 vN; varying vec3 vV; varying vec3 vP;
          float n3(vec3 p) { return sin(p.x * 3.1 + sin(p.y * 2.3)) * sin(p.y * 2.7 + sin(p.z * 3.7)) * sin(p.z * 2.9 + sin(p.x * 1.9)); }
          void main() {
            float fres = pow(clamp(1.0 - dot(normalize(vN), normalize(vV)), 0.0, 1.0), 2.2);
            vec3 p = vP * 14.0;
            float a = uTime * 0.6;
            p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
            float neb = n3(p) * 0.5 + 0.5;
            neb = neb * neb * neb;
            vec3 col = mix(vec3(0.12, 0.04, 0.3), vec3(0.75, 0.45, 1.4), neb);
            col += vec3(1.2, 0.9, 1.6) * fres * 0.9;
            col *= 0.8 + uPulse * 1.2;
            gl_FragColor = vec4(col, 0.55 + fres * 0.45);
          }
        `,
      }),
    );
    ball.position.y = 0.155;
    stand.add(ring, foot, ball);
    this.scene.add(stand);
    return ball;
  }

  /**
   * The entrance: two thick ebony leaves whose painted front is lit as relief (gold inlay raised,
   * runes carved and glowing), two torches that really light them, and light leaking through the seam.
   */
  private buildDoor() {
    const tex = loadTexture(doorUrl, 'door');
    const nrm = loadTexture(doorNormalUrl, 'door', false);
    const orm = loadTexture(doorOrmUrl, 'door', false);
    const runes = loadTexture(doorRunesUrl, 'door');
    const H = 3.0, W = H * (848 / 1264), T = 0.09;
    const front = new THREE.MeshStandardMaterial({
      map: tex, color: 0xb4a8c4, normalMap: nrm, normalScale: new THREE.Vector2(1.6, 1.6),
      roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1,
      // keep the painting readable even where the torches don't reach
      emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.34,
    });
    const body = new THREE.MeshStandardMaterial({ color: 0x1c1016, roughness: 0.75, metalness: 0.05 });
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * W / 2, 0, DOOR_Z);
      const geo = new THREE.PlaneGeometry(W / 2, H);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, side < 0 ? uv.getX(i) * 0.5 : 0.5 + uv.getX(i) * 0.5);
      const leaf = new THREE.Group();
      leaf.position.set(-side * W / 4, H / 2, 0);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(W / 2, H, T), body);
      slab.position.z = -T / 2;
      const face = new THREE.Mesh(geo, front);
      face.position.z = 0.001;
      const glowMat = new THREE.MeshBasicMaterial({
        map: runes, color: 0xb48cff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.6,
      });
      const glow = new THREE.Mesh(geo, glowMat);
      glow.position.z = 0.003;
      this.runeMats.push(glowMat);
      leaf.add(slab, face, glow);
      pivot.add(leaf);
      this.door.add(pivot);
      this.doorLeaves.push(pivot);
    }
    // a thin line of warm light between the closed leaves
    this.seam = new THREE.Mesh(
      new THREE.PlaneGeometry(0.035, H * 0.97),
      new THREE.MeshBasicMaterial({ color: 0xffc98a, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.7, map: seamTexture() }),
    );
    this.seam.position.set(0, H / 2, DOOR_Z + 0.004);
    this.door.add(this.seam);
    const st = stoneTexture();
    st.repeat.set(4, 3);
    const wallMat = new THREE.MeshBasicMaterial({ map: st, color: 0x8a7a9a });
    const wallW = 8;
    for (const side of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(wallW, 8), wallMat);
      w.position.set(side * (W / 2 + wallW / 2), 2, DOOR_Z + 0.001);
      this.door.add(w);
    }
    const floorTex = stoneTexture();
    floorTex.repeat.set(6, 4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), new THREE.MeshBasicMaterial({ map: floorTex, color: 0x4a3f58 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, DOOR_Z + 4);
    this.door.add(floor);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.02, 5), wallMat);
    top.position.set(0, H + 2.5, DOOR_Z + 0.001);
    this.door.add(top);
    // door frame trim
    const trim = new THREE.MeshStandardMaterial({ color: 0x8a6428, metalness: 0.8, roughness: 0.4, emissive: 0x221505 });
    const mk = (w: number, h: number, x: number, y: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), trim);
      m.position.set(x, y, DOOR_Z + 0.03);
      this.door.add(m);
    };
    mk(0.08, H + 0.08, -W / 2 - 0.04, H / 2);
    mk(0.08, H + 0.08, W / 2 + 0.04, H / 2);
    mk(W + 0.16, 0.08, 0, H + 0.04);
    // two torches beside the door
    const ft = flameTexture();
    for (const side of [-1, 1]) {
      const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, color: new THREE.Color(2.4, 1.6, 0.9), blending: THREE.AdditiveBlending, depthWrite: false }));
      f.scale.set(0.16, 0.32, 1);
      f.position.set(side * (W / 2 + 0.55), 2.05, DOOR_Z + 0.12);
      const bracket = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.3, 12), trim);
      bracket.position.set(side * (W / 2 + 0.55), 1.82, DOOR_Z + 0.1);
      this.door.add(f, bracket);
      const seed = Math.random() * 100;
      this.candles.push({ flame: f, light: new THREE.PointLight(), base: 0, seed, s: 3.2 });
      // the torch light grazes the carved leaves (kept in the scene so the light count never changes)
      const tl = new THREE.PointLight(0xff9a4a, 0, 4.5, 2);
      tl.position.set(side * (W / 2 + 0.5), 2.1, DOOR_Z + 0.45);
      this.scene.add(tl);
      this.torches.push({ light: tl, seed });
    }
    this.scene.add(this.door);
  }

  setDoorOpen(p: number) {
    // p 0..1, leaves swing away from the camera
    this.doorOpen = p;
    this.doorLeaves[0].rotation.y = this.doorAngle;
    this.doorLeaves[1].rotation.y = -this.doorAngle;
  }
  /** How far each leaf has turned, in radians. */
  get doorAngle() {
    return this.doorOpen * 1.75;
  }

  /** Camera-space → world point, for placing things relative to the view. */
  viewPoint(ndcX: number, ndcY: number, dist: number, target = new THREE.Vector3()) {
    const cam = this.camera;
    const h = 2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const w = h * cam.aspect;
    target.set((ndcX * w) / 2, (ndcY * h) / 2, -dist);
    return target.applyMatrix4(cam.matrixWorld);
  }

  viewHeight(dist: number) {
    return 2 * dist * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
  }

  /** Render resolution (device pixels per CSS pixel); main.ts lowers it on slow devices. */
  setPixelRatio(pr: number) {
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    this.resize();
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.aspect = w / h;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w, h);
    const cam = this.camera;
    cam.aspect = this.aspect;
    // Keep the card fan (≈1.45 m wide at 2.8 m) inside the view on narrow screens.
    const needHalfW = 0.8;
    const hfovNeeded = 2 * Math.atan(needHalfW / 2.8);
    const vfovForWidth = 2 * Math.atan(Math.tan(hfovNeeded / 2) / this.aspect);
    cam.fov = Math.max(40, THREE.MathUtils.radToDeg(vfovForWidth));
    cam.updateProjectionMatrix();
    // Backdrop must cover the view (plus parallax margin) at its distance.
    const dist = PLAY_CAM.z - this.backdrop.position.z;
    const vh = 2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * 1.18;
    const vw = vh * this.aspect;
    const s = Math.max(vh / (1143 / 2048), vw);
    this.backdrop.scale.set(s, s, 1);
    // Moon sits ~33% from the top of the painting: line it up behind the witch's head.
    this.backdrop.position.y = 2.3 - 0.17 * s * (1143 / 2048);
    // shade the painted floor from below the backdrop up to a little above floor level
    const bottom = this.backdrop.position.y - (s * (1143 / 2048)) / 2;
    const top = 0.55;
    this.floorShade.scale.set(s, top - bottom, 1);
    this.floorShade.position.set(this.backdrop.position.x, (top + bottom) / 2, this.backdrop.position.z + 0.02);
    const pr = this.renderer.getPixelRatio();
    this.particles.uniforms.uScale.value = h * pr * 0.5 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    this.motes.uniforms.uScale.value = this.particles.uniforms.uScale.value;
  }

  /** Portrait screens look a little higher: more moonlit window, less empty tablecloth. */
  playTarget() {
    return PLAY_TARGET.clone().add(new THREE.Vector3(0, this.aspect < 1 ? 0.32 : 0, 0));
  }
  playCam() {
    return PLAY_CAM.clone().add(new THREE.Vector3(0, this.aspect < 1 ? 0.12 : 0, 0));
  }

  /**
   * Where the camera goes for a reveal. On a phone the card would hide the witch, so it moves in and
   * tips down: her face rises above the card. `result`: she moves to the right of the card, which has
   * gone up to make room for the panel. Wide screens show her beside the card anyway.
   */
  revealView(moment: 'play' | 'seals' | 'result'): { base: THREE.Vector3; target: THREE.Vector3 } {
    if (this.aspect >= 1 || moment === 'play') return { base: this.playCam(), target: this.playTarget() };
    const target = new THREE.Vector3(moment === 'seals' ? 0 : -0.42, moment === 'seals' ? 1.08 : 1.02, 0);
    const base = new THREE.Vector3(0, 1.5, 2.45);
    // tuned on a tall phone; squatter screens see less height, so step back until her face clears the bubble
    const back = 0.618 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    base.sub(target).multiplyScalar(Math.max(1, Math.min(1.3, back))).add(target);
    return { base, target };
  }

  /** Run `fn` as if the camera already stood there (to place things for the end of a move). */
  fromView<T>(v: { base: THREE.Vector3; target: THREE.Vector3 }, fn: () => T): T {
    const cam = this.camera;
    const p = cam.position.clone(), q = cam.quaternion.clone();
    cam.position.copy(v.base);
    cam.lookAt(v.target);
    cam.updateMatrixWorld();
    const out = fn();
    cam.position.copy(p);
    cam.quaternion.copy(q);
    cam.updateMatrixWorld();
    return out;
  }

  /** Glide to a view (see revealView). */
  moveTo(moment: 'play' | 'seals' | 'result', dur: number): Promise<void> {
    this.moment = moment;
    const v = this.revealView(moment);
    const b = this.camBase.clone(), t = this.lookTarget.clone();
    if (b.distanceTo(v.base) + t.distanceTo(v.target) < 1e-4) return Promise.resolve();
    return clock.tween(dur, (k) => {
      this.camBase.lerpVectors(b, v.base, k);
      this.lookTarget.lerpVectors(t, v.target, k);
    }, ease.inOutCubic);
  }

  /** Re-aim after a resize/rotation once the player is in the room. */
  settleCamera() {
    const v = this.revealView(this.moment);
    this.camBase.copy(v.base);
    this.lookTarget.copy(v.target);
  }

  update(dt: number, time: number) {
    // Candle flicker
    let fl = 0;
    const lit = 1 - this.blackout;
    this.candles.forEach((c, i) => {
      const n = Math.sin(time * 9.1 + c.seed) * 0.5 + Math.sin(time * 15.3 + c.seed * 2) * 0.3 + Math.sin(time * 3.7 + c.seed) * 0.2;
      // each candle has its own moment to die as the blackout spreads
      const on = this.blackout > 0 ? Math.max(0, Math.min(1, (1 - this.blackout) * 3.2 - (i % 6) * 0.38)) : 1;
      const f = c.s * on * (1 + this.flare * 0.9);
      c.flame.scale.set((0.05 + n * 0.004) * f, (0.1 + n * 0.012) * f * (1 + this.flare * 0.5), 1);
      if (c.base) {
        c.light.intensity = c.base * (1 + n * 0.18) * (1 - this.roomDim * 0.5) * on * (1 + this.flare * 1.8);
        fl += n;
      }
    });
    this.flicker = fl / 2;
    // torches, glowing runes and the light in the seam only matter while the door is there
    const atDoor = this.door.visible;
    for (const t of this.torches) {
      const n = Math.sin(time * 8.3 + t.seed) * 0.5 + Math.sin(time * 13.1 + t.seed * 2) * 0.3;
      t.light.intensity = atDoor ? 2.6 * (1 + n * 0.22) : 0;
    }
    if (atDoor) {
      this.runeMats.forEach((m, i) => (m.opacity = (0.5 + 0.22 * Math.sin(time * 1.9 + i * 1.3)) * (1 - this.doorOpen * 0.6)));
      const op = this.doorOpen;
      this.seam.material.opacity = (0.55 + 0.15 * Math.sin(time * 3.1)) * (op < 0.02 ? 1 : Math.max(0, 1 - op * 4));
    }
    this.witch.dim = Math.max(this.roomDim, this.blackout * 1.25);
    this.witch.update(dt, time, this.flicker, this.camera);
    const bd = (1 - this.roomDim * 0.62) * (1 - this.blackout * 0.84);
    this.backdrop.material.color.setScalar(bd * (0.97 + this.flicker * 0.02));
    for (const m of this.tableMats) m.color.setScalar(1 - this.roomDim * 0.5);
    this.ambient.intensity = 0.9 * (1 - this.roomDim * 0.5) * (0.1 + 0.9 * lit);
    this.key.intensity = 0.9 * (0.08 + 0.92 * lit);
    (this.grade.uniforms.uDark as { value: number }).value = this.blackout;
    for (const b of this.bolts) b.update(dt, this.camera);
    this.ball.material.uniforms.uTime.value = time;
    this.ball.material.uniforms.uPulse.value = 0.3 + 0.2 * Math.sin(time * 1.7);
    this.motes.uniforms.uTime.value = time;
    this.particles.update(dt);
    for (const m of this.mist) {
      m.s.position.set(m.base.x + Math.sin(time * 0.11 + m.seed) * 0.35, m.base.y + Math.sin(time * 0.23 + m.seed) * 0.04, m.base.z);
      (m.s.material as THREE.SpriteMaterial).opacity = m.op * (0.8 + 0.2 * Math.sin(time * 0.31 + m.seed * 2)) * (1 - this.roomDim * 0.5) * (0.12 + 0.88 * lit);
    }

    // Camera: base position + parallax + shake
    this.parallax.lerp(this.parallaxTarget, 1 - Math.exp(-dt * 2));
    const cam = this.camera;
    cam.position.copy(this.camBase);
    // pointer parallax plus a slow drift, so the depth of the witch and the room reads on its own
    cam.position.x += this.parallax.x * 0.12 + Math.sin(time * 0.17) * 0.03;
    cam.position.y += -this.parallax.y * 0.05 + Math.sin(time * 0.11 + 1) * 0.012;
    if (this.shake > 0.001) {
      cam.position.x += (Math.sin(time * 61) + Math.sin(time * 37)) * 0.5 * this.shake * 0.02;
      cam.position.y += (Math.sin(time * 53) + Math.sin(time * 29)) * 0.5 * this.shake * 0.02;
      this.shake *= Math.exp(-dt * 6);
    }
    cam.lookAt(this.lookTarget);
    cam.updateMatrixWorld();
    (this.grade.uniforms.uTime as { value: number }).value = time % 100;
  }

  render() {
    this.composer.render();
  }

  private warmed = new Set<THREE.Texture>();

  /**
   * Compile every shader and upload every picture that has arrived, before the player needs them:
   * left to the first frame that shows them, they stall the game mid-scene. `pause` runs between
   * uploads (a frame on screen, or nothing while the boot screen covers the canvas).
   */
  async prewarm(pause: () => Promise<void>) {
    const r = this.renderer;
    // programs depend on where they draw to: compile for the composer's buffer, not the screen
    r.setRenderTarget(this.composer.renderTarget1);
    try {
      await r.compileAsync(this.scene, this.camera);
    } catch (e) {
      console.warn(e); // it only means the first frames compile as they go
    }
    r.setRenderTarget(null);
    const todo = new Set<THREE.Texture>();
    const add = (v: unknown) => {
      if (v instanceof THREE.Texture && v.image && !this.warmed.has(v)) todo.add(v);
    };
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) {
        for (const v of Object.values(mat)) add(v);
        const u = (mat as THREE.ShaderMaterial).uniforms;
        if (u) for (const { value } of Object.values(u)) add(value);
      }
    });
    for (const t of todo) {
      this.warmTexture(t);
      await pause();
    }
  }

  /**
   * Draw everything once, hidden things included, into a thumbnail nobody sees. Graphics drivers only
   * finish a shader and take in a mesh when it is first drawn, which would otherwise be the moment the
   * door opens or the seals appear.
   */
  rehearse() {
    const cam = this.camera;
    const at = cam.position.clone(), turn = cam.quaternion.clone();
    const was: [THREE.Object3D, boolean, boolean][] = [];
    this.scene.traverse((o) => {
      was.push([o, o.visible, o.frustumCulled]);
      o.visible = true;
      o.frustumCulled = false;
    });
    cam.position.copy(this.playCam());
    cam.lookAt(this.playTarget());
    cam.updateMatrixWorld();
    // same pixel format and smoothing as the real buffer: drivers build a variant per format
    const rt = new THREE.WebGLRenderTarget(64, 64, { type: THREE.HalfFloatType, samples: 4 });
    this.renderer.setRenderTarget(rt);
    this.renderer.render(this.scene, cam);
    this.renderer.setRenderTarget(null);
    rt.dispose();
    for (const [o, visible, culled] of was) {
      o.visible = visible;
      o.frustumCulled = culled;
    }
    cam.position.copy(at);
    cam.quaternion.copy(turn);
    cam.updateMatrixWorld();
  }

  /** Upload one texture now rather than on the frame that first shows it. */
  warmTexture(t: THREE.Texture) {
    if (this.warmed.has(t)) return;
    this.warmed.add(t);
    this.renderer.initTexture(t);
  }
}
