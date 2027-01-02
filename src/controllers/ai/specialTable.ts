/**
 * The one table of the Specials for the AI (docs/plans/specials.md, Stage 5): when one is worth using, and how one is answered, by its `kind` and by what its
 * entry in data/specials.json says it does (an effect's flags, a cast's shock or shots), never by its name or a Weapon's. So any Weapon given any Special, an
 * effect that mixes flags too, gets an AI that plays it. All of it is pure: `special.ts` looks at the fight and plays the uses, `specialAnswer.ts` the answers.
 */
import type { EffectFlags, SpecialKind, SpecialTuning } from '../../tuning';

/** The difficulty's chance per Tick, the moment being right, for a use of each kind (`AiDifficulty`). */
export const USE_RATE = { whirlwind: 'whirlwindRate', primed: 'primeRate', wave: 'specialRate', effect: 'specialRate', cast: 'specialRate', hold: 'specialRate' } as const satisfies Record<SpecialKind, string>;

/** What the AI sees of the fight as it judges an effect of its own. */
export interface Look {
  /** Its own HP, as a share of its most. */
  readonly hp: number;
  /** How far (m) its focus is beyond the reach of its Weapon (below 0: in reach). */
  readonly gap: number;
  /** Its focus stands in a Block. */
  readonly blocks: boolean;
  /** ...and with a shield, which no Direction gets round. */
  readonly shields: boolean;
  /** The two are closing in on each other. */
  readonly closing: boolean;
  /** Enemies near enough to strike it, about. */
  readonly near: number;
  /** A blow is coming that a Block would not save it from, or hardly. */
  readonly bigBlow: boolean;
  /** Its Weapon has a Spin-up. */
  readonly spins: boolean;
}

/** How right the moment is (0 not at all, 1 fully) for each thing an effect can do. */
const FLAG_WORTH: { readonly [F in keyof EffectFlags]-?: (l: Look) => number } = {
  // Every Tick of it counts: only with someone in reach to swing at, and not into a raised shield, which stops the first blow and Staggers it.
  swingSpeed: (l) => (l.gap <= 0.2 && !l.shields ? 1 : 0),
  noRecovery: (l) => (l.gap <= 0.2 && !l.shields ? 1 : 0),
  // Wounded, and about to fight.
  lifeSteal: (l) => (l.hp <= 0.65 && l.gap <= 1 ? 1 : 0),
  // In danger: a big blow on its way, nearly dead with someone on it, or too many of them.
  invulnerable: (l) => (l.near === 0 ? 0 : (l.bigBlow && l.hp <= 0.8) || l.hp <= 0.35 || (l.near >= 2 && l.hp <= 0.7) ? 1 : l.near >= 3 ? 0.6 : 0),
  // At someone who stands and Blocks, or as the two close in.
  unblockable: (l) => (l.gap <= 0.7 && l.blocks ? 1 : l.gap <= 1.2 && l.closing ? 0.7 : 0),
  fullSpinUp: (l) => (l.spins && l.gap <= 1 && l.closing ? 0.7 : 0),
};

const flagsOf = (special: EffectFlags): (keyof EffectFlags)[] => (Object.keys(FLAG_WORTH) as (keyof EffectFlags)[]).filter((f) => special[f] !== undefined);

/** How right the moment is for an effect: the most of what any of its flags makes of it. */
export const effectWorth = (special: EffectFlags, look: Look): number => Math.max(0, ...flagsOf(special).map((f) => FLAG_WORTH[f](look)));

/** ...for a shock that would fell `felled` enemies: several, or one that is `busy` (in an opening, or a Block, which does not help it); one that may yet Jump it, now and then. */
export const shockWorth = (felled: number, busy: boolean): number => (felled >= 2 || (felled === 1 && busy) ? 1 : felled === 1 ? 0.12 : 0);

/** ...for a dash that would run `struck` enemies through: as a shock, with a step aside for the Jump. */
export const dashWorth = shockWorth;

/** Shots are thrown from no nearer than this (m), and at no one further than this. */
export const SHOTS_FROM = 1.8;
export const SHOTS_TO = 6;
/** At one lone enemy who does not flee, only from within this (m): further off just one of them can meet it. */
const SHOTS_LONE = 3.2;

/** ...for shots at an enemy `dist` (m) off, `within` of them in their spread: at a group, or one that `flees`; at a lone one up close, now and then. */
export const shotsWorth = (dist: number, within: number, flees: boolean): number =>
  dist < SHOTS_FROM || dist > SHOTS_TO || within < 1 ? 0 : flees || within >= 2 ? 1 : dist <= SHOTS_LONE ? 0.3 : 0;

/** A wave is sent no further than this (m), a good two seconds' flight: from further off anyone walks out of its way. */
export const WAVE_TO = 25;
/** At one lone enemy who is free to get out of its way it is sent only now and then from within this (m), where charging it is a risk; from further off readily. */
const WAVE_LONE = 5;

/** What the AI sees of the fight as it judges a wave of its own: how far (m) its focus is beyond its Weapon's reach, and from it; how many enemies stand in the way of it; whether its focus `flees`, or is `busy` with something it cannot break off. */
export interface WaveLook {
  readonly gap: number;
  readonly dist: number;
  readonly line: number;
  readonly flees: boolean;
  readonly busy: boolean;
}

/** ...for a wave: at several in a line, or one out of reach that flees or cannot get away; at a lone one that can, now and then, for it may Duck, Jump or step off. From afar it charges one in safety, so it opens with it there. In reach it has no time to. */
export const waveWorth = ({ gap, dist, line, flees, busy }: WaveLook): number =>
  dist > WAVE_TO || line < 1 ? 0 : line >= 2 ? 1 : gap <= 0 ? 0 : flees || busy ? 1 : dist <= WAVE_LONE ? 0.3 : 0.7;

/** ...for a hold on one in its reach: `busy` with something it cannot break off, or in a Block; or free to step away; and four times as readily with a hazard where it would land (`kills`). */
export const holdWorth = (busy: boolean, kills: boolean): number => (busy ? 1 : 0.08) * (kills ? 4 : 1);

/** What there is where a throw would come down, and on the way. */
export interface Landing {
  /** Lava, water or an Abyss. */
  readonly deadly: boolean;
  /** A Wall in the way. */
  readonly wall: boolean;
  /** How many of the victim's friends, and of its own, stand in the way of it. */
  readonly foes: number;
  readonly mates: number;
}

/** A throw at least this good (`throwScore`) is worth turning, and walking, for. */
export const GOOD_THROW = 3;

/** How good a throw is: into a hazard best, then into the victim's friends or a Wall (a Wall Slam); never into its own. */
export const throwScore = (l: Landing): number => (l.mates > 0 ? -20 : l.wall ? GOOD_THROW : (l.deadly ? 10 : 0) + 3 * Math.min(2, l.foes));

/** The best a throw can be (`throwScore`). */
export const BEST_THROW = throwScore({ wall: false, deadly: true, foes: 2, mates: 0 });

/** How it fights an enemy whose effect (or Primed Blade) it has read. */
export interface Answer {
  /** It keeps out of the enemy's reach while it lasts. */
  readonly back?: true;
  /** It wastes no blow on it. */
  readonly spare?: true;
  /** It does not Block its blade: it Chambers, Ducks or steps back. */
  readonly noBlock?: true;
  /** It takes no Recovery of its for an opening. */
  readonly noOpening?: true;
  /** It lets no armour of its own take its Hits (no Trade). */
  readonly noTrade?: true;
  /** It Feints: a plain swing is what the enemy wants to Block. */
  readonly feint?: true;
  /** Its side swing goes on through a Block as something else: it Ducks and Chambers them more readily. */
  readonly through?: true;
}

const FLAG_ANSWER: { readonly [F in keyof EffectFlags]-?: Answer } = {
  swingSpeed: { back: true },
  noRecovery: { back: true, noOpening: true },
  lifeSteal: { back: true, noTrade: true },
  invulnerable: { back: true, spare: true },
  unblockable: { back: true, noBlock: true },
  fullSpinUp: { back: true },
};

/** How a Special that is switched on is answered: all its flags' answers together. Null for one that is none (a cast, a hold and a Whirlwind are answered as they come: `specialAnswer.ts`). */
export function answerFor(special: SpecialTuning): Answer | null {
  if (special.kind === 'primed') return { feint: true };
  if (special.kind === 'wave') return { through: true };
  return special.kind === 'effect' ? Object.assign({}, ...flagsOf(special).map((f) => FLAG_ANSWER[f])) : null;
}
