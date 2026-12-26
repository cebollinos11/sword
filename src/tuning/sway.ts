/**
 * The `sway` Tuning Data section (data/sway.json): how much a drawn body moves of its own accord on top of its Motions (see
 * src/render/bodySway.ts). Presentation only: it never reaches the Simulation, so like the camera it is left out of the Tuning Data hash.
 */
import { finiteNumber, record, TuningDataError } from './validate';

export interface SwayTuning {
  /** How strong all of it is (1 = as designed). 0 draws every body exactly as the Simulation has it. */
  readonly strength: number;
  /** How far the torso leans into a start, rocks back at a stop, and leans on into a fast walk. */
  readonly lean: number;
  /** How far the torso tips sideways into a strafe or a turn taken on the move. */
  readonly bank: number;
  /** How far the chest is left behind as the hips turn. */
  readonly trail: number;
  /** How deep it breathes, in Idle, a held Block and a held Wind-up. */
  readonly breath: number;
  /** How hard a heavy Weapon shakes a body holding a Wind-up. */
  readonly strain: number;
  /** How far a blow taken or Blocked knocks the torso. */
  readonly jolt: number;
  /** The share (0..1) of the chest's sway the hands and Weapon go along with, in Idle, a Block, a Stagger and an Attack's Recovery; in a Release they stay exactly where the Simulation has them. */
  readonly carry: number;
}

/** Every Sway field's highest value (the lowest is 0). The Editor's sliders are made from this. */
export const SWAY_FIELDS: Readonly<Record<keyof SwayTuning, { readonly max: number }>> = {
  strength: { max: 2 },
  lean: { max: 3 },
  bank: { max: 3 },
  trail: { max: 3 },
  breath: { max: 3 },
  strain: { max: 3 },
  jolt: { max: 3 },
  carry: { max: 1 },
};

export function parseSway(raw: unknown): SwayTuning {
  const s = record(raw, 'sway');
  const field = (key: keyof SwayTuning): number => {
    const v = finiteNumber(s, key, 'sway');
    const { max } = SWAY_FIELDS[key];
    if (v < 0 || v > max) throw new TuningDataError(`sway.${key} must be between 0 and ${max}, got ${v}`);
    return v;
  };
  return {
    strength: field('strength'),
    lean: field('lean'),
    bank: field('bank'),
    trail: field('trail'),
    breath: field('breath'),
    strain: field('strain'),
    jolt: field('jolt'),
    carry: field('carry'),
  };
}
