/**
 * The counters to a shield (docs/plans/sword-and-shield.md, section 5): a Kick Bashes a raised, standing shield; a Heavy Blow pushes a
 * shield back further; only the fastest Halberd, Sledge Hammer and spun-up Flail contacts break it.
 */
import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { attack, createInitialState, hold, IDLE_INTENT, mirrorDirection, runDuel, secondsToTicks, step, type BlockEvent, type Direction, type Intent, type ScriptRun, type SimState } from './index';

const tuning = loadTuningData();
const SHIELD = 'Sword and Shield';
const SWORD = 'Arming Sword';
const shield = tuning.weapons[SHIELD]!.shield!;
const RAISE = secondsToTicks(shield.raiseSeconds);
const { kick } = tuning;

/** Kicker (Fighter 0, an Arming Sword) at the origin facing +z, `weapon` (Fighter 1) a little over a body-width in front, facing it (or away). */
const facing = (weapon = SHIELD, away = false): SimState =>
  createInitialState(tuning, 1, [{ position: { x: 0, z: 0 }, facing: 0 }, { position: { x: 0, z: 0.95 }, facing: away ? 0 : Math.PI }], [SWORD, weapon]);
const tick = (s: SimState, a: Partial<Intent> = {}, b: Partial<Intent> = {}): SimState => step(s, [{ ...IDLE_INTENT, ...a }, { ...IDLE_INTENT, ...b }], tuning);
const landed = (s: SimState) => s.events.find((e) => e.type === 'KickLanded');
const victim = (s: SimState) => s.fighters[1]!;

/** Fighter 1 gives `intent` for `lead` Ticks, then Fighter 0 Kicks; runs to the Tick the Kick lands. */
function kickInto(s: SimState, intent: (s: SimState) => Partial<Intent>, lead = 20): SimState {
  for (let i = 0; i < lead; i++) s = tick(s, {}, intent(s));
  s = tick(s, { kick: true }, intent(s));
  for (let i = 0; i < 200 && !landed(s); i++) s = tick(s, {}, intent(s));
  if (!landed(s)) throw new Error('The Kick never landed');
  return s;
}
const guard = () => ({ block: true, direction: 'Overhead' as Direction });
const slid = (from: SimState, to: SimState) => Math.hypot(victim(to).position.x - victim(from).position.x, victim(to).position.z - victim(from).position.z);
const settle = (s: SimState, b: Partial<Intent> = {}) => {
  for (let i = 0; i < 40; i++) s = tick(s, {}, b);
  return s;
};

describe('Kick on a raised shield: Bashed', () => {
  it('Staggers a standing shield-bearer whose shield is raised (cause Bashed), with a Shove\'s damage and push', () => {
    const at = kickInto(facing(), guard);
    expect(landed(at)).toMatchObject({ attacker: 0, defender: 1, outcome: 'Bashed', damage: kick.shoveDamage });
    expect(victim(at).action).toMatchObject({ kind: 'Stagger', cause: 'Bashed' });
    expect(victim(at).hp).toBe(tuning.fighter.maxHp - kick.shoveDamage);
    expect(at.events).toContainEqual({ type: 'Stagger', fighter: 1, cause: 'Bashed' });
    expect(slid(at, settle(at))).toBeCloseTo(kick.shoveSlide, 2);
  });

  it('a shield raised too late to count is only Shoved, its Block untouched', () => {
    // The Block goes up as the Kick snaps out: the leg arrives before it has been held raiseSeconds.
    const release = (s: SimState) => s.fighters[0]!.action.kind === 'Kick' && (s.fighters[0]!.action as { phase: string }).phase === 'Release';
    const at = kickInto(facing(), (s) => (release(s) || victim(s).action.kind === 'Block' ? guard() : {}), 0);
    const a = victim(at).action;
    expect(a.kind).toBe('Block');
    expect(a.kind === 'Block' ? a.age : NaN).toBeLessThan(RAISE);
    expect(landed(at)).toMatchObject({ outcome: 'Shove' });
  });

  it('a moving shield-bearer is knocked down, raised shield or not', () => {
    const at = kickInto(facing(), (s) => ({ ...guard(), move: victim(s).action.kind === 'Block' && (victim(s).action as { age: number }).age > RAISE ? { x: 0, z: -1 } : { x: 0, z: 0 } }));
    expect(landed(at)).toMatchObject({ outcome: 'Knockdown', damage: kick.knockdownDamage });
    expect(victim(at).action.kind).toBe('Knockdown');
  });

  it('a raised shield turned away from the kicker is only Shoved', () => {
    const at = kickInto(facing(SHIELD, true), guard);
    expect(landed(at)).toMatchObject({ outcome: 'Shove' });
    expect(victim(at).action.kind).toBe('Block');
  });

  it('a sword Block is only Shoved, as before', () => {
    const at = kickInto(facing(SWORD), guard);
    expect(landed(at)).toMatchObject({ outcome: 'Shove' });
    expect(victim(at).action.kind).toBe('Block');
  });
});

const blocks = (run: ScriptRun): BlockEvent[] => run.events.filter((e): e is BlockEvent => e.type === 'Block');
const moved = (run: ScriptRun): number => {
  const [from, to] = [run.states[0]!.fighters[1]!.position, run.final.fighters[1]!.position];
  return Math.hypot(to.x - from.x, to.z - from.z);
};
/** `weapon` swings in `d` (held `charge` Ticks) from `distance` into `defender` holding a Block, raised long before. */
const into = (weapon: string, d: Direction, distance: number, defender = SHIELD, charge = 1) =>
  runDuel(tuning, { distance, weapons: [weapon, defender], a: attack(d, charge), b: hold(400, { block: true, direction: mirrorDirection(d) }) });

/** The first distance (0.8 to 2.6 m) at which `weapon`'s `d` is a Blocked Heavy Blow that does not break `defender`'s Block. */
function heavyHeld(weapon: string, d: Direction, defender: string): ScriptRun {
  for (let dd = 0.8; dd <= 2.6; dd += 0.05) {
    const run = into(weapon, d, dd, defender);
    const [b] = blocks(run);
    if (b?.heavy && !b.broken) return run;
  }
  throw new Error(`No held Heavy Blow for ${weapon} ${d} on ${defender}`);
}

describe('Heavy Blow on a shield', () => {
  it('pushes the shield-bearer back heavyBlow.blockSlide × shield.heavyBlockSlide, and the Block holds', () => {
    const hammer = tuning.weapons['Sledge Hammer']!.heavyBlow;
    const run = heavyHeld('Sledge Hammer', 'Overhead', SHIELD);
    expect(moved(run)).toBeCloseTo(hammer.blockSlide * shield.heavyBlockSlide, 1);
    const at = run.states.find((s) => s.events.some((e) => e.type === 'Block'))!;
    expect(at.fighters[1]!.action.kind).toBe('Block');
    // A sword's Block is pushed only heavyBlow.blockSlide.
    expect(moved(heavyHeld('Sledge Hammer', 'Overhead', SWORD))).toBeCloseTo(hammer.blockSlide, 1);
  });
});

describe('Block Break on a shield', () => {
  /** Whether any contact of `weapon` (each Direction, tapped and, for a spin-up, fully spun, over a sweep of distances) breaks a raised shield. */
  function breaks(weapon: string, spun: boolean): boolean {
    const w = tuning.weapons[weapon]!;
    const charge = spun && w.spinUp ? Math.ceil(w.spinUp.seconds * 60) + 1 : 1;
    for (const d of (w.attacks ?? ['Overhead', 'Left', 'Right']) as Direction[]) {
      if (d === 'Thrust') continue;
      for (let dd = 0.6; dd <= 2.6; dd += 0.05) if (blocks(into(weapon, d, dd, SHIELD, charge)).some((b) => b.broken)) return true;
    }
    return false;
  }

  it('the fastest Halberd, Sledge Hammer and spun-up Flail contacts break it; no sword, Dagger, Quarterstaff or tapped Flail does', () => {
    const breakers = Object.keys(tuning.weapons).filter((name) => breaks(name, true));
    expect(breakers.sort()).toEqual(['Flail', 'Halberd', 'Sledge Hammer']);
    expect(breaks('Flail', false)).toBe(false);
  }, 120_000);

  it('a broken shield knocks its bearer down with no damage, and the attacker recoils', () => {
    let run: ScriptRun | undefined;
    for (let dd = 0.8; dd <= 2.6 && !run; dd += 0.05) {
      const r = into('Halberd', 'Left', dd);
      if (blocks(r).some((b) => b.broken)) run = r;
    }
    const at = run!.states.find((s) => s.events.some((e) => e.type === 'Block'))!;
    expect(at.fighters[1]!.action.kind).toBe('Knockdown');
    expect(at.fighters[1]!.hp).toBe(tuning.fighter.maxHp);
    expect(at.fighters[0]!.action).toMatchObject({ kind: 'Stagger', cause: 'Blocked' });
  });
});
