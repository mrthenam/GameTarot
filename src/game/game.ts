// Game flow: entrance → shuffle → pick → three seals → flip → gift → result → again.
import * as THREE from 'three';
import { clamp, clock, ease, lerp, pick, rand } from '../core/time';
import { RARITY, type GameConfig } from './config';
import type { DrawResult, GameState } from './state';
import { Stage, INTRO_CAM } from '../scene/stage';
import { Deck } from '../scene/deck';
import { CARD_H, CARD_W, frontTexture, type CardMesh } from '../scene/cards';
import { createMagicCircle, createRays } from '../scene/fx';
import { iconUrl, fmtCountdown, type Pocket, type UI } from '../ui/ui';
import type { AudioEngine } from '../audio/audio';
import type { Voice } from '../audio/voice';
import { dotTexture } from '../scene/textures';
import { LINES } from '../data/lines';
import { ELEMENTS, type Element } from '../data/tarot';
import { Clues } from '../scene/clues';
import { buzz, calm } from '../core/feel';
import { FLIGHTS, RHYTHMS, nextOf, type Flight, type Rhythm } from './rhythm';

type Phase = 'intro' | 'entering' | 'busy' | 'idle' | 'seals' | 'result';

const TIER_COLORS = ['#8fd8ff', '#b98cff', '#ff6fb5', '#ffcf5a'].map((c) => new THREE.Color(c));
const SEAL_NEUTRAL = new THREE.Color('#e9e2ff');
/** Where the gift settles on the revealed card (card space): over its top-right corner. */
const GIFT_AT = new THREE.Vector3(CARD_W * 0.36, CARD_H * 0.38, 0.06);
/** Distance from the camera of the card being revealed. */
const REVEAL_DIST = 1.2;

/** What a quick tap is worth: tapping away at a seal breaks it too, for players who don't think to hold. */
const TAP = 0.3;

const ELEMENT_COLORS = Object.fromEntries(
  Object.entries(ELEMENTS).map(([k, e]) => [k, new THREE.Color(e.color)]),
) as Record<Element, THREE.Color>;
/** How the element's sparks move: fire climbs, water falls, wind circles, earth drops. */
const ELEMENT_SPARKS: Record<Element, { gravity?: number; swirl?: number; drag?: number }> = {
  fire: { gravity: -1.1, drag: 1.8 },
  water: { gravity: 1.3, drag: 1.4 },
  air: { swirl: 9, drag: 0.9 },
  earth: { gravity: 2.6, drag: 1.1 },
};

/** Everything the steps of one reveal share. */
interface Reveal {
  card: CardMesh;
  r: DrawResult;
  /** Rarity tier 0..3 */
  T: number;
  rhythm: Rhythm;
  pose: { pos: THREE.Vector3; scale: number; quat: THREE.Quaternion };
  /** Colour and sparks for a seal at level L: the card's element until a rarity shows. */
  tint: (L: number) => THREE.Color;
  sparks: (L: number) => { gravity?: number; swirl?: number; drag?: number };
  setMagic: (level: number, color?: THREE.Color) => void;
}

/** The seal under the player's finger. */
interface Hold {
  need: number;
  charge: number;
  /** Seconds since the player last pushed; the charge starts leaking after a moment. */
  rest: number;
  /** Slams shut again once before it gives way. */
  stubborn: boolean;
  step: (k: number, dt: number) => void;
  slam: () => void;
  done: () => void;
}

/**
 * Colour (tier) shown after each of the three seals breaks; 0 = none yet, the seal burns in the card's
 * element. A colour above 0 only ever appears when the prize really is that rare or rarer.
 */
function sealPlan(T: number): number[] {
  const r = Math.random() < 0.5;
  return [[0, 0, 0], r ? [0, 0, 1] : [0, 1, 1], r ? [0, 1, 2] : [1, 1, 2], r ? [0, 1, 3] : [1, 2, 3]][T];
}

export class Game {
  phase: Phase = 'intro';
  private stage: Stage;
  private deck: Deck;
  private ui: UI;
  private audio: AudioEngine;
  private voice: Voice;
  private state: GameState;
  private cfg: GameConfig;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private magic = createMagicCircle(1.5);
  private rays = createRays(2.0);
  private gift: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private giftGlow: THREE.Sprite;
  /** True from the first seal to the last. */
  private sealing = false;
  private holding = false;
  private heldSince = 0;
  private hold: Hold | null = null;
  /** Taps that land between two seals count for the next one. */
  private carry = 0;
  private rhythm: Rhythm | null = null;
  private flight: Flight | null = null;
  /** Dev/capture only: use this rhythm. */
  forceRhythm: Rhythm['id'] | null = null;
  private clues: Clues;
  private idleTimer = 0;
  private idleSaid = 0;
  private heartbeatRate = 0;
  private heartbeatT = 0;
  private trail: CardMesh | null = null;
  private iconTextures = new Map<string, THREE.Texture>();
  private tmp = new THREE.Vector3();

  constructor(stage: Stage, deck: Deck, ui: UI, audio: AudioEngine, voice: Voice, state: GameState, cfg: GameConfig) {
    this.stage = stage;
    this.deck = deck;
    this.ui = ui;
    this.audio = audio;
    this.voice = voice;
    this.state = state;
    this.cfg = cfg;
    stage.fxRoot.add(this.magic, this.rays);
    this.gift = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false }),
    );
    this.gift.renderOrder = 20;
    this.giftGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotTexture(), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, color: 0x000000 }));
    this.giftGlow.renderOrder = 19;
    this.gift.visible = this.giftGlow.visible = false;
    stage.scene.add(this.giftGlow, this.gift);
    this.clues = new Clues(stage.scene);
    clock.onFrame((dt, t) => this.frame(dt, t));
  }

  // ------------------------------------------------------------ input
  bindInput(canvas: HTMLCanvasElement) {
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') this.hoverAt(e.clientX, e.clientY);
    });
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.sealing) return;
      canvas.setPointerCapture(e.pointerId); // a finger that slides off the page still lets go
      this.press();
    });
    canvas.addEventListener('pointerup', (e) => {
      if (this.holding || this.sealing) this.release(); // this press belonged to a seal
      else this.tapAt(e.clientX, e.clientY, e.pointerType);
    });
    canvas.addEventListener('pointercancel', () => this.release());
    window.addEventListener('blur', () => this.release());
    canvas.addEventListener('contextmenu', (e) => e.preventDefault()); // a long press is how seals break
    window.addEventListener('keydown', (e) => {
      const enter = e.key === ' ' || e.key === 'Enter';
      // Enter/Space on a button the player can see belongs to that button (a hidden one keeps focus too)
      const onButton = e.target instanceof HTMLElement && !!e.target.closest('button, input, textarea') && e.target.offsetParent !== null;
      if (e.repeat || (enter && onButton)) return;
      // Cards are picked by pointer only: the bot guard (src/core/guard.ts) judges how a pointer got there.
      if (enter && this.sealing) {
        e.preventDefault();
        this.press();
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') this.release();
    });
  }

  private cardAt(x: number, y: number): CardMesh | null {
    this.pointer.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.stage.camera);
    const hits = this.raycaster.intersectObjects(this.deck.hitTargets(), false);
    return hits.length ? (hits[0].object.userData.card as CardMesh) : null;
  }

  private hoverAt(x: number, y: number) {
    if (this.phase !== 'idle') return;
    const c = this.cardAt(x, y);
    this.setHover(c);
    document.body.style.cursor = c || this.witchAt(x, y) ? 'pointer' : '';
  }

  /** Lift a card in the fan; the witch's eyes follow it. */
  private setHover(c: CardMesh | null) {
    if (c === this.deck.hovered) return;
    const w = this.stage.witch;
    if (c) {
      w.lookAt(c.group);
      if (!this.deck.hovered) w.setMood('curious', 1.4);
    } else w.lookAt('player');
    this.deck.setHovered(c);
  }

  private witchAt(x: number, y: number) {
    this.pointer.set((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.stage.camera);
    return this.stage.witch.hit(this.raycaster);
  }

  /** Tapping the witch: she giggles, winks and teases. */
  private poke() {
    const w = this.stage.witch;
    w.gesture('giggle');
    w.setMood('sly', 2.4);
    w.lookAt('player');
    void this.say(pick(LINES.poke), 2);
  }

  private tapAt(x: number, y: number, type: string) {
    if (this.phase !== 'idle') return;
    const c = this.cardAt(x, y);
    if (!c) {
      if (this.witchAt(x, y)) this.poke();
      else if (type !== 'mouse' && this.deck.hovered) {
        // tapping beside the fan puts the lifted card back
        this.setHover(null);
        this.ui.hint(this.idleHint());
      }
      return;
    }
    if (type !== 'mouse' && this.deck.hovered !== c) {
      this.setHover(c); // first tap on touch lifts the card
      this.ui.hint('Chạm lần nữa để chọn lá này');
      return;
    }
    void this.pickCard(c);
  }

  /** Push against the seals, until release(). (Also called by the capture script, like tap().) */
  press() {
    if (this.holding || !this.sealing) return;
    this.holding = true;
    this.heldSince = clock.time;
  }

  release() {
    if (!this.holding) return;
    this.holding = false;
    if (clock.time - this.heldSince > 0.25) return;
    // a tap rather than a hold: it still counts for something
    if (this.hold) {
      this.hold.charge += TAP;
      this.hold.rest = 0;
    } else if (this.sealing) this.carry = Math.min(TAP * 2, this.carry + TAP);
  }

  /** Break the current seal at once (capture script). */
  tap() {
    if (this.hold) {
      this.hold.stubborn = false;
      this.hold.charge = 1;
    }
  }

  private pushSeal(dt: number) {
    const h = this.hold;
    if (!h) return;
    if (this.holding) {
      h.charge += dt / h.need;
      h.rest = 0;
    } else if ((h.rest += dt) > 0.5) h.charge -= dt * 0.2;
    h.charge = clamp(h.charge);
    if (h.stubborn && h.charge > 0.9) {
      h.stubborn = false;
      h.charge = 0.35;
      h.need *= 0.75;
      h.slam();
    }
    h.step(h.charge, dt);
    if (h.charge >= 1) {
      this.hold = null;
      h.done();
    }
  }

  private idleHint() {
    return this.state.pityReady ? '✦ Năng lượng đầy — lá tiếp theo chắc chắn <b>Hiếm</b> trở lên ✦' : 'Hãy chọn một lá bài';
  }

  // ------------------------------------------------------------ per frame
  private frame(dt: number, t: number) {
    this.voice.update();
    this.pushSeal(dt);
    // Witch speech bubble follows her head on screen.
    const head = this.stage.witch.headWorld(this.tmp).project(this.stage.camera);
    this.ui.placeBubble((head.x * 0.5 + 0.5) * window.innerWidth, (-head.y * 0.5 + 0.5) * window.innerHeight);

    if (this.magic.visible) this.magic.rotation.z += dt * 0.25;
    if (this.rays.visible) this.rays.rotation.z -= dt * 0.15;

    if (this.heartbeatRate > 0) {
      this.heartbeatT -= dt;
      if (this.heartbeatT <= 0) {
        this.audio.heartbeat(Math.min(1, 0.5 + this.heartbeatRate * 0.25));
        this.heartbeatT = 1.05 / this.heartbeatRate;
      }
    }
    if (this.trail) {
      this.trail.group.getWorldPosition(this.tmp);
      this.stage.particles.emit(this.tmp, { color: '#d8c2ff', count: 3, speed: [0.05, 0.25], size: [0.012, 0.03], spread: 0.12, life: [0.4, 0.9] });
    }
    if (this.gift.visible) {
      this.gift.quaternion.copy(this.stage.camera.quaternion);
      this.gift.rotateZ(Math.sin(t * 1.6) * 0.06);
    }

    if (this.phase === 'idle') {
      this.idleTimer += dt;
      // a nudge now and then, not a running commentary
      if (this.idleTimer > 20 && this.idleSaid < 2 && this.state.turns > 0 && !this.voice.speaking) {
        this.idleTimer = 0;
        this.idleSaid++;
        void this.say(pick(LINES.idle), 2.6);
        this.stage.witch.gesture('tilt');
      }
      if (this.state.turns <= 0) {
        this.ui.hint(`Hết lượt hôm nay · lượt mới sau <b>${fmtCountdown(this.state.msUntilReset())}</b>`);
        if (this.state.refreshDay()) this.enterIdle();
      }
    }
  }

  // ------------------------------------------------------------ flow
  async enter() {
    if (this.phase !== 'intro') return;
    this.phase = 'entering';
    void this.audio.init().then(() => {
      this.audio.startMusic();
      this.audio.door();
    });
    const words = this.ui.partIntro();
    const s = this.stage;
    const lookFrom = s.lookTarget.clone();
    // doors swing open, light floods out, camera glides through the doorway
    void clock.tween(1.8, (k) => {
      s.setDoorOpen(k);
      words(k, s.doorAngle);
    }, ease.inOutCubic, 0.15);
    await clock.tween(3.2, (k) => {
      s.camBase.lerpVectors(INTRO_CAM, s.playCam(), k);
      s.lookTarget.lerpVectors(lookFrom, s.playTarget(), ease.inOutSine(Math.min(1, k * 1.2)));
    }, ease.inOutCubic, 0.5);
    s.door.visible = false;
    this.ui.showHud();
    this.ui.setTurns(this.state.turns);
    const w = this.stage.witch;
    w.lookAt('player');
    w.setMood('warm');
    w.gesture('bow');
    void this.say(LINES.welcome[0], 3);
    await clock.wait(1.1);
    w.castTarget = 1;
    w.setMood('focus');
    w.lookAt('down');
    const hands = w.handsWorld();
    this.stage.particles.emit(hands, { color: '#c9a8ff', count: 120, speed: [0.3, 1.2], size: [0.015, 0.04], spread: 0.1, life: [0.6, 1.4] });
    await this.deck.shuffle(hands);
    w.castTarget = 0;
    this.enterIdle();
  }

  private enterIdle() {
    this.phase = 'idle';
    this.idleTimer = 0;
    this.idleSaid = 0;
    this.ui.refreshCounters();
    this.ui.setTurns(this.state.turns);
    const w = this.stage.witch;
    w.idle = true;
    w.tension = 0;
    w.lookAt('player');
    if (this.state.turns > 0) {
      w.setMood('warm');
      this.deck.interactive = true;
      this.deck.dimOthers(null, 0);
      this.ui.hint(this.idleHint());
    } else {
      this.deck.interactive = false;
      this.deck.dimOthers(null, 0.6);
      w.setMood('sad');
      w.gesture('shake', 0.7);
      void this.say(LINES.noTurns[0], 4);
    }
  }

  /**
   * Reveal-card placement: left of where the result panel will be (landscape), or under the witch's
   * face on a phone for the seals; there it moves up above the panel later (fitAbove).
   */
  private revealPose() {
    const portrait = this.stage.aspect < 1;
    const vh = this.stage.viewHeight(REVEAL_DIST);
    const vw = vh * this.stage.aspect;
    let h = portrait ? vh * 0.43 : vh * 0.6;
    h = Math.min(h, (vw * (portrait ? 0.7 : 0.42)) * (CARD_H / CARD_W));
    const pos = this.stage.viewPoint(portrait ? 0 : -0.36, portrait ? -0.3 : 0.03, REVEAL_DIST);
    return { pos, scale: h / CARD_H, quat: this.stage.camera.quaternion.clone() };
  }

  /**
   * Phones: once the result panel is up, the card glides into the space between the HUD and the
   * panel, shrinking if it has to, and takes its gift, glow, rays and magic circle along. It keeps to
   * the left, so the witch can be seen reading beside it.
   */
  private async fitAbove(card: CardMesh, panelTop: number) {
    const s = this.stage;
    const W = window.innerWidth, H = window.innerHeight;
    const top = 88; // clear of the HUD, with room for the gift over the card's corner
    const room = panelTop - 12 - top;
    if (room < 60) return;
    const vh = s.viewHeight(REVEAL_DIST);
    const s0 = card.group.scale.x;
    const hPx = Math.min((s0 * CARD_H / vh) * H, room);
    const wPx = (hPx * CARD_W) / CARD_H;
    const s1 = ((hPx / H) * vh) / CARD_H;
    const x = Math.max(W * 0.3, wPx / 2 + 14);
    const p0 = card.group.position.clone();
    const q0 = card.group.quaternion.clone();
    const { p1, q1 } = s.fromView(s.revealView('result'), () => ({
      p1: s.viewPoint((2 * x) / W - 1, 1 - (2 * (top + room / 2)) / H, REVEAL_DIST),
      q1: s.camera.quaternion.clone(),
    }));
    const follow = [this.rays, this.magic].map((o) => ({ o, pos: o.position.clone(), scale: o.scale.x }));
    const giftScale = this.gift.scale.x;
    const glowScale = this.giftGlow.scale.x;
    const d = new THREE.Vector3();
    const at = new THREE.Vector3();
    void s.moveTo('result', 0.75);
    await clock.tween(0.75, (k) => {
      card.group.position.lerpVectors(p0, p1, k);
      card.group.quaternion.slerpQuaternions(q0, q1, k);
      const r = lerp(s0, s1, k) / s0;
      card.group.scale.setScalar(s0 * r);
      d.subVectors(card.group.position, p0);
      for (const f of follow) {
        f.o.position.copy(f.pos).add(d);
        f.o.scale.setScalar(f.scale * r);
      }
      card.group.updateMatrixWorld();
      card.group.localToWorld(at.copy(GIFT_AT));
      this.gift.position.copy(at);
      this.giftGlow.position.copy(at);
      this.gift.scale.setScalar(giftScale * r);
      this.giftGlow.scale.setScalar(glowScale * r);
    }, ease.inOutCubic);
  }

  /** The element signs, for warming up along with the rest of the pictures. */
  get clueTextures() {
    return this.clues.textures;
  }

  /** Have the next card's face drawn and on the graphics card before it is picked. */
  async readyNextCard() {
    await this.state.synced;
    this.stage.warmTexture(await frontTexture(this.state.nextCard.id));
  }

  async pickCard(card: CardMesh) {
    if (this.phase !== 'idle') return;
    if (this.state.turns <= 0) {
      this.stage.witch.gesture('shake', 0.6);
      void this.say(LINES.noTurns[0], 3);
      return;
    }
    this.phase = 'busy';
    let result: DrawResult | null = null;
    try {
      result = await this.state.draw(); // asks the prize server when there is one
    } catch (e) {
      console.warn(e);
      this.phase = 'idle';
      this.stage.witch.setMood('sad', 2);
      void this.say(e instanceof Error && e.message ? e.message : LINES.offline[0], 3);
      return;
    }
    if (!result) {
      this.phase = 'idle';
      return;
    }
    document.body.style.cursor = '';
    this.deck.interactive = false;
    this.deck.setHovered(null);
    this.stage.witch.idle = false;
    this.ui.hint(null);
    this.voice.preload(result.card.message); // her reading, ready by the time the card turns
    this.iconTexture(result.prize.icon); // likewise the gift's picture
    // Don't spoil a bonus turn before the reveal.
    this.ui.setTurns(this.state.turns - result.prize.extraTurns);
    void this.spendTurn(card); // from the lamp that has just gone out
    await this.reveal(card, result);
  }

  private async reveal(card: CardMesh, r: DrawResult) {
    const s = this.stage;
    const T = RARITY[r.prize.rarity].tier;
    const el = r.card.element;
    const forced = import.meta.env.DEV ? RHYTHMS.find((x) => x.id === this.forceRhythm) : undefined;
    const rhythm = (this.rhythm = forced ?? nextOf(RHYTHMS, this.rhythm));
    const magicColor = SEAL_NEUTRAL.clone();
    const v: Reveal = {
      card, r, T, rhythm,
      // on a phone the camera moves in for the reveal: place the card for where it will end up
      pose: s.fromView(s.revealView('seals'), () => this.revealPose()),
      tint: (L) => (L ? TIER_COLORS[L] : ELEMENT_COLORS[el]),
      sparks: (L) => (L ? {} : ELEMENT_SPARKS[el]),
      setMagic: (level, color) => {
        if (color) magicColor.copy(color);
        this.magic.material.color.copy(magicColor).multiplyScalar(level);
      },
    };
    this.clues.attach(card, r.card, null);
    const face = card.setFace(r.card.id).then(() => this.clues.setFace(card.frontMat.map));

    await this.flyIn(v);
    await this.breakSeals(v);
    await face;
    await this.finale(v);
    this.heartbeatRate = 0;
    await this.flip(v);

    // the gift rises from behind the card
    await clock.wait(0.45);
    s.witch.gesture('present');
    await this.showGift(card, r, v.pose.scale, v.tint(T));

    // reading + gift panel
    this.phase = 'result';
    s.witch.lookAt('player');
    const turnsAfter = this.state.turns;
    if (r.prize.extraTurns > 0) {
      void clock.wait(1.2).then(() => {
        this.ui.setTurns(turnsAfter, true);
        this.audio.upgrade(0);
      });
    }
    this.ui.refreshCounters(false); // the card and the gift are counted when they get there (clearReveal)
    this.ui.hush();
    // she reads the card aloud right after her exclamation, and the text lights up along with her;
    // on a slow connection the reading may still be loading: give it a moment rather than read it silently
    if (this.voice.has(r.card.message) && !this.voice.ready(r.card.message)) await this.voice.whenReady(r.card.message, 2);
    const reading = this.voice.play(r.card.message, true);
    if (reading) s.witch.talk(reading.delay + reading.dur, () => this.voice.level);
    const chosen = this.ui.showResult(r, turnsAfter, reading);
    const panelTop = this.ui.resultTop();
    if (panelTop !== null) void this.fitAbove(card, panelTop);
    void clock.wait(2).then(() => this.readyNextCard()); // while she reads and nothing moves much
    await chosen;
    this.voice.stop();
    s.witch.hush();
    await this.clearReveal(card, r);
    void this.enterIdleAfterShuffle();
  }

  /**
   * A point on its way across the screen, held in the camera's space so that a camera gliding meanwhile
   * doesn't bend its path. `sag`: how far the path dips on the way, in screen heights.
   */
  private wayTo(which: Pocket, from: THREE.Vector3, sag: number) {
    const cam = this.stage.camera;
    const h = this.stage.viewHeight(REVEAL_DIST);
    const at = this.ui.spot(which);
    const a = from.clone().applyMatrix4(cam.matrixWorldInverse);
    const c = new THREE.Vector3((at.x * h * cam.aspect) / 2, (at.y * h) / 2, -REVEAL_DIST);
    const b = a.clone().lerp(c, 0.45);
    b.y -= sag * h;
    return {
      /** The pocket's height at that distance. */
      size: (at.px / window.innerHeight) * h,
      point: (k: number, out: THREE.Vector3) => out.copy(a).multiplyScalar((1 - k) * (1 - k)).addScaledVector(b, 2 * k * (1 - k)).addScaledVector(c, k * k).applyMatrix4(cam.matrixWorld),
    };
  }

  /** A turn is spent: as its lamp goes out, the light crosses over into the picked card. */
  private async spendTurn(card: CardMesh) {
    if (calm) return;
    const s = this.stage;
    const color = new THREE.Color('#ffd58a');
    const lamp = this.wayTo('turns', card.group.position, 0).point;
    const from = new THREE.Vector3(), to = new THREE.Vector3(), at = new THREE.Vector3(), side = new THREE.Vector3();
    let last = 0;
    await clock.tween(0.7, (_, raw) => {
      lamp(1, from);
      card.group.getWorldPosition(to);
      side.set(1, 0, 0).applyQuaternion(s.camera.quaternion);
      // fill in the way since the last frame, so the tail is unbroken at any frame rate
      const steps = Math.max(1, Math.ceil(clock.dt * 330));
      for (let n = 1; n <= steps; n++) {
        const q = lerp(last, raw, n / steps);
        const k = q * q * (3 - 2 * q);
        // it swings out over the table and curls in, thinning as it goes
        const bow = Math.sin(k * Math.PI);
        at.lerpVectors(from, to, k).addScaledVector(side, bow * 0.3 * Math.min(1, s.aspect + 0.3));
        at.y += bow * 0.1;
        const w = 1 - k * 0.35;
        s.particles.emit(at, { color, count: 1, speed: [0.004, 0.045], size: [0.01 * w, 0.03 * w], spread: 0.012, life: [0.16, 0.5], drag: 2.5, intensity: 1.5 });
      }
      last = raw;
    }, ease.linear);
    s.particles.emit(to, { color, count: 40, speed: [0.25, 0.9], size: [0.01, 0.028], spread: 0.1, life: [0.35, 0.8] });
  }

  /** It has landed: the pocket catches it, sparks fly out from behind the button. */
  private landIn(which: 'wallet' | 'col', color: THREE.Color) {
    this.ui.receive(which, `#${color.getHexString()}`);
    this.audio.hover(which === 'col' ? 2 : 5);
    if (calm) return;
    const at = this.ui.spot(which);
    this.stage.particles.emit(this.stage.viewPoint(at.x, at.y, REVEAL_DIST), { color, count: 34, speed: [0.12, 0.5], size: [0.008, 0.022], spread: 0.02, life: [0.3, 0.75] });
  }

  /** The picked card leaves the fan and floats up to the player, each time by another way. */
  private async flyIn({ card, r, pose, setMagic }: Reveal) {
    const s = this.stage;
    const flight = (this.flight = nextOf(FLIGHTS, this.flight));
    card.controlled = true;
    card.hoverTarget = 0;
    this.deck.dimOthers(card, 1);
    this.audio.pick();
    this.audio.duck(0.6);
    s.witch.castTarget = 1;
    s.witch.lookAt(card.group);
    s.witch.setMood(r.pityTriggered ? 'sly' : 'curious');
    s.witch.gesture('leanIn');
    this.ui.bubbleTop = true;
    void this.say(r.pityTriggered ? LINES.pity[0] : pick(LINES.pick), 2.4);
    void clock.tween(1.2, (k) => (s.roomDim = k * 0.6), ease.inOutSine);
    void s.moveTo('seals', 1.3);
    const p0 = card.group.position.clone();
    const q0 = card.group.quaternion.clone();
    const s0 = card.group.scale.x;
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(pose.quat).multiplyScalar(0.3 * Math.min(1, s.aspect));
    this.trail = card;
    card.glowColor.copy(SEAL_NEUTRAL);
    await clock.tween(1.15, (k) => {
      const g = card.group;
      const arc = Math.sin(k * Math.PI);
      g.position.lerpVectors(p0, pose.pos, k);
      g.quaternion.slerpQuaternions(q0, pose.quat, k);
      if (flight === 'spin') {
        g.position.y += arc * 0.18;
        g.rotateZ(k * Math.PI * 2);
      } else if (flight === 'orbit') {
        g.position.addScaledVector(side, Math.sin(k * Math.PI * 2));
        g.position.y += arc * 0.24;
        g.rotateZ(-Math.sin(k * Math.PI * 2) * 0.7);
      } else {
        g.position.y += arc * 0.46;
        g.rotateZ(Math.sin(k * Math.PI * 3) * 0.16 * (1 - k));
      }
      g.scale.setScalar(lerp(s0, pose.scale, k) * (flight === 'dive' ? 1 - arc * 0.25 : 1));
      card.glowBase = 0.3 + k * 0.4;
    }, ease.inOutCubic);
    this.trail = null;
    card.group.quaternion.copy(pose.quat);

    // magic circle behind the card
    this.magic.visible = true;
    this.magic.position.copy(pose.pos).addScaledVector(this.forward(), 0.35);
    this.magic.quaternion.copy(pose.quat);
    this.magic.scale.setScalar(pose.scale * 0.44);
    void clock.tween(0.8, (k) => setMagic(0.35 * k), ease.outCubic);
  }

  /** The three seals: the player holds each one down, and each gives something away about the card. */
  private async breakSeals(v: Reveal) {
    const { card, r, T, rhythm, tint } = v;
    const s = this.stage;
    const plan = sealPlan(T);
    card.seals.forEach((m, i) => {
      m.visible = true;
      m.scale.setScalar(0.01);
      card.sealMats[i].opacity = 1;
    });
    const sealCol = SEAL_NEUTRAL.clone();
    let sealInt = 0.85;
    const paintSeals = () => card.sealMats.forEach((m) => m.color.copy(sealCol).multiplyScalar(sealInt));
    paintSeals();
    const spin = clock.onFrame((dt) => {
      card.seals.forEach((m, i) => (m.rotation.z += dt * (i === 1 ? -0.6 : 0.9) * (1 + this.heartbeatRate * 0.4)));
    });
    this.audio.sealBreak(0, 0);
    await clock.tween(0.55, (k) => card.seals.forEach((m, i) => m.scale.setScalar(Math.max(0.01, ease.outBack(Math.min(1, k * 1.3 - i * 0.15))))), ease.linear);
    this.phase = 'seals';
    this.sealing = true;
    this.carry = 0;
    this.heartbeatRate = 1;
    this.heartbeatT = 0;
    s.witch.setMood('tense');
    s.witch.tension = 0.25;
    void this.say(LINES.seals[0], 2.4);
    this.ui.hint('Nhấn giữ để phá phong ấn · <b>3</b>', true);

    const clueText = [
      `Nguyên tố <b>${ELEMENTS[r.card.element].name}</b> hiện ra`,
      'Một bóng hình trở mình',
      `Con số <b>${r.card.numeral}</b> bừng sáng`,
    ];
    for (let k = 0; k < 3; k++) {
      if (rhythm.hold[k]) await this.holdSeal(v, k, k ? tint(plan[k - 1]) : SEAL_NEUTRAL, sealInt);
      else await clock.wait(0.12); // the one before took this one with it
      const L = plan[k];
      const upgrade = L > (k ? plan[k - 1] : 0);
      // last seal on a big upgrade: the colour wavers before locking in
      if (k === 2 && upgrade && T >= 2) {
        this.phase = 'busy';
        s.witch.tension = 0.8;
        this.audio.riser(0.9);
        await clock.tween(0.9, (_, raw) => {
          sealCol.copy(tint(Math.floor(raw * 14) % 2 === 0 ? plan[1] : L));
          paintSeals();
          card.inner.position.set((Math.random() - 0.5) * 0.01 * raw, (Math.random() - 0.5) * 0.01 * raw, 0);
        }, ease.linear);
        card.inner.position.set(0, 0, 0);
      }
      this.breakSeal(v, k, L, upgrade);
      sealCol.copy(tint(L));
      sealInt = 1.1 + k * 0.35;
      paintSeals();
      v.setMagic(0.45 + k * 0.25, tint(L));
      card.glowColor.copy(tint(L));
      card.glowBase = 0.8 + k * 0.5 + (upgrade ? 0.4 : 0);
      this.clues.setColor(tint(L));
      void [() => this.clues.showElement(), () => this.clues.showGhost(), () => this.clues.showNumeral()][k]();
      this.ui.hint(clueText[k] + (k < 2 && rhythm.hold[k + 1] ? ` · giữ tiếp <b>${2 - k}</b>` : ''), k < 2);
      this.heartbeatRate = 1.3 + k * 0.5;
      // she pushes with the player, flinches at the crack, gasps at a colour jump
      s.witch.gesture('thrust', 0.7);
      s.witch.gesture('flinch', 0.5 + k * 0.2);
      s.witch.tension = 0.3 + k * 0.2;
      if (upgrade) {
        s.witch.setMood('surprised', 1.2);
        s.witch.gesture('recoil', 0.4 + L * 0.2);
        void this.say(LINES.upgrade[L], 1.8);
      }
      this.phase = 'busy';
      await clock.wait(k < 2 ? 0.45 : 0.35);
      if (k < 2) this.phase = 'seals';
    }
    this.sealing = this.holding = false;
    spin();
  }

  /** Wait until the player has worn seal k down: a ring closes, the card strains, the phone hums. */
  private holdSeal(v: Reveal, k: number, color: THREE.Color, glow: number): Promise<void> {
    const { card, rhythm, pose } = v;
    const s = this.stage;
    const hum = this.audio.charge();
    const beat = this.heartbeatRate;
    const tension = s.witch.tension;
    let pulse = 0;
    return new Promise((resolve) => {
      this.hold = {
        need: rhythm.hold[k],
        charge: this.carry,
        rest: 0,
        stubborn: k === 2 && !!rhythm.stubborn,
        step: (q, dt) => {
          const a = q * q * 0.009;
          card.inner.position.set((Math.random() - 0.5) * a, (Math.random() - 0.5) * a, 0);
          card.seals[k].scale.setScalar(1 - q * 0.14 + (this.holding ? Math.random() * 0.02 : 0));
          card.sealMats[k].color.copy(color).multiplyScalar(glow * (1 + q * (k ? 1.4 : 0.5)));
          this.clues.setCharge(q, color, k ? 1 : 0.6);
          this.heartbeatRate = beat + q * 1.4;
          s.witch.tension = tension + q * 0.25;
          hum.set(this.holding ? q : q * 0.4);
          if (!this.holding) return;
          if (Math.random() < 0.3 + q * 0.6) this.drawIn(pose, color, 2);
          if ((pulse -= dt) <= 0) {
            pulse = 0.1;
            buzz(Math.round(5 + q * 13));
          }
        },
        slam: () => {
          this.audio.resist();
          this.shake(0.8);
          buzz([30, 40, 60]);
          s.witch.gesture('flinch', 0.9);
          s.witch.setMood('surprised', 0.9);
          this.ui.hint('Phong ấn chống lại · <b>giữ chặt!</b>', true);
          s.particles.emit(pose.pos, { color, count: 60, speed: [0.5, 1.4], size: [0.01, 0.03], spread: 0.14, life: [0.3, 0.7] });
          void clock.tween(0.3, (q) => card.inner.scale.setScalar(1 + Math.sin(q * Math.PI) * 0.06), ease.outQuad);
        },
        done: () => {
          hum.end();
          this.clues.setCharge(0, color);
          card.inner.position.set(0, 0, 0);
          resolve();
        },
      };
      this.carry = 0;
    });
  }

  /** Sparks from around the card rushing into it. */
  private drawIn(pose: Reveal['pose'], color: THREE.Color, count: number, reach = 0.5) {
    const ang = Math.random() * Math.PI * 2;
    const from = this.tmp.set(Math.cos(ang) * reach, Math.sin(ang) * reach, 0).applyQuaternion(pose.quat).add(pose.pos);
    const dir = pose.pos.clone().sub(from).normalize();
    this.stage.particles.emit(from, { color, count, speed: [0.8, 1.2], size: [0.012, 0.03], dir, dirStrength: 0.95, life: [0.4, 0.5], drag: 0.5 });
  }

  /** The last breath before the card turns. Epic and legendary have a scene of their own. */
  private finale(v: Reveal): Promise<void> {
    if (v.T === 3) return this.storm(v);
    if (v.T === 2) return this.comets(v);
    if (v.rhythm.finale === 'hush') return this.silence(v);
    return this.build(v, v.rhythm.finale === 'snap' ? 0.45 : 1.25);
  }

  /** Power gathers and the card trembles. */
  private async build(v: Reveal, dur: number) {
    const s = this.stage;
    const { card, pose, T } = v;
    this.audio.riser(dur);
    this.audio.duck(1, 0.4);
    void clock.tween(dur, (k) => (s.roomDim = 0.6 + k * 0.3), ease.inQuad);
    await clock.tween(dur, (k) => {
      const a = k * k;
      this.tremble(card, a);
      card.glowBase = 2 + a * 3;
      v.setMagic(0.95 + a * 0.8);
      this.clues.swell(a);
      this.heartbeatRate = 2.5 + a * 2.5;
      s.witch.tension = 0.6 + a * 0.4;
      if (Math.random() < 0.7) this.drawIn(pose, v.tint(T), 2);
    }, ease.linear);
    this.tremble(card, 0);
  }

  /** Everything goes quiet and dark but the clues on the card; one heartbeat; then it turns. */
  private async silence(v: Reveal) {
    const s = this.stage;
    const { card } = v;
    const dim = s.roomDim;
    const glow = card.glowBase;
    this.audio.duck(1, 0.25);
    this.heartbeatRate = 0;
    this.ui.hint(null);
    s.witch.tension = 1;
    await clock.tween(0.55, (k) => {
      s.roomDim = lerp(dim, 1, k);
      card.glowBase = lerp(glow, 0.25, k);
      v.setMagic(lerp(0.95, 0.06, k));
      this.clues.swell(k * 0.5);
    }, ease.outCubic);
    await clock.wait(0.25);
    this.audio.heartbeat(1);
    buzz(40);
    await clock.tween(0.42, (k) => {
      card.group.scale.setScalar(v.pose.scale * (1 - k * 0.05));
      this.clues.swell(0.5 + k * 0.5);
    }, ease.outCubic);
  }

  /** Epic: the candles sink low and three comets spiral into the card. */
  private async comets(v: Reveal) {
    const s = this.stage;
    const { card, pose } = v;
    const col = TIER_COLORS[2];
    this.ui.hint(null);
    this.audio.duck(1, 0.3);
    this.audio.snuff();
    s.witch.stand = 0.6;
    s.witch.castTarget = 1;
    s.witch.setMood('awed');
    void clock.tween(0.6, (k) => {
      s.blackout = k * 0.6;
      s.roomDim = 0.6 + k * 0.3;
    }, ease.outCubic);
    await clock.wait(0.35);
    this.audio.riser(1.2);
    const at = new THREE.Vector3();
    const turn = Math.random() * Math.PI * 2;
    const pale = new THREE.Color('#ffd9ee');
    let last = 0;
    await clock.tween(1.25, (_, raw) => {
      // fill in the way since the last frame, so each comet draws an unbroken tail
      for (let n = 1; n <= 10; n++) {
        const at01 = lerp(last, raw, n / 10);
        const k = at01 * at01 * (1.6 - 0.6 * at01);
        const rad = 0.66 * (1 - k) + 0.03;
        for (let i = 0; i < 3; i++) {
          const a = turn + (i / 3) * Math.PI * 2 + k * Math.PI * 3.4;
          at.set(Math.cos(a) * rad, Math.sin(a) * rad, 0.04).applyQuaternion(pose.quat).add(pose.pos);
          s.particles.emit(at, { color: i === 1 ? pale : col, count: 1, speed: [0.01, 0.06], size: [0.016, 0.044], spread: 0.008, life: [0.25, 0.6], drag: 2.5, intensity: 2 });
        }
      }
      last = raw;
      this.tremble(card, raw * raw);
      card.glowBase = 1.6 + raw * raw * 3;
      v.setMagic(0.95 + raw * 0.6);
      this.clues.swell(raw * raw);
      this.heartbeatRate = 2 + raw * 3;
      s.witch.tension = 0.6 + raw * 0.4;
    }, ease.linear);
    this.tremble(card, 0);
    // they meet: a ring of force goes out and the light comes back with it
    this.audio.thunder(0.55);
    this.shake(1.4);
    buzz([40, 30, 120]);
    const m0 = this.magic.scale.x;
    void clock.tween(0.6, (k) => this.magic.scale.setScalar(m0 * (1 + Math.sin(k * Math.PI) * 0.9)), ease.outCubic);
    this.relight(0.6, 0.5);
  }

  /** Legendary: every candle dies, silence, three bolts of gold lightning, and the light returns in gold. */
  private async storm(v: Reveal) {
    const s = this.stage;
    const { card, pose } = v;
    const gold = TIER_COLORS[3];
    this.ui.hint(null);
    this.ui.hush();
    this.audio.duck(1, 0.3);
    this.audio.snuff();
    this.heartbeatRate = 0;
    s.witch.tension = 0;
    s.witch.stand = 1;
    s.witch.castTarget = 1;
    s.witch.setMood('awed');
    const glow = card.glowBase;
    await clock.tween(0.95, (k) => {
      s.blackout = k;
      s.roomDim = lerp(0.6, 1, k);
      card.glowBase = lerp(glow, 0.15, k);
      v.setMagic(lerp(0.95, 0.04, k));
      this.clues.swell(-k * 0.88);
    }, ease.outQuad);
    await clock.wait(0.35);
    this.audio.heartbeat(1);
    buzz(30);
    await clock.wait(0.4);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(pose.quat);
    const from = [-1, 1, 0.15];
    for (let i = 0; i < 3; i++) {
      // each one lands on an edge of the card, the last dead centre
      const target = pose.pos.clone().addScaledVector(right, (i === 2 ? 0 : from[i]) * CARD_W * 0.42 * pose.scale);
      const x = pose.pos.clone().project(s.camera).x;
      s.bolts[i].strike(s.viewPoint(x + from[i] * 0.55, 1.2, REVEAL_DIST), target, gold, 0.008 + i * 0.004, 0.42 + i * 0.1);
      this.audio.thunder(0.6 + i * 0.2);
      this.flash(gold, 0.025 + i * 0.012, 0.3); // faint: the turn of the card brings the one big flash
      this.shake(0.8 + i * 0.5);
      buzz(40 + i * 30);
      s.particles.emit(target, { color: gold, count: 60 + i * 40, speed: [0.5, 1.9], size: [0.01, 0.035], spread: 0.03, life: [0.4, 1], gravity: 1.4 });
      card.glowBase = 1.2 + i * 1.4;
      v.setMagic(0.3 + i * 0.45);
      this.clues.swell([-0.55, -0.2, 0.6][i]);
      await clock.tween(i === 2 ? 0.55 : 0.46, (k) => this.tremble(card, (0.4 + i * 0.3) * (1 - k * 0.6)), ease.linear);
    }
    this.tremble(card, 0);
    this.relight(0.8, 1);
    // and gold keeps coming down while the card turns
    void clock.tween(3, () => {
      if (Math.random() < 0.8) {
        const at = s.viewPoint(rand(-1, 1), 1.12, rand(0.9, 2));
        s.particles.emit(at, { color: gold, count: 2, speed: [0, 0.12], size: [0.008, 0.026], spread: 0.08, life: [1.4, 2.4], gravity: 0.42, drag: 0.5 });
      }
    }, ease.linear);
  }

  /** The candles catch again, leaping up before they settle. */
  private relight(dur: number, flare: number) {
    const s = this.stage;
    const from = s.blackout;
    void clock.tween(dur, (k) => (s.blackout = from * (1 - k)), ease.outCubic);
    void clock.tween(2.2, (k) => (s.flare = flare * (1 - k)), ease.inOutSine);
  }

  private tremble(card: CardMesh, a: number) {
    card.inner.position.set((Math.random() - 0.5) * 0.012 * a, (Math.random() - 0.5) * 0.012 * a, 0);
    card.inner.rotation.z = (Math.random() - 0.5) * 0.05 * a;
  }

  private shake(amount: number) {
    this.stage.shake = calm ? amount * 0.2 : amount;
  }

  /** A wash of colour over the whole picture. */
  private flash(color: THREE.Color, peak: number, dur: number, delay = 0) {
    const u = this.stage.grade.uniforms;
    (u.uFlashColor.value as THREE.Color).copy(color);
    const top = calm ? peak * 0.3 : peak;
    void clock.tween(dur, (k) => ((u.uFlash as { value: number }).value = (1 - k) * top), ease.outCubic, delay);
  }

  private async flip(v: Reveal) {
    const { card, pose, T, tint } = v;
    const s = this.stage;
    this.ui.hint(null);
    this.witchReveal(T);
    this.audio.flip(T);
    this.shake(1 + T * 0.3);
    buzz(T ? [50, 40, 90 + T * 40] : 60);
    card.seals.forEach((m) => (m.visible = false));
    this.flash(tint(T).clone().lerp(new THREE.Color(1, 1, 1), 0.55), 0.3 + T * 0.06, 0.6, 0.12);
    s.particles.emit(pose.pos, { color: tint(T), count: 220 + T * 120, speed: [0.6, 2.6 + T * 0.4], size: [0.015, 0.05], spread: 0.08, life: [0.8, 1.8 + T * 0.3], drag: 1.6, gravity: 0.15, ...v.sparks(T) });
    s.particles.emit(pose.pos, { color: '#ffffff', count: 60, speed: [0.3, 1.2], size: [0.01, 0.025], spread: 0.1, life: [0.5, 1.0] });
    this.rays.visible = true;
    this.rays.position.copy(pose.pos).addScaledVector(this.forward(), 0.3);
    this.rays.quaternion.copy(pose.quat);
    void clock.tween(0.9, (k) => {
      this.rays.scale.setScalar(pose.scale * (0.45 + k * (0.45 + T * 0.12)));
      this.rays.material.color.copy(tint(T)).multiplyScalar(lerp(2.0, 0.16 + T * 0.06, k));
    }, ease.outCubic);
    void clock.tween(0.9, (k) => v.setMagic(lerp(1.4, 0.16, k), tint(T)), ease.outCubic);
    card.glowColor.copy(tint(T));
    const dim = s.roomDim;
    await clock.tween(0.6, (k) => {
      card.inner.rotation.y = k * Math.PI;
      card.group.scale.setScalar(pose.scale * (1 + Math.sin(k * Math.PI) * 0.12));
      card.glowBase = lerp(5, 0.45 + T * 0.2, k);
    }, ease.inOutCubic);
    this.clues.detach();
    void this.say(pick(LINES.reveal[T]), 3);
    this.audio.duck(0.35, 1.5);
    void clock.tween(1.2, (k) => (s.roomDim = lerp(dim, 0.62, k)), ease.inOutSine);
    s.witch.castTarget = 0.4;
  }

  /**
   * Speech bubble + her voice, her mouth following it. Lines without a recording (e.g. a server
   * error message) type out silently with a made-up mouth rhythm. A recorded line still loading
   * (slow connection) is worth a short wait rather than going silent.
   */
  private say(text: string, hold?: number): Promise<void> {
    if (this.voice.has(text) && !this.voice.ready(text)) {
      return this.voice.whenReady(text, 0.8).then(() => this.sayNow(text, hold));
    }
    return this.sayNow(text, hold);
  }

  private sayNow(text: string, hold?: number): Promise<void> {
    // let her finish a line that is nearly done instead of cutting its last word
    const v = this.voice.play(text, this.voice.remaining() < 0.9);
    if (v) {
      this.stage.witch.talk(v.delay + v.dur, () => this.voice.level);
      const bubble = () => this.ui.say(text, Math.max(hold ?? 3.2, 1.2), v.dur * 0.9);
      return v.delay > 0.05 ? clock.wait(v.delay).then(bubble) : bubble();
    }
    this.stage.witch.talk(Math.min(2.2, [...text].length * 0.03) + 0.15);
    return this.ui.say(text, hold);
  }

  /** Her reaction to the flipped card, by rarity tier. */
  private witchReveal(T: number) {
    const w = this.stage.witch;
    w.tension = 0;
    w.setMood('warm');
    if (T === 0) {
      w.gesture('nod');
    } else if (T === 1) {
      w.setMood('delighted', 2.4);
      w.gesture('nod');
    } else {
      w.setMood('delighted');
      w.setMood(T === 3 ? 'awed' : 'surprised', T === 3 ? 1.5 : 0.8);
      w.gesture('recoil', T === 3 ? 1 : 0.7);
      void clock.wait(T === 3 ? 1.5 : 0.8).then(() => w.gesture('laugh', T === 3 ? 1 : 0.7));
      void clock.wait(4).then(() => w.setMood('warm'));
    }
  }

  private forward() {
    return this.stage.camera.getWorldDirection(new THREE.Vector3());
  }

  private breakSeal({ card, tint, sparks }: Reveal, k: number, L: number, upgrade: boolean) {
    const s = this.stage;
    const seal = card.seals[k];
    const mat = card.sealMats[k];
    const startScale = seal.scale.x;
    this.audio.sealBreak(k, L);
    if (upgrade) this.audio.upgrade(L);
    buzz(upgrade ? [60, 40, 90] : 45);
    void clock.tween(0.45, (q) => {
      seal.scale.setScalar(startScale * (1 + q * 0.9));
      mat.opacity = 1 - q;
    }, ease.outCubic).then(() => (seal.visible = false));
    this.shake(0.5 + k * 0.3 + (upgrade ? 0.5 : 0));
    const at = card.group.getWorldPosition(new THREE.Vector3());
    s.particles.emit(at, { color: tint(L), count: 70 + k * 30 + (upgrade ? 90 : 0), speed: [0.4, 1.6 + k * 0.4], size: [0.012, 0.04], spread: 0.15, life: [0.5, 1.2], ...sparks(L) });
    this.flash(tint(L), upgrade ? 0.16 : 0.05, 0.35);
    void clock.tween(0.3, (_, raw) => {
      card.inner.position.set((Math.random() - 0.5) * 0.02 * (1 - raw), (Math.random() - 0.5) * 0.02 * (1 - raw), 0);
    }, ease.linear).then(() => card.inner.position.set(0, 0, 0));
  }

  private iconTexture(name: string): THREE.Texture {
    let t = this.iconTextures.get(name);
    if (!t) {
      t = new THREE.TextureLoader().load(iconUrl(name), (done) => this.stage.warmTexture(done));
      t.colorSpace = THREE.SRGBColorSpace;
      this.iconTextures.set(name, t);
    }
    return t;
  }

  private async showGift(card: CardMesh, r: DrawResult, scale: number, color: THREE.Color) {
    const g = this.gift;
    g.material.map = this.iconTexture(r.prize.icon);
    g.material.needsUpdate = true;
    g.material.opacity = 1;
    const local0 = new THREE.Vector3(0, 0.02, -0.02);
    const size = CARD_W * 0.48 * scale;
    g.visible = this.giftGlow.visible = true;
    this.audio.gift();
    const wp = new THREE.Vector3();
    await clock.tween(0.9, (k) => {
      wp.lerpVectors(local0, GIFT_AT, k);
      wp.y += Math.sin(k * Math.PI) * CARD_H * 0.25;
      card.group.localToWorld(wp);
      g.position.copy(wp);
      g.scale.setScalar(size * (0.3 + 0.7 * k));
      this.giftGlow.position.copy(wp);
      this.giftGlow.scale.setScalar(size * 1.9 * k);
      this.giftGlow.material.color.copy(color).multiplyScalar(1.2 * k);
    }, ease.outBack);
    this.stage.particles.emit(g.position, { color, count: 80, speed: [0.3, 1.1], size: [0.01, 0.03], spread: 0.05, life: [0.5, 1.1] });
  }

  /**
   * Off the table and into the player's pockets: the card flies to the collection and the gift to the
   * bag, each counted as it lands. A gift with nothing to keep (a wish) goes along with its card.
   */
  private async clearReveal(card: CardMesh, r: DrawResult) {
    const s = this.stage;
    const color = TIER_COLORS[RARITY[r.prize.rarity].tier];
    void this.ui.hideResult();
    this.ui.hush();
    const p0 = card.group.position.clone();
    const sc0 = card.group.scale.x;
    const q0 = s.camera.quaternion.clone().invert().multiply(card.group.quaternion);
    const gp = this.gift.position.clone();
    const gs = this.gift.scale.x;
    const glow = this.giftGlow.scale.x;
    const rs = this.rays.scale.x;
    const raysCol = this.rays.material.color.clone();
    const glowCol = this.giftGlow.material.color.clone();
    const home = this.wayTo('col', p0, 0.1);
    const bag = r.prize.voucher ? this.wayTo('wallet', gp, 0.16) : null;
    const landed = { card: false, gift: !bag };
    this.audio.whoosh();
    this.ui.bubbleTop = false;
    s.witch.stand = 0;
    s.witch.lookAt(card.group);
    void s.moveTo('play', 0.9);
    if (!calm) this.trail = card;
    await clock.tween(0.7, (k, raw) => {
      const c = ease.inOutCubic(clamp(raw / 0.88));
      const g = ease.inOutCubic(clamp((raw - 0.1) / 0.9));
      if (calm) {
        card.group.scale.setScalar(sc0 * Math.max(0.01, 1 - k));
      } else {
        // thrown: it turns over once on the way and is the size of the button when it gets there
        home.point(c, card.group.position);
        card.group.scale.setScalar(lerp(sc0, (home.size * 0.8) / CARD_H, ease.inOutSine(c)));
        card.group.quaternion.copy(s.camera.quaternion).multiply(q0);
        card.group.rotateZ(-Math.sin(c * Math.PI) * 0.35);
        card.inner.rotation.y = Math.PI * (1 + 2 * c);
      }
      if (bag && !calm) {
        bag.point(g, this.gift.position);
        this.gift.scale.setScalar(lerp(gs, bag.size * 0.6, g));
        if (g > 0 && g < 1) s.particles.emit(this.gift.position, { color, count: 3, speed: [0.02, 0.16], size: [0.01, 0.026], spread: 0.03, life: [0.3, 0.7] });
      } else {
        const f = clamp(raw / 0.4);
        this.gift.position.lerpVectors(gp, card.group.position, calm ? 0 : f);
        this.gift.scale.setScalar(gs * Math.max(0.01, 1 - f));
      }
      this.giftGlow.position.copy(this.gift.position);
      this.giftGlow.scale.setScalar(glow * (this.gift.scale.x / gs));
      this.giftGlow.material.color.copy(glowCol).multiplyScalar(1 - k);
      this.rays.scale.setScalar(rs * (1 - k * 0.5));
      this.rays.material.color.copy(raysCol).multiplyScalar(1 - k);
      this.magic.material.color.multiplyScalar(0.9);
      s.roomDim = lerp(0.62, 0, k);
      if (c === 1 && !landed.card) {
        landed.card = true;
        this.trail = null;
        card.group.visible = false;
        this.landIn('col', color);
      }
      if (g === 1 && !landed.gift) {
        landed.gift = true;
        this.landIn('wallet', color);
      }
    }, ease.inCubic);
    this.gift.visible = this.giftGlow.visible = this.rays.visible = this.magic.visible = false;
    card.group.visible = false;
    card.inner.rotation.set(0, 0, 0);
    card.glowBase = 0;
    card.clearFace();
    this.audio.duck(0);
    s.witch.castTarget = 0;
    s.roomDim = s.blackout = s.flare = 0;
  }

  private async enterIdleAfterShuffle() {
    this.phase = 'busy';
    const w = this.stage.witch;
    w.tension = 0;
    w.lookAt('down');
    if (this.state.turns > 0) {
      w.setMood('focus');
      // a quicker shuffle between draws; she only sometimes says so
      if (Math.random() < 0.35) void this.say(pick(LINES.shuffle), 1.6);
      this.stage.witch.castTarget = 1;
      await this.deck.shuffle(this.stage.witch.handsWorld(), true);
      this.stage.witch.castTarget = 0;
    } else {
      // keep the fan, but out of reach
      await this.deck.shuffle(this.stage.witch.handsWorld(), true);
    }
    this.enterIdle();
  }

  /** For capture/automation: lift fan card i (null: none). */
  hoverIndex(i: number | null) {
    this.setHover(i === null ? null : this.deck.cards[i] ?? null);
  }

  /** For capture/automation: tap the witch. */
  pokeWitch() {
    if (this.phase === 'idle') this.poke();
  }

  /** For capture/automation: pick fan card i. */
  pickIndex(i: number) {
    const c = this.deck.cards[i];
    if (c) {
      this.deck.setHovered(c);
      void this.pickCard(c);
    }
  }

  get debugCfg() {
    return this.cfg;
  }
}
