import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadTuningData, voiceOf, VOICE_LINES, VOICE_PACKS, type VoiceTuning } from '../tuning';
import { parseVoices } from '../tuning/voices';
import { BODY_MODELS } from '../render/bodyModel';
import type { MatchState } from '../sim';
import type { SoundCue } from './cues';
import { SimAudio } from './listener';
import { allVoiceClips, PainCount, silencedBy, speechFor } from './voices';

const tuning = loadTuningData();
const voices = tuning.audio.voices;
const publicFile = (file: string) => resolve(__dirname, '../../public', file);

/** The repo's Voices with `pack`'s `line` given its own clips. */
const recorded = (pack: 'female' | 'monster', line: 'death' | 'pain', clips: string[]): VoiceTuning => ({
  ...voices,
  packs: { ...voices.packs, [pack]: { ...voices.packs[pack], [line]: clips } },
});

describe('Voices (Tuning Data audio.voices)', () => {
  it('the monsters speak as monsters, the women as women, and everyone else as men', () => {
    for (const body of ['goblin', 'uruk', 'croc', 'wraith']) expect(voiceOf(voices, body).pack, body).toBe('monster');
    for (const body of ['female', 'librarian', 'brawler', 'vampiress', 'duelist']) expect(voiceOf(voices, body).pack, body).toBe('female');
    for (const body of ['monk', 'prince', 'snake', 'asturian', 'templar', 'tinman', 'ranger', 'skeleton']) expect(voiceOf(voices, body).pack, body).toBe('male');
    expect(voiceOf(voices, undefined).pack).toBe('male');
  });

  it('names only real Bodies', () => {
    for (const body of Object.keys(voices.bodies)) expect(BODY_MODELS as readonly string[], body).toContain(body);
  });

  it('every clip any pack plays is in public/sfx/ and credited', () => {
    const credits = readFileSync(publicFile('sfx/CREDITS.md'), 'utf8');
    for (const name of allVoiceClips(voices)) {
      expect(existsSync(publicFile(`sfx/${name}.mp3`)), name).toBe(true);
      expect(credits, name).toContain(`\`${name.replace(/-\d+$/, '')}-`);
    }
  });

  it('refuses an unknown pack, line or setting, and a bad clip name', () => {
    const raw = JSON.parse(JSON.stringify({ ...voices, bodies: {} })) as Record<string, unknown>;
    const withBody = (b: unknown) => ({ ...raw, bodies: { goblin: b } });
    expect(() => parseVoices(raw)).not.toThrow();
    expect(() => parseVoices(withBody({ pack: 'elf' }))).toThrow(/pack/);
    expect(() => parseVoices(withBody({ pack: 'monster', speed: 2 }))).toThrow(/speed/);
    expect(() => parseVoices(withBody({ pack: 'monster', pitch: 0 }))).toThrow(/pitch/);
    expect(() => parseVoices({ ...raw, pickupEvery: 0 })).toThrow(/pickupEvery/);
    expect(() => parseVoices({ ...raw, painEvery: 1.5 })).toThrow(/painEvery/);
    expect(() => parseVoices({ ...raw, packs: { ...(raw.packs as object), elf: {} } })).toThrow(/elf/);
    expect(() => parseVoices({ ...raw, packs: { ...(raw.packs as object), male: { shout: [] } } })).toThrow(/shout/);
    expect(() => parseVoices({ ...raw, packs: { ...(raw.packs as object), male: { death: ['death-0.mp3'] } } })).toThrow(/clip names/);
  });

  it('every pack has every line (empty until recorded)', () => {
    for (const pack of VOICE_PACKS) for (const line of VOICE_LINES) expect(Array.isArray(voices.packs[pack][line]), `${pack}.${line}`).toBe(true);
  });
});

describe('speechFor', () => {
  const death = (body?: string): SoundCue => ({ sound: 'Death', fighter: 2, cause: 'Hit', body });

  it('a Fighter falling cries out in its own Voice, at its own pitch', () => {
    const goblin = speechFor(death('goblin'), voices)!;
    expect(goblin).toMatchObject({ line: 'death', speaker: 'f2', rate: voices.bodies.goblin!.pitch });
    expect(speechFor(death('croc'), voices)!.rate).toBeLessThan(1);
    expect(speechFor(death('monk'), voices)!.rate).toBe(1);
  });

  it('a pack with no clips for a line borrows the male pack’s, at its own pitch, until it is recorded', () => {
    expect(speechFor(death('goblin'), recorded('monster', 'death', []))!.clips).toEqual(voices.packs.male.death);
    const own = recorded('monster', 'death', ['voice-monster-death-0']);
    expect(speechFor(death('goblin'), own)!.clips).toEqual(['voice-monster-death-0']);
    expect(speechFor(death('monk'), own)!.clips).toEqual(voices.packs.male.death);
  });

  it('a Hit hurts the one hit, unless too light; and with no pain clip anywhere, nobody groans', () => {
    const hit = (strength: number): SoundCue => ({ sound: 'Hit', defender: 1, zone: 'torso', strength, by: 'Edge', body: 'vampiress' });
    const pained = recorded('female', 'pain', ['voice-female-pain-0']);
    expect(speechFor(hit(0.8), pained)).toMatchObject({ line: 'pain', speaker: 'f1', clips: ['voice-female-pain-0'] });
    expect(speechFor(hit(pained.painMin / 2), pained)).toBeNull();
    expect(speechFor(hit(0.8), { ...pained, packs: { ...pained.packs, male: { ...pained.packs.male, pain: [] }, female: { ...pained.packs.female, pain: [] } } })).toBeNull();
  });

  it('a Warband calls out with its spotter’s Voice, and a Crowd Soldier’s death cry is quieter and more varied than a Fighter’s', () => {
    expect(speechFor({ sound: 'Spotted', warband: 3, soldier: 40, body: 'uruk' }, voices)).toMatchObject({ line: 'spotted', speaker: 's40', rate: voices.bodies.uruk!.pitch });
    expect(speechFor({ sound: 'Spotted', warband: 3, soldier: -1 }, voices)).toMatchObject({ line: 'spotted', speaker: 'w3' });
    const fighter = speechFor(death(), voices)!;
    const soldier = speechFor({ sound: 'CrowdFall', soldier: 7 }, voices)!;
    expect(soldier).toMatchObject({ line: 'death', speaker: 's7' });
    expect(soldier.level).toBeLessThan(fighter.level);
    expect(soldier.jitter).toBeGreaterThan(fighter.jitter);
  });

  it('other sounds are not voiced', () => {
    expect(speechFor({ sound: 'Swing', fighter: 0, direction: 'Left', weight: 0 }, voices)).toBeNull();
    expect(speechFor({ sound: 'CrowdBlow' }, voices)).toBeNull();
  });
});

describe('the Fuma, pickup and freed lines', () => {
  it('each pack has its own clip, and letting a Throw go is not called out', () => {
    for (const [body, pack] of [['goblin', 'monster'], ['female', 'female'], ['monk', 'male']] as const) {
      expect(speechFor({ sound: 'FumaCry', fighter: 1, body }, voices)).toMatchObject({ line: 'fuma', speaker: 'f1', clips: [`voice-${pack}-fuma-0`] });
      expect(speechFor({ sound: 'PickUp', fighter: 1, body }, voices)).toMatchObject({ line: 'pickup', speaker: 'f1', clips: [`voice-${pack}-pickup-0`] });
      expect(speechFor({ sound: 'PrisonerFreed', fighter: 1, body }, voices)).toMatchObject({ line: 'freed', speaker: 'f1', clips: [`voice-${pack}-freed-0`] });
    }
    expect(speechFor({ sound: 'Throw', fighter: 1, look: 'fuma' }, voices)).toBeNull();
  });

  it('a Fighter speaks of every 4th item it takes up, each counted alone; a Prisoner speaks each time one is freed', () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (cue) => played.push(cue) }, tuning);
    audio.setBodies({ fighter: (i) => (i === 2 ? 'goblin' : undefined), soldier: () => undefined });
    const spokenAt = (tick: number, events: unknown[]) => {
      played.length = 0;
      audio.onMatchTick({ tick, events, duel: { events: [], fighters: [], arena: 'library' } } as unknown as MatchState);
      return played.map((c) => ('fighter' in c ? `${c.sound}${c.fighter}` : c.sound));
    };
    const take = (fighter: number) => ({ type: 'ItemTaken', fighter });
    const spoke: number[] = [];
    for (let t = 1; t <= 9; t++) if (spokenAt(t, [take(0)]).length > 0) spoke.push(t);
    expect(spoke).toEqual([4, 8]);
    // Fighter 1's takes are its own: its 4th here, though Fighter 0 took nine.
    expect(spokenAt(10, [take(1), take(1), take(1)])).toEqual([]);
    expect(spokenAt(11, [take(1)])).toEqual(['PickUp1']);
    expect(spokenAt(12, [{ type: 'PrisonerFreed', fighter: 2, troop: 0 }])).toEqual(['PrisonerFreed2']);
    expect(played[0]).toMatchObject({ body: 'goblin' });
  });
});

describe('pain', () => {
  it('one in every painEvery Hits is groaned at', () => {
    expect(voices.painEvery).toBe(4);
    const count = new PainCount();
    const groaned: number[] = [];
    for (let hit = 1; hit <= 12; hit++) if (count.next(voices.painEvery)) groaned.push(hit);
    expect(groaned).toEqual([4, 8, 12]);
    const all = new PainCount();
    expect([all.next(1), all.next(1)]).toEqual([true, true]);
  });
});

describe('the Earthshaker’s yell', () => {
  it('is two lines of one speaker, so the second cuts off the first; packs without clips borrow the male ones', () => {
    for (const body of ['monk', 'female', 'goblin']) for (const half of ['earth', 'shaker'] as const) {
      const clips = voices.packs.male[half];
      expect(clips.length).toBeGreaterThan(0);
      expect(speechFor({ sound: 'EarthshakerCry', fighter: 1, half, body }, voices), body).toMatchObject({ line: half, speaker: 'f1', clips, rate: voiceOf(voices, body).pitch });
    }
  });

  it('SimAudio gives it the Body of its caster', () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (cue) => played.push(cue) });
    audio.setBodies({ fighter: () => 'goblin', soldier: () => undefined });
    audio.playCue({ sound: 'EarthshakerCry', fighter: 1, half: 'earth' });
    expect(played).toEqual([{ sound: 'EarthshakerCry', fighter: 1, half: 'earth', body: 'goblin' }]);
  });
});

describe('the revive line', () => {
  it('is said by whoever is back up, in its own Body’s Voice; a pack with no clip borrows the male one', () => {
    const revive = (clips: Partial<Record<'male' | 'female', string[]>>): VoiceTuning => ({
      ...voices,
      packs: { male: { ...voices.packs.male, revive: clips.male ?? [] }, female: { ...voices.packs.female, revive: clips.female ?? [] }, monster: { ...voices.packs.monster, revive: [] } },
    });
    const said = (body: string, v: VoiceTuning) => speechFor({ sound: 'ReviveCry', fighter: 1, body }, v);
    const roger = revive({ male: ['voice-male-revive-0'] });
    for (const body of ['monk', 'female', 'goblin']) expect(said(body, roger), body).toMatchObject({ line: 'revive', speaker: 'f1', clips: ['voice-male-revive-0'], rate: voiceOf(voices, body).pitch });
    expect(said('female', revive({ male: ['voice-male-revive-0'], female: ['voice-female-revive-0'] }))!.clips).toEqual(['voice-female-revive-0']);
    expect(speechFor({ sound: 'Revive', fighter: 1 }, roger)).toBeNull();
  });

  it('SimAudio gives it the Body of the one revived', () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (cue) => played.push(cue) }, tuning);
    audio.setBodies({ fighter: (i) => (i === 1 ? 'goblin' : undefined), soldier: () => undefined });
    audio.onMatchTick({ tick: 1, events: [{ type: 'Revived', fighter: 1, fire: 0 }], duel: { events: [], fighters: [], arena: 'library' } } as unknown as MatchState);
    expect(played).toEqual([{ sound: 'Revive', fighter: 1 }, { sound: 'ReviveCry', fighter: 1, body: 'goblin' }]);
  });
});

describe('SimAudio: who speaks', () => {
  it('gives each voiced cue its speaker’s Body (a Fighter’s, a Soldier’s), and leaves the rest alone', () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (cue) => played.push(cue) });
    audio.setBodies({ fighter: (i) => (i === 1 ? 'goblin' : undefined), soldier: (i) => (i === 5 ? 'vampiress' : undefined) });
    audio.playCue({ sound: 'Death', fighter: 1, cause: 'Hit' });
    audio.playCue({ sound: 'Death', fighter: 0, cause: 'Hit' });
    audio.playCue({ sound: 'CrowdFall', soldier: 5 });
    audio.playCue({ sound: 'Spotted', warband: 0, soldier: -1 });
    audio.playCue({ sound: 'Kick', fighter: 1 });
    expect(played).toEqual([
      { sound: 'Death', fighter: 1, cause: 'Hit', body: 'goblin' },
      { sound: 'Death', fighter: 0, cause: 'Hit' },
      { sound: 'CrowdFall', soldier: 5, body: 'vampiress' },
      { sound: 'Spotted', warband: 0, soldier: -1 },
      { sound: 'Kick', fighter: 1 },
    ]);
  });
});

describe('the dead fall silent', () => {
  it('a death silences whoever speaks any other line, and nothing else does', () => {
    const lines: SoundCue[] = [
      { sound: 'FumaCry', fighter: 1, body: 'goblin' },
      { sound: 'EarthshakerCry', fighter: 1, half: 'earth', body: 'goblin' },
      { sound: 'PickUp', fighter: 1, body: 'goblin' },
      { sound: 'PrisonerFreed', fighter: 1, body: 'goblin' },
      { sound: 'WhirlwindCry', fighter: 1, body: 'goblin' },
      { sound: 'Hit', defender: 1, zone: 'torso', strength: 1, by: 'Edge', body: 'goblin' },
    ];
    for (const cue of lines) {
      expect(speechFor(cue, voices)!.speaker, cue.sound).toBe(silencedBy({ sound: 'Death', fighter: 1, cause: 'Hit' }));
      expect(silencedBy(cue), cue.sound).toBeNull();
    }
  });

  it('a Soldier that called out from the Crowd is silenced by its death there, or as the Fighter it was promoted into', () => {
    const played: SoundCue[] = [];
    const audio = new SimAudio({ play: (cue) => played.push(cue) });
    const spotted = speechFor({ sound: 'Spotted', warband: 0, soldier: 40 }, voices)!.speaker;
    expect(silencedBy({ sound: 'CrowdFall', soldier: 40 })).toBe(spotted);
    const standing = { position: { x: 0, z: 0 }, y: 0, action: { kind: 'Idle' } };
    const deaths = [0, 1].map((fighter) => ({ type: 'Death', fighter, cause: 'Hit' }));
    audio.onMatchTick({ tick: 1, events: [], duel: { events: deaths, fighters: [standing, { ...standing, soldier: { index: 40, since: 0 } }], arena: 'library' } } as unknown as MatchState);
    expect(played.map(silencedBy)).toEqual(['f0', spotted]);
  });
});
