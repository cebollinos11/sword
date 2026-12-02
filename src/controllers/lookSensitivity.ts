import { clamp } from '../math';

/** The player's mouse sensitivity: a multiplier on how far the mouse turns the camera. 1 is the original feel. */
export const SENSITIVITY_MIN = 0.25;
export const SENSITIVITY_MAX = 3;
export const SENSITIVITY_STORAGE_KEY = 'sword.sensitivity';

/** A stored or chosen sensitivity held within range; 1 if it is not a number. */
function valid(value: number): number {
  return Number.isFinite(value) ? clamp(value, SENSITIVITY_MIN, SENSITIVITY_MAX) : 1;
}

function load(): number {
  try {
    const raw = localStorage.getItem(SENSITIVITY_STORAGE_KEY);
    return raw === null ? 1 : valid(Number(raw));
  } catch {
    return 1;
  }
}

let current = load();

export function getLookSensitivity(): number {
  return current;
}

/** Sets (and remembers) the sensitivity, clamped to the slider's range. */
export function setLookSensitivity(value: number): void {
  current = valid(value);
  try {
    if (current === 1) localStorage.removeItem(SENSITIVITY_STORAGE_KEY);
    else localStorage.setItem(SENSITIVITY_STORAGE_KEY, String(current));
  } catch {
    // Storage unavailable: the choice just isn't remembered.
  }
}
