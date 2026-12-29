/**
 * The thumbnail page (`#/thumbs`, dev server only): draws the menu's pictures with the game's own
 * renderer and saves them under public/thumbs/ (through the dev server's `/__thumbs/` endpoint):
 *
 * - arenas/<Arena>.webp: each Arena with two Fighters squaring up at their spawns;
 * - arenas/random.webp: the Random Map's card, the same shot of one greybox Generated Arena (RANDOM_SHOT);
 * - battlemaps/<id>.webp: each Battle map (the open field and every `battle.maps` one), a high three-quarter view over the field;
 * - bodies/<model>.webp: each Body model, full length, on a transparent background;
 * - heads/<model>.webp: each Body model's head, the same way (the menu's pickers).
 *
 * Rerun it after adding or changing an Arena or a Body model. `#/thumbs/<path prefix>` saves only the
 * pictures under it (e.g. `#/thumbs/arenas/random`).
 */
import * as THREE from 'three';
import { createMatch, duelRooms, roomArenaName, roomArenaOf, withGeneratedArena, type Layout, type SimState } from '../sim';
import { weaponByName, type TuningData } from '../tuning';
import { Stage } from '../render/stage';
import { bakeSkies } from '../render/sky';
import { drawnPose, FighterView, teamColour } from '../render/fighterView';
import { BODY_MODELS, preloadBody, type BodyModelName } from '../render/bodyModel';
import { arenaThumbName } from '../play/dom';
import { battleMaps } from '../play/lobbyView';
import { battleNameFor, OPEN_FIELD } from '../sim';

const ARENA_SIZE = { w: 640, h: 360 };
const BODY_SIZE = { w: 320, h: 420 };
/** Rendered this many times larger, then scaled down: cheap anti-aliasing. */
const SUPERSAMPLE = 2;
/** The Bodies the Arena pictures show squaring up. */
const ARENA_BODIES: readonly [BodyModelName, BodyModelName] = ['female', 'brawler'];
/** Where the camera stands for a Body's picture: `back` metres off, looking `at` metres up. */
const BODY_SHOT = { back: 4.6, at: 0.92 };
/** Bodies too wide or tall for it. */
const BODY_SHOTS: Partial<Record<BodyModelName, typeof BODY_SHOT>> = {};
const HEAD_SIZE = { w: 128, h: 128 };
/** A head's picture shows this much of the Body, top to bottom (m): the head and a little round it, within these. */
const HEAD_SHOT = { room: 1.25, least: 0.4, most: 0.62 };
/** Heads whose shot from the model itself is off: how much of the model (m) below its top is taken for the head (a hat's strings, a beard to the waist...). */
const HEAD_TALL: Partial<Record<BodyModelName, number>> = { duelist: 0.42, snowman: 0.44, jester: 0.42, seer: 0.42, pirate: 0.42, guard: 0.5 };
/** A neutral colour for the Bodies' Team-coloured parts in their own pictures. */
const NEUTRAL = 0x8a8f99;

/**
 * Where the camera stands for an Arena's picture, relative to the middle of the two Fighters: off to the side of
 * the line between them, up, and back along it, each in metres per metre between them (with a floor).
 */
const ARENA_SHOT = { side: 0.95, minSide: 4.5, up: 0.35, minUp: 2.2, along: -0.35 };
/** Arenas walled in beside the Fighters' line: shot from behind the first Fighter instead, high, looking down the line (a Duel room whose side shot would stand outside its walls too). */
const FROM_BEHIND: ReadonlySet<string> = new Set(['library']);
/** The seed of the open field the Battle maps' first card shows. */
const OPEN_FIELD_SEED = 1;
/** Where the camera stands over a Battle map: back along +z, up, looking at a point `lookAt` metres up and `ahead` metres along -z from the middle (m). */
const BATTLE_SHOT = { back: 95, up: 62, lookAt: 4, ahead: 0, fov: 50 };
/** Maps shot differently: the open field from low down (from above it is all haze), the City from further off. */
const BATTLE_SHOTS: Readonly<Record<string, Partial<typeof BATTLE_SHOT>>> = { [OPEN_FIELD]: { back: 50, up: 14, lookAt: 0, ahead: 20 }, city: { back: 112, up: 72 }, palace: { back: 84, up: 30, lookAt: 13 } };
/** The Generated Arena the Random Map's card shows: any greybox one stands for them all. */
const RANDOM_SHOT = 'gen:greybox:12';

export async function startThumbs(container: HTMLElement, tuning: TuningData): Promise<void> {
  const log = document.createElement('pre');
  log.style.cssText = 'position:fixed;left:0;bottom:0;margin:0;padding:8px;font:12px monospace;color:#fff;background:#000a;z-index:9;max-height:40%;overflow:auto';
  const gallery = document.createElement('div');
  gallery.style.cssText = 'position:fixed;inset:0;overflow:auto;padding:12px;display:flex;flex-wrap:wrap;gap:8px;align-content:flex-start;background:#223';
  document.body.append(gallery, log);
  const say = (line: string) => (log.textContent += `${line}\n`);

  const save = async (path: string, canvas: HTMLCanvasElement) => {
    const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), 'image/webp', 0.86));
    const res = await fetch(`/__thumbs/${path}`, { method: 'POST', body: blob });
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    img.title = path;
    img.style.cssText = 'max-height:180px;background:repeating-conic-gradient(#334 0 25%,#445 0 50%) 0/16px 16px';
    gallery.append(img);
    say(`${res.ok ? 'saved' : 'FAILED'} ${path} (${Math.round(blob.size / 1024)} kB)`);
  };

  const only = location.hash.replace(/^#\/thumbs\/?/, '');
  const wanted = (path: string) => path.startsWith(only);
  for (const arena of Object.keys(tuning.arenas)) if (wanted(`arenas/${arena}`)) await save(`arenas/${arena}.webp`, await arenaShot(container, tuning, arena));
  // The drawn rooms offered as Duel maps, `room:<room>` saved as `room-<room>`.
  for (const room of duelRooms(tuning)) {
    const arena = roomArenaName(room.name);
    if (wanted(`arenas/${arenaThumbName(arena)}`)) await save(`arenas/${arenaThumbName(arena)}.webp`, await arenaShot(container, tuning, arena));
  }
  if (wanted('arenas/random')) {
    const random = withGeneratedArena(tuning, RANDOM_SHOT);
    await save('arenas/random.webp', await arenaShot(container, random.tuning, RANDOM_SHOT, random.layout));
  }
  for (const map of battleMaps(tuning)) if (wanted(`battlemaps/${map.id}`)) await save(`battlemaps/${map.id}.webp`, await battleShot(container, tuning, map.id));
  for (const body of BODY_MODELS) if (wanted(`bodies/${body}`)) await save(`bodies/${body}.webp`, await bodyShot(tuning, body));
  for (const body of BODY_MODELS) if (wanted(`heads/${body}`)) await save(`heads/${body}.webp`, await headShot(tuning, body));
  say('done');
  document.title = 'Thumbnails done';
}

/** Let pending loads settle (timers, not animation frames: those stop in a hidden tab). */
const frames = (n = 2) => new Promise<void>((ok) => setTimeout(ok, n * 50));

/** Copy a WebGL canvas into a 2D canvas of the final size (call right after rendering). */
function shrink(from: HTMLCanvasElement, size: { w: number; h: number }): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = size.w;
  out.height = size.h;
  const g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(from, 0, 0, size.w, size.h);
  return out;
}

/** Two Fighters at the Duel's start, posed and dressed. */
async function duellists(tuning: TuningData, arena: string, bodies: readonly BodyModelName[], colours: readonly number[]): Promise<{ state: SimState; views: FighterView[] }> {
  const weapons = Object.keys(tuning.weapons);
  const state = createMatch(tuning, { bestOf: 1, arena, weapons: [weapons[0]!, weapons[weapons.length - 1]!] }).duel;
  await Promise.all(bodies.map(preloadBody));
  const views = state.fighters.map((f, i) => {
    const v = new FighterView(colours[i]!, tuning, bodies[i]);
    v.update(drawnPose(state, state, i, 1, tuning), weaponByName(tuning, f.weapon));
    return v;
  });
  await frames(3); // the Bodies' own copies are made a moment after the models are in
  state.fighters.forEach((f, i) => views[i]!.update(drawnPose(state, state, i, 1, tuning), weaponByName(tuning, f.weapon)));
  return { state, views };
}

async function arenaShot(container: HTMLElement, tuning: TuningData, arena: string, layout?: Layout): Promise<HTMLCanvasElement> {
  const box = document.createElement('div');
  box.style.cssText = `position:fixed;left:0;top:0;width:${ARENA_SIZE.w}px;height:${ARENA_SIZE.h}px;visibility:hidden`;
  container.append(box);
  const stage = new Stage(box, tuning);
  stage.renderer.setPixelRatio(SUPERSAMPLE);
  stage.resize();
  stage.setArena(arena, tuning, layout);
  await stage.ready();
  const { state, views } = await duellists(tuning, arena, ARENA_BODIES, [teamColour(0, 0), teamColour(1, 0)]);
  for (const v of views) stage.scene.add(v.root);

  const [a, b] = state.fighters as [SimState['fighters'][number], SimState['fighters'][number]];
  const mid = new THREE.Vector3((a.position.x + b.position.x) / 2, (a.y + b.y) / 2, (a.position.z + b.position.z) / 2);
  const line = new THREE.Vector3(b.position.x - a.position.x, 0, b.position.z - a.position.z).normalize();
  const side = new THREE.Vector3(-line.z, 0, line.x);
  const apart = Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z);
  const s = ARENA_SHOT;
  const cam = stage.camera;
  const aside = mid.clone().addScaledVector(side, Math.max(s.minSide, apart * s.side)).addScaledVector(line, apart * s.along);
  aside.y += Math.max(s.minUp, apart * s.up);
  // A Duel room is shot from the side when that stands inside its walls (a metre in), else from behind.
  const room = roomArenaOf(tuning, arena)?.source.brushes.find((b) => b.kind === 'enclosure')?.rect;
  const walledIn = room ? !(aside.x > room.x0 + 1 && aside.x < room.x1 - 1 && aside.z > room.z0 + 1 && aside.z < room.z1 - 1) : FROM_BEHIND.has(arena);
  // A room's from-behind shot is higher and nearer: over a balcony's rail, under its ceiling.
  const [up, back] = room ? [4.6, 2.4] : [3.2, 3.5];
  if (walledIn) cam.position.set(a.position.x, a.y + up, a.position.z).addScaledVector(line, -back).addScaledVector(side, 1.2);
  else cam.position.copy(aside);
  cam.lookAt(mid.x, mid.y + 0.8, mid.z);
  await frames(2);
  bakeSkies(stage.renderer);
  stage.renderer.render(stage.scene, cam);
  const out = shrink(stage.canvas, ARENA_SIZE);
  stage.renderer.dispose();
  box.remove();
  return out;
}

async function battleShot(container: HTMLElement, tuning: TuningData, map: string): Promise<HTMLCanvasElement> {
  const box = document.createElement('div');
  box.style.cssText = `position:fixed;left:0;top:0;width:${ARENA_SIZE.w}px;height:${ARENA_SIZE.h}px;visibility:hidden`;
  container.append(box);
  const stage = new Stage(box, tuning);
  stage.renderer.setPixelRatio(SUPERSAMPLE);
  stage.resize();
  stage.setArena(battleNameFor(map === OPEN_FIELD ? undefined : map, OPEN_FIELD_SEED), tuning);
  await stage.ready();
  const cam = stage.camera;
  const shot = { ...BATTLE_SHOT, ...BATTLE_SHOTS[map] };
  cam.fov = shot.fov;
  cam.updateProjectionMatrix();
  cam.position.set(0, shot.up, shot.back);
  cam.lookAt(0, shot.lookAt, -shot.ahead);
  await frames(2);
  bakeSkies(stage.renderer);
  stage.renderer.render(stage.scene, cam);
  const out = shrink(stage.canvas, ARENA_SIZE);
  stage.renderer.dispose();
  box.remove();
  return out;
}

/** A small studio: transparent background, soft fill, a warm key light and a cool rim. */
function studio(size: { w: number; h: number }): { renderer: THREE.WebGLRenderer; scene: THREE.Scene } {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(SUPERSAMPLE);
  renderer.setSize(size.w, size.h);
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdde6ff, 0x3a3226, 1.4));
  const key = new THREE.DirectionalLight(0xffe8cc, 2.2);
  key.position.set(3, 5, 4);
  const rim = new THREE.DirectionalLight(0x9fc0ff, 1.6);
  rim.position.set(-4, 3, -5);
  scene.add(key, rim);
  return { renderer, scene };
}

async function bodyShot(tuning: TuningData, body: BodyModelName): Promise<HTMLCanvasElement> {
  const { renderer, scene } = studio(BODY_SIZE);
  const { state, views } = await duellists(tuning, tuning.arena.editor, [body, body], [NEUTRAL, NEUTRAL]);
  const f = state.fighters[0]!;
  const view = views[0]!;
  scene.add(view.root);
  const camera = new THREE.PerspectiveCamera(26, BODY_SIZE.w / BODY_SIZE.h, 0.1, 50);
  // From the front, a little to the Fighter's right: a three-quarter view.
  const yaw = f.facing + 0.45;
  const shot = BODY_SHOTS[body] ?? BODY_SHOT;
  const target = new THREE.Vector3(f.position.x, f.y + shot.at, f.position.z);
  camera.position.set(target.x + Math.sin(yaw) * shot.back, target.y + 0.35, target.z + Math.cos(yaw) * shot.back);
  camera.lookAt(target);
  renderer.render(scene, camera);
  const out = shrink(renderer.domElement, BODY_SIZE);
  renderer.dispose();
  return out;
}

/** The box round what `root`'s skinned meshes hang on their head bone, as posed; empty if there is none. */
function headBox(root: THREE.Object3D): THREE.Box3 {
  const box = new THREE.Box3();
  const p = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    const head = o.skeleton.bones.findIndex((b: THREE.Bone) => b.name.toLowerCase() === 'head');
    const { position, skinIndex, skinWeight } = o.geometry.attributes as Record<string, THREE.BufferAttribute>;
    for (let i = 0; i < position!.count; i++) {
      let weight = 0;
      for (let k = 0; k < 4; k++) if (skinIndex!.getComponent(i, k) === head) weight += skinWeight!.getComponent(i, k);
      if (weight <= 0.6) continue;
      o.applyBoneTransform(i, p.fromBufferAttribute(position!, i));
      box.expandByPoint(p.applyMatrix4(o.matrixWorld));
    }
  });
  return box;
}

async function headShot(tuning: TuningData, body: BodyModelName): Promise<HTMLCanvasElement> {
  const { renderer, scene } = studio(HEAD_SIZE);
  const { state, views } = await duellists(tuning, tuning.arena.editor, [body, body], [NEUTRAL, NEUTRAL]);
  const f = state.fighters[0]!;
  const view = views[0]!;
  scene.add(view.root);
  const box = headBox(view.root);
  const given = HEAD_TALL[body];
  if (given !== undefined) box.min.y = box.max.y - given;
  const top = box.max.y;
  const wants = (top - box.min.y) * HEAD_SHOT.room;
  const tall = Math.min(HEAD_SHOT.most, Math.max(HEAD_SHOT.least, wants));
  const middle = box.getCenter(new THREE.Vector3());
  // Off to the side (a hat's brim, a plume) the face is still over the neck.
  if (given !== undefined) middle.set(f.position.x, middle.y, f.position.z);
  if (wants > HEAD_SHOT.most) middle.y = top - HEAD_SHOT.most / 2 + 0.03;
  const camera = new THREE.PerspectiveCamera(24, HEAD_SIZE.w / HEAD_SIZE.h, 0.1, 50);
  const yaw = f.facing + 0.4;
  const back = tall / 2 / Math.tan((camera.fov * Math.PI) / 360);
  camera.position.set(middle.x + Math.sin(yaw) * back, middle.y + 0.1, middle.z + Math.cos(yaw) * back);
  camera.lookAt(middle);
  renderer.render(scene, camera);
  const out = shrink(renderer.domElement, HEAD_SIZE);
  renderer.dispose();
  // A context per picture: let go of it now, or the browser drops the oldest ones.
  renderer.forceContextLoss();
  return out;
}
