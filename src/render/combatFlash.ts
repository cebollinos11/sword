/**
 * The light a fight throws on a dark Arena (render-only): steel on steel, a wave, a slam or a shell lights the Walls and the Fighters round it for an
 * instant. It is one point light that is always there, dark between flashes, so a flash compiles nothing; the brightest flash has it. Walls, pillars and
 * Doors stop it as they do the torches' (`torchShade.ts`). Only on a Delver Floor or in a Duel room: in daylight it would hardly show. The player can
 * turn it off in the Options (`combatFlashes`).
 */
import * as THREE from 'three';
import type { Vec3 } from '../sim';
import type { ImpactBurst } from './impacts';
import { DELVER_LOOK } from './delverLook';
import { combatFlashes } from './lightSettings';
import { FLASH_ROW, shadedDecay, type TorchShade } from './torchShade';

/** A flash at `at`: its colour, its brightness (candela) as it starts, and how long it takes to die away (s). */
export interface Flash {
  readonly at: Vec3;
  readonly colour: number;
  readonly power: number;
  readonly life: number;
}

/** What each burst throws: none for a plain Hit or a Kick, where no steel rings. */
const BURSTS: Partial<Record<ImpactBurst['kind'], Omit<Flash, 'at'>>> = {
  Heavy: { colour: 0xffb070, power: 7, life: 0.2 },
  Block: { colour: 0xffd890, power: 9, life: 0.16 },
  Spark: { colour: 0xffc878, power: 7, life: 0.16 },
  Chamber: { colour: 0xd0e4ff, power: 14, life: 0.22 },
  Soak: { colour: 0xa8ccff, power: 8, life: 0.18 },
  Break: { colour: 0xe4eeff, power: 15, life: 0.26 },
  Ward: { colour: 0xffc850, power: 12, life: 0.26 },
  Wave: { colour: 0xff6cd0, power: 11, life: 0.22 },
  Shatter: { colour: 0xff6cd0, power: 20, life: 0.34 },
  Grind: { colour: 0xffc878, power: 3, life: 0.1 },
};

/** The flash a burst throws, if it throws one. */
export function burstFlash({ kind, point, strength }: ImpactBurst): Flash | null {
  const flash = BURSTS[kind];
  return flash ? { ...flash, at: point, power: flash.power * (0.4 + 0.6 * strength) } : null;
}

/** How far (m) a flash reaches, and how fast it falls off: slowly, so it lights the room more than it burns out the two who made it. */
const REACH = 11;
const DECAY = 1.1;
/** It hangs this far (m) over the contact, off the bodies. */
const UP = 0.5;
/** A flash farther (m) than this from the camera is lost in the haze, and does not take the light from a nearer one. */
const FAR = 26;
/** A flash this near (m) to the last one is in the same light and shade. */
const SAME = 0.3;

export class CombatFlash {
  readonly light = new THREE.PointLight(0xffffff, 0, REACH, DECAY);
  private shade: TorchShade | undefined;
  /** Where its shadows were last worked out for. */
  private readonly shadedAt = new THREE.Vector3(Infinity, 0, 0);
  private power = 0;
  private life = 1;
  private left = 0;

  constructor() {
    this.light.name = 'combatFlash';
  }

  /** Another Arena is drawn, whose solids `shade` knows: dark again. */
  enter(shade: TorchShade | undefined): void {
    this.shade = shade;
    this.shadedAt.x = Infinity;
    this.light.decay = shade ? shadedDecay(DECAY, FLASH_ROW) : DECAY;
    this.clear();
  }

  clear(): void {
    this.left = 0;
    this.light.intensity = 0;
  }

  /** Flash, as seen from `eye`; not if a brighter flash is still going. */
  flash({ at, colour, power: made, life }: Flash, eye: Vec3): void {
    const power = made * DELVER_LOOK.flash;
    if (!combatFlashes.on || power <= this.light.intensity || Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z) > FAR) return;
    this.light.position.set(at.x, at.y + UP, at.z);
    this.light.color.set(colour);
    this.light.intensity = this.power = power;
    this.left = this.life = life;
    if (!this.shade || this.light.position.distanceTo(this.shadedAt) < SAME) return;
    this.shadedAt.copy(this.light.position);
    this.shade.place(FLASH_ROW, this.light.position, REACH);
  }

  /** `seconds` of the Duel went by (fewer in slow motion, 0 while paused). */
  update(seconds: number): void {
    this.left = combatFlashes.on ? Math.max(0, this.left - Math.max(0, seconds)) : 0;
    this.light.intensity = this.power * (this.left / this.life) ** 2;
  }
}
