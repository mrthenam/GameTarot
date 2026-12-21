// What the seals give away before the card turns: its element, a shape moving inside it, its number.
// Every draw has these to guess from, whatever the prize. Also the ring that fills while a seal is
// being held.
import * as THREE from 'three';
import { clock, ease, lerp } from '../core/time';
import type { Element, TarotCard } from '../data/tarot';
import { CARD_H, CARD_W, type CardMesh } from './cards';
import { elementTexture, numeralTexture } from './textures';

const glow = (map: THREE.Texture) => new THREE.MeshBasicMaterial({
  map, color: 0x000000, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
});

/** The card's own picture, seen as through deep water: dark, blurred, tinted, inside the central ring. */
const ghostMaterial = () => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: { uMap: { value: null }, uShow: { value: 0 }, uBlur: { value: 5 }, uGlow: { value: 1 }, uTime: { value: 0 }, uColor: { value: new THREE.Color() } },
  vertexShader: /* glsl */ `
    varying vec2 vP;
    void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uMap; uniform float uShow; uniform float uBlur; uniform float uGlow; uniform float uTime; uniform vec3 uColor;
    varying vec2 vP;
    void main() {
      float r = length(vP) / 0.118;
      float edge = 1.0 - smoothstep(0.82, 1.0, r + 0.05 * sin(atan(vP.y, vP.x) * 7.0 + uTime * 1.7));
      if (edge <= 0.0) discard;
      vec2 sway = vec2(sin(vP.y * 38.0 + uTime * 1.9), cos(vP.x * 34.0 + uTime * 1.5)) * 0.0045;
      vec2 uv = 0.5 + (vP + sway) / vec2(${CARD_W.toFixed(3)}, ${CARD_H.toFixed(3)});
      vec3 c = texture2D(uMap, uv, uBlur).rgb;
      float l = dot(c, vec3(0.35, 0.5, 0.15));
      vec3 lit = uColor * pow(smoothstep(0.05, 0.62, l), 1.4) * 1.45 + uColor * 0.05;
      lit += uColor * 0.5 * smoothstep(0.7, 0.95, r) * (0.7 + 0.3 * sin(uTime * 3.0));
      gl_FragColor = vec4(lit * uGlow, edge * uShow * 0.94);
    }
  `,
});

/** An arc that closes as the player holds. */
const chargeMaterial = () => new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  uniforms: { uK: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color() } },
  vertexShader: /* glsl */ `
    varying vec2 vP;
    void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform float uK; uniform float uTime; uniform vec3 uColor;
    varying vec2 vP;
    void main() {
      float r = length(vP);
      float a = fract(atan(vP.x, vP.y) / 6.2831853 + 1.0); // clockwise from the top
      float on = 1.0 - smoothstep(uK - 0.004, uK + 0.004, a);
      float band = exp(-pow((r - 0.1385) / 0.0042, 2.0));
      float halo = exp(-pow((r - 0.1385) / 0.013, 2.0)) * 0.35;
      float tip = exp(-pow((a - uK) / 0.018, 2.0)) * band * 2.5 * step(0.001, uK);
      float track = band * 0.07 * step(0.001, uK);
      gl_FragColor = vec4(uColor * ((band + halo) * on * (1.3 + 0.3 * sin(uTime * 24.0)) + tip + track), 1.0);
    }
  `,
});

export class Clues {
  readonly group = new THREE.Group();
  private sigilTex: Record<Element, THREE.Texture>;
  private sigil: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private numeral: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private numeralArt = numeralTexture();
  private ghost: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private ring: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private color = new THREE.Color();
  private sigilLevel = 0;
  private numeralLevel = 0;

  constructor(stageScene: THREE.Scene) {
    this.sigilTex = { fire: elementTexture('fire'), water: elementTexture('water'), air: elementTexture('air'), earth: elementTexture('earth') };
    this.ghost = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), ghostMaterial());
    this.ghost.position.z = 0.0022; // under the seal rings
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), chargeMaterial());
    this.ring.position.z = 0.0072;
    this.sigil = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 0.15), glow(this.sigilTex.fire));
    this.sigil.position.z = 0.0078;
    this.numeral = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.075), glow(this.numeralArt.texture));
    this.numeral.position.z = 0.0076;
    this.group.add(this.ghost, this.ring, this.sigil, this.numeral);
    this.group.visible = false;
    stageScene.add(this.group); // lives in the scene from the start so it is warmed up with the rest
    clock.onFrame((_, t) => {
      if (!this.group.visible) return;
      this.ghost.material.uniforms.uTime.value = this.ring.material.uniforms.uTime.value = t;
      const beat = 0.85 + 0.15 * Math.sin(t * 5);
      this.sigil.material.color.copy(this.color).multiplyScalar(this.sigilLevel * beat);
      this.numeral.material.color.copy(this.color).lerp(new THREE.Color(1, 0.93, 0.75), 0.55).multiplyScalar(this.numeralLevel * beat);
    });
  }

  /** All element pictures, for warming up. */
  get textures() {
    return Object.values(this.sigilTex);
  }

  attach(card: CardMesh, tarot: TarotCard, face: THREE.Texture | null) {
    this.sigil.material.map = this.sigilTex[tarot.element];
    this.numeralArt.draw(tarot.numeral);
    this.setFace(face);
    this.ghost.material.uniforms.uShow.value = 0;
    this.ghost.material.uniforms.uGlow.value = 1;
    this.ring.material.uniforms.uK.value = 0;
    this.sigilLevel = this.numeralLevel = 0;
    this.sigil.visible = this.numeral.visible = this.ghost.visible = false;
    this.group.position.set(0, 0, 0);
    this.group.visible = true;
    card.inner.add(this.group);
  }

  setFace(face: THREE.Texture | null) {
    this.ghost.material.uniforms.uMap.value = face;
  }

  setColor(c: THREE.Color) {
    this.color.copy(c);
    this.ghost.material.uniforms.uColor.value.copy(c);
  }

  /** How far the held seal is from breaking, 0..1. */
  setCharge(k: number, c: THREE.Color, level = 1) {
    this.ring.material.uniforms.uK.value = k;
    this.ring.material.uniforms.uColor.value.copy(c).multiplyScalar(level);
  }

  /** The element flares over the eye, then settles at the top of the card. */
  async showElement() {
    this.sigil.visible = true;
    await clock.tween(0.32, (k, raw) => {
      this.sigil.position.y = 0;
      this.sigil.scale.setScalar(lerp(2.1, 1, k));
      this.sigilLevel = 2.4 * Math.min(1, raw * 3);
    }, ease.outBack);
    await clock.tween(0.55, (k) => {
      this.sigil.position.y = k * 0.172;
      this.sigil.scale.setScalar(lerp(1, 0.4, k));
      this.sigilLevel = lerp(2.4, 1.15, k);
    }, ease.inOutCubic, 0.3);
  }

  /** Something stirs inside the ring and comes a little nearer. */
  async showGhost() {
    const u = this.ghost.material.uniforms;
    this.ghost.visible = true;
    await clock.tween(1.1, (k) => {
      u.uShow.value = Math.min(1, k * 1.6);
      u.uBlur.value = lerp(6, 3.2, k);
    }, ease.outCubic);
  }

  /** The number slams into the foot of the card. */
  async showNumeral() {
    this.numeral.visible = true;
    this.numeral.position.y = -0.176;
    await clock.tween(0.26, (k) => {
      this.numeral.scale.setScalar(lerp(3.4, 1, k));
      this.numeralLevel = lerp(0.2, 2.6, k);
    }, ease.inCubic);
    void clock.tween(0.5, (k) => (this.numeralLevel = lerp(2.6, 1.1, k)), ease.outCubic);
    void clock.tween(1.2, (k) => (this.ghost.material.uniforms.uBlur.value = lerp(3.2, 1.9, k)), ease.inOutSine);
  }

  /** Everything gathers light just before the card turns; below 0 it sinks into the dark, -1 being out. */
  swell(k: number) {
    const low = 1 + Math.min(0, k);
    const up = Math.max(0, k);
    this.sigilLevel = (1.15 + up * 1.2) * low;
    this.numeralLevel = (1.1 + up * 1.1) * low;
    this.ghost.material.uniforms.uGlow.value = low * (1 + up * 0.35);
  }

  detach() {
    this.group.visible = false;
    this.group.parent?.remove(this.group);
  }
}
