/**
 * Which of a Delver Run's three tracks should play (docs/plans/music.md): `boss` while the Boss Warband is alerted and not yet wiped, else
 * `combat` while a Warband with a living Soldier chases the party or a traitor's Fighter is near it, else `calm`. Audio only: read from the
 * Match state each frame, never part of it, so each peer works it out for itself and nothing is sent.
 */
import { BOSS, CHASE, inDuel, warbandUnaware, type CrowdState, type FighterState, type MatchState } from '../sim';
import { arenaTuning } from '../sim/delver';
import type { BattleTuning, MusicMood, MusicTuning, TuningData } from '../tuning';

/** What the mood is read from: the Run's wiped Warbands, the Floor's Crowd and Fighters. */
export interface MusicScene {
  readonly wiped: readonly number[];
  readonly crowd: Pick<CrowdState, 'warbands' | 'squads' | 'squad' | 'alive'> | undefined;
  readonly fighters: readonly FighterState[];
}

/** The mood a Floor's scene calls for, at once (no hysteresis: see `MusicDirector`). Pure. */
export function sceneMood(scene: MusicScene, battle: BattleTuning, traitorRange: number): MusicMood {
  const crowd = scene.crowd;
  const w = crowd?.warbands;
  if (!crowd || !w) return 'calm';
  const boss = w.rank.indexOf(BOSS);
  if (boss >= 0 && !scene.wiped.includes(boss) && crowd.squads.living[boss]! > 0 && !warbandUnaware(crowd, battle, boss)) return 'boss';
  // A chasing Warband with a Soldier alive: the rule that keeps the Stairs from counting (`stairsBlocked`).
  if (w.mode.includes(CHASE)) {
    for (let s = 0; s < crowd.squad.length; s++) if (crowd.alive[s] === 1 && w.mode[crowd.squad[s]!] === CHASE) return 'combat';
  }
  // A traitor's Fighter (a Soldier taken out of its Warband) near a party Fighter.
  const party = scene.fighters.filter((f) => f.team === 0 && inDuel(f));
  for (const f of scene.fighters) {
    if (f.team !== 1 || !f.soldier || !inDuel(f) || crowd.squad[f.soldier.index] !== -1) continue;
    if (party.some((p) => Math.hypot(p.position.x - f.position.x, p.position.z - f.position.z) <= traitorRange)) return 'combat';
  }
  return 'calm';
}

/** The mood a Match calls for, at once: null outside a Run, or once it is over (the results screen); `calm` on the Stairs' fade. Pure. */
export function matchMood(match: MatchState, tuning: TuningData): MusicMood | null {
  const run = match.delver;
  if (!run || match.status.status !== 'InProgress') return null;
  if (run.phase !== 'Exploring') return 'calm';
  const scene: MusicScene = { wiped: run.wiped, crowd: match.duel.crowd, fighters: match.duel.fighters };
  return sceneMood(scene, arenaTuning(tuning, match.arena).battle, tuning.audio.music.traitorRange);
}

const RANK: Readonly<Record<MusicMood, number>> = { calm: 0, combat: 1, boss: 2 };

/**
 * The mood the music plays, from the mood called for each frame: a fiercer one (or null, no music) at once; a calmer one only once it has been
 * called for `calmAfter` seconds running, so a Warband losing sight of the party for a moment does not flip the track.
 */
export class MusicDirector {
  private mood: MusicMood | null = null;
  /** When (seconds) a calmer mood than the one playing was first called for, without a break; null while none is. */
  private calmerSince: number | null = null;

  constructor(private readonly tuning: Pick<MusicTuning, 'calmAfter'>) {}

  /** The mood to play now (`now` in seconds), given the one called for. */
  update(called: MusicMood | null, now: number): MusicMood | null {
    if (called === null || this.mood === null || RANK[called] >= RANK[this.mood]) {
      this.mood = called;
      this.calmerSince = null;
      return this.mood;
    }
    this.calmerSince ??= now;
    if (now - this.calmerSince >= this.tuning.calmAfter) {
      this.mood = called;
      this.calmerSince = null;
    }
    return this.mood;
  }
}
