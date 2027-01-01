import type { ThemeName } from '../sim/delver/theme';

/**
 * How dark a Delver Floor is: the numbers to turn to taste (render-only: no Tuning Data, no hash, so Players online may differ). Each may also be
 * tried without an edit, by the page's address (then reload): `?torchGlow=0.3&hazeFar=45`, before or after the `#`.
 */
const DEFAULTS = {
  /** How strongly torches, braziers and fires light their whole room (`delverGlow.ts`): 0 not at all (only the few nearest you cast light), 0.3 faintly, 0.6 to the far wall. */
  torchGlow: 0,
  /** The same of lava. 0 to about 2. */
  lavaGlow: 1.3,
  /** How bright each of the few torches nearest you burns (candela): these cast the shadows (`torchShade.ts`), so the brighter against `lantern`, the deeper those look. */
  torchLight: 9,
  /** The lantern's brightness (candela): the light that goes with you, which fills the shadows. 3 is softer, 0 leaves only the torches. */
  lantern: 1.5,
  /** How strong the soft glow round every flame is (`flameHalos.ts`), near and far: 0 none, 0.4 gentle, 1 foggy. */
  halo: 0.4,
  /** The lantern's colour while the player has Cool Shadows on. */
  lanternColour: 0xc8d0e4,
  /** How bright a fight's flashes are (`combatFlash.ts`): 0 none, 1 as made, 2 twice that. */
  flash: 1,
  /** How bright the cool edge on a Fighter's outline is (`fighterLight.ts`), while the player has it on: 0 none. */
  rim: 0.7,
  /** Where the dark haze begins (m from the camera). */
  hazeNear: 8,
  /** Where it has swallowed everything: the end of a Hall or a Passage farther than this cannot be seen at all. 34 is murky, 60 shows a big Hall whole. */
  hazeFar: 34,
};

export type DelverLook = typeof DEFAULTS;

/** `DEFAULTS`, with those the address gives in their place (a number, 0 or more; anything else is left out; the haze always ends after it begins). */
export function lookFrom(search: string, hash: string): DelverLook {
  const look = { ...DEFAULTS };
  const asked = [new URLSearchParams(search), new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?')) : '')];
  for (const params of asked)
    for (const key of Object.keys(look) as (keyof typeof look)[]) {
      const text = params.get(key);
      const n = Number(text);
      if (text !== null && text.trim() !== '' && Number.isFinite(n) && n >= 0) look[key] = n;
    }
  look.hazeFar = Math.max(look.hazeFar, look.hazeNear + 1);
  return look;
}

/** As drawn now: read each frame, so the light panel (`lightPanel.ts`) may change it as you play. */
export const DELVER_LOOK: DelverLook = typeof location === 'undefined' ? lookFrom('', '') : lookFrom(location.search, location.hash);

/** How one theme is lit: its brightness against a castle's, and the colours of what is not lit by flames. */
export interface KitLight {
  /** Its flames (1: as bright as `torchLight`), and how far each reaches. Pale tiles throw back far more of a lamp than dark stone, so they need less to be as dark. */
  flames: number;
  reach: number;
  /** The lantern that goes with you. */
  lantern: number;
  /** The dim light from all round. */
  room: number;
  /** What kills, where it glows: its baked light and its lamps. */
  pit: number;
  /** The dim light's colours: from above, from below, all round, and from two sides. */
  sky: number;
  ground: number;
  around: number;
  sideA: number;
  sideB: number;
  /** What the distance fades to. */
  haze: number;
}

const CRYPT: KitLight = { flames: 1, reach: 1, lantern: 1, room: 1, pit: 1, sky: 0x6c7c9c, ground: 0x1a2232, around: 0x283042, sideA: 0xc4d4f4, sideB: 0x7a88b0, haze: 0x070504 };
/** Every theme's (`plain`: a room of none, or of one not listed). As drawn now, as `DELVER_LOOK` is. */
export const KIT_LIGHTS: Readonly<Record<'plain' | 'castle' | 'palace' | 'frostkeep', KitLight>> = {
  plain: { ...CRYPT },
  castle: { ...CRYPT },
  // A palace at night: small golden pools under its lamps, and indigo between them.
  palace: { flames: 0.45, reach: 0.75, lantern: 0.6, room: 0.65, pit: 0.35, sky: 0x5a5cb0, ground: 0x1c1838, around: 0x26244c, sideA: 0xa8a8f0, sideB: 0x6a62b8, haze: 0x070504 },
  frostkeep: { flames: 0.75, reach: 1, lantern: 0.9, room: 1, pit: 0.85, sky: 0x6c7e94, ground: 0x1a2230, around: 0x28303e, sideA: 0xb8d4f4, sideB: 0x7a88b0, haze: 0x040609 },
};
export type KitName = keyof typeof KIT_LIGHTS;
export const kitNameOf = (theme: ThemeName | undefined): KitName => (theme !== undefined && theme in KIT_LIGHTS ? (theme as KitName) : 'plain');
