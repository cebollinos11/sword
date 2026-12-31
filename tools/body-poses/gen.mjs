/**
 * Real poses for judging Body models outside the game: `node tools/body-poses/gen.mjs` plays short scripted Duels through the Simulation and
 * writes the joints and Weapon of chosen Ticks to art/poses.json, which art/preview_body.py poses the models with. Rerun it if the motions change.
 */
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({ appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, watch: null } });
try {
  const { runDuel, fighterPose, restJoints, loadTuningData, weaponByName } = {
    ...(await server.ssrLoadModule('/src/sim/index.ts')),
    ...(await server.ssrLoadModule('/src/sim/script.ts')),
    ...(await server.ssrLoadModule('/src/sim/pose.ts')),
    ...(await server.ssrLoadModule('/src/render/bodyRig.ts')),
    ...(await server.ssrLoadModule('/src/tuning/index.ts')),
  };
  const tuning = loadTuningData();
  const round = (p) => [p.x, p.y, p.z].map((v) => Math.round(v * 1e4) / 1e4);
  /** A pose moved to the origin and turned to face +z. */
  const at = (state, weapon) => {
    const f = state.fighters[0];
    const pose = fighterPose(f, tuning);
    const [c, s] = [Math.cos(-f.facing), Math.sin(-f.facing)];
    const local = (p) => {
      const [x, y, z] = [p.x - f.position.x, p.y - f.y, p.z - f.position.z];
      return round({ x: x * c + z * s, y, z: -x * s + z * c });
    };
    const w = weaponByName(tuning, weapon);
    return {
      weapon,
      joints: Object.fromEntries(Object.entries(pose.joints).map(([k, p]) => [k, local(p)])),
      ...(pose.blade ? { blade: [local(pose.blade.hilt), local(pose.blade.tip)] } : {}),
      ...(pose.offBlade ? { offBlade: [local(pose.offBlade.hilt), local(pose.offBlade.tip)] } : {}),
      look: w.look ?? 'sword',
    };
  };
  const play = (weapon, a, ticks) => runDuel(tuning, { distance: 9, weapons: [weapon, weapon], a, ticks }).states;
  const hold = (ticks, intent) => ({ ticks, intent });
  const poses = {};
  poses.rest = { weapon: null, joints: Object.fromEntries(Object.entries(restJoints(tuning.skeleton)).map(([k, p]) => [k, round(p)])) };
  // Ready stance with every Weapon the Troops carry.
  for (const w of ['Arming Sword', 'Longsword', 'Halberd', 'Sledge Hammer', 'Quarterstaff', 'Dagger', 'Flail', 'Twin Swords', 'Sword and Shield']) poses[`idle ${w}`] = at(play(w, [], 30).at(-1), w);
  // The deepest strides of a run each way: the widest gap between the feet over a few steps.
  for (const [name, move] of [['stride', { x: 0, z: 1 }], ['strafe', { x: 1, z: 0 }]]) {
    const states = play('Longsword', [hold(120, { move })], 100).slice(40);
    const facing = states[0].fighters[0].facing;
    const forward = facing === 0 || name === 'strafe' ? states : play('Longsword', [hold(120, { move: { x: Math.sin(facing), z: Math.cos(facing) } })], 100).slice(40);
    const gap = (st, sign) => {
      const j = fighterPose(st.fighters[0], tuning).joints;
      return sign * ((j.leftAnkle.x - j.rightAnkle.x) * Math.sin(facing) + (j.leftAnkle.z - j.rightAnkle.z) * Math.cos(facing));
    };
    if (name === 'stride') for (const [k, sign] of [['L', 1], ['R', -1]]) poses[`stride ${k}`] = at(forward.reduce((a, b) => (gap(b, sign) > gap(a, sign) ? b : a)), 'Longsword');
    else poses.strafe = at(states[20], 'Longsword');
  }
  for (const [name, weapon, direction, ticks] of [
    ['windup Overhead', 'Longsword', 'Overhead', 40], ['windup Left', 'Longsword', 'Left', 40], ['windup Right', 'Longsword', 'Right', 40], ['windup Thrust', 'Longsword', 'Thrust', 40],
    ['windup Overhead one-handed', 'Arming Sword', 'Overhead', 40], ['windup Overhead Halberd', 'Halberd', 'Overhead', 50],
  ]) poses[name] = at(play(weapon, [hold(90, { attack: true, direction })], ticks).at(-1), weapon);
  // The end of a swing across the body, and a Block held high.
  for (const d of ['Left', 'Right', 'Overhead']) {
    const states = play('Longsword', [hold(1, { attack: true, direction: d })], 120);
    const released = states.filter((st) => st.fighters[0].action.kind === 'Attack' && st.fighters[0].action.phase === 'Release');
    if (released.length) poses[`release ${d}`] = at(released.at(-1), 'Longsword');
  }
  poses['block Overhead'] = at(play('Longsword', [hold(60, { block: true, direction: 'Overhead' })], 40).at(-1), 'Longsword');
  poses.crouch = at(play('Longsword', [hold(90, { crouch: true })], 60).at(-1), 'Longsword');
  writeFileSync(new URL('../../art/poses.json', import.meta.url), `{\n${Object.entries(poses).map(([k, p]) => `${JSON.stringify(k)}: ${JSON.stringify(p)}`).join(',\n')}\n}\n`);
  console.log(Object.keys(poses).join(', '));
} finally {
  await server.close();
}
process.exit(0);
