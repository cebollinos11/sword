/**
 * The player's Footsteps setting: on (the default) plays every footstep heard (Fighters', allies', your own, the Crowd's); off plays none.
 * Presentation only, like the volume: it never changes the Simulation. Set on the in-game menu and remembered.
 */
export const FOOTSTEPS_STORAGE_KEY = 'sword.footsteps';

function load(): boolean {
  try {
    return localStorage.getItem(FOOTSTEPS_STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}

let current = load();

export function footstepsEnabled(): boolean {
  return current;
}

/** Sets (and remembers) whether footsteps play, from the next one on. */
export function setFootstepsEnabled(on: boolean): void {
  current = on;
  try {
    if (on) localStorage.removeItem(FOOTSTEPS_STORAGE_KEY);
    else localStorage.setItem(FOOTSTEPS_STORAGE_KEY, 'off');
  } catch {
    // Storage unavailable: the choice just isn't remembered.
  }
}
