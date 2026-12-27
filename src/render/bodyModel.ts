import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { SkeletonTuning } from '../tuning';
import { BodyRig } from './bodyRig';

/**
 * The skinned Body models (public/models/<model>.glb), made by art/build_<model>.py (see the body-model-painted skill).
 * A few reuse another's file (`MODEL_FILES`).
 */
export const BODY_MODELS = ['female', 'monk', 'prince', 'brawler', 'librarian', 'duelist', 'snake', 'wraith', 'asturian', 'templar', 'uruk', 'croc', 'tinman', 'goblin', 'ranger', 'vampiress', 'hamster', 'snowman', 'wizard', 'bones', 'cinder', 'jester', 'seer', 'pirate', 'invisible'] as const;

/**
 * The same characters in a simpler, PlayStation 1 style (about 1,200 triangles, nearly flat colours): only for a Player to pick. They are
 * never worn at random, nor loaded before someone wears them.
 */
export const PSX_BODIES = [
  'female_psx', 'monk_psx', 'prince_psx', 'brawler_psx', 'librarian_psx', 'duelist_psx', 'snake_psx', 'wraith_psx', 'asturian_psx',
  'templar_psx', 'uruk_psx', 'croc_psx', 'tinman_psx', 'goblin_psx', 'ranger_psx', 'vampiress_psx', 'hamster_psx', 'snowman_psx',
  'wizard_psx',
] as const;

/**
 * The models from before both: only for a Player to pick, as the `PSX_BODIES`, and listed last in the menu.
 */
export const OLD_BODIES = [
  'female_old', 'monk_old', 'prince_old', 'brawler_old', 'librarian_old', 'duelist_old', 'snake_old', 'wraith_old', 'asturian_old',
  'templar_old', 'uruk_old', 'croc_old', 'tinman_old', 'goblin_old', 'ranger_old', 'vampiress_old', 'hamster_old', 'snowman_old',
] as const;

/** Every Body model there is, in the menu's order. */
export const ALL_BODIES = [...BODY_MODELS, ...PSX_BODIES, ...OLD_BODIES] as const;
export type BodyModelName = (typeof ALL_BODIES)[number];

/** The Bodies drawn from another Body's model file rather than one of their own. */
const MODEL_FILES: Partial<Record<BodyModelName, BodyModelName>> = {
  invisible: 'wraith',
};

/** The Bodies drawn dithered almost wholly see-through (alpha hashing: no sorting needed), so only their Weapons plainly show. */
const GHOSTS: ReadonlySet<BodyModelName> = new Set(['invisible']);

/** How much of a ghost Body (`GHOSTS`) is drawn: the share of its pixels kept. */
export const GHOST_OPACITY = 0.015;

/** How a Fighter is drawn: the bare Skeleton from primitives, or a skinned model driven by it. */
export type Body = 'skeleton' | BodyModelName;

/** The Bodies with no blood in them (the wraith in each of its styles, and the skeleton, Old Bones). */
const BLOODLESS: ReadonlySet<string> = new Set<BodyModelName>(['wraith', 'wraith_psx', 'wraith_old', 'bones']);

/** Whether Body `body` never bleeds: a Hit on it draws no blood anywhere, and its cut ends are dry. */
export const isBloodless = (body: string | undefined): boolean => body !== undefined && BLOODLESS.has(body);

/** The models' names in the menu. */
const LABELS: Record<(typeof BODY_MODELS)[number], string> = {
  female: 'Warrior',
  monk: 'Monk',
  prince: 'Prince',
  brawler: 'Brawler',
  librarian: 'Librarian',
  duelist: 'Duelist',
  snake: 'Snake',
  wraith: 'Wraith',
  asturian: 'Asturian',
  templar: 'Templar',
  uruk: 'Uruk',
  croc: 'Croc',
  tinman: 'TinMan',
  goblin: 'Goblin',
  ranger: 'Ranger',
  vampiress: 'Vampiress',
  hamster: 'Hamster',
  snowman: 'Snowman',
  wizard: 'Wizard',
  bones: 'Old Bones',
  cinder: 'Cinder',
  jester: 'Jester',
  seer: 'Fortune Teller',
  pirate: 'Pirate Queen',
  invisible: 'Invisible Man',
};

/** The PlayStation-style models' names. */
const PSX_LABELS: Record<(typeof PSX_BODIES)[number], string> = {
  female_psx: 'Warrior (PS1)',
  monk_psx: 'Monk (PS1)',
  prince_psx: 'Prince (PS1)',
  brawler_psx: 'Brawler (PS1)',
  librarian_psx: 'Librarian (PS1)',
  duelist_psx: 'Duelist (PS1)',
  snake_psx: 'Snake (PS1)',
  wraith_psx: 'Wraith (PS1)',
  asturian_psx: 'Asturian (PS1)',
  templar_psx: 'Templar (PS1)',
  uruk_psx: 'Uruk (PS1)',
  croc_psx: 'Croc (PS1)',
  tinman_psx: 'TinMan (PS1)',
  goblin_psx: 'Goblin (PS1)',
  ranger_psx: 'Ranger (PS1)',
  vampiress_psx: 'Vampiress (PS1)',
  hamster_psx: 'Hamster (PS1)',
  snowman_psx: 'Snowman (PS1)',
  wizard_psx: 'Wizard (PS1)',
};

/** The old models' names, kept as they were whatever the ones that replaced them are called. */
const OLD_LABELS: Record<(typeof OLD_BODIES)[number], string> = {
  female_old: 'Warrior (old)',
  monk_old: 'Monk (old)',
  prince_old: 'Prince (old)',
  brawler_old: 'Brawler (old)',
  librarian_old: 'Librarian (old)',
  duelist_old: 'Duelist (old)',
  snake_old: 'Snake (old)',
  wraith_old: 'Wraith (old)',
  asturian_old: 'Asturian (old)',
  templar_old: 'Templar (old)',
  uruk_old: 'Uruk (old)',
  croc_old: 'Croc (old)',
  tinman_old: 'TinMan (old)',
  goblin_old: 'Goblin (old)',
  ranger_old: 'Ranger (old)',
  vampiress_old: 'Vampiress (old)',
  hamster_old: 'Hamster (old)',
  snowman_old: 'Snowman (old)',
};

/** Each model's name in the menu. */
export const BODY_LABELS: Record<BodyModelName, string> = { ...LABELS, ...PSX_LABELS, ...OLD_LABELS };

/** The models in the menu's groups, each with its short name: the main ones, and the two older sets. */
export const BODY_GROUPS: readonly { readonly name: string; readonly bodies: readonly BodyModelName[] }[] = [
  { name: 'Main', bodies: BODY_MODELS },
  { name: 'PS1', bodies: PSX_BODIES },
  { name: 'Old', bodies: OLD_BODIES },
];

/** A Body this game knows (e.g. one named over the wire). */
export const isBody = (s: string | null): s is Body => s === 'skeleton' || (ALL_BODIES as readonly string[]).includes(s ?? '');

/** The Body every Fighter must wear when the page URL asks for one (`?body=skeleton`, `?body=monk`...), else null. */
export function forcedBody(): Body | null {
  if (typeof window === 'undefined') return 'skeleton';
  const asked = new URLSearchParams(window.location.search).get('body');
  return isBody(asked) ? asked : null;
}

/** The Body to draw Fighters with when nothing else picks one: the URL's, or the female model. Outside a browser, the Skeleton. */
export function defaultBody(): Body {
  return forcedBody() ?? 'female';
}

/** Any one of the main models (`BODY_MODELS`), at random (render-only, so not from the Simulation's RNG). */
export function randomBody(): BodyModelName {
  return BODY_MODELS[Math.floor(Math.random() * BODY_MODELS.length)]!;
}

const loaded = new Map<BodyModelName, Promise<THREE.Object3D>>();

function template(body: BodyModelName): Promise<THREE.Object3D> {
  const file = MODEL_FILES[body] ?? body;
  let p = loaded.get(file);
  if (!p) {
    p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${file}.glb`).then((gltf) => gltf.scene);
    loaded.set(file, p);
  }
  return p;
}

/** Start loading a Body model (e.g. ahead of showing it); resolves once it is in. */
export function preloadBody(body: BodyModelName): Promise<void> {
  return template(body).then(() => undefined);
}

/**
 * Fetch every main Body model (`BODY_MODELS`) in the background, those in `first` first, `parallel` at a time, so they do not crowd out what the
 * page needs now (the menu's Arena). Nothing waits on it: a Fighter drawn before its model is in is drawn as its Skeleton
 * until it arrives, and a model drawn before its turn here is fetched at once.
 */
export function preloadBodiesInBackground(first: readonly BodyModelName[], parallel = 2): void {
  const queue = [...new Set([...first, ...BODY_MODELS].map((b) => MODEL_FILES[b] ?? b))];
  const next = (): void => {
    const body = queue.shift();
    if (body) void preloadBody(body).catch((e: unknown) => console.warn(`Could not load the ${body} Body model`, e)).finally(next);
  };
  for (let k = 0; k < parallel; k++) next();
}

/** A model material at least this metallic is drawn as polished metal rather than matte Lambert. */
const METAL = 0.5;

let sheen: THREE.Texture | undefined;

/**
 * A small made-up surround for metal to mirror: bright sky above, a pale band at the
 * horizon, dark ground below. Not the arena itself, just enough to make plate read as metal.
 */
function sheenMap(): THREE.Texture {
  if (sheen) return sheen;
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#c8d2de');
  grad.addColorStop(0.42, '#7d8794');
  grad.addColorStop(0.5, '#f2f0ea');
  grad.addColorStop(0.56, '#4a4640');
  grad.addColorStop(1, '#141210');
  g.fillStyle = grad;
  g.fillRect(0, 0, canvas.width, canvas.height);
  sheen = new THREE.CanvasTexture(canvas);
  sheen.mapping = THREE.EquirectangularReflectionMapping;
  sheen.colorSpace = THREE.SRGBColorSpace;
  return sheen;
}

/**
 * Polished metal: a darker diffuse, highlights tinted by the metal's own colour and
 * as tight as its roughness says, and a reflection of the sheen surround.
 */
function metalMaterial(from: THREE.MeshStandardMaterial): THREE.MeshPhongMaterial {
  const m = from.metalness;
  const smooth = 1 - from.roughness;
  return new THREE.MeshPhongMaterial({
    name: from.name,
    color: from.color.clone().multiplyScalar(1 - 0.5 * m),
    specular: new THREE.Color(1, 1, 1).lerp(from.color, 0.35).multiplyScalar(0.4 + 0.8 * m * smooth),
    shininess: THREE.MathUtils.clamp(2 / Math.max(from.roughness, 0.05) ** 4 - 2, 12, 140),
    map: from.map,
    side: from.side,
    envMap: sheenMap(),
    combine: THREE.MixOperation,
    reflectivity: 0.15 + 0.35 * m * smooth,
  });
}

/**
 * Give the meshes of `copy` (a `clone` of `source`) one Skeleton where the source's meshes shared one. `clone` makes a
 * Skeleton per mesh, and each Skeleton costs its own bone matrices and bone texture upload every frame: a model split
 * by material into many meshes would pay that many times over for the one set of bones.
 */
export function shareSkeletons(source: THREE.Object3D, copy: THREE.Object3D): void {
  const skinnedIn = (root: THREE.Object3D): THREE.SkinnedMesh[] => {
    const out: THREE.SkinnedMesh[] = [];
    root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) out.push(o);
    });
    return out;
  };
  const from = skinnedIn(source);
  const to = skinnedIn(copy);
  if (from.length !== to.length) return;
  const shared = new Map<THREE.Skeleton, THREE.Skeleton>();
  from.forEach((s, i) => {
    const mesh = to[i]!;
    const first = shared.get(s.skeleton);
    if (!first) {
      shared.set(s.skeleton, mesh.skeleton);
      return;
    }
    // Only where the copy's bones are the very same, in the same order (they are, for meshes of one skin).
    const same = first.bones.length === mesh.skeleton.bones.length && first.bones.every((b, k) => b === mesh.skeleton.bones[k]);
    if (same) mesh.skeleton = first;
  });
}

/** A Fighter's own copy of a Body model, posed through its rig. */
export interface BodyModel {
  readonly root: THREE.Object3D;
  readonly rig: BodyRig;
}

/**
 * Load a Body model for one Fighter: Lambert materials like the rest of the
 * scene (polished Phong for its metal parts), keeping any texture, with its Team-coloured part (the material named
 * `*_Skirt`) in `colour` (multiplied with its texture, if it has one).
 */
export async function loadBodyModel(body: BodyModelName, colour: number, skeleton: SkeletonTuning): Promise<BodyModel> {
  const source = await template(body);
  const root = clone(source);
  shareSkeletons(source, root);
  root.traverse((o) => {
    if (!(o instanceof THREE.SkinnedMesh)) return;
    // The model is placed in world space by its bones, far from where its bind-pose bounds say.
    o.frustumCulled = false;
    o.material = bodyMaterial(o.material as THREE.MeshStandardMaterial, colour, GHOSTS.has(body));
  });
  return { root, rig: new BodyRig(root, skeleton) };
}

/**
 * What a model's material `from` is drawn as: Lambert, or polished Phong for metal, keeping its texture and its side, its
 * Team-coloured part (`*_Skirt`) in `colour`; for a `ghost` (`GHOSTS`), dithered down to `GHOST_OPACITY` of its pixels. The
 * shader warm-up (`warmUp.ts`) makes its stand-ins through this too, so they compile the very shaders the models draw with.
 */
export function bodyMaterial(from: THREE.MeshStandardMaterial, colour: number, ghost = false): THREE.Material {
  const material =
    from.metalness >= METAL
      ? metalMaterial(from)
      : new THREE.MeshLambertMaterial({
          name: from.name,
          color: from.name.endsWith('_Skirt') ? colour : from.color,
          map: from.map,
          side: from.side,
        });
  if (ghost) {
    material.alphaHash = true;
    material.opacity = GHOST_OPACITY;
  }
  return material;
}
