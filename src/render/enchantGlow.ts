/**
 * How an enchanted Weapon looks in a Fighter's hand (docs/plans/delver.md, "Enchanting Weapons"): on top of its Grade tint, a violet glow in its steel and
 * motes of light shed from the blade, more and bigger with each enchantment, each enchantment's in its own style (`MoteStyle`), more of them as it swings. Render only, read from the simulated inventory, so every peer
 * sees it. Cheap: one `THREE.Points` and one trail draw per Fighter, their buffers written in place, nothing allocated a frame.
 */
import * as THREE from 'three';
import type { FighterState, Item, Vec3 } from '../sim';
import { RELIC_GOOD_LOW, RELIC_MULTIPLIERS, type RelicEffect, type RelicEffects, type TuningData } from '../tuning';

/** The enchantments' colour: a cold violet, apart from the Grade colours. */
export const ENCHANT_COLOUR = 0xb070ff;

/** The motes' colour: ENCHANT_COLOUR lightened, so they read as light against a dark Floor. */
const MOTE_COLOUR = 0xd9b8ff;

/** How far each enchantment moves the steel's emissive toward ENCHANT_COLOUR (three: 0.75 of the way). */
const TINT_PER_ENCHANT = 0.25;

/**
 * The most enchantments the look's tiers tell apart (the engraving, the spiral's strands, the trail and flare, the glint, the motes' size): more look as
 * this many there. Only the motes shed go on growing with more (`MAX_MOTE_ENCHANTS`).
 */
export const MAX_DRAWN_ENCHANTS = 3;

/**
 * The most enchantments that each add to the motes shed (docs/plans/item-grades.md, "Visuals"): a Weapon holding more sheds as many as this many would,
 * in all their styles in turn, so a high Grade's many sockets never cost more than twice a three-socket Weapon's motes.
 */
export const MAX_MOTE_ENCHANTS = 6;

/** How many of `count` enchantments add to the motes shed: all of them, up to MAX_MOTE_ENCHANTS. */
export const moteEnchants = (count: number): number => Math.min(MAX_MOTE_ENCHANTS, Math.max(0, Math.floor(count)));

/** Motes round the blade per enchantment. */
export const MOTES_PER_ENCHANT = 10;

/** A mote's size (m) at one enchantment, and how much bigger each further one makes them. */
const MOTE_SIZE = 0.26;
const MOTE_SIZE_STEP = 0.06;

/** How far (m) a mote drifts out from the blade's axis, and how many times a second it goes round. */
const ORBIT_RADIUS = 0.07;
const ORBIT_TURNS = 0.35;

/** How many enchantments `f`'s wielded Weapon holds (0 without an inventory: an enemy), at most MAX_MOTE_ENCHANTS. */
export function wieldedEnchants(f: Pick<FighterState, 'inventory'>): number {
  const inv = f.inventory;
  return moteEnchants(inv?.weapons[inv.weapon]?.enchants?.length ?? 0);
}

/** `base` (0xRRGGBB) moved toward ENCHANT_COLOUR by TINT_PER_ENCHANT for each of `count` enchantments; `base` itself for none. */
export function enchantTint(base: number, count: number): number {
  const t = Math.min(MAX_DRAWN_ENCHANTS, Math.max(0, count)) * TINT_PER_ENCHANT;
  if (t === 0) return base;
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const a = (base >> shift) & 255;
    const b = (ENCHANT_COLOUR >> shift) & 255;
    out |= Math.round(a + (b - a) * t) << shift;
  }
  return out;
}

/**
 * Where mote `k` of `n` is at `seconds` along a blade from `hilt` to `tip`, written into `out`: each slides from the hilt to the tip and starts again,
 * at its own phase, circling the blade's axis as it goes, so the motes stream up it. A pure function of its arguments, so it can be tested.
 */
export function motePlace(out: THREE.Vector3, k: number, n: number, seconds: number, hilt: Vec3, tip: Vec3): THREE.Vector3 {
  const phase = k / n;
  const along = (phase + seconds * 0.45 * (1 + (k % 3) * 0.2)) % 1;
  const turn = (phase * 7.3 + seconds * ORBIT_TURNS) * Math.PI * 2;
  const r = ORBIT_RADIUS * (0.6 + 0.4 * Math.sin(phase * 13.1 + seconds * 2));
  // Two axes across the blade: any line not along it, crossed.
  const ax = tip.x - hilt.x;
  const ay = tip.y - hilt.y;
  const az = tip.z - hilt.z;
  const len = Math.hypot(ax, ay, az) || 1;
  const ux = ax / len;
  const uy = ay / len;
  const uz = az / len;
  // u × (0, 1, 0), or u × (1, 0, 0) when the blade stands upright.
  let px = Math.abs(uy) < 0.9 ? -uz : 0;
  let py = Math.abs(uy) < 0.9 ? 0 : uz;
  let pz = Math.abs(uy) < 0.9 ? ux : -uy;
  const pl = Math.hypot(px, py, pz) || 1;
  px /= pl;
  py /= pl;
  pz /= pl;
  const qx = uy * pz - uz * py;
  const qy = uz * px - ux * pz;
  const qz = ux * py - uy * px;
  const c = Math.cos(turn) * r;
  const s = Math.sin(turn) * r;
  return out.set(hilt.x + ax * along + px * c + qx * s, hilt.y + ay * along + py * c + qy * s, hilt.z + az * along + pz * c + qz * s);
}

/**
 * The engraving on an enchanted blade, one pattern per enchantment (1 to MAX_DRAWN_ENCHANTS): how much of the violet shows, 0 to 1, at `u` across the
 * blade (0 to 1) and `v` along it, hilt to tip (0 to 1). Each level keeps the one before and adds to it: a fuller down the middle, then chevron runes up
 * it, then glowing edges and diamonds. The blade is stretched (a few cm wide, near a metre long), so the shapes are squashed in `v` to read square.
 */
export function enchantPattern(level: number, u: number, v: number): number {
  const x = Math.abs(u - 0.5) * 2; // 0 at the middle, 1 at an edge
  const spread = 0.045; // how far along the blade (v) one blade-width across (u) spans, for a 45 degree line
  let a = 0;
  if (level >= 1 && x < 0.14 && v > 0.06 && v < 0.94) a = 1;
  if (level >= 2 && x > 0.2 && x < 0.8 && v > 0.1 && v < 0.9) {
    // Chevrons pointing at the tip, every 0.1 along.
    const along = (v - x * spread * 2) % 0.1;
    if (along >= 0 && along < 0.011) a = 1;
  }
  if (level >= 3) {
    if (x > 0.86) a = 1;
    // Diamonds down the fuller.
    const d = Math.abs(((v * 4) % 1) - 0.5) / 4 / spread; // along-blade distance, in blade-widths
    if (x < 0.5 && x + d < 0.5 && v > 0.1 && v < 0.9) a = 1;
  }
  return a;
}

/** The three engraving textures (white steel, violet engraving), one per level, made once: `enchantTextures()[level - 1]`. */
let engravings: THREE.DataTexture[] | null = null;
export function enchantTextures(): readonly THREE.DataTexture[] {
  if (engravings) return engravings;
  const w = 32;
  const h = 256;
  const violet = new THREE.Color(ENCHANT_COLOUR);
  engravings = [];
  for (let level = 1; level <= MAX_DRAWN_ENCHANTS; level++) {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        // A box face's v runs up from its bottom, so row 0 (the first written) is v = 0.
        const a = enchantPattern(level, (x + 0.5) / w, (y + 0.5) / h);
        const i = (y * w + x) * 4;
        data[i] = Math.round(255 * (1 + (violet.r - 1) * a));
        data[i + 1] = Math.round(255 * (1 + (violet.g - 1) * a));
        data[i + 2] = Math.round(255 * (1 + (violet.b - 1) * a));
        data[i + 3] = 255;
      }
    const t = new THREE.DataTexture(data, w, h);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    engravings.push(t);
  }
  return engravings;
}

/**
 * What an enchantment's motes look like, from what its Relic does, so a Weapon shows what it carries at a glance:
 * - `edge` (more damage dealt, or Rage gained): hot orange sparks streaking off the blade and falling;
 * - `ward` (less damage or knockdown taken, Poise): slow pale-blue ice shards hanging close to the blade;
 * - `life` (more HP, healing): crimson drops sinking from the blade, pulsing like a heartbeat;
 * - `wild` (a trade: a good effect with a bad one, the Glass Cannon's): jittery glints flickering between two colours;
 * - `arcane` (anything else: daggers carried, sight, pace): the violet star glints.
 */
export const MOTE_STYLES = ['arcane', 'edge', 'ward', 'life', 'wild'] as const;
export type MoteStyle = (typeof MOTE_STYLES)[number];

const EDGE_EFFECTS: readonly RelicEffect[] = ['damage', 'heavyDamage', 'daggerDamage', 'kickDamage', 'kickPush', 'rageGain', 'specialPower'];
const WARD_EFFECTS: readonly RelicEffect[] = ['damageTaken', 'blockImpactTaken', 'knockdownTaken', 'poise'];
const LIFE_EFFECTS: readonly RelicEffect[] = ['maxHp', 'healOnKill'];

/** Whether `effect` at `value` is bad for its holder (a multiplier on the wrong side of 1, an addition below 0). */
function hurts(effect: RelicEffect, value: number): boolean {
  if ((RELIC_MULTIPLIERS as readonly string[]).includes(effect)) return (RELIC_GOOD_LOW as readonly string[]).includes(effect) ? value > 1 : value < 1;
  return value < 0;
}

/** The style of the motes of an enchantment with `effects` (`MOTE_STYLES`): `wild` if any effect is bad, else the first effect's kind. */
export function enchantStyle(effects: RelicEffects): MoteStyle {
  const entries = Object.entries(effects) as [RelicEffect, number][];
  if (entries.some(([e, v]) => hurts(e, v))) return 'wild';
  for (const [e] of entries) {
    if (EDGE_EFFECTS.includes(e)) return 'edge';
    if (WARD_EFFECTS.includes(e)) return 'ward';
    if (LIFE_EFFECTS.includes(e)) return 'life';
  }
  return 'arcane';
}

/** Each enchantment list's styles, worked out once per list (an inventory keeps its lists until they change). */
const stylesOf = new WeakMap<readonly Item[], readonly MoteStyle[]>();
const NO_STYLES: readonly MoteStyle[] = [];

/** The styles of `f`'s wielded Weapon's enchantments (at most MAX_MOTE_ENCHANTS; none for an enemy), in the order added. A Relic `tuning` lacks is `arcane`. */
export function wieldedStyles(f: Pick<FighterState, 'inventory'>, tuning: Pick<TuningData, 'relics'>): readonly MoteStyle[] {
  const inv = f.inventory;
  const enchants = inv?.weapons[inv.weapon]?.enchants;
  if (!enchants || enchants.length === 0) return NO_STYLES;
  let styles = stylesOf.get(enchants);
  if (!styles) {
    styles = enchants.slice(0, MAX_MOTE_ENCHANTS).map((e) => {
      const relic = tuning.relics.find((r) => r.name === e.name);
      return relic ? enchantStyle(relic.effects) : 'arcane';
    });
    stylesOf.set(enchants, styles);
  }
  return styles;
}

/** A mote's shape, as the shader draws it. */
const STAR = 0;
const ORB = 1;
const STREAK = 2;
const SHARD = 3;

/** How one style's motes look and move. Velocities in m/s, times in s. */
interface MoteLook {
  /** Its colour as it is shed, through the middle of its life, and as it fades; `alt` a second colour it flickers to (`wild`). */
  readonly hot: THREE.Color;
  readonly mid: THREE.Color;
  readonly deep: THREE.Color;
  readonly alt?: THREE.Color;
  /** The shapes its motes take, in turn. */
  readonly shapes: readonly number[];
  readonly life: number;
  /** Its size, as a factor on the tier's. */
  readonly size: number;
  /** The drift it settles into: up (down if below 0) and out from the blade. */
  readonly rise: number;
  readonly scatter: number;
  /** How much of the blade's own velocity a mote takes as it is shed, and how fast (per s) it loses it to its drift. */
  readonly inherit: number;
  readonly drag: number;
  /** How fast it turns (rad/s, at most), how much it twinkles (0 to 1), and how hard it is knocked about (m/s², `wild`). */
  readonly spin: number;
  readonly twinkle: number;
  readonly jitter: number;
  /** Whether its brightness beats like a heart (`life`). */
  readonly heartbeat: boolean;
}

const look = (hot: number, mid: number, deep: number, rest: Omit<MoteLook, 'hot' | 'mid' | 'deep' | 'alt'> & { alt?: number }): MoteLook => ({
  ...rest,
  hot: new THREE.Color(hot),
  mid: new THREE.Color(mid),
  deep: new THREE.Color(deep),
  alt: rest.alt === undefined ? undefined : new THREE.Color(rest.alt),
});

const LOOKS: Readonly<Record<MoteStyle, MoteLook>> = {
  arcane: look(0xfbf2ff, MOTE_COLOUR, ENCHANT_COLOUR, { shapes: [STAR, STAR, ORB], life: 1.1, size: 1, rise: 0.12, scatter: 0.08, inherit: 0.35, drag: 3, spin: 1.5, twinkle: 0.35, jitter: 0, heartbeat: false }),
  edge: look(0xfff4cc, 0xffa040, 0xd03818, { shapes: [STREAK, STREAK, STREAK, STAR], life: 0.75, size: 0.8, rise: -0.5, scatter: 0.45, inherit: 0.8, drag: 2.5, spin: 0, twinkle: 0.5, jitter: 0, heartbeat: false }),
  ward: look(0xffffff, 0xbfe4ff, 0x5a8cd8, { shapes: [SHARD, SHARD, STAR], life: 1.5, size: 0.8, rise: 0.03, scatter: 0.03, inherit: 0.15, drag: 6, spin: 0.8, twinkle: 0.55, jitter: 0, heartbeat: false }),
  life: look(0xfff0f0, 0xff5468, 0xa00c28, { shapes: [ORB, ORB, ORB, STAR], life: 1.2, size: 0.85, rise: -0.25, scatter: 0.02, inherit: 0.3, drag: 4, spin: 0.5, twinkle: 0, jitter: 0, heartbeat: true }),
  wild: look(0xffffff, 0xff3d9a, 0x8a3dff, { alt: 0x3dffb0, shapes: [STAR, STREAK, ORB], life: 0.7, size: 0.9, rise: 0.1, scatter: 0.2, inherit: 0.6, drag: 3, spin: 4, twinkle: 0.6, jitter: 3, heartbeat: false }),
};

/**
 * How a mote is drawn: not a texture but a shape worked out per pixel. A star glint (a hot core, a soft halo and two thin crossed rays, plus shorter
 * diagonal rays from two enchantments on), a round orb, a streak stretched along the way it moves across the screen, or a faceted diamond shard, turned
 * by its own spin. Additive, so overlapping motes brighten, and faded by the fog like the rest of the Floor (rather than tinted toward its colour, which
 * additive light would make glow).
 */
const moteVertexShader = /* glsl */ `
  attribute float aSize;
  attribute float aAngle;
  attribute float aShape;
  attribute vec3 aVelocity;
  attribute vec3 color;
  uniform vec2 uHalf;
  varying vec3 vColour;
  varying float vAngle;
  varying float vShape;
  varying float vStretch;
  #include <fog_pars_vertex>
  void main() {
    vColour = color;
    vAngle = aAngle;
    vShape = aShape;
    vStretch = 1.0;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    float size = aSize * uHalf.y / max(0.05, -mvPosition.z);
    if (aShape > 1.5 && aShape < 2.5) {
      // A streak: as long as the way it moves in a twentieth of a second, laid along that way on the screen.
      vec4 ahead = projectionMatrix * (modelViewMatrix * vec4(position + aVelocity * 0.05, 1.0));
      vec2 d = (ahead.xy / ahead.w - gl_Position.xy / gl_Position.w) * uHalf;
      float len = length(d) * 2.0;
      vAngle = atan(-d.y, d.x);
      vStretch = clamp(len / max(size, 1.0), 1.0, 5.0);
      size *= vStretch;
    }
    gl_PointSize = size;
    #include <fog_vertex>
  }
`;

const moteFragmentShader = /* glsl */ `
  uniform float uLevel;
  varying vec3 vColour;
  varying float vAngle;
  varying float vShape;
  varying float vStretch;
  #include <fog_pars_fragment>
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float c = cos(vAngle);
    float s = sin(vAngle);
    p = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
    float r2 = dot(p, p);
    float core = exp(-r2 * 40.0);
    float alpha;
    if (vShape < 0.5) {
      float halo = exp(-r2 * 7.0) * 0.3;
      vec2 a = abs(p);
      // Two long thin rays, tapering to nothing at the sprite's edge.
      float rays = exp(-a.y * 30.0) * max(0.0, 1.0 - a.x) + exp(-a.x * 30.0) * max(0.0, 1.0 - a.y);
      // Two shorter, fainter diagonal ones, from two enchantments on.
      vec2 q = abs(vec2(p.x + p.y, p.x - p.y)) * 0.7071;
      float diagonal = (exp(-q.y * 40.0) * max(0.0, 1.0 - q.x * 1.8) + exp(-q.x * 40.0) * max(0.0, 1.0 - q.y * 1.8)) * 0.55 * step(1.5, uLevel);
      alpha = core + halo + (rays * rays + diagonal) * 0.85;
    } else if (vShape < 1.5) {
      alpha = exp(-r2 * 9.0) + core;
    } else if (vShape < 2.5) {
      // Thin across (its width the sprite's unstretched size), bright at its head (the way it moves), trailing off behind.
      float across = p.y * vStretch;
      float along = p.x * 0.5 + 0.5;
      alpha = exp(-across * across * 25.0) * smoothstep(0.0, 0.85, along) * smoothstep(1.0, 0.9, along) * 1.4;
      core = exp(-across * across * 25.0) * smoothstep(0.7, 0.9, along) * smoothstep(1.0, 0.9, along);
    } else {
      // A long diamond, filled faintly with a bright rim, and a glint at its middle.
      float d = abs(p.x) * 1.7 + abs(p.y) * 1.0;
      float inside = 1.0 - smoothstep(0.82, 0.9, d);
      alpha = inside * (0.35 + 0.65 * smoothstep(0.55, 0.85, d)) + core * 0.8 + exp(-r2 * 6.0) * 0.15;
    }
    alpha = clamp(alpha, 0.0, 1.0);
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        alpha *= exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        alpha *= 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
      #endif
    #endif
    if (alpha < 0.004) discard;
    // White-hot where the light is densest, its own colour toward the edges.
    gl_FragColor = vec4(mix(vColour, vec3(dot(vColour, vec3(0.333))) * 1.6, clamp(core * 0.8, 0.0, 1.0)), alpha);
    #include <colorspace_fragment>
  }
`;

/**
 * How many motes each enchantment sheds a second: a few while the blade is still, and more the faster it moves (its tip's speed, in m/s, adding
 * SHED_PER_SPEED of the still rate for each m/s, up to SHED_SWING_MOST more), so a swing throws a burst of them.
 */
const MOTES_SHED_PER_ENCHANT = 4;
const SHED_PER_SPEED = 0.3;
const SHED_SWING_MOST = 5;
/** A blade moving further than this (m) in one frame was put somewhere new, not swung: no velocity, no burst. */
const BLADE_JUMP = 1.5;
/** The longest any mote lives, and the most alive at once. */
const LONGEST_LIFE = Math.max(...MOTE_STYLES.map((s) => LOOKS[s].life));
/** How many motes a second a still blade holding `count` enchantments sheds (a swing multiplies it): MOTES_SHED_PER_ENCHANT for each, up to MAX_MOTE_ENCHANTS. */
export const moteRate = (count: number): number => moteEnchants(count) * MOTES_SHED_PER_ENCHANT;
const MOTE_CAPACITY = Math.ceil(MAX_MOTE_ENCHANTS * MOTES_SHED_PER_ENCHANT * (1 + SHED_SWING_MOST) * LONGEST_LIFE * 0.6) + 16;

/**
 * Each tier adds a look of its own, not just more motes. From two enchantments: a spiral winding up the blade, one strand per enchantment in its
 * style's colour, riding with the blade (not shed). At three: a glowing trail behind the blade's edge while it swings fast, and a flare at its tip
 * every few seconds.
 */
const SPIRAL_FROM = 2;
const SPIRAL_PER_STRAND = 9;
/** How many times a strand goes round the blade, how fast (per s) its motes climb it, how fast (rad/s) it turns, and how far (m) from the blade's axis. */
const SPIRAL_TURNS = 1.6;
const SPIRAL_CLIMB = 0.3;
const SPIRAL_SPIN = 1.4;
const SPIRAL_RADIUS = 0.05;
/** How long (s) a tier's own look takes to come in or go. */
const TIER_FADE = 0.4;
const TRAIL_FROM = 3;
/** The trail's samples (one a frame), how long (s) one shows, the tip speeds (m/s) it starts and is full at, and where along the blade (hilt 0, tip 1) it starts. */
const TRAIL_SAMPLES = 20;
const TRAIL_TIME = 0.1;
const TRAIL_SLOW = 3;
const TRAIL_FAST = 9;
const TRAIL_INNER = 0.55;
/**
 * The glint: every so often (GLINT_EVERY s, sooner with more enchantments, at a moment of its own in each span, so Fighters do not glint
 * together) a band of light sweeps up the steel from hilt to tip in GLINT_TIME s, in one enchantment's colour (each in turn), and the whole
 * blade glows with it. At three enchantments the tip flares as the glint reaches it.
 */
const GLINT_EVERY = [12, 9, 7] as const;
const GLINT_TIME = 0.45;
/** Where the glint is when the tip flares (0 hilt, 1 tip). */
const FLARE_ALONG = 0.95;
/** How long (s) the tip's flare lasts, and its size against a mote's. */
const FLARE_TIME = 0.4;
const FLARE_SIZE = 3.2;
/** The motes drawn: the shed ones, then the spiral's, then the flare, then the glint's sparkle (a soft halo and a star riding up the blade with it). */
const SPIRAL_AT = MOTE_CAPACITY;
/** Where the glint's band starts and ends (along the blade, hilt 0 to tip 1): off the steel at both ends, so it comes in and goes out. */
const GLINT_FROM = -0.2;
const GLINT_TO = 1.2;

/**
 * The glint on the steel, as `glintAt` works it out: how far along it the band is (GLINT_FROM to GLINT_TO), and how far through its sweep (0 to 1),
 * and which glint this is (counting from 0); `on` false between glints.
 */
export interface Glint {
  on: boolean;
  along: number;
  through: number;
  count: number;
}

/**
 * The glint on a blade holding `enchants` enchantments at `seconds`, written into `out`. `seed` (0 to 1) picks this blade's own moments, so no two
 * Fighters glint together. A pure function of its arguments, so it can be tested.
 */
export function glintAt(out: Glint, enchants: number, seconds: number, seed: number): Glint {
  const c = Math.min(MAX_DRAWN_ENCHANTS, Math.max(0, enchants));
  out.on = false;
  if (c === 0) return out;
  const every = GLINT_EVERY[c - 1]!;
  const t = seconds + seed * every;
  const span = Math.floor(t / every);
  // Somewhere in its span, the same each time it is asked.
  const start = span * every + frac(Math.sin((span + seed * 97) * 78.233) * 43758.5453) * (every - GLINT_TIME);
  const through = (t - start) / GLINT_TIME;
  if (through < 0 || through >= 1) return out;
  out.on = true;
  out.through = through;
  // Easing in and out, so it slows at the ends.
  out.along = GLINT_FROM + (GLINT_TO - GLINT_FROM) * (through * through * (3 - 2 * through));
  out.count = span;
  return out;
}

/** The steel's glint as a shader patch reads it (`steelGlintPatch`): the blade (world, hilt and hilt to tip), the band's place, and both colours (with their strength). */
export interface GlintUniforms {
  readonly uGlintHilt: { value: THREE.Vector3 };
  readonly uGlintAxis: { value: THREE.Vector3 };
  readonly uGlintAt: { value: number };
  readonly uGlintColour: { value: THREE.Color };
  readonly uGlowColour: { value: THREE.Color };
}

export const glintUniforms = (): GlintUniforms => ({
  uGlintHilt: { value: new THREE.Vector3() },
  uGlintAxis: { value: new THREE.Vector3(0, 1, 0) },
  uGlintAt: { value: -10 },
  uGlintColour: { value: new THREE.Color(0, 0, 0) },
  uGlowColour: { value: new THREE.Color(0, 0, 0) },
});

/**
 * Patch a Weapon's steel to glint: add light where the band crosses the blade (and a glow over all of it), only near the blade's line, so the
 * shield's boss and the pommel stay as they are. World positions, so a blade of many pieces (a scimitar's) glints as one.
 */
export function steelGlintPatch(uniforms: GlintUniforms): (shader: Parameters<THREE.Material['onBeforeCompile']>[0]) => void {
  return (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vGlintWorld;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n  vGlintWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    );
    shader.fragmentShader = `varying vec3 vGlintWorld;\nuniform vec3 uGlintHilt;\nuniform vec3 uGlintAxis;\nuniform float uGlintAt;\nuniform vec3 uGlintColour;\nuniform vec3 uGlowColour;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
  {
    vec3 rel = vGlintWorld - uGlintHilt;
    float len2 = max(dot(uGlintAxis, uGlintAxis), 1e-6);
    float along = dot(rel, uGlintAxis) / len2;
    float off = length(rel - uGlintAxis * along);
    float near = smoothstep(0.14, 0.07, off) * step(-0.06, along) * step(along, 1.08);
    float band = exp(-pow((along - uGlintAt) * 9.0, 2.0));
    totalEmissiveRadiance += (uGlintColour * band + uGlowColour) * near;
  }`,
    );
  };
}
const FLARE_AT = SPIRAL_AT + MAX_DRAWN_ENCHANTS * SPIRAL_PER_STRAND;
const GLINT_SPARKLE_AT = FLARE_AT + 1;
const DRAWN_MOTES = GLINT_SPARKLE_AT + 2;

/** The trail's shader: vertex colours added to what is behind, faded by the fog like the motes. */
const trailVertexShader = /* glsl */ `
  attribute vec3 color;
  varying vec3 vColour;
  #include <fog_pars_vertex>
  void main() {
    vColour = color;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const trailFragmentShader = /* glsl */ `
  varying vec3 vColour;
  #include <fog_pars_fragment>
  void main() {
    float alpha = 1.0;
    #ifdef USE_FOG
      #ifdef FOG_EXP2
        alpha = exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
      #else
        alpha = 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
      #endif
    #endif
    gl_FragColor = vec4(vColour, alpha);
    #include <colorspace_fragment>
  }
`;

/** The blade's axis (unit) and two unit axes across it, written by `bladeAxes` (scratch, so nothing is allocated). */
const axisU = new THREE.Vector3();
const axisP = new THREE.Vector3();
const axisQ = new THREE.Vector3();
function bladeAxes(hx: number, hy: number, hz: number, tx: number, ty: number, tz: number): number {
  axisU.set(tx - hx, ty - hy, tz - hz);
  const len = axisU.length() || 1;
  axisU.divideScalar(len);
  // Any line not along the blade, crossed with it.
  if (Math.abs(axisU.y) < 0.9) axisP.set(-axisU.z, 0, axisU.x);
  else axisP.set(0, axisU.z, -axisU.y);
  axisP.normalize();
  axisQ.crossVectors(axisU, axisP);
  return len;
}

/** 0 for `x` at `a` or below, 1 at `b` or above, eased between. */
function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** The heartbeat: a double thump, period 0.9 s, its brightness 0.7 to about 1.4. */
function heartbeat(seconds: number): number {
  const t = seconds % 0.9;
  return 0.7 + 0.7 * (Math.exp(-(((t - 0.05) / 0.05) ** 2)) + 0.6 * Math.exp(-(((t - 0.25) / 0.05) ** 2)));
}

/**
 * The motes round one Fighter's blade: hidden while it holds no enchantment. Each enchantment sheds its own style (`MoteStyle`). They are shed from
 * the blade, taking some of its velocity, and then stay in WORLD space, drifting, spinning, twinkling and fading, so a swing throws them off along the
 * cut instead of riding with the weapon. Its `points` may hang off the Fighter's root (for its visibility) but take no transform from it: their
 * positions are world positions.
 */
export class EnchantMotes {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly positions = new Float32Array(DRAWN_MOTES * 3);
  private readonly colours = new Float32Array(DRAWN_MOTES * 3);
  private readonly sizes = new Float32Array(DRAWN_MOTES);
  private readonly angles = new Float32Array(DRAWN_MOTES);
  private readonly shapes = new Float32Array(DRAWN_MOTES);
  private readonly velocity = new Float32Array(DRAWN_MOTES * 3);
  /** The velocity each mote settles into (its style's drift). */
  private readonly drift = new Float32Array(MOTE_CAPACITY * 3);
  /** Each mote's style (an index into MOTE_STYLES), and its own variety: its size (a factor), its spin (rad/s) and where its twinkle starts. */
  private readonly style = new Uint8Array(MOTE_CAPACITY);
  private readonly scale = new Float32Array(MOTE_CAPACITY);
  private readonly spin = new Float32Array(MOTE_CAPACITY);
  private readonly twinkle = new Float32Array(MOTE_CAPACITY);
  private readonly born = new Float32Array(MOTE_CAPACITY).fill(-1e9);
  private readonly at = new THREE.Vector3();
  private readonly tint = new THREE.Color();
  private readonly buffer = new THREE.Vector2();
  /** The blade's hilt and tip last frame (world), to know how fast it moves. */
  private readonly lastHilt = new THREE.Vector3();
  private readonly lastTip = new THREE.Vector3();
  private readonly hiltVelocity = new THREE.Vector3();
  private readonly tipVelocity = new THREE.Vector3();
  private bladeSeen = false;
  /**
   * The trail behind the blade's edge (three enchantments): a ribbon from TRAIL_INNER along the blade to its tip, through where it was the last
   * TRAIL_SAMPLES frames. Like `points`, its positions are the world's.
   */
  readonly trail: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly trailPositions = new Float32Array(TRAIL_SAMPLES * 2 * 3);
  private readonly trailColours = new Float32Array(TRAIL_SAMPLES * 2 * 3);
  /** The samples, a ring (newest at `trailNext - 1`): inner and tip points, when, and the tip's speed then. */
  private readonly samples = new Float32Array(TRAIL_SAMPLES * 6);
  private readonly sampleTime = new Float32Array(TRAIL_SAMPLES).fill(-1e9);
  private readonly sampleSpeed = new Float32Array(TRAIL_SAMPLES);
  private trailNext = 0;
  /** How far in (0 to 1) each tier's own look is: the spiral, and the trail and flare. */
  private spiralIn = 0;
  private topIn = 0;
  private readonly trailColour = new THREE.Color();
  /** This blade's glint (`glintAt`, from its own `seed`), the colours it lights the steel with (`glintUniforms`), and when its tip last flared. */
  readonly glint: Glint = { on: false, along: 0, through: 0, count: 0 };
  readonly glintColour = new THREE.Color(0, 0, 0);
  readonly glowColour = new THREE.Color(0, 0, 0);
  private flareAt = -1e9;
  private flareCount = -1;
  private next = 0;
  private last = -1;
  private owe = 0;
  private serial = 0;

  /** `seed` (0 to 1): this blade's own moments to glint, so no two Fighters glint together. */
  constructor(private readonly seed = Math.random()) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', new THREE.BufferAttribute(this.colours, 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aAngle', new THREE.BufferAttribute(this.angles, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aShape', new THREE.BufferAttribute(this.shapes, 1).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('aVelocity', new THREE.BufferAttribute(this.velocity, 3).setUsage(THREE.DynamicDrawUsage));
    const material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uHalf: { value: new THREE.Vector2(400, 400) }, uLevel: { value: 1 } }]),
      vertexShader: moteVertexShader,
      fragmentShader: moteFragmentShader,
      fog: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geometry, material);
    this.points.visible = false;
    // Its box changes every frame, and its positions are already the world's: never culled, never moved with a parent.
    this.points.frustumCulled = false;
    this.points.matrixAutoUpdate = false;
    this.points.matrixWorldAutoUpdate = false;
    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute('position', new THREE.BufferAttribute(this.trailPositions, 3).setUsage(THREE.DynamicDrawUsage));
    trailGeometry.setAttribute('color', new THREE.BufferAttribute(this.trailColours, 3).setUsage(THREE.DynamicDrawUsage));
    // Two triangles between each sample and the next, oldest to newest (the vertices are written in that order each frame).
    const index: number[] = [];
    for (let k = 0; k + 1 < TRAIL_SAMPLES; k++) index.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    trailGeometry.setIndex(index);
    this.trail = new THREE.Mesh(
      trailGeometry,
      new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        vertexShader: trailVertexShader,
        fragmentShader: trailFragmentShader,
        fog: true,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    this.trail.visible = false;
    this.trail.frustumCulled = false;
    this.trail.matrixAutoUpdate = false;
    this.trail.matrixWorldAutoUpdate = false;
    // Sized in world metres, like PointsMaterial's sizeAttenuation: half the drawing buffer's height in pixels per metre at one metre away.
    this.points.onBeforeRender = (renderer) => {
      renderer.getDrawingBufferSize(this.buffer);
      (material.uniforms.uHalf!.value as THREE.Vector2).set(this.buffer.x * 0.5, this.buffer.y * 0.5);
    };
  }

  /** How many motes are alive at `seconds`. */
  alive(seconds: number): number {
    let n = 0;
    for (let i = 0; i < MOTE_CAPACITY; i++) if (seconds - this.born[i]! < LOOKS[MOTE_STYLES[this.style[i]!]!].life) n++;
    return n;
  }

  /**
   * Shed motes, one style per enchantment in `styles`, from the blade `hilt` to `tip` (given in the world's frame, plus `origin` if they are drawn
   * offset) at `seconds`, more the faster it moves, and move the ones already shed. None sheds nothing: the ones left fade out.
   */
  update(styles: readonly MoteStyle[], hilt: Vec3, tip: Vec3, seconds: number, origin: Vec3 = ZERO): void {
    // The tiers of the look go by up to MAX_DRAWN_ENCHANTS; the motes shed by up to MAX_MOTE_ENCHANTS, each in its own style.
    const c = Math.min(MAX_DRAWN_ENCHANTS, styles.length);
    const shed = moteEnchants(styles.length);
    const dt = this.last < 0 || seconds < this.last ? 0 : Math.min(0.1, seconds - this.last);
    this.last = seconds;
    // The blade's velocity, at its hilt and its tip (none on its first frame, or when it was put somewhere new).
    const hx = hilt.x + origin.x, hy = hilt.y + origin.y, hz = hilt.z + origin.z;
    const tx = tip.x + origin.x, ty = tip.y + origin.y, tz = tip.z + origin.z;
    const jumped = !this.bladeSeen || Math.hypot(tx - this.lastTip.x, ty - this.lastTip.y, tz - this.lastTip.z) > BLADE_JUMP;
    if (dt > 0 && !jumped) {
      this.hiltVelocity.set(hx - this.lastHilt.x, hy - this.lastHilt.y, hz - this.lastHilt.z).divideScalar(dt);
      this.tipVelocity.set(tx - this.lastTip.x, ty - this.lastTip.y, tz - this.lastTip.z).divideScalar(dt);
    } else if (jumped) {
      this.hiltVelocity.set(0, 0, 0);
      this.tipVelocity.set(0, 0, 0);
      this.sampleTime.fill(-1e9);
    }
    this.lastHilt.set(hx, hy, hz);
    this.lastTip.set(tx, ty, tz);
    this.bladeSeen = true;
    const swing = Math.min(SHED_SWING_MOST, this.tipVelocity.length() * SHED_PER_SPEED);
    this.owe += moteRate(shed) * (1 + swing) * dt;
    const n = shed * MOTES_PER_ENCHANT;
    const ax = tx - hx, ay = ty - hy, az = tz - hz;
    const len2 = ax * ax + ay * ay + az * az || 1;
    for (; this.owe >= 1; this.owe -= 1) {
      const i = this.next;
      this.next = (this.next + 1) % MOTE_CAPACITY;
      const serial = this.serial++;
      // Each enchantment in turn, and a fresh place along the blade each time, so a sweep sheds a fan of them.
      const styleName = styles[serial % shed]!;
      const look = LOOKS[styleName];
      motePlace(this.at, serial % Math.max(1, n), Math.max(1, n), seconds, hilt, tip);
      const x = this.at.x + origin.x, y = this.at.y + origin.y, z = this.at.z + origin.z;
      this.positions[i * 3] = x;
      this.positions[i * 3 + 1] = y;
      this.positions[i * 3 + 2] = z;
      const along = Math.min(1, Math.max(0, ((x - hx) * ax + (y - hy) * ay + (z - hz) * az) / len2));
      const a = serial * 2.399963;
      const shape = look.shapes[Math.floor(serial / shed) % look.shapes.length]!;
      this.style[i] = MOTE_STYLES.indexOf(styleName);
      this.shapes[i] = shape;
      this.scale[i] = look.size * (shape === ORB && styleName === 'arcane' ? 0.4 : 1) * (0.75 + 0.5 * frac(Math.sin(a * 12.9898) * 43758.5453));
      this.spin[i] = (frac(a * 0.618) - 0.5) * 2 * look.spin;
      this.twinkle[i] = a * 5.3;
      this.angles[i] = a;
      const rise = look.rise * (0.6 + 0.4 * Math.sin(a * 3.1));
      this.drift[i * 3] = Math.cos(a) * look.scatter;
      this.drift[i * 3 + 1] = rise;
      this.drift[i * 3 + 2] = Math.sin(a) * look.scatter;
      // Its drift, plus some of the blade's velocity where it was shed.
      const k = look.inherit;
      this.velocity[i * 3] = this.drift[i * 3]! + k * (this.hiltVelocity.x + (this.tipVelocity.x - this.hiltVelocity.x) * along);
      this.velocity[i * 3 + 1] = rise + k * (this.hiltVelocity.y + (this.tipVelocity.y - this.hiltVelocity.y) * along);
      this.velocity[i * 3 + 2] = this.drift[i * 3 + 2]! + k * (this.hiltVelocity.z + (this.tipVelocity.z - this.hiltVelocity.z) * along);
      this.born[i] = seconds;
    }
    if (shed === 0) this.owe = 0;
    let live = false;
    const size = MOTE_SIZE + MOTE_SIZE_STEP * (Math.max(1, c) - 1);
    const beat = heartbeat(seconds);
    for (let i = 0; i < MOTE_CAPACITY; i++) {
      const look = LOOKS[MOTE_STYLES[this.style[i]!]!];
      const age = seconds - this.born[i]!;
      const t = age / look.life;
      const on = age < look.life && age >= 0;
      if (!on) {
        this.sizes[i] = 0;
        this.colours[i * 3] = this.colours[i * 3 + 1] = this.colours[i * 3 + 2] = 0;
        continue;
      }
      // Pops in, then fades; twinkling as it goes.
      const sparkle = 1 - look.twinkle + look.twinkle * (0.5 + 0.5 * Math.sin(this.twinkle[i]! + age * (9 + this.spin[i]! * 2)));
      const fade = Math.min(1, t * 10) * (1 - t) ** 1.2 * sparkle * (look.heartbeat ? beat : 1);
      // Losing the blade's velocity to its drift, knocked about by its jitter.
      const settle = 1 - Math.exp(-look.drag * dt);
      for (let j = 0; j < 3; j++) {
        const v = i * 3 + j;
        let vel = this.velocity[v]! + (this.drift[v]! - this.velocity[v]!) * settle;
        if (look.jitter > 0) vel += (frac(Math.sin((seconds * 60 + i * 7 + j * 13) * 12.9898) * 43758.5453) - 0.5) * 2 * look.jitter * dt;
        this.velocity[v] = vel;
        this.positions[v] = this.positions[v]! + vel * dt;
      }
      this.angles[i] = this.angles[i]! + this.spin[i]! * dt;
      // Grows to full size as it pops in, then shrinks as it fades; flaring a little with its twinkle.
      this.sizes[i] = size * this.scale[i]! * (0.5 + 0.5 * Math.min(1, t * 6)) * (1 - 0.5 * t) * (0.85 + 0.15 * sparkle);
      if (t < 0.35) this.tint.copy(look.hot).lerp(look.mid, t / 0.35);
      else this.tint.copy(look.mid).lerp(look.deep, Math.min(1, (t - 0.35) / 0.65));
      if (look.alt && Math.sin(seconds * 23 + this.twinkle[i]!) > 0.2) this.tint.lerp(look.alt, 0.85);
      this.colours[i * 3] = this.tint.r * fade;
      this.colours[i * 3 + 1] = this.tint.g * fade;
      this.colours[i * 3 + 2] = this.tint.b * fade;
      if (fade > 0) live = true;
    }
    const ramp = dt / TIER_FADE;
    this.spiralIn = Math.min(1, Math.max(0, this.spiralIn + (c >= SPIRAL_FROM ? ramp : -ramp)));
    this.topIn = Math.min(1, Math.max(0, this.topIn + (c >= TRAIL_FROM ? ramp : -ramp)));
    this.lightGlint(styles, c, seconds);
    if (this.spiral(styles, hx, hy, hz, tx, ty, tz, seconds, size)) live = true;
    if (this.flare(styles, tx, ty, tz, seconds, size)) live = true;
    if (this.sparkle(hx, hy, hz, tx, ty, tz, seconds, size)) live = true;
    if (dt > 0) this.sample(hx, hy, hz, tx, ty, tz, seconds);
    this.drawTrail(styles, seconds);
    this.points.visible = live;
    if (!live) return;
    const geometry = this.points.geometry;
    for (const name of MOTE_ATTRIBUTES) geometry.getAttribute(name).needsUpdate = true;
    if (c > 0) this.points.material.uniforms.uLevel!.value = c;
  }

  /** Work out the glint now, and the colours it lights the steel with: a bright band in one enchantment's colour, and a fainter glow over all of it. */
  private lightGlint(styles: readonly MoteStyle[], c: number, seconds: number): void {
    glintAt(this.glint, c, seconds, this.seed);
    if (!this.glint.on) {
      this.glintColour.setRGB(0, 0, 0);
      this.glowColour.setRGB(0, 0, 0);
      return;
    }
    const look = LOOKS[styles[this.glint.count % c]!];
    // Strongest midway through its sweep, and stronger with more enchantments.
    const strength = Math.sin(Math.PI * this.glint.through) * (0.8 + 0.25 * (c - 1));
    this.glintColour.copy(look.hot).lerp(look.mid, 0.35).multiplyScalar(strength * 1.4);
    this.glowColour.copy(look.mid).multiplyScalar(strength * 0.22);
  }

  /** Place the spiral's motes (two enchantments on: one strand each, in its style's colour) round the blade; whether any shows. */
  private spiral(styles: readonly MoteStyle[], hx: number, hy: number, hz: number, tx: number, ty: number, tz: number, seconds: number, size: number): boolean {
    const strands = Math.min(MAX_DRAWN_ENCHANTS, styles.length);
    const show = this.spiralIn > 0 && strands > 0;
    if (show) bladeAxes(hx, hy, hz, tx, ty, tz);
    for (let s = 0; s < MAX_DRAWN_ENCHANTS; s++)
      for (let j = 0; j < SPIRAL_PER_STRAND; j++) {
        const i = SPIRAL_AT + s * SPIRAL_PER_STRAND + j;
        if (!show || s >= strands) {
          this.sizes[i] = 0;
          this.colours[i * 3] = this.colours[i * 3 + 1] = this.colours[i * 3 + 2] = 0;
          continue;
        }
        // Climbing the blade, hilt to tip, and turning round it; brightest midway, so a strand comes out of the hilt and goes into the tip.
        const along = frac(j / SPIRAL_PER_STRAND + seconds * SPIRAL_CLIMB);
        const turn = along * SPIRAL_TURNS * Math.PI * 2 + (s / strands) * Math.PI * 2 - seconds * SPIRAL_SPIN;
        const r = SPIRAL_RADIUS * (1 - 0.45 * along);
        const cr = Math.cos(turn) * r;
        const sr = Math.sin(turn) * r;
        this.positions[i * 3] = hx + (tx - hx) * along + axisP.x * cr + axisQ.x * sr;
        this.positions[i * 3 + 1] = hy + (ty - hy) * along + axisP.y * cr + axisQ.y * sr;
        this.positions[i * 3 + 2] = hz + (tz - hz) * along + axisP.z * cr + axisQ.z * sr;
        this.velocity[i * 3] = this.velocity[i * 3 + 1] = this.velocity[i * 3 + 2] = 0;
        this.shapes[i] = ORB;
        this.angles[i] = 0;
        this.sizes[i] = size * 0.42 * (0.7 + 0.3 * Math.sin(Math.PI * along));
        const look = LOOKS[styles[s]!];
        const glow = Math.sin(Math.PI * along) ** 0.7 * this.spiralIn * 0.8;
        this.tint.copy(look.mid).lerp(look.hot, 0.25);
        this.colours[i * 3] = this.tint.r * glow;
        this.colours[i * 3 + 1] = this.tint.g * glow;
        this.colours[i * 3 + 2] = this.tint.b * glow;
      }
    return show;
  }

  /** Flare the tip (three enchantments) as the glint reaches it, in that glint's colour; whether it shows. */
  private flare(styles: readonly MoteStyle[], tx: number, ty: number, tz: number, seconds: number, size: number): boolean {
    const i = FLARE_AT;
    // When the last glint reached the tip (the glint now, or the one just gone).
    if (this.glint.on && this.glint.along >= FLARE_ALONG && this.glint.count !== this.flareCount) {
      this.flareAt = seconds;
      this.flareCount = this.glint.count;
    }
    const t = (seconds - this.flareAt) / FLARE_TIME;
    const show = this.topIn > 0 && styles.length > 0 && t >= 0 && t < 1;
    if (!show) {
      this.sizes[i] = 0;
      this.colours[i * 3] = this.colours[i * 3 + 1] = this.colours[i * 3 + 2] = 0;
      return false;
    }
    const look = LOOKS[styles[Math.max(0, this.flareCount) % styles.length]!];
    // Swells fast, then dies away, turning as it goes.
    const swell = t < 0.25 ? t / 0.25 : (1 - (t - 0.25) / 0.75) ** 1.5;
    this.positions[i * 3] = tx;
    this.positions[i * 3 + 1] = ty;
    this.positions[i * 3 + 2] = tz;
    this.velocity[i * 3] = this.velocity[i * 3 + 1] = this.velocity[i * 3 + 2] = 0;
    this.shapes[i] = STAR;
    this.angles[i] = seconds * 1.5;
    this.sizes[i] = size * FLARE_SIZE * (0.4 + 0.6 * swell);
    this.tint.copy(look.hot).lerp(look.mid, t);
    const glow = swell * this.topIn;
    this.colours[i * 3] = this.tint.r * glow;
    this.colours[i * 3 + 1] = this.tint.g * glow;
    this.colours[i * 3 + 2] = this.tint.b * glow;
    return true;
  }

  /**
   * Draw the glint's sparkle where its band crosses the blade: a soft halo and a slowly turning star, in the glint's colour, so it shines past the
   * steel's edges (the steel is too pale for light added to it alone to show). Whether it shows.
   */
  private sparkle(hx: number, hy: number, hz: number, tx: number, ty: number, tz: number, seconds: number, size: number): boolean {
    const show = this.glint.on && this.glint.along > -0.15 && this.glint.along < 1.1;
    const along = Math.min(1, Math.max(0, this.glint.along));
    // Faded as the band comes on and goes off the steel.
    const on = show ? 1 - Math.min(1, Math.max(0, -this.glint.along, this.glint.along - 1) / 0.15) : 0;
    for (let n = 0; n < 2; n++) {
      const i = GLINT_SPARKLE_AT + n;
      if (on <= 0) {
        this.sizes[i] = 0;
        this.colours[i * 3] = this.colours[i * 3 + 1] = this.colours[i * 3 + 2] = 0;
        continue;
      }
      this.positions[i * 3] = hx + (tx - hx) * along;
      this.positions[i * 3 + 1] = hy + (ty - hy) * along;
      this.positions[i * 3 + 2] = hz + (tz - hz) * along;
      this.velocity[i * 3] = this.velocity[i * 3 + 1] = this.velocity[i * 3 + 2] = 0;
      // The halo, wide and faint; then the star, bright and turning.
      this.shapes[i] = n === 0 ? ORB : STAR;
      this.angles[i] = n === 0 ? 0 : seconds * 2.2;
      this.sizes[i] = size * (n === 0 ? 2.4 : 1.7);
      const k = on * (n === 0 ? 0.4 : 1);
      this.colours[i * 3] = this.glintColour.r * k;
      this.colours[i * 3 + 1] = this.glintColour.g * k;
      this.colours[i * 3 + 2] = this.glintColour.b * k;
    }
    return on > 0;
  }

  /** Keep where the blade's edge is this frame, for the trail. */
  private sample(hx: number, hy: number, hz: number, tx: number, ty: number, tz: number, seconds: number): void {
    const k = this.trailNext;
    this.trailNext = (this.trailNext + 1) % TRAIL_SAMPLES;
    this.samples[k * 6] = hx + (tx - hx) * TRAIL_INNER;
    this.samples[k * 6 + 1] = hy + (ty - hy) * TRAIL_INNER;
    this.samples[k * 6 + 2] = hz + (tz - hz) * TRAIL_INNER;
    this.samples[k * 6 + 3] = tx;
    this.samples[k * 6 + 4] = ty;
    this.samples[k * 6 + 5] = tz;
    this.sampleTime[k] = seconds;
    this.sampleSpeed[k] = this.tipVelocity.length();
  }

  /**
   * Write the trail (three enchantments) through the samples, oldest to newest: brightest at the tip and where the blade went fastest, fading with
   * each sample's age and toward the hilt. In the enchantments' colours, mixed.
   */
  private drawTrail(styles: readonly MoteStyle[], seconds: number): void {
    if (this.topIn <= 0 || styles.length === 0) {
      this.trail.visible = false;
      return;
    }
    this.trailColour.setRGB(0, 0, 0);
    for (const s of styles) this.trailColour.add(LOOKS[s].mid);
    this.trailColour.multiplyScalar(1 / styles.length);
    // Lightened, so a mix of colours still reads as light, not mud.
    this.trailColour.lerp(WHITE, 0.3);
    let any = false;
    for (let n = 0; n < TRAIL_SAMPLES; n++) {
      // Oldest first: the ring's next slot is its oldest.
      const k = (this.trailNext + n) % TRAIL_SAMPLES;
      const age = seconds - this.sampleTime[k]!;
      const glow = age >= 0 && age < TRAIL_TIME ? (1 - age / TRAIL_TIME) ** 1.5 * smooth(TRAIL_SLOW, TRAIL_FAST, this.sampleSpeed[k]!) * this.topIn * 0.6 : 0;
      if (glow > 0) any = true;
      for (let j = 0; j < 6; j++) this.trailPositions[n * 6 + j] = this.samples[k * 6 + j]!;
      // The inner edge dark, the tip bright.
      this.trailColours[n * 6] = this.trailColours[n * 6 + 1] = this.trailColours[n * 6 + 2] = 0;
      this.trailColours[n * 6 + 3] = this.trailColour.r * glow;
      this.trailColours[n * 6 + 4] = this.trailColour.g * glow;
      this.trailColours[n * 6 + 5] = this.trailColour.b * glow;
    }
    this.trail.visible = any;
    if (!any) return;
    this.trail.geometry.getAttribute('position').needsUpdate = true;
    this.trail.geometry.getAttribute('color').needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.trail.geometry.dispose();
    this.trail.material.dispose();
  }
}

/** The motes' attributes, all rewritten every frame. */
const MOTE_ATTRIBUTES = ['position', 'color', 'aSize', 'aAngle', 'aShape', 'aVelocity'] as const;

/** `x`'s fractional part, in [0, 1). */
function frac(x: number): number {
  return x - Math.floor(x);
}

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };
const WHITE = new THREE.Color(1, 1, 1);
