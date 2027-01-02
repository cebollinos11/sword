/**
 * TEMPORARY, with `lightPanel.ts`: what the light panel turns, kept apart from the page so it is tested. The values are those the Stage reads each frame
 * (`DELVER_LOOK`, `KIT_LIGHTS`); the defaults are as they stood when the page loaded, and only what differs from them is remembered or exported.
 */
import { DELVER_LOOK, KIT_LIGHTS, type KitName } from '../render/delverLook';
import { hex } from './dom';

export type Group = 'all' | KitName;
export interface Control {
  readonly key: string;
  readonly label: string;
  /** A number's range and step; absent: a colour. */
  readonly range?: readonly [min: number, max: number, step: number];
}

export const ALL_CONTROLS: readonly Control[] = [
  { key: 'torchLight', label: 'Torches', range: [0, 30, 0.25] },
  { key: 'lantern', label: 'Lantern', range: [0, 8, 0.1] },
  { key: 'halo', label: 'Torch halos', range: [0, 1.5, 0.05] },
  { key: 'torchGlow', label: 'Torches fill room', range: [0, 1, 0.02] },
  { key: 'lavaGlow', label: 'Lava / oil / water glow', range: [0, 3, 0.05] },
  { key: 'hazeNear', label: 'Darkness starts (m)', range: [0, 60, 1] },
  { key: 'hazeFar', label: 'Darkness full (m)', range: [5, 120, 1] },
  { key: 'rim', label: 'Fighter edge', range: [0, 3, 0.05] },
  { key: 'flash', label: 'Combat flashes', range: [0, 4, 0.1] },
  { key: 'lanternColour', label: 'Lantern colour' },
];
export const KIT_CONTROLS: readonly Control[] = [
  { key: 'flames', label: 'Torches ×', range: [0, 3, 0.05] },
  { key: 'reach', label: 'Torch reach ×', range: [0.2, 2, 0.05] },
  { key: 'lantern', label: 'Lantern ×', range: [0, 3, 0.05] },
  { key: 'room', label: 'Room light ×', range: [0, 4, 0.05] },
  { key: 'pit', label: 'Lava / oil / water ×', range: [0, 3, 0.05] },
  { key: 'sky', label: 'Light from above' },
  { key: 'ground', label: 'Light from below' },
  { key: 'around', label: 'Light all round' },
  { key: 'sideA', label: 'Light, one side' },
  { key: 'sideB', label: 'Light, other side' },
  { key: 'haze', label: 'Distance fades to' },
];
export const controlsOf = (group: Group): readonly Control[] => (group === 'all' ? ALL_CONTROLS : KIT_CONTROLS);

const GROUPS: readonly Group[] = ['all', ...(Object.keys(KIT_LIGHTS) as KitName[])];
const live = (group: Group) => (group === 'all' ? DELVER_LOOK : KIT_LIGHTS[group]) as unknown as Record<string, number>;
const DEFAULTS = Object.fromEntries(GROUPS.map((g) => [g, { ...live(g) }])) as Record<Group, Record<string, number>>;

export const valueOf = (group: Group, key: string): number => live(group)[key]!;
export const defaultOf = (group: Group, key: string): number => DEFAULTS[group][key]!;
export const setValue = (group: Group, key: string, value: number): void => void (live(group)[key] = value);

/** What differs from the defaults. */
export function changes(): { group: Group; control: Control; was: number; now: number }[] {
  return GROUPS.flatMap((group) => controlsOf(group).flatMap((control) => {
    const [was, now] = [defaultOf(group, control.key), valueOf(group, control.key)];
    return was === now ? [] : [{ group, control, was, now }];
  }));
}

export function resetValues(): void {
  for (const g of GROUPS) Object.assign(live(g), DEFAULTS[g]);
}

/** The changes as text to hand over: a line each, `palace.flames = 0.4 (was 0.45)`. */
export function exported(): string {
  const text = (c: Control, v: number) => (c.range ? String(v) : hex(v));
  const lines = changes().map(({ group, control, was, now }) => `${group}.${control.key} = ${text(control, now)} (was ${text(control, was)})`);
  return ['Delve light values', ...(lines.length > 0 ? lines : ['(nothing changed)'])].join('\n');
}

const STORAGE_KEY = 'sword.lightPanel';

/** Remember the changes for the next page load. */
export function remember(): void {
  try {
    const kept = changes().map(({ group, control, now }) => [group, control.key, now]);
    if (kept.length > 0) localStorage.setItem(STORAGE_KEY, JSON.stringify({ from: JSON.stringify(DEFAULTS), kept }));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable: gone with the page.
  }
}

/** Put back the changes remembered; not those made to other defaults than today's, so new defaults are seen as they are. */
export function recall(): void {
  try {
    const { from, kept } = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') ?? {};
    if (from !== JSON.stringify(DEFAULTS)) return localStorage.removeItem(STORAGE_KEY);
    for (const [group, key, value] of kept as [Group, string, number][]) if (GROUPS.includes(group) && controlsOf(group).some((c) => c.key === key) && Number.isFinite(value)) setValue(group, key, value);
  } catch {
    // Nothing usable remembered.
  }
}
