/**
 * The pure parts of the results screen's builds and the HUD's dagger pips (docs/plans/dungeon.md, Stage 3). Render only: they read the
 * Match, never change it.
 */
import { daggerCapacity as fighterDaggerCapacity, equippedRelics, runPlayers, upgradeRank, wieldedItem, xpSpent, type FighterState, type Item, type MatchState } from '../sim';
import type { Lineup } from '../controllers';
import type { TuningData } from '../tuning';

/** One Player's build at a Run's end: its Fighter, the Weapon wielded, the Relics equipped and the Relics and Consumables carried (Items, in slot order). */
export interface RunBuild {
  readonly fighter: number;
  /** Its Player's name (`playerName`). */
  readonly name: string;
  /** The Weapon wielded, or null when it had none. */
  readonly weapon: Item | null;
  /** The Throwable equipped (docs/plans/throwables.md, Stage 5); absent: none. */
  readonly throwable?: Item;
  readonly equipped: readonly Item[];
  readonly carried: readonly Item[];
  /** The Upgrades bought (docs/plans/delver-xp.md), in file order, each with its rank of its max; only those of rank 1 or more. Absent: not counted. */
  readonly upgrades?: readonly UpgradeHeld[];
  /** The XP the party earned over the Run (every Player earns the same). Absent: not counted. */
  readonly xpEarned?: number;
  /** The XP this Player left unspent (earned less spent). */
  readonly xpLeft?: number;
}

/** An Upgrade a Player holds at the Run's end. */
export interface UpgradeHeld {
  readonly name: string;
  readonly rank: number;
  readonly max: number;
}

/**
 * Each Player's build in a Run, in Fighter order; empty outside a Run. AI allies and Fighters without an inventory are left out. With `tuning`, each
 * also lists its Upgrades and the XP earned and left unspent.
 */
export function runBuilds(match: MatchState, nameOf: (fighter: number) => string = (f) => `Player ${f + 1}`, tuning?: Pick<TuningData, 'upgrades'>): RunBuild[] {
  if (!match.delver) return [];
  return [...runPlayers(match.config)]
    .sort((a, b) => a - b)
    .flatMap((fighter) => {
      const inv = match.duel.fighters[fighter]?.inventory;
      if (!inv) return [];
      const build: RunBuild = { fighter, name: nameOf(fighter), weapon: wieldedItem(inv), ...(inv.throwable ? { throwable: inv.throwable } : {}), equipped: equippedRelics(inv), carried: [...inv.belt, ...inv.bag].filter((item): item is Item => item !== null) };
      if (!tuning) return [build];
      const upgrades = tuning.upgrades.upgrades.flatMap((u, k) => (upgradeRank(inv, k) > 0 ? [{ name: u.name, rank: upgradeRank(inv, k), max: u.costs.length }] : []));
      const xpEarned = match.delver!.xp;
      return [{ ...build, upgrades, xpEarned, xpLeft: Math.max(0, xpEarned - xpSpent(tuning, inv)) }];
    });
}

/** How many Throwables the Fighter starts a Duel with (`daggerCapacity` in the Simulation): none with an empty Throwable slot. The HUD shows this many pips. */
export const daggerCapacity = (tuning: Pick<TuningData, 'dagger' | 'throwables' | 'giant'>, f: Pick<FighterState, 'mods' | 'throwable' | 'noThrowable' | 'size'> | undefined): number => (f?.noThrowable ? 0 : f ? fighterDaggerCapacity(tuning, f) : tuning.dagger.count);

/** The name of Fighter `fighter`'s Player: the Lobby's name for it (index = Player number), else "Player N". The same on every peer. */
export function playerName(lineup: Lineup | null, names: readonly string[] | null | undefined, fighter: number): string {
  const pilot = lineup?.[fighter]?.pilot;
  const player = pilot?.kind === 'Player' ? pilot.player : fighter;
  return names?.[player] ?? `Player ${player + 1}`;
}
