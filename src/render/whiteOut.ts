/**
 * The white-out of a Fighter changing Size (docs/plans/forms.md): as it takes a Form, and as it changes back, it turns a flat, unlit white, body and Weapon,
 * changes shape as that silhouette, and fades back to its own colours once it has its new one. Render only: it watches the Form and the Size in the states drawn and never
 * touches the Simulation (ADR 0001). `WhiteOuts` says how white each Fighter is; `whiteOutShader` has a material draw it.
 */
import type * as THREE from 'three';
import { formByName, secondsToTicks, TICK_SECONDS, type FighterState } from '../sim';
import type { TuningData } from '../tuning';
import { patchShader } from './shaderPatch';

/** How long (s) it takes to turn white, and to fade back. */
export const WHITEN = 0.07;
export const FADE_BACK = 0.55;
/** It stays white this long (Ticks) after its Size last moved: a Size moves in steps, a few Ticks apart. */
const MOVED = 6;
/** A longer jump in time than this (Ticks), or any back further than a Rollback goes, is another moment of the Match: nothing carries over. */
const JUMP = 60;

interface Seen {
  tick: number;
  /** The Form and which part of it (a potion taken again is another), and the Size, as last drawn. */
  part: string;
  height: number;
  /** White until this Tick at least. */
  until: number;
  level: number;
}

const partOf = ({ form }: Pick<FighterState, 'form'>): string => (form ? `${form.name}:${form.until}:${form.over === true}` : '');

export class WhiteOuts {
  private readonly seen: (Seen | undefined)[] = [];

  /** How white Fighter `i` is drawn at `tick` (Ticks, with its fraction), 0 (its own colours) to 1 (all white). Called once a frame for each Fighter drawn. */
  step(i: number, f: Pick<FighterState, 'form' | 'size'>, tick: number, tuning: Pick<TuningData, 'forms'>): number {
    const part = partOf(f);
    const height = f.size?.height ?? 1;
    const was = this.seen[i];
    const passed = was ? tick - was.tick : 0;
    if (!was || Math.abs(passed) > JUMP) {
      this.seen[i] = { tick, part, height, until: -Infinity, level: 0 };
      return 0;
    }
    if (part !== was.part && f.form) was.until = tick + secondsToTicks(formByName(tuning, f.form.name).changeSeconds);
    // Held up under a lintel, it grows later than its time: it is white for that too.
    else if (height !== was.height && (f.form || was.part !== '')) was.until = Math.max(was.until, tick + MOVED);
    const seconds = Math.max(0, passed) * TICK_SECONDS;
    was.level = tick < was.until ? Math.min(1, was.level + seconds / WHITEN) : Math.max(0, was.level - seconds / FADE_BACK);
    Object.assign(was, { tick, part, height });
    return was.level * was.level * (3 - 2 * was.level);
  }
}

/** How white a view is, as its materials' shaders read it: 0 none, 1 all. */
export interface WhiteOutUniform {
  readonly uWhiteOut: { value: number };
}

/** GLSL: what turns a pixel white, after light, tone and fog, so nothing shades it. */
export const WHITE_OUT_PARS = 'uniform float uWhiteOut;';
export const whitened = (fragment: string): string => fragment.replace('#include <fog_fragment>', '#include <fog_fragment>\n  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), uWhiteOut);');

/** Make `material` turn white by `uniform`. From its first compile, so a potion compiles nothing. */
export function whiteOutShader(material: THREE.Material, uniform: WhiteOutUniform): void {
  patchShader(material, 'whiteOut', (shader) => {
    shader.uniforms.uWhiteOut = uniform.uWhiteOut;
    shader.fragmentShader = `${WHITE_OUT_PARS}\n${whitened(shader.fragmentShader)}`;
  });
}
