/**
 * The Arena registry: turns an Arena name into its geometry, whichever kind of Arena it names. The geometry lookups
 * every walker uses (what ground is under a point, the Walls) are in `ground.ts`; this module loads every Arena kind.
 */
import type { ArenaGeometry, TuningData } from '../tuning';
import { generatedArena, isArenaName } from './arenaGen/named';
import { battlefieldOf } from './battlefield';
import { roomArenaOf } from './roomArena';

/**
 * The Arena named `name` in Tuning Data, or the Generated Arena a `gen:<kit>:<seed>` name builds from Tuning Data's Kit
 * (built once and reused, `generatedArena`: a Rematch's next Random Map, Stage 6), or the Duel room a `room:<room>` name builds from a drawn
 * room (`roomArenaOf`), or the Battlefield a `battle:<seed>`
 * name builds from Tuning Data `battle.field` (`battlefieldOf`). Throws on an unknown name.
 */
export function arenaOf(tuning: Pick<TuningData, 'arenas'>, name: string): ArenaGeometry {
  const arena =
    tuning.arenas[name] ??
    ('kits' in tuning && isArenaName(tuning as TuningData, name) ? generatedArena(tuning as TuningData, name)?.arena : undefined) ??
    ('delver' in tuning && 'battle' in tuning ? roomArenaOf(tuning as TuningData, name)?.arena : undefined) ??
    ('battle' in tuning ? battlefieldOf((tuning as TuningData).battle, name)?.arena : undefined);
  if (!arena) throw new Error(`Unknown Arena "${name}" (have: ${Object.keys(tuning.arenas).join(', ')})`);
  return arena;
}
