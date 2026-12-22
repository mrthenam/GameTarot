// Motion of the DOM layer: one set of curves and one way to play a one-off. The 3D scene moves on the
// game clock (core/time.ts); this uses the browser's own animations, which mostly run off the main thread.
import { calm } from '../core/feel';

export const CURVE = {
  /** Arriving: fast off the mark, long settle. */
  out: 'cubic-bezier(.16, 1, .3, 1)',
  /** Leaving. */
  in: 'cubic-bezier(.4, 0, 1, 1)',
  inOut: 'cubic-bezier(.65, 0, .35, 1)',
};

interface Play {
  /** Seconds, like the game clock. */
  dur: number;
  delay?: number;
  ease?: string;
  /** Hold the last frame (the caller cancels it). */
  hold?: boolean;
  /** Animate this pseudo-element of the element instead. */
  pseudo?: '::before' | '::after';
}

/**
 * Play `frames` once. The element's own style is where it ends, so nothing is left behind and content
 * never depends on an animation to be seen. When the player's device asks for less motion only the
 * fade in it is kept: short, and without waiting its turn.
 */
export function play(el: Element, frames: Keyframe[], { dur, delay = 0, ease = CURVE.out, hold, pseudo }: Play): Animation {
  const fill = hold ? 'both' : 'backwards';
  if (calm) {
    const fades = frames.filter((f) => f.opacity !== undefined).map((f) => ({ opacity: f.opacity }));
    return el.animate(fades.length > 1 ? fades : [], { duration: fades.length > 1 ? Math.min(dur, 0.18) * 1000 : 0, fill, easing: 'linear', pseudoElement: pseudo });
  }
  return el.animate(frames, { duration: dur * 1000, delay: delay * 1000, easing: ease, fill, pseudoElement: pseudo });
}

/** Come up into place. */
export const rise = (el: Element | null, delay = 0, dur = 0.42, y = 10) =>
  el && play(el, [{ opacity: 0, translate: `0 ${y}px` }, { opacity: 1, translate: '0 0' }], { dur, delay });

/** A band of light crosses the element once. */
export function sheen(el: HTMLElement, delay = 0) {
  if (calm) return;
  const i = document.createElement('i');
  i.className = 'sheen';
  el.append(i);
  play(i, [{ translate: '-100% 0' }, { translate: '100% 0' }], { dur: 0.9, delay, ease: CURVE.inOut }).onfinish = () => i.remove();
}

/** Start where `from` was on the screen and grow (or shrink) into place: the same picture, moved. */
export function growFrom(el: HTMLElement, from: DOMRect, dur = 0.42) {
  if (calm) return play(el, [{ opacity: 0 }, { opacity: 1 }], { dur });
  const to = el.getBoundingClientRect();
  const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`;
  return play(el, [{ transformOrigin: '0 0', transform: start }, { transformOrigin: '0 0', transform: 'none' }], { dur });
}
