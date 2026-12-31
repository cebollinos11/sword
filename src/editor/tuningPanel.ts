/**
 * Tuning panels for the Duel sandbox: Weapons (pick one from the roster; every field,
 * the Off-hand Grip and its Special included, and the Attack Directions and Spin-up of a Weapon that has them), Hit Zone
 * multipliers, AI difficulty (Reaction Time, mistake rate and the rest of each preset's repertoire, and each Style's multipliers and minimums) and the
 * Gait (every `gait` value, bound from GAIT_FIELDS so new fields appear here) and
 * the Special of each Delver troop's Weapon (saved to data/delver.json) and
 * Block (the facing rule and the Block Impact's give and bounce) and Fall (gravity, the Jump, Landing damage, steps) and Camera (where the
 * third-person and orbit cameras sit; seen in a Player vs AI run, applied without a re-run) and Body sway (how much a drawn body
 * leans, breathes and is jolted, bound from SWAY_FIELDS; drawn only, applied without a re-run).
 *
 * Fields edit `EditorSession` drafts; every change is validated with
 * `commitSection` (or `commitWeapon`) and, if valid, made live (`onApplied` re-runs the sandbox).
 * Save writes the validated section to `data/<section>.json`, a Weapon to `data/weapons/<file>`.
 */
import type { FolderApi, Pane } from 'tweakpane';
import { DIRECTIONS } from '../sim';
import { AI_DIFFICULTY_EXTRAS, AI_STYLE_KEYS, GAIT_FIELDS, HIT_ZONES, styleEntry, styleParts, SWAY_FIELDS, weaponSpecialNames, WEAPON_GRIPS, WEAPON_LOOKS, type AiStyleEntry } from '../tuning';
import { saveJsonFile } from './save';
import type { EditorSession, RepoFile, TuningSection } from './session';

const TITLES: Record<TuningSection, string> = { hitZones: 'Hit Zones', ai: 'AI difficulty', gait: 'Gait', block: 'Block', fall: 'Fall', camera: 'Camera', sway: 'Body sway' };

const SWAY_LABELS: Record<keyof typeof SWAY_FIELDS, string> = {
  strength: 'strength (0 = off)',
  lean: 'lean (starts, stops)',
  bank: 'bank (strafes, turns)',
  trail: 'chest trails turns',
  breath: 'breath',
  strain: 'strain (heavy, held)',
  jolt: 'jolt (hit, Block)',
  carry: 'hands go along (0..1)',
};

export function addTuningPanels(pane: Pane, session: EditorSession, onApplied: () => void): void {
  const ui = { status: 'Edit a value: the sandbox re-runs with it. Save writes data/<section>.json.', weapon: session.weaponNames()[0]! };
  const root = pane.addFolder({ title: 'Tuning Data', expanded: true });

  const commit = (title: string, make: () => unknown, rerun = true) => {
    try {
      make();
      ui.status = `${title}: applied (unsaved)`;
      if (rerun) onApplied();
    } catch (e) {
      ui.status = e instanceof Error ? e.message : String(e);
    }
    pane.refresh();
  };
  const apply = (section: TuningSection) => commit(TITLES[section], () => session.commitSection(section));
  const applyWeapon = () => commit(ui.weapon, () => session.commitWeapon(ui.weapon));

  const save = async (toFile: () => RepoFile) => {
    let file: RepoFile;
    try {
      file = toFile();
    } catch (e) {
      ui.status = `Not saved: ${e instanceof Error ? e.message : String(e)}`;
      pane.refresh();
      return;
    }
    try {
      const result = await saveJsonFile(file.fileName, file.text);
      ui.status =
        result === 'written'
          ? `Saved ${file.fileName} (${file.path})`
          : result === 'downloaded'
            ? `Downloaded ${file.fileName}: move it to ${file.path}`
            : 'Save cancelled';
    } catch (e) {
      ui.status = `Save failed: ${e instanceof Error ? e.message : String(e)}`;
    }
    pane.refresh();
  };

  const folder = (section: TuningSection, build: (f: FolderApi) => void) => {
    const f = root.addFolder({ title: TITLES[section], expanded: false });
    build(f);
    f.addButton({ title: `Save ${section}.json` }).on('click', () => void save(() => session.sectionFile(section)));
  };

  // Weapons: pick one from the roster; its fields are rebuilt for the picked Weapon.
  const weapons = root.addFolder({ title: 'Weapons', expanded: false });
  weapons
    .addBinding(ui, 'weapon', { label: 'Weapon', options: Object.fromEntries(session.weaponNames().map((n) => [n, n])) })
    .on('change', () => buildWeapon());
  let weaponFields: FolderApi | undefined;
  const buildWeapon = () => {
    if (weaponFields) weapons.remove(weaponFields);
    const f = weapons.addFolder({ title: ui.weapon });
    weaponFields = f;
    const w = session.draftWeapon(ui.weapon);
    const on = (b: { on(ev: 'change', h: () => void): unknown }) => b.on('change', applyWeapon);
    on(f.addBinding(w, 'grip', { options: Object.fromEntries(WEAPON_GRIPS.map((g) => [g, g])) }));
    on(f.addBinding(w, 'look', { options: Object.fromEntries(WEAPON_LOOKS.map((l) => [l, l])) }));
    on(f.addBinding(w, 'length', { min: 0.3, max: 2.5, step: 0.01, label: 'length (m)' }));
    on(f.addBinding(w, 'speed', { min: 1, max: 60, step: 0.5, label: 'speed (m/s)' }));
    on(f.addBinding(w, 'damage', { min: 1, max: 200, step: 1 }));
    on(f.addBinding(w, 'gripLength', { min: 0.01, max: 1.5, step: 0.01, label: 'grip length (m)' }));
    on(f.addBinding(w, 'head', { min: 0.01, max: 2.5, step: 0.01, label: 'head (m)' }));
    on(f.addBinding(w, 'shaftDamage', { min: 0, max: 1, step: 0.05, label: 'shaft damage ×' }));
    on(f.addBinding(w, 'cuts', { label: 'cuts (Dismemberment)' }));
    // Any Special but the bare hands' for any Weapon (docs/plans/specials.md); none leaves the field out of the file.
    const own = { special: w.special ?? '' };
    f.addBinding(own, 'special', { label: 'Special (Q)', options: { none: '', ...Object.fromEntries(weaponSpecialNames(session.tuning.specials).map((s) => [s, s])) } }).on('change', () => {
      if (own.special) w.special = own.special;
      else delete w.special;
      applyWeapon();
    });
    if (w.look === 'flail' || w.chain !== undefined) {
      (w as { chain: number }).chain ??= 0;
      on(f.addBinding(w as { chain: number }, 'chain', { min: 0, max: 1, step: 0.01, label: 'chain (m, flail look)' }));
    }
    // The Directions it Attacks in, for a Weapon that lacks some or has the flail look (so turning all four on never hides the toggles):
    // Overhead always stays (a missing one falls back to it). All four on saves as none listed.
    if (w.attacks || w.look === 'flail') {
      const attacks = w.attacks ?? [...DIRECTIONS];
      const g = f.addFolder({ title: 'Attacks (Overhead always)' });
      const toggles = Object.fromEntries(DIRECTIONS.filter((d) => d !== 'Overhead').map((d) => [d, attacks.includes(d)]));
      for (const d of Object.keys(toggles)) {
        g.addBinding(toggles, d).on('change', () => {
          w.attacks = DIRECTIONS.filter((x) => x === 'Overhead' || toggles[x]);
          applyWeapon();
        });
      }
    }
    // The Spin-up, for a Weapon that has one (the Flail): time to full charge and the Blade Speed multiplier at none and at full.
    if (w.spinUp) {
      const spin = f.addFolder({ title: 'Spin-up (Blade Speed ×)' });
      on(spin.addBinding(w.spinUp, 'seconds', { min: 0.1, max: 5, step: 0.05, label: 'to full (s)' }));
      on(spin.addBinding(w.spinUp, 'from', { min: 0.1, max: 3, step: 0.05, label: 'no charge ×' }));
      on(spin.addBinding(w.spinUp, 'to', { min: 0.1, max: 3, step: 0.05, label: 'full charge ×' }));
    }
    const grip = f.addFolder({ title: 'Off-hand Grip (two-handed)' });
    on(grip.addBinding(w.offHandGrip, 'along', { min: 0, max: 1.5, step: 0.01, label: 'along (m)' }));
    on(grip.addBinding(w.offHandGrip, 'around', { min: -180, max: 180, step: 1, label: 'around (°)' }));
    on(grip.addBinding(w.offHandGrip, 'radial', { min: 0, max: 0.2, step: 0.005, label: 'radial (m)' }));
    const impact = f.addFolder({ title: 'Block Impact' });
    on(impact.addBinding(w.blockImpact, 'dealt', { min: 0.1, max: 3, step: 0.05, label: 'dealt ×' }));
    on(impact.addBinding(w.blockImpact, 'taken', { min: 0.1, max: 3, step: 0.05, label: 'taken ×' }));
    on(impact.addBinding(w.blockImpact, 'breakAt', { min: 0, max: 5, step: 0.05, label: 'break at (0: never)' }));
    on(impact.addBinding(w.blockImpact, 'breakSlide', { min: 0, max: 3, step: 0.05, label: 'break slide (m)' }));
    on(impact.addBinding(w.blockImpact, 'breakSlideTicks', { min: 1, max: 60, step: 1, label: 'break ticks' }));
    const heavy = f.addFolder({ title: 'Heavy Blow (speed 0: none)' });
    on(heavy.addBinding(w.heavyBlow, 'speed', { min: 0, max: 3, step: 0.05, label: 'speed (× ref)' }));
    on(heavy.addBinding(w.heavyBlow, 'knockdownSlide', { min: 0, max: 5, step: 0.05, label: 'knockdown slide (m)' }));
    on(heavy.addBinding(w.heavyBlow, 'knockdownSlideTicks', { min: 1, max: 60, step: 1, label: 'knockdown ticks' }));
    on(heavy.addBinding(w.heavyBlow, 'blockSlide', { min: 0, max: 2, step: 0.05, label: 'block slide (m)' }));
    on(heavy.addBinding(w.heavyBlow, 'blockSlideTicks', { min: 1, max: 60, step: 1, label: 'block ticks' }));
    if (w.heavyBlow.legSweep !== undefined) on(heavy.addBinding(w.heavyBlow, 'legSweep', { label: 'side swings on legs only' }));
    const tempo = f.addFolder({ title: 'Tempo (× authored phase length)' });
    on(tempo.addBinding(w.tempo, 'windUp', { min: 0.25, max: 4, step: 0.05, label: 'wind-up ×' }));
    on(tempo.addBinding(w.tempo, 'release', { min: 0.25, max: 4, step: 0.05, label: 'release ×' }));
    on(tempo.addBinding(w.tempo, 'recovery', { min: 0.25, max: 4, step: 0.05, label: 'recovery ×' }));
    f.addButton({ title: 'Save to data/weapons/' }).on('click', () => void save(() => session.weaponFile(ui.weapon)));
  };
  buildWeapon();

  // The Delver's troops: the Special of each one's Weapon (docs/plans/specials.md, "A Weapon's own Special"). A Floor or a Lobby Troop shows it once saved.
  const troops = root.addFolder({ title: 'Delver troops', expanded: false });
  const troop = { name: session.troopSpecials()[0]!.name };
  let troopField: { dispose(): void } | undefined;
  const saveTroops = () => void save(() => session.delverFile());
  const buildTroop = () => {
    troopField?.dispose();
    const { weapon, special } = session.troopSpecials().find((t) => t.name === troop.name)!;
    const own = { special: special ?? '' };
    const names = weaponSpecialNames(session.tuning.specials);
    troopField = troops
      .addBinding(own, 'special', { index: 1, label: 'Special (Q)', options: { [`${weapon}'s own`]: '', ...Object.fromEntries(names.map((s) => [s, s])) } })
      .on('change', () => commit(troop.name, () => session.setTroopSpecial(troop.name, own.special || undefined), false));
  };
  troops.addBinding(troop, 'name', { label: 'Troop', options: Object.fromEntries(session.troopSpecials().map((t) => [`${t.name} (${t.weapon})`, t.name])) }).on('change', buildTroop);
  buildTroop();
  troops.addButton({ title: 'Save delver.json' }).on('click', saveTroops);

  folder('hitZones', (f) => {
    const z = session.draftSection('hitZones');
    for (const zone of HIT_ZONES) {
      f.addBinding(z[zone], 'multiplier', { min: 0.05, max: 5, step: 0.05, label: `${zone} ×` }).on('change', () => apply('hitZones'));
    }
  });

  folder('ai', (f) => {
    const ai = session.draftSection('ai');
    // The share of a full Spin-up from which an AI with `spinRespect` reads a spin (the Flail's) as a Heavy Blow coming.
    if (ai.spinThreat !== undefined) f.addBinding(ai, 'spinThreat', { min: 0, max: 1, step: 0.01, label: 'spin threat (× full)' }).on('change', () => apply('ai'));
    if (ai.sight !== undefined) f.addBinding(ai, 'sight', { min: 1, max: 180, step: 1, label: 'sight (° each side)' }).on('change', () => apply('ai'));
    if (ai.focusSight !== undefined) f.addBinding(ai, 'focusSight', { min: 1, max: 180, step: 1, label: 'focus sight (° each side)' }).on('change', () => apply('ai'));
    for (const [name, d] of Object.entries(ai.difficulties)) {
      const g = f.addFolder({ title: name });
      g.addBinding(d, 'reactionTime', { min: 0, max: 1, step: 0.01, label: 'Reaction Time (s)' }).on('change', () => apply('ai'));
      g.addBinding(d, 'mistakeRate', { min: 0, max: 1, step: 0.01, label: 'mistake rate' }).on('change', () => apply('ai'));
      g.addBinding(d, 'feintRate', { min: 0, max: 1, step: 0.01, label: 'feint rate' }).on('change', () => apply('ai'));
      // The optional parts of its repertoire this preset sets (a missing one keeps its default).
      for (const key of AI_DIFFICULTY_EXTRAS) {
        if (d[key] === undefined) continue;
        const label = key.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
        g.addBinding(d, key, { min: 0, max: key === 'aggression' || key === 'kickRate' || key === 'throwRate' || key === 'jumpAttackRate' ? 0.2 : 1, step: 0.001, label }).on('change', () => apply('ai'));
      }
      if (d.jumpNav !== undefined) g.addBinding(d, 'jumpNav', { min: -1, max: 30, step: 1, label: 'jump nav (Ticks held)' }).on('change', () => apply('ai'));
    }
    // Each Style's entries on a preset's chances (the default Style has none): a multiplier and a minimum (`min`) for each key it
    // names. They edit a `{ mul, min }` proxy, written back in the short form (`styleEntry`): a number while `min` is 0, else
    // `{ mul, min }`, so Save keeps a plain multiplier a number.
    const styles = f.addFolder({ title: 'Styles', expanded: false });
    for (const [name, st] of Object.entries(ai.styles)) {
      const keys = AI_STYLE_KEYS.filter((k) => st[k] !== undefined);
      if (keys.length === 0) continue;
      const g = styles.addFolder({ title: name, expanded: false });
      const entries = st as Record<string, AiStyleEntry>;
      for (const key of keys) {
        const parts = styleParts(entries[key]!);
        const label = key.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
        const write = () => {
          entries[key] = styleEntry(parts.mul, parts.min);
          apply('ai');
        };
        g.addBinding(parts, 'mul', { min: 0, max: 3, step: 0.05, label: `${label} ×` }).on('change', write);
        g.addBinding(parts, 'min', { min: 0, max: 1, step: 0.005, label: `${label} min` }).on('change', write);
      }
    }
  });

  folder('gait', (f) => {
    const gait: Record<string, number> = session.draftSection('gait');
    for (const [key, { min, max, step }] of Object.entries(GAIT_FIELDS)) {
      const label = key.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`);
      f.addBinding(gait, key, { min, max, step, label }).on('change', () => apply('gait'));
    }
  });

  folder('block', (f) => {
    const b = session.draftSection('block');
    f.addBinding(b, 'facingHalfAngle', { min: 1, max: 180, step: 1, label: 'facing half-angle (°)' }).on('change', () => apply('block'));
    f.addBinding(b, 'bladeRadius', { min: 0.01, max: 0.2, step: 0.005, label: 'blade radius (m)' }).on('change', () => apply('block'));
    f.addBinding(b, 'impactDistance', { min: 0.01, max: 0.4, step: 0.01, label: 'impact give (m)' }).on('change', () => apply('block'));
    f.addBinding(b, 'impactTilt', { min: 0.5, max: 60, step: 0.5, label: 'impact tilt (°)' }).on('change', () => apply('block'));
    f.addBinding(b, 'impactLean', { min: 0.5, max: 30, step: 0.5, label: 'impact lean (°)' }).on('change', () => apply('block'));
    f.addBinding(b, 'impactFrequency', { min: 1, max: 15, step: 0.5, label: 'bounce (Hz)' }).on('change', () => apply('block'));
    f.addBinding(b, 'impactDuration', { min: 0.05, max: 1.5, step: 0.05, label: 'settle (s)' }).on('change', () => apply('block'));
    f.addBinding(b, 'correctionWindow', { min: 0.02, max: 0.5, step: 0.01, label: 'direction correction (s)' }).on('change', () => apply('block'));
    f.addBinding(b, 'walkCarry', { min: 0, max: 1, step: 0.05, label: 'walk carry (share of Idle)' }).on('change', () => apply('block'));
  });

  folder('fall', (f) => {
    const fl = session.draftSection('fall');
    const on = (b: { on(ev: 'change', h: () => void): unknown }) => b.on('change', () => apply('fall'));
    on(f.addBinding(fl, 'gravity', { min: 1, max: 40, step: 0.5, label: 'gravity (m/s²)' }));
    on(f.addBinding(fl, 'jumpSpeed', { min: 0, max: 12, step: 0.1, label: 'jump speed (m/s)' }));
    on(f.addBinding(fl, 'jumpBoost', { min: 0, max: 60, step: 0.5, label: 'held jump boost (m/s²)' }));
    on(f.addBinding(fl, 'jumpBoostDelay', { min: 0, max: 0.5, step: 0.01, label: 'held jump boost delay (s)' }));
    on(f.addBinding(fl, 'jumpBoostTime', { min: 0, max: 2, step: 0.01, label: 'held jump boost time (s)' }));
    on(f.addBinding(fl, 'airControl', { min: 0, max: 20, step: 0.5, label: 'air control (m/s²)' }));
    on(f.addBinding(fl, 'playerAirControl', { min: 0, max: 40, step: 0.5, label: 'player air control (m/s²)' }));
    on(f.addBinding(fl, 'fallDelay', { min: 0, max: 1, step: 0.01, label: 'fall delay (s)' }));
    on(f.addBinding(fl, 'safeHeight', { min: 0, max: 10, step: 0.1, label: 'safe height (m)' }));
    on(f.addBinding(fl, 'damagePerMetre', { min: 0, max: 100, step: 1, label: 'damage per metre' }));
    on(f.addBinding(fl, 'knockdownDamageFactor', { min: 0, max: 5, step: 0.1, label: 'knocked-down factor' }));
    on(f.addBinding(fl, 'stepUp', { min: 0, max: 1, step: 0.01, label: 'step up (m)' }));
    on(f.addBinding(fl, 'snapDown', { min: 0, max: 1, step: 0.01, label: 'snap down (m)' }));
    on(f.addBinding(fl, 'backflipUpSpeed', { min: 0.5, max: 12, step: 0.1, label: 'backflip up speed (m/s)' }));
    on(f.addBinding(fl, 'backflipBackSpeed', { min: 0, max: 10, step: 0.1, label: 'backflip back speed (m/s)' }));
    on(f.addBinding(fl, 'cartwheelUpSpeed', { min: 0.5, max: 12, step: 0.1, label: 'cartwheel up speed (m/s)' }));
    on(f.addBinding(fl, 'cartwheelSideSpeed', { min: 0, max: 10, step: 0.1, label: 'cartwheel side speed (m/s)' }));
  });

  // The camera is read live every frame, so an edit needs no re-run (which would restart a live run).
  folder('camera', (f) => {
    const c = session.draftSection('camera');
    const on = (b: { on(ev: 'change', h: () => void): unknown }) => b.on('change', () => commit(TITLES.camera, () => session.commitSection('camera'), false));
    const third = f.addFolder({ title: 'Third-person (over the shoulder)' });
    on(third.addBinding(c, 'back', { min: -2, max: 12, step: 0.05, label: 'back (m)' }));
    on(third.addBinding(c, 'shoulder', { min: -3, max: 3, step: 0.05, label: 'shoulder (m, + right)' }));
    on(third.addBinding(c, 'eyeHeight', { min: 0.2, max: 10, step: 0.05, label: 'height (m)' }));
    on(third.addBinding(c, 'ahead', { min: -2, max: 10, step: 0.05, label: 'look ahead (m)' }));
    on(third.addBinding(c, 'lookHeight', { min: 0, max: 5, step: 0.05, label: 'look height (m)' }));
    on(third.addBinding(c, 'shake', { min: 0, max: 3, step: 0.05, label: 'shake (0 = off)' }));
    const orbit = f.addFolder({ title: 'Orbit (after a fall)' });
    on(orbit.addBinding(c, 'orbitDistance', { min: 1, max: 20, step: 0.1, label: 'distance (m)' }));
    on(orbit.addBinding(c, 'orbitHeight', { min: 0.5, max: 15, step: 0.1, label: 'height (m)' }));
    on(orbit.addBinding(c, 'fallSeconds', { min: 0, max: 8, step: 0.1, label: 'stay with the body (s)' }));
    const shot = f.addFolder({ title: 'Final Blow Shot' });
    on(shot.addBinding(c, 'finalBlowLead', { min: 0, max: 1.5, step: 0.05, label: 'lead (s)' }));
    on(shot.addBinding(c, 'finalBlowTail', { min: 0.05, max: 2, step: 0.05, label: 'tail (s)' }));
    on(shot.addBinding(c, 'finalBlowSpeed', { min: 0.05, max: 1, step: 0.05, label: 'speed (× real time)' }));
    on(shot.addBinding(c, 'finalBlowDistance', { min: 1, max: 10, step: 0.1, label: 'distance (m)' }));
    on(shot.addBinding(c, 'finalBlowHeight', { min: 0, max: 6, step: 0.1, label: 'height (m)' }));
    on(shot.addBinding(c, 'finalBlowSpin', { min: -2, max: 2, step: 0.05, label: 'spin (rad/s)' }));
    const bind = f.addFolder({ title: 'Bind Shot' });
    on(bind.addBinding(c, 'bindDistance', { min: 0, max: 8, step: 0.1, label: 'distance (m, 0 = off)' }));
    on(bind.addBinding(c, 'bindHeight', { min: 0.1, max: 5, step: 0.05, label: 'height (m)' }));
    on(bind.addBinding(c, 'bindAngle', { min: 0, max: 180, step: 5, label: 'round (°)' }));
    const fov = f.addFolder({ title: 'FOV Shift' });
    on(fov.addBinding(c, 'fovAim', { min: 0, max: 25, step: 0.5, label: 'aiming: narrower (°)' }));
    on(fov.addBinding(c, 'fovBind', { min: 0, max: 25, step: 0.5, label: 'bind: narrower (°)' }));
    on(fov.addBinding(c, 'fovPower', { min: 0, max: 25, step: 0.5, label: 'power: wider (°)' }));
  });

  // Drawn only and read live every frame, like the camera.
  folder('sway', (f) => {
    const s = session.draftSection('sway');
    for (const key of Object.keys(SWAY_FIELDS) as (keyof typeof SWAY_FIELDS)[]) {
      f.addBinding(s, key, { min: 0, max: SWAY_FIELDS[key].max, step: 0.05, label: SWAY_LABELS[key] }).on('change', () => commit(TITLES.sway, () => session.commitSection('sway'), false));
    }
  });

  root.addBinding(ui, 'status', { readonly: true, label: 'status', multiline: true, rows: 2 });
}
