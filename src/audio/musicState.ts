/**
 * Which of a Delver Run's tracks should play (docs/plans/music.md): `boss` while the Boss Warband is alerted and not yet wiped, else
 * `combat` while a Warband with a living Soldier chases the party, or a traitor's Fighter is near it, `mirrorFight` while the magic mirror's Reflections stand, `mirror` while
 * a Player is in the Mirror Hall with its mirror whole (docs/plans/mirror.md; none while it cracks), else `calm`. Audio only: read from the
 * Match state each frame, never part of it, so each peer works it out for itself and nothing is sent.
 */
import { BOSS, CHASE, inDuel, presentPlayers, warbandUnaware, type CrowdState, type FighterState, type MatchState } from '../sim';
import { arenaTuning, floorOf } from '../sim/delver';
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

/** The mood a Match calls for, at once: null outside a Run, once it is over (the results screen) or while the magic mirror cracks; `calm` on the Stairs' fade. Pure. */
export function matchMood(match: MatchState, tuning: TuningData): MusicMood | null {
  const run = match.delver;
  if (!run || match.status.status !== 'InProgress') return null;
  if (run.phase !== 'Exploring') return 'calm';
  // The magic mirror cracks with no music: only its own sounds are heard until it bursts.
  if (run.mirror?.phase === 'Cracking') return null;
  const mirror = mirrorMood(match, tuning);
  const scene: MusicScene = { wiped: run.wiped, crowd: match.duel.crowd, fighters: match.duel.fighters };
  const mood = sceneMood(scene, arenaTuning(tuning, match.arena).battle, tuning.audio.music.traitorRange);
  return mirror && RANK[mirror] > RANK[mood] ? mirror : mood;
}

/** What the magic mirror calls for (docs/plans/mirror.md), or null: `mirrorFight` against its Reflections, `mirror` with a Player in its Hall before that. */
function mirrorMood({ delver, duel, config, arena }: MatchState, tuning: TuningData): MusicMood | null {
  const phase = delver!.mirror?.phase ?? 'Whole';
  if (phase === 'Burst') return 'mirrorFight';
  const plan = floorOf(tuning, arena)?.plan;
  const mirror = plan?.markers.mirror;
  if (phase === 'Beaten' || !mirror) return null;
  const { x0, x1, z0, z1 } = plan.halls[mirror.hall]!.rect;
  const within = (f: FighterState) => inDuel(f) && f.position.x >= x0 && f.position.x <= x1 && f.position.z >= z0 && f.position.z <= z1;
  return presentPlayers(config, delver!.away).some((i) => within(duel.fighters[i]!)) ? 'mirror' : null;
}

const RANK: Readonly<Record<MusicMood, number>> = { calm: 0, mirror: 1, combat: 2, mirrorFight: 3, boss: 4 };

/**
 * The mood the music plays, from the mood called for each frame: a fiercer one (or null, no music) at once; a calmer one only once it has been
 * called for `calmAfter` seconds running, so a Warband losing sight of the party for a moment does not flip the track. The Reflections' fight ends for good with the last of them: what follows plays at once.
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
    if (this.mood === 'mirrorFight' || now - this.calmerSince >= this.tuning.calmAfter) {
      this.mood = called;
      this.calmerSince = null;
    }
    return this.mood;
  }
}
