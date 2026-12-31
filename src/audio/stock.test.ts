import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SoundCue } from './cues';
import { STOCK_CLIPS, stockFile, stockFor, type StockClip } from './stock';

const publicFile = (file: string) => resolve(__dirname, '../../public', file);

describe('stockFor', () => {
  it('a heavier Weapon swings with a lower whoosh', () => {
    const swing = (weight: number): SoundCue => ({ sound: 'Swing', fighter: 0, direction: 'Left', weight });
    expect(stockFor(swing(0))?.variant).toBe(2);
    expect(stockFor(swing(0.5))?.variant).toBe(1);
    expect(stockFor(swing(1))?.variant).toBe(0);
  });

  it('a harder Hit plays louder, and a blade cuts where a shaft or a Kick thumps', () => {
    const hit = (by: 'Edge' | 'Shaft' | 'Kick' | 'Dagger', strength: number): SoundCue => ({ sound: 'Hit', defender: 1, zone: 'torso', strength, by });
    expect(stockFor(hit('Edge', 1))!.level).toBeGreaterThan(stockFor(hit('Edge', 0.2))!.level);
    expect(stockFor(hit('Edge', 1))?.clip).toBe('hit');
    expect(stockFor(hit('Shaft', 1))?.clip).toBe('heavy-hit');
    expect(stockFor(hit('Kick', 1))?.clip).toBe('heavy-hit');
  });

  it("a strong Hit's blood splatters with the long clip, a light one's with the short, louder the stronger", () => {
    const splat = (strength: number) => stockFor({ sound: 'Splatter', point: { x: 0, y: 0, z: 0 }, strength })!;
    expect(splat(1)).toMatchObject({ clip: 'splatter', variant: 0 });
    expect(splat(0.3)).toMatchObject({ clip: 'splatter', variant: 1 });
    expect(splat(1).level).toBeGreaterThan(splat(0.3).level);
  });

  it('a Door latches and creaks at once as it opens, and knocks shut only once its leaves have swung to', () => {
    const door = (opens: boolean) => stockFor({ sound: 'Door', opens, at: { x: 0, y: 0, z: 0 } })!;
    expect(door(true)).toMatchObject({ clip: 'door-open', at: 0 });
    expect(door(false).clip).toBe('door-close');
    expect(door(false).at).toBeGreaterThan(0);
  });

  it('cues with no fitting clip stay synthesised', () => {
    expect(stockFor({ sound: 'Feint', fighter: 0 })).toBeNull();
    expect(stockFor({ sound: 'Sheathe', fighter: 0, weight: 0 })).toBeNull();
    expect(stockFor({ sound: 'Draw', fighter: 0, weight: 0 })).toBeNull();
    expect(stockFor({ sound: 'DuelStart', duelNumber: 1 })).toBeNull();
    expect(stockFor({ sound: 'Death', fighter: 0, cause: 'Water' })).toBeNull();
    // A Fighter's cry is its Voice (voices.ts); only Lava's hiss is a stock clip.
    expect(stockFor({ sound: 'Death', fighter: 0, cause: 'Hit' })).toBeNull();
    expect(stockFor({ sound: 'Death', fighter: 0, cause: 'Lava' })?.clip).toBe('lava');
    // A keep's black water is synthesised; a castle's spikes are a blow.
    expect(stockFor({ sound: 'Death', fighter: 0, cause: 'Lava', pit: 'water' })).toBeNull();
    expect(stockFor({ sound: 'Death', fighter: 0, cause: 'Lava', pit: 'spikes' })?.clip).toBe('heavy-hit');
  });
});

describe('stock clips', () => {
  it('every variant of every clip set is in public/ and credited', () => {
    const credits = readFileSync(publicFile('sfx/CREDITS.md'), 'utf8');
    for (const [clip, set] of Object.entries(STOCK_CLIPS) as [StockClip, { count: number }][]) {
      for (let n = 0; n < set.count; n++) expect(existsSync(publicFile(stockFile(clip, n))), stockFile(clip, n)).toBe(true);
      expect(credits).toContain(`\`${clip}-`);
    }
  });
});
