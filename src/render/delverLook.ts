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
  torchLight: 12.5,
  /** The lantern's brightness (candela): the light that goes with you, which fills the shadows. 3 is softer, 0 leaves only the torches. */
  lantern: 2,
  /** How strong the soft glow round every flame is (`flameHalos.ts`), near and far: 0 none, 0.4 gentle, 1 foggy. */
  halo: 0.4,
  /** How bright the cool edge on a Fighter's outline is (`fighterLight.ts`), while the player has it on: 0 none. */
  rim: 0.7,
  /** Where the dark haze begins (m from the camera). */
  hazeNear: 8,
  /** Where it has swallowed everything: the end of a Hall or a Passage farther than this cannot be seen at all. 34 is murky, 60 shows a big Hall whole. */
  hazeFar: 34,
};

/** `DEFAULTS`, with those the address gives in their place (a number, 0 or more; anything else is left out; the haze always ends after it begins). */
export function lookFrom(search: string, hash: string): Readonly<typeof DEFAULTS> {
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

export const DELVER_LOOK = typeof location === 'undefined' ? lookFrom('', '') : lookFrom(location.search, location.hash);
