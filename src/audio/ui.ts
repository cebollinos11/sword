/**
 * The interface's sounds (docs/plans/ui-sounds.md): the menus' clicks and the Delve inventory's handling of items. Each is a `UiCue`, played
 * like any other cue but never placed in the world, never slowed by slow motion and never synthesised: until its clip has loaded it is silent.
 * This mapping is pure, so it is tested headlessly; what plays them is `UiSounds` (below), which spaces out the ones a mouse can fire in a stream.
 */
import type { ItemKind, MatchEvent } from '../sim';
import type { TuningData } from '../tuning';

/** What happened in the interface. */
export type UiSound =
  // The menus (and any button).
  | 'click'
  | 'back'
  | 'toggle'
  | 'tick'
  | 'error'
  | 'start'
  | 'join'
  | 'leave'
  // The inventory screen.
  | 'open'
  | 'close'
  | 'tab'
  | 'grab'
  | 'place'
  | 'drop'
  | 'destroy'
  | 'take'
  | 'buy'
  | 'use'
  | 'xp';

/** What an item sounds like when handled: its material. */
export type ItemSound = 'metal' | 'gem' | 'potion' | 'page';

/** A sound of the interface: `item` says what is handled (grab, place, take, use), `effect` what a used Consumable does. */
export interface UiCue {
  readonly sound: 'Ui';
  readonly ui: UiSound;
  readonly item?: ItemSound;
  readonly effect?: string;
}

/** Each interface clip set: how many variants (`sfx/<clip>-<n>.mp3`) and how loud it plays. Credited in public/sfx/CREDITS.md. */
export const UI_CLIPS = {
  'ui-click': { count: 2, level: 0.45 },
  'ui-toggle': { count: 2, level: 0.35 },
  'ui-tick': { count: 1, level: 0.18 },
  'ui-error': { count: 1, level: 0.4 },
  'ui-start': { count: 1, level: 0.5 },
  'ui-latch': { count: 1, level: 0.4 },
  'ui-bag': { count: 2, level: 0.55 },
  'ui-page': { count: 3, level: 0.45 },
  'ui-drop': { count: 1, level: 0.5 },
  'ui-destroy': { count: 1, level: 0.45 },
  'ui-coins': { count: 1, level: 0.3 },
  'ui-levelup': { count: 1, level: 0.45 },
  'ui-drink': { count: 1, level: 0.55 },
  'ui-revive': { count: 1, level: 0.45 },
  'item-metal': { count: 1, level: 0.45 },
  'item-gem': { count: 1, level: 0.45 },
  'item-potion': { count: 1, level: 0.45 },
  'item-page': { count: 1, level: 0.45 },
} as const;

export type UiClip = keyof typeof UI_CLIPS;

/** One clip an interface cue plays. */
export interface UiPlay {
  readonly clip: UiClip;
  /** Which variant; any of them when absent. */
  readonly variant?: number;
  /** Loudness against the clip set's own level. */
  readonly level: number;
  /** Playback rate (pitch and speed). */
  readonly rate: number;
  /** Seconds after the cue it starts. */
  readonly at: number;
}

const play = (clip: UiClip, level = 1, opts: Partial<Omit<UiPlay, 'clip' | 'level'>> = {}): UiPlay => ({ clip, level, rate: 1, at: 0, ...opts });

/** The material of an item of `kind`; a Consumable's by its icon (`potion`, `map`, `stone`). */
export function itemSound(kind: ItemKind, icon?: string): ItemSound {
  switch (kind) {
    case 'weapon':
    case 'throwable':
      return 'metal';
    case 'relic':
      return 'gem';
    case 'key':
      return 'metal';
    case 'consumable':
      return icon?.startsWith('potion') ? 'potion' : icon === 'map' ? 'page' : 'gem';
  }
}

/** The material of the item named `name`, of `kind` (a Consumable's from its icon in Tuning Data). */
export function namedItemSound(tuning: Pick<TuningData, 'consumables'>, kind: ItemKind, name: string): ItemSound {
  return itemSound(kind, kind === 'consumable' ? tuning.consumables.find((c) => c.name === name)?.icon : undefined);
}

/**
 * The interface sounds a Match Tick's events call for, for the local Player (`me`): an item it took up, a Consumable it used (by the
 * inventory or a belt key), a potion it poured into another, an Upgrade it bought; and the party's XP coming in from a kill.
 */
export function matchUiCues(events: readonly MatchEvent[], me: number, tuning: Pick<TuningData, 'consumables'>): UiCue[] {
  const cues: UiCue[] = [];
  for (const e of events) {
    if (e.type === 'ItemTaken' && e.fighter === me) cues.push({ sound: 'Ui', ui: 'take', item: namedItemSound(tuning, e.kind, e.item.name) });
    else if (e.type === 'ItemUsed' && e.fighter === me) cues.push({ sound: 'Ui', ui: 'use', item: namedItemSound(tuning, 'consumable', e.item.name), effect: e.effect });
    else if (e.type === 'PotionPoured' && e.fighter === me) cues.push({ sound: 'Ui', ui: 'place', item: namedItemSound(tuning, 'consumable', e.item.name) });
    else if (e.type === 'UpgradeBought' && e.fighter === me) cues.push({ sound: 'Ui', ui: 'buy' });
    else if (e.type === 'XpGained' && e.amount > 0) cues.push({ sound: 'Ui', ui: 'xp' });
  }
  return cues;
}

const ITEM_CLIP: Readonly<Record<ItemSound, UiClip>> = { metal: 'item-metal', gem: 'item-gem', potion: 'item-potion', page: 'item-page' };

/** The clips a cue plays, layered (empty: none). */
export function uiClips(cue: UiCue): UiPlay[] {
  const item = ITEM_CLIP[cue.item ?? 'metal'];
  switch (cue.ui) {
    case 'click':
      return [play('ui-click')];
    case 'back':
      // The click, lower.
      return [play('ui-click', 0.9, { rate: 0.78 })];
    case 'toggle':
      return [play('ui-toggle')];
    case 'tick':
      return [play('ui-tick')];
    case 'error':
      return [play('ui-error')];
    case 'start':
      // A blade drawn, over the click.
      return [play('ui-click', 0.8), play('ui-start', 1, { at: 0.03 })];
    case 'join':
      return [play('ui-latch', 1, { rate: 1.15 })];
    case 'leave':
      return [play('ui-latch', 0.8, { rate: 0.8 })];
    case 'open':
      return [play('ui-bag', 1, { variant: 0 })];
    case 'close':
      return [play('ui-bag', 0.8, { variant: 1, rate: 0.9 })];
    case 'tab':
      return [play('ui-page', 0.8, { variant: 2 })];
    case 'grab':
      // Lifted: the item's own sound, lighter and higher than set down.
      return [play(item, 0.5, { rate: 1.2 })];
    case 'place':
      return [play(item)];
    case 'take':
      return [play(item, 1.1, { rate: 0.95 })];
    case 'drop':
      return [play('ui-drop')];
    case 'destroy':
      // Broken up, and the XP it gives back counted out.
      return [play('ui-destroy'), play('ui-coins', 1, { at: 0.18 })];
    case 'buy':
      return [play('ui-coins'), play('ui-levelup', 1, { at: 0.08 })];
    case 'xp':
      return [play('ui-coins', 0.6, { rate: 1.25 })];
    case 'use':
      switch (cue.effect) {
        case 'heal':
        case 'transform':
          return [play('ui-drink')];
        case 'revealFloor':
          return [play('ui-page', 1, { variant: 0 })];
        case 'reviveFallen':
          return [play('ui-revive')];
        default:
          return [play(item)];
      }
  }
}

/** The file one variant of an interface clip set is served from, under the site's base path. */
export function uiFile(clip: UiClip, variant: number): string {
  return `sfx/${clip}-${variant}.mp3`;
}

/** Every interface clip file, to fetch once. */
export function allUiFiles(): string[] {
  return (Object.entries(UI_CLIPS) as [UiClip, (typeof UI_CLIPS)[UiClip]][]).flatMap(([clip, set]) => Array.from({ length: set.count }, (_, n) => uiFile(clip, n)));
}

/** Seconds a sound waits after the last of its kind before it plays again: a slider dragged, or many kills at once, is not a stream. */
export const UI_GAP: Readonly<Partial<Record<UiSound, number>>> = { tick: 0.06, xp: 0.12, grab: 0.05 };

/**
 * Plays interface sounds through `play`, a sound that a mouse can fire in a stream (`UI_GAP`) at most once per its gap. `now` is the clock, in
 * seconds.
 */
export class UiSounds {
  private readonly last = new Map<UiSound, number>();

  constructor(
    private readonly sink: (cue: UiCue) => void,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {}

  play(ui: UiSound, item?: ItemSound, effect?: string): void {
    this.cue({ sound: 'Ui', ui, ...(item && { item }), ...(effect && { effect }) });
  }

  cue(cue: UiCue): void {
    const gap = UI_GAP[cue.ui];
    if (gap !== undefined) {
      const t = this.now();
      if (t - (this.last.get(cue.ui) ?? -Infinity) < gap) return;
      this.last.set(cue.ui, t);
    }
    this.sink(cue);
  }
}
