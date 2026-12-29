import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MatchEvent } from '../sim';
import { allUiFiles, itemSound, matchUiCues, UI_CLIPS, uiClips, uiFile, UiSounds, type UiClip, type UiCue, type UiSound } from './ui';

const publicFile = (file: string) => resolve(__dirname, '../../public', file);
const tuning = {
  consumables: [
    { name: 'Health Potion', icon: 'potion', effect: 'heal' as const },
    { name: 'Map', icon: 'map', effect: 'revealFloor' as const },
    { name: 'Resurrection Stone', icon: 'stone', effect: 'reviveFallen' as const },
  ],
};
const ui = (sound: UiSound, extra: Partial<UiCue> = {}): UiCue => ({ sound: 'Ui', ui: sound, ...extra });
const ALL: readonly UiSound[] = ['click', 'back', 'toggle', 'tick', 'error', 'start', 'join', 'leave', 'open', 'close', 'tab', 'grab', 'place', 'drop', 'destroy', 'take', 'buy', 'use', 'xp'];

describe('uiClips', () => {
  it('every interface sound plays at least one clip, of a variant its set has', () => {
    for (const sound of ALL) {
      const plays = uiClips(ui(sound));
      expect(plays.length, sound).toBeGreaterThan(0);
      for (const p of plays) if (p.variant !== undefined) expect(p.variant, sound).toBeLessThan(UI_CLIPS[p.clip].count);
    }
  });

  it('an item handled sounds of its material, lifted lighter and higher than set down', () => {
    expect(uiClips(ui('place', { item: 'potion' }))[0]!.clip).toBe('item-potion');
    expect(uiClips(ui('place', { item: 'gem' }))[0]!.clip).toBe('item-gem');
    const grab = uiClips(ui('grab', { item: 'metal' }))[0]!;
    const place = uiClips(ui('place', { item: 'metal' }))[0]!;
    expect(grab.clip).toBe(place.clip);
    expect(grab.level).toBeLessThan(place.level);
    expect(grab.rate).toBeGreaterThan(place.rate);
  });

  it('a Consumable used sounds of what it does: drunk, read, or a revival', () => {
    expect(uiClips(ui('use', { effect: 'heal' }))[0]!.clip).toBe('ui-drink');
    expect(uiClips(ui('use', { effect: 'revealFloor' }))[0]!.clip).toBe('ui-page');
    expect(uiClips(ui('use', { effect: 'reviveFallen' }))[0]!.clip).toBe('ui-revive');
  });

  it('Back is the click, lower', () => {
    expect(uiClips(ui('back'))[0]).toMatchObject({ clip: 'ui-click' });
    expect(uiClips(ui('back'))[0]!.rate).toBeLessThan(1);
  });
});

describe('itemSound', () => {
  it('a Weapon or a Throwable is metal, a Relic a gem, a Consumable by its icon', () => {
    expect(itemSound('weapon')).toBe('metal');
    expect(itemSound('throwable')).toBe('metal');
    expect(itemSound('relic')).toBe('gem');
    expect(itemSound('consumable', 'potion')).toBe('potion');
    expect(itemSound('consumable', 'map')).toBe('page');
    expect(itemSound('consumable', 'stone')).toBe('gem');
  });
});

describe('matchUiCues', () => {
  const item = { name: 'Health Potion', grade: 1 };
  it("sounds the local Player's own pickups, uses and Upgrades, and the party's XP", () => {
    const events = [
      { type: 'ItemTaken', fighter: 0, id: 1, kind: 'consumable', item },
      { type: 'ItemTaken', fighter: 1, id: 2, kind: 'consumable', item },
      { type: 'ItemUsed', fighter: 0, item, effect: 'heal' },
      { type: 'ItemUsed', fighter: 1, item, effect: 'heal' },
      { type: 'PotionPoured', fighter: 0, item, hp: 5 },
      { type: 'PotionPoured', fighter: 1, item, hp: 5 },
      { type: 'UpgradeBought', fighter: 0, upgrade: 0, rank: 1, cost: 10 },
      { type: 'UpgradeBought', fighter: 1, upgrade: 0, rank: 1, cost: 10 },
      { type: 'XpGained', amount: 5, total: 5, at: { x: 0, y: 0, z: 0 } },
      { type: 'XpGained', amount: 0, total: 5, at: { x: 0, y: 0, z: 0 } },
    ] as unknown as MatchEvent[];
    expect(matchUiCues(events, 0, tuning)).toEqual([
      ui('take', { item: 'potion' }),
      ui('use', { item: 'potion', effect: 'heal' }),
      ui('place', { item: 'potion' }),
      ui('buy'),
      ui('xp'),
    ]);
  });
});

describe('UiSounds', () => {
  it('a slider tick sounds at most once per its gap; a click every time', () => {
    let t = 0;
    const heard: UiSound[] = [];
    const sounds = new UiSounds((c) => heard.push(c.ui), () => t);
    sounds.play('tick');
    sounds.play('tick');
    sounds.play('click');
    sounds.play('click');
    t = 1;
    sounds.play('tick');
    expect(heard).toEqual(['tick', 'click', 'click', 'tick']);
  });
});

describe('the interface clips', () => {
  it('every variant of every set is in public/ and credited', () => {
    const credits = readFileSync(publicFile('sfx/CREDITS.md'), 'utf8');
    for (const file of allUiFiles()) expect(existsSync(publicFile(file)), file).toBe(true);
    for (const clip of Object.keys(UI_CLIPS) as UiClip[]) expect(credits, clip).toContain(`\`${clip}-`);
    expect(uiFile('ui-click', 1)).toBe('sfx/ui-click-1.mp3');
  });
});
