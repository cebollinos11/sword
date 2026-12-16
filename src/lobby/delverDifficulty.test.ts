import { describe, expect, it } from 'vitest';
import { loadTuningData } from '../tuning';
import { createMatch } from '../sim';
import { newLobby, runTuning, setFormat, updateSettings, type NewLobbyOptions } from './lobby';
import { parseLobbyMessage } from './messages';

const tuning = loadTuningData();
const options: NewLobbyOptions = { host: { name: 'Host', weapon: 'Arming Sword', body: 'male' }, settings: { arena: 'circle', bestOf: 1 }, online: true, ai: { difficulty: 'Normal', weapon: 'Arming Sword' } };
const ARENA = 'gen:greybox:4242';
const gauntlet = () => setFormat(newLobby(options), 'Gauntlet', ARENA);

describe("A Gauntlet's difficulty in the Lobby", () => {
  it('plays Normal by default, and Easy folds in easyPerPlayerSoldiers, in a Gauntlet only', () => {
    expect(tuning.delver.easyPerPlayerSoldiers).toBe(0.5);
    const s = gauntlet();
    expect(runTuning(tuning, s.settings)).toBe(tuning);
    expect(runTuning(tuning, updateSettings(s, { delverDifficulty: 'Normal' }).settings)).toBe(tuning);
    const easy = updateSettings(s, { delverDifficulty: 'Easy' }).settings;
    expect(runTuning(tuning, easy).delver.perPlayerSoldiers).toBe(tuning.delver.easyPerPlayerSoldiers);
    expect(runTuning(tuning, { ...easy, format: undefined })).toBe(tuning);
  });

  it('gives Easy smaller Warbands for a party of four', () => {
    const crowdOf = (difficulty: 'Easy' | 'Normal') => {
      const t = runTuning(tuning, updateSettings(gauntlet(), { delverDifficulty: difficulty }).settings);
      return createMatch(t, { format: 'Gauntlet', bestOf: 1, seed: 7, arena: ARENA, teams: [0, 0, 0, 0], humans: 1, players: [0] }).duel.crowd!;
    };
    expect(crowdOf('Easy').troop.length).toBeLessThan(crowdOf('Normal').troop.length);
  });

  it('survives the wire, and an unknown difficulty is refused', () => {
    const state = updateSettings(gauntlet(), { delverDifficulty: 'Easy' });
    const m = { type: 'lobby', state, you: 0, ack: 0 };
    expect(parseLobbyMessage(JSON.parse(JSON.stringify(m)))).toEqual(m);
    expect(parseLobbyMessage({ ...m, state: { ...state, settings: { ...state.settings, delverDifficulty: 'Brutal' } } })).toBeNull();
  });
});
