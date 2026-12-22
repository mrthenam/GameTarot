// The floating fan of face-down cards: layout, hover, shuffle/deal animation.
import * as THREE from 'three';
import { CardMesh } from './cards';
import { clamp, clock, ease, lerp } from '../core/time';
import type { Stage } from './stage';
import type { AudioEngine } from '../audio/audio';
import { calm } from '../core/feel';

export const FAN_COUNT: number = 11;
const PIVOT = new THREE.Vector3(0, 0.5, 0.2);
const RADIUS = 0.74;
const SPREAD = THREE.MathUtils.degToRad(38);
const TILT_X = -0.08;

export class Deck {
  readonly cards: CardMesh[] = [];
  readonly root = new THREE.Group();
  private stage: Stage;
  private audio: AudioEngine;
  interactive = false;
  hovered: CardMesh | null = null;
  /** Seconds the fan has lain there without a card being lifted. */
  private untouched = 0;

  constructor(stage: Stage, audio: AudioEngine) {
    this.stage = stage;
    this.audio = audio;
    for (let i = 0; i < FAN_COUNT; i++) {
      const c = new CardMesh(i);
      c.group.visible = false;
      this.cards.push(c);
      this.root.add(c.group);
    }
    stage.scene.add(this.root);
  }

  /** Resting transform of fan slot i, moved `aside` along the arc (radians). */
  home(i: number, pos = new THREE.Vector3(), rot = new THREE.Euler(), aside = 0) {
    const t = FAN_COUNT === 1 ? 0.5 : i / (FAN_COUNT - 1);
    const a = lerp(-SPREAD, SPREAD, t) + aside;
    pos.set(PIVOT.x + Math.sin(a) * RADIUS, PIVOT.y + Math.cos(a) * RADIUS, PIVOT.z + i * 0.006);
    rot.set(TILT_X, 0, -a);
    return { pos, rot, angle: a };
  }

  hitTargets(): THREE.Object3D[] {
    return this.cards.filter((c) => c.group.visible && !c.controlled).map((c) => c.hit);
  }

  setHovered(card: CardMesh | null) {
    if (card === this.hovered) return;
    if (card && this.interactive) this.audio.hover(card.index);
    this.hovered = card;
    for (const c of this.cards) c.hoverTarget = c === card && this.interactive ? 1 : 0;
  }

  update(dt: number, time: number) {
    const p = new THREE.Vector3();
    const r = new THREE.Euler();
    const lifted = this.interactive ? this.hovered : null;
    // waiting to be picked, the fan now and then ripples from one end to the other
    this.untouched = this.interactive && !lifted ? this.untouched + dt : 0;
    const wave = calm || this.untouched < 2.4 ? -1 : (this.untouched - 2.4) % 6.5;
    for (const c of this.cards) {
      const q = clamp((wave - c.index * 0.06) / 0.6);
      c.nudge = wave < 0 ? c.nudge * Math.exp(-dt * 12) : Math.sin(q * Math.PI) ** 2;
      // the neighbours of a lifted card make way for it, less and less further out
      const d = lifted ? c.index - lifted.index : 0;
      c.aside += ((d ? 0.036 / d : 0) - c.aside) * (1 - Math.exp(-dt * 12));
      c.updateLook(dt, time);
      if (c.controlled || !c.group.visible) continue;
      const { angle } = this.home(c.index, p, r, c.aside);
      const h = Math.max(c.hover, c.nudge * 0.3);
      p.x += Math.sin(angle) * 0.085 * h;
      p.y += Math.cos(angle) * 0.085 * h + Math.sin(time * 1.3 + c.index * 0.7) * 0.008;
      p.z += 0.07 * h;
      c.group.position.copy(p);
      // The idle sway turns each card within its own plane. Cards sit only 6 mm apart in depth, so a
      // sway that tilted them (around y) made neighbours cut through each other in a moving seam.
      c.group.rotation.set(r.x, r.y, r.z * (1 - h * 0.35) + Math.sin(time * 0.9 + c.index) * 0.012);
      c.group.scale.setScalar(1 + 0.1 * h);
    }
  }

  /**
   * Gather → swirl → deal. `from` (e.g. the witch's hands) makes cards spawn out of it.
   * `quick`: the shorter version for shuffles between draws (about 1.5 s instead of 2.5 s).
   */
  async shuffle(from?: THREE.Vector3, quick = false) {
    const pace = quick ? 0.6 : 1;
    this.interactive = false;
    this.setHovered(null);
    const center = new THREE.Vector3(0, 1.18, 0.25);
    const start = this.cards.map((c) => ({
      pos: c.group.visible ? c.group.position.clone() : (from ?? center).clone(),
      rot: c.group.rotation.clone(),
      scale: c.group.visible ? c.group.scale.x : 0.02,
    }));
    for (const c of this.cards) {
      c.controlled = true;
      c.group.visible = true;
      c.dimTarget = 0;
      c.glowBase = 0.25;
      c.inner.rotation.set(0, 0, 0);
      c.inner.position.set(0, 0, 0);
      for (const s of c.seals) s.visible = false;
    }
    this.audio.shuffle();
    // 1. gather
    await clock.tween(0.45 * pace, (k) => {
      this.cards.forEach((c, i) => {
        const s = start[i];
        c.group.position.lerpVectors(s.pos, center, k);
        c.group.position.z += i * 0.004 * k;
        c.group.rotation.set(lerp(s.rot.x, 0, k), lerp(s.rot.y, 0, k), lerp(s.rot.z, 0, k));
        c.group.scale.setScalar(lerp(s.scale, 1, k));
      });
    }, ease.inOutCubic);
    // 2. swirl around the center; each card keeps its own depth slot (i), so where the circle closes
    //    up at the start and end the stacked cards don't flicker through one another
    const phases = this.cards.map((_, i) => (i / FAN_COUNT) * Math.PI * 2);
    await clock.tween(1.05 * pace, (k, raw) => {
      const rad = Math.sin(raw * Math.PI) * 0.5;
      const spin = raw * Math.PI * 2.4;
      this.cards.forEach((c, i) => {
        const a = phases[i] + spin;
        c.group.position.set(center.x + Math.cos(a) * rad, center.y + Math.sin(a) * rad * 0.55, center.z + i * 0.004 + Math.sin(a) * 0.22 * Math.sin(raw * Math.PI));
        c.group.rotation.set(0, Math.sin(a) * 0.3 * Math.sin(raw * Math.PI), Math.cos(a) * 0.4 * Math.sin(raw * Math.PI));
        c.glowBase = 0.25 + Math.sin(raw * Math.PI) * 0.6;
      });
      if (Math.random() < 0.3) this.stage.particles.emit(center, { color: '#c9a8ff', count: 2, speed: [0.1, 0.4], size: [0.015, 0.03], spread: 0.4, life: [0.5, 1] });
      void k;
    }, ease.inOutSine);
    // 3. deal out to the fan, staggered
    const deals = this.cards.map((c, i) =>
      clock.wait(i * 0.055 * pace).then(() => {
        const sp = c.group.position.clone();
        const sr = c.group.rotation.clone();
        const { pos, rot } = this.home(i);
        this.audio.deal(i);
        // the landing bounces across the table (x, y) but not in depth or tilt, where an overshoot
        // would push a card through the one it lands next to
        return clock.tween(quick ? 0.42 : 0.5, (_, raw) => {
          const kb = ease.outBack(raw);
          const k = ease.outCubic(raw);
          c.group.position.set(lerp(sp.x, pos.x, kb), lerp(sp.y, pos.y, kb), lerp(sp.z, pos.z, k));
          c.group.rotation.set(lerp(sr.x, rot.x, k), lerp(sr.y, rot.y, k), lerp(sr.z, rot.z, kb));
        }, ease.linear).then(() => {
          c.controlled = false;
          c.glowBase = 0.12;
        });
      }),
    );
    await Promise.all(deals);
    this.interactive = true;
  }

  dimOthers(except: CardMesh | null, amount: number) {
    for (const c of this.cards) if (c !== except) c.dimTarget = amount;
  }
}
