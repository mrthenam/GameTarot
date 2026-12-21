// How a reveal unfolds. A draw takes one of these at random, never the same one twice in a row, so a
// player can't count their way to the end. The choice knows nothing about the prize: reading luck
// into the rhythm would be a false promise.
import { pick } from '../core/time';

export interface Rhythm {
  id: 'steady' | 'chain' | 'stubborn' | 'hush';
  /** Seconds each seal must be held. 0: it gives way on its own, right after the one before. */
  hold: [number, number, number];
  /** The last seal slams shut again once, just before it breaks. */
  stubborn?: boolean;
  /** Before the card turns: power builds up / the room falls silent / it goes off at once. */
  finale: 'rise' | 'hush' | 'snap';
}

export const RHYTHMS: Rhythm[] = [
  { id: 'steady', hold: [0.5, 0.65, 0.85], finale: 'rise' },
  { id: 'chain', hold: [1.15, 0, 0], finale: 'hush' },
  { id: 'stubborn', hold: [0.45, 0.55, 0.8], stubborn: true, finale: 'snap' },
  { id: 'hush', hold: [0.6, 0.6, 0.6], finale: 'hush' },
];

/** How the picked card travels to the player. */
export type Flight = 'spin' | 'orbit' | 'dive';
export const FLIGHTS: Flight[] = ['spin', 'orbit', 'dive'];

export function nextOf<T>(all: readonly T[], last: T | null): T {
  return pick(all.filter((x) => x !== last));
}
