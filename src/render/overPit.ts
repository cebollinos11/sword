/** What is drawn over a theme's deadly floor beside its surface: low flames on burning oil, mist on black water. Render-only. */
import type * as THREE from 'three';
import type { DraftMap } from '../map/compile';
import type { ThemeName } from '../sim/delver/theme';
import { waterMist } from './keepAir';
import { oilFireMesh, oilFlames } from './oilFire';
import { pitLook, type PitLook } from './themeLook';

type Surface = (x: number, z: number, y: number) => number;
const OVER: Readonly<Record<PitLook, ((draft: DraftMap, surface: Surface) => THREE.Mesh | null) | null>> = {
  lava: null,
  spikes: null,
  oil: (draft, surface) => oilFireMesh(oilFlames(draft, surface)),
  water: waterMist,
};

/** The mesh over the pits of a Floor (or a Duel room) in `theme`, drawn at `surface`'s height; null for none. */
export const overPit = (theme: ThemeName | undefined, draft: DraftMap, surface: Surface): THREE.Mesh | null => OVER[pitLook(theme)]?.(draft, surface) ?? null;
