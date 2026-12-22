// Keeping the odds at 100%: change one prize and the others make room, in proportion to what they have.
import type { Prize } from './api';

type Rated = Pick<Prize, 'id' | 'rate' | 'active' | 'fallback'>;

/** Rates are kept to 4 decimals, so all sums are done in whole steps of 0.0001%. */
const STEP = 10000;
const FULL = 100 * STEP;
const units = (rate: number) => Math.round(rate * STEP);

export const activeSum = (list: Rated[]) => list.reduce((s, p) => s + (p.active ? units(p.rate) : 0), 0) / STEP;

/**
 * The list with prize `id` kept as it is and every other active prize scaled so the total is exactly
 * 100%. A prize at 0% stays there, unless all of them are: then they come back in the proportions of
 * `plan`. Paused prizes keep their rate and are not counted. With nobody to share with, the fallback
 * takes the rest; null when that is the prize being changed.
 */
export function balance<T extends Rated>(list: T[], id: string, plan: Record<string, number> = {}): T[] | null {
  const changed = list.find((p) => p.id === id);
  if (!changed?.active) return list;
  const others = list.filter((p) => p.active && p.id !== id);
  const rest = FULL - units(changed.rate);

  let weigh = (p: Rated) => units(p.rate);
  if (!others.some((p) => weigh(p) > 0)) weigh = (p) => units(plan[p.id] ?? 0);
  if (!others.some((p) => weigh(p) > 0)) weigh = (p) => (p.fallback ? 1 : 0);
  const sharing = others.filter((p) => weigh(p) > 0);
  if (!sharing.length) return rest === 0 ? list : null;

  const total = sharing.reduce((s, p) => s + weigh(p), 0);
  // rounding must not drop a rare prize to 0: it would have nothing to grow back from
  const least = rest >= sharing.length ? 1 : 0;
  const share = new Map(sharing.map((p) => [p.id, Math.max(least, Math.round((rest * weigh(p)) / total))]));
  // the few steps lost or gained by rounding go to the biggest share, where they do not show
  let off = rest - [...share.values()].reduce((s, n) => s + n, 0);
  for (const p of [...sharing].sort((a, b) => share.get(b.id)! - share.get(a.id)!)) {
    const n = Math.max(least, share.get(p.id)! + off);
    off -= n - share.get(p.id)!;
    share.set(p.id, n);
    if (off === 0) break;
  }
  return list.map((p) => (p.active && p.id !== id ? { ...p, rate: (share.get(p.id) ?? 0) / STEP } : p));
}

/** The list without prize `id`; what it had goes to the fallback, so the total stays the same. */
export function without<T extends Rated>(list: T[], id: string): T[] {
  const gone = list.find((p) => p.id === id);
  const freed = gone?.active ? units(gone.rate) : 0;
  return list.filter((p) => p.id !== id).map((p) => (p.fallback ? { ...p, rate: (units(p.rate) + freed) / STEP } : p));
}

/** Every prize back at its planned rate; one the plan does not know gets 0%, the fallback the rest. */
export function toPlan<T extends Rated>(list: T[], plan: Record<string, number>): T[] {
  const given = list.reduce((s, p) => s + (p.fallback ? 0 : units(plan[p.id] ?? 0)), 0);
  return list.map((p) => ({ ...p, rate: (p.fallback ? Math.max(0, FULL - given) : units(plan[p.id] ?? 0)) / STEP }));
}

export const sameRates = (a: Rated[], b: Rated[]) => a.length === b.length && a.every((p, i) => units(p.rate) === units(b[i].rate));
