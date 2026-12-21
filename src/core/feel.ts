// Things the player feels rather than sees, and how strongly.

/** The player asked their device for less motion: keep flashes and shaking low. */
export const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Vibrate where the phone can (Android browsers; iPhones have no such thing on the web). */
export function buzz(pattern: number | number[]) {
  if (calm) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* not allowed here */
  }
}
