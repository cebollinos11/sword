/**
 * The player's choices of how a Delver Floor (or a Duel room) is lit, each on by default, set in the Options and the in-game menu and remembered.
 * Render-only. Each is read every frame and none changes a shader's code or the number of lights, so switching one compiles nothing.
 */

/** A setting that is on unless the player turned it off. */
export interface Toggle {
  readonly on: boolean;
  /** Sets (and remembers) it, from the next frame on. */
  set(on: boolean): void;
}

/** The setting remembered under `key` (absent: on). */
export function storedToggle(key: string): Toggle {
  let on = true;
  try {
    on = localStorage.getItem(key) !== 'off';
  } catch {
    // Storage unavailable: on.
  }
  return {
    get on() {
      return on;
    },
    set(next) {
      on = next;
      try {
        if (on) localStorage.removeItem(key);
        else localStorage.setItem(key, 'off');
      } catch {
        // Storage unavailable: the choice just isn't remembered.
      }
    },
  };
}

/** Walls, pillars and Doors stop the torches' light (`torchShade.ts`). Off, the torches and the lantern are as bright as they were before there were shadows to show. */
export const torchShadows = storedToggle('sword.torchShadows');
/** A soft glow round every flame (`flameHalos.ts`). */
export const halos = storedToggle('sword.flameHalos');
/** What the torches do not reach is blue-grey; off, brown (`roomTint`, `stage.ts`, and the lantern, `delverTorches.ts`). */
export const coolShadows = storedToggle('sword.coolShadows');
/** A cool edge and the baked glow on Fighters (`fighterLight.ts`). */
export const fighterGlow = storedToggle('sword.fighterLight');
/** Steel on steel, waves, slams and shells light up what is round them (`combatFlash.ts`). */
export const combatFlashes = storedToggle('sword.combatFlashes');
/** Bright light is eased down to what the screen can show, in its own colour (`toneMap.ts`). */
export const toneMapping = storedToggle('sword.toneMapping');
