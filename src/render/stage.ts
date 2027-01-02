import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { arenaOf, battlefieldOf, battleMapName, isBattleName, parseRoomArena, roomArenaOf, type Battlefield, type Layout } from '../sim';
import { arenaTuning, floorOf, parseFloorArena } from '../sim/delver';
import { compileDraft } from '../map/compile';
import { floorDoors } from '../sim/delver/doors';
import { sconceMeshes, sconcesOf, TorchLights, type Flame } from './delverTorches';
import { braziersOf, brazierMeshes, pillarSconcesOf } from './delverBraziers';
import { DELVER_LOOK, KIT_LIGHTS, kitNameOf, type KitLight, type KitName } from './delverLook';
import { glowMapOf, glowUniforms, reglow, type GlowMap, type GlowUniforms } from './delverGlow';
import { LavaLights, lavaPointsOf, type LavaPoint } from './delverLava';
import { CLUTTER, CLUTTER_SHADE, clutterEnabled, clutterModel, litterOf, clutterOf } from './delverClutter';
import { cameraSolidsOf, mapModel } from './mapModel';
import { CombatFlash, type Flash } from './combatFlash';
import { coolShadows, toneMapping } from './lightSettings';
import { setToneMap, useToneMap } from './toneMap';
import { withFighterLight } from './fighterLight';
import { disposeHalos } from './flameHalos';
import { type Solid, TorchShade } from './torchShade';
import { floorCages } from './floorCages';
import { artFlames, dressedBlocks, dressedHalls, dressedRoom, roomArt, ROOM_ART_GROUP } from './roomArt';
import { DepthFirst, drawDepthFirst } from './depthFirst';
import { tileFloor, type TiledMesh } from './floorTiles';
import { cullRooms, KIT_GROUP, layTheme, sightOf } from './kitModel';
import { dressesRooms, hasKit, kitFlames, kitFloorOf, kitHallOf, kitPillars, layKit, type KitFloor } from './themeKit';
import type { DelverHall } from '../sim/delver/plan';
import { breakSnow } from './keepAir';
import { overPit } from './overPit';
import { deadlyLook, fittingsOf, flameColours, madeOver, motesOf, pitLamp, pitLight, pitGlows, pitLook, pitSurface } from './themeLook';
import { SEAM_SHADE, seamShadeMaterial } from './seamShade';
import type { ArenaGeometry, Kit, TuningData } from '../tuning';
import { CameraCollider } from './cameraCollider';
import { colliderView, jumpLinkArcs, seeThrough, walkFans } from './colliderView';
import { battlefieldSetting, DUSK, lookSetting, type BattlefieldLook } from './battlefieldView';
import { animateLava } from './lavaMaterial';
import { texturedModel } from './triplanar';
import { abyss, battleGreybox, greybox, isGreybox } from './greybox';
import { hasBattleModel } from './battleModels';
import { MAP_MODEL_ROOT, TORCH_LIGHT } from '../mapEditor/look';
import { BATTLE_SKIES, type BattleSky } from '../map/source';
import { kitPlacements, STAND_IN_NODES, type KitPlacement } from './kitPlacement';
import { bakeSkies, sky, skyPane, type SkyLook } from './sky';
import { snowfall, type SnowfallLook } from './snowfall';
import { mapMotion } from './mapMotion';
import { Dustfall } from './dustfall';

/** Camera field of view (degrees): vertical on a wide screen, widened on a tall one to keep this much across. */
const VERTICAL_FOV = 60;
const MIN_HORIZONTAL_FOV = 62;

/** The camera's far plane (m): an Arena's, and a Battlefield's, where the camera looks out over the whole field into the haze. */
const FAR = 200;
const BATTLEFIELD_FAR = 600;
/** How far (m) past its fog's far end the camera draws in a setting whose haze swallows everything (`Setting.far`): a little, so nothing pops at the edge. */
const PAST_FOG = 2;

/** PlayStation resolution, always on: the picture is drawn this many lines tall (as wide as the screen's aspect ratio makes it) and scaled up in hard-edged pixels. */
export const PS1_LINES = 240;

/** One lamp of a model, by name prefix: its brightness (candela), how far it reaches (m) and its colour. */
interface Lamp {
  readonly prefix: string;
  readonly intensity: number;
  readonly distance: number;
  readonly color: number;
}

/** How a modelled Arena is lit: the lights over the whole room, its air, and its lamps (the rest are left out). */
interface ArenaLook {
  readonly lights: () => THREE.Light[];
  readonly background: number;
  readonly fog: { readonly color: number; readonly near: number; readonly far: number };
  /** Each point light costs every pixel of every surface, so only the lamps listed here are kept; the room lights stand in for the rest. */
  readonly lamps: readonly Lamp[];
  /** Snow falling round the camera, if any. */
  readonly snow?: SnowfallLook;
  /** A space sky round the camera, if any (drawn behind everything, unfogged). */
  readonly sky?: SkyLook;
  /** A material of the model (by name) drawn as window glass looking out on `sky`, tinted by `tint` (`amount`, 0 to 1). */
  readonly windows?: { readonly material: string; readonly sky: SkyLook; readonly tint: number; readonly amount: number };
  /** Parts of the model drawn without fog (a sky dome), by node name. */
  readonly unfogged?: readonly string[];
  /** The world sliding past a still Arena (a moving train's surroundings). */
  readonly scroll?: ScrollLook;
}

/**
 * Parts of an Arena's model that slide past along -z, at `speed` (m/s) times each band's
 * `parallax`. Each band is one node of the model, a tile `length` metres long along z from
 * z = 0, whose copies end to end cover a tile's length on either side of the Arena. Render-only.
 */
interface ScrollLook {
  readonly speed: number;
  readonly bands: readonly { readonly node: string; readonly length: number; readonly parallax: number }[];
}

const directional = (color: number, intensity: number, x: number, y: number, z: number): THREE.DirectionalLight => {
  const light = new THREE.DirectionalLight(color, intensity);
  light.position.set(x, y, z);
  return light;
};

/** Mystic space: a violet and magenta nebula with cyan wisps over the stars, sinking into violet mist. */
const MYSTIC_SKY: SkyLook = { deep: 0x2b0f5c, glow: 0xa8328c, highlight: 0x5fe0d8, horizon: 0x2a1f4a };

/** Arenas drawn from a model (public/models/arenas/<name>.glb, exported by art/build_<name>.py); the rest are drawn from their Walk Surfaces. */
const ARENA_LOOKS: Readonly<Record<string, ArenaLook>> = {
  // Warm, dim candlelight, cool light through windows onto a nebula, and brown haze.
  library: {
    lights: () => [
      new THREE.HemisphereLight(0x8c97b8, 0x3a2616, 0.9),
      new THREE.AmbientLight(0x5a4632, 0.72),
      directional(0xa8bcff, 0.7, -8, 14, -5),
      directional(0xffc890, 0.35, 6, 9, 8),
    ],
    background: 0x0e0a07,
    fog: { color: 0x22170f, near: 16, far: 48 },
    lamps: [
      { prefix: 'LIGHT_chandelier', intensity: 70, distance: 26, color: 0xffb470 },
      { prefix: 'LIGHT_sconce0', intensity: 7, distance: 9, color: 0xffb470 },
      { prefix: 'LIGHT_sconce1', intensity: 7, distance: 9, color: 0xffb470 },
      { prefix: 'LIGHT_gallery', intensity: 14, distance: 12, color: 0xffb470 },
    ],
    windows: { material: 'Library_Glass', sky: MYSTIC_SKY, tint: 0x9fb4e0, amount: 0.12 },
  },
  // Lava glow from below, cold light from the freezing head above, and smoky orange air.
  chamber: {
    lights: () => [
      new THREE.HemisphereLight(0x5d6b88, 0xff5a1e, 0.85),
      new THREE.AmbientLight(0x3a3036, 0.6),
      directional(0xffb27a, 0.5, 6, -4, 3),
      directional(0xb4c8ff, 0.45, -3, 12, -6),
    ],
    background: 0x0b0a0c,
    fog: { color: 0x2a140c, near: 14, far: 42 },
    lamps: [
      { prefix: 'LIGHT_lavacore', intensity: 30, distance: 10, color: 0xff6a20 },
      { prefix: 'LIGHT_lava', intensity: 40, distance: 18, color: 0xff5a18 },
      { prefix: 'LIGHT_freeze', intensity: 22, distance: 14, color: 0xc4d8ff },
    ],
  },
  // A thick sea fog: pale, sunless light, and grey murk that swallows the ship's ends and the mastheads.
  ship: {
    lights: () => [
      new THREE.HemisphereLight(0xd8dee2, 0x3a4a52, 1.15),
      new THREE.AmbientLight(0x8a9296, 0.45),
      directional(0xeef0ea, 0.9, 7, 14, -9),
      directional(0xb8c6cf, 0.25, -6, 5, 8),
    ],
    background: 0xa7b0b4,
    fog: { color: 0xa7b0b4, near: 2, far: 22 },
    lamps: [],
  },
  // A cold mountain top in a snowstorm: dim sun through the cloud, blue sky light, mist that swallows the far peaks, snow driving east.
  summit: {
    lights: () => [
      new THREE.HemisphereLight(0xd6e4ff, 0x7d8898, 1.0),
      new THREE.AmbientLight(0x8c98ac, 0.3),
      directional(0xfff0da, 1.25, 9, 11, 6),
      directional(0x9fbcff, 0.3, -7, 6, -8),
    ],
    background: 0xc3cfdb,
    fog: { color: 0xc3cfdb, near: 0, far: 22 },
    lamps: [],
    snow: { count: 8000, box: [32, 18, 32], fall: 1.1, size: 0.055, wind: [0.9, 0.25], color: 0xf6f9ff, opacity: 0.9 },
  },
  // A wasteland sunset: a swollen sun low behind the train, dusky sky light, thick brown dust, and the ruins rushing past.
  train: {
    lights: () => [
      new THREE.HemisphereLight(0xf0c09a, 0x5a4030, 1.1),
      new THREE.AmbientLight(0x5e4a48, 0.4),
      directional(0xffa060, 1.45, 3, 3, -16),
      directional(0x8a90b8, 0.4, -6, 8, 10),
    ],
    background: 0xb07a52,
    fog: { color: 0xa87650, near: 18, far: 210 },
    lamps: [],
    unfogged: ['Train_Sky'],
    scroll: {
      speed: 15,
      bands: [
        { node: 'Train_Near', length: 240, parallax: 1 },
        { node: 'Train_Far', length: 480, parallax: 0.3 },
      ],
    },
  },
};

/**
 * Kits drawn from a model (public/models/kits/<name>.glb, exported by art/build_kit_<name>.py): a Generated Arena of one
 * of these Kits is drawn as its Layout's Pieces. Generated Arenas of other Kits are drawn as a greybox.
 */
const KIT_LOOKS: Readonly<Record<string, ArenaLook>> = {
  // Plain grey Pieces adrift in mystic space: violet starlight, a cyan rim, and a heavy nebula mist that swallows the far Pieces and the Abyss.
  greybox: {
    lights: () => [new THREE.HemisphereLight(0xc8b8ff, 0x3a2a60, 1.2), directional(0xe6d8ff, 1.2, 6, 12, -4), directional(0x6fd8e0, 0.55, -8, 6, 9)],
    background: 0x2a1f4a,
    fog: { color: 0x2a1f4a, near: 5, far: 34 },
    lamps: [],
    sky: MYSTIC_SKY,
  },
};

/**
 * The skies and light a Battle map made in the Map Editor may be drawn under (docs/plans/map-editor.md, Stage 5; the model names one,
 * `MAP_MODEL_ROOT`'s `userData.sky`): the Stage's existing looks, each an Arena's lights, air, sky and snow, with its haze pushed out to a
 * Battlefield's distances. Dusk is the Battlefield's own (`battlefieldSetting`).
 */
const BATTLE_LOOKS: Readonly<Record<Exclude<BattleSky, 'dusk'>, BattlefieldLook>> = {
  // The greybox Kit's mystic space: violet starlight, a cyan rim, a nebula sky.
  mystic: { lights: KIT_LOOKS.greybox!.lights, haze: KIT_LOOKS.greybox!.background, near: 60, far: 320, sky: MYSTIC_SKY },
  // The train's wasteland sunset and its brown dust.
  sunset: { lights: ARENA_LOOKS.train!.lights, haze: ARENA_LOOKS.train!.fog.color, near: 50, far: 300 },
  // The ship's thick sea fog.
  fog: { lights: ARENA_LOOKS.ship!.lights, haze: ARENA_LOOKS.ship!.fog.color, near: 10, far: 140 },
  // The summit's snowstorm.
  snow: { lights: ARENA_LOOKS.summit!.lights, haze: ARENA_LOOKS.summit!.background, near: 15, far: 190, snow: ARENA_LOOKS.summit!.snow },
  // The chamber's lava glow from below, cold light above, smoky orange air.
  ember: { lights: ARENA_LOOKS.chamber!.lights, haze: ARENA_LOOKS.chamber!.fog.color, near: 30, far: 240 },
  // A clear desert night under a crescent moon: indigo air, moonlight on one side, lantern light coming up off the ground.
  moonlit: {
    lights: () => [new THREE.HemisphereLight(0x8fa2e6, 0xb07a4a, 1.75), directional(0xdfe6ff, 1.35, -42, 62, 66), directional(0xffb070, 0.5, 30, 14, -40)],
    haze: 0x232a63,
    near: 70,
    far: 420,
    sky: { deep: 0x101a52, glow: 0x3b3f9c, highlight: 0x9c8ae0, horizon: 0x232a63, moon: { at: [-0.42, 0.36, 0.76], colour: 0xfff2cf } },
  },
  // Underground (a Delver Floor's): a dim blue-grey light from all round, so what the warm torches do not reach is cold, and a dark smoky haze, no sky.
  // The room light is kept low: most of the light comes from the torches (a Delver Floor's sconces, `delverTorches`), and a near, dark, smoky
  // haze shows the room you stand in but swallows the end of a big Hall or a long Passage (`delverLook.ts` sets how far you see).
  crypt: {
    lights: () => [
      new THREE.HemisphereLight(0x6c7c9c, 0x1a2232, 0.7),
      new THREE.AmbientLight(0x283042, 0.4),
      directional(0xc4d4f4, 0.22, 6, 14, -4),
      directional(0x7a88b0, 0.12, -6, 8, 7),
    ],
    haze: 0x070504,
    near: DELVER_LOOK.hazeNear,
    far: DELVER_LOOK.hazeFar,
    // Stale air: slow warm-grey motes, seen where a torch lights them, and a few embers rising off each lit flame.
    dust: {
      count: 5000,
      box: [22, 9, 22],
      wander: 0.3,
      drift: [0.03, 0.012],
      settle: 0.015,
      size: 0.035,
      color: 0xffe4c0,
      opacity: 1,
      ambient: 0.04,
      gain: 1.2,
      embers: 10,
      emberRise: 1.0,
      emberSize: 0.03,
    },
  },
};

/** The light and air of a Battle map's sky (the Map Editor's 3D view shows a draft under it). */
export const battleLook = (sky: BattleSky): BattlefieldLook => (sky === 'dusk' ? DUSK : BATTLE_LOOKS[sky]);

/**
 * The shared 3D scene: WebGL renderer, camera, and the Arena with its light and air. `setArena`
 * swaps the Arena drawn (a Match's, or the Editor's flat circle); `collider` keeps the camera inside it.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** The current Arena's camera collider. */
  collider: CameraCollider;
  /** The model `mapModel` drew the current Arena as in the game (a Delver Floor's, a Duel room's), or null. */
  private drawn: THREE.Object3D | null = null;
  /** What stands in its torches' light, if it has any. */
  private shade: TorchShade | undefined;
  /** The light a fight's flashes throw, on a Delver Floor or in a Duel room. */
  private readonly flashes = new CombatFlash();
  private arena: string;
  /** The geometry drawn: a new copy under the same name (a regenerated Arena) is drawn again. */
  private geometry: ArenaGeometry;
  /** The Layout a Generated Arena was assembled from, if known: drawn from its Kit's model when the Kit has one. */
  private layout: Layout | undefined;
  private setting: THREE.Object3D;
  private loaded: Promise<void> = Promise.resolve();
  /** Moves the current Arena's moving parts to the time given (s), if it has any. */
  private animate: ((seconds: number, camera: THREE.Camera) => void) | undefined;
  /** The camera's far plane (m): the setting's own if it has one (`Setting.far`), else `defaultFar`. */
  private far: (() => number | undefined) | undefined;
  private defaultFar = FAR;
  /** The vertical field of view (degrees) this screen's shape gives, and what `shiftFov` adds to it. */
  private baseFov = VERTICAL_FOV;
  private fovShift = 0;
  /** The collision geometry drawn over a see-through model (see setColliders). */
  private colliders = false;
  private overlay: THREE.Object3D | undefined;
  /** The Arena the collider view is of, and whether its jump Link arcs have been added (on first showing: they need the navmesh). */
  private overlayArena: ArenaGeometry | undefined;
  private overlayJumps = false;
  private seeThrough: ((on: boolean) => void) | undefined;

  constructor(
    private readonly container: HTMLElement,
    private tuning: TuningData,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    useToneMap(this.renderer);
    this.renderer.domElement.style.imageRendering = 'pixelated';
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(VERTICAL_FOV, 1, 0.05, FAR);
    this.camera.position.set(0, 3, -6);
    this.camera.lookAt(0, 1, 0);

    this.arena = tuning.arena.editor;
    const geometry = arenaOf(tuning, this.arena);
    this.geometry = geometry;
    this.setting = this.build(this.arena, geometry);
    this.collider = this.colliderOf(geometry);

    window.addEventListener('resize', this.onResize);
    this.resize();
  }

  private readonly onResize = (): void => this.resize();

  /** Take the canvas out of the page and let go of the WebGL context, for a Stage made for a while (the Map Editor's play-test makes one each time). */
  dispose(): void {
    window.removeEventListener('resize', this.onResize);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }

  /** The baked glow the current Floor's model is lit by, for what is drawn apart from it (its Doors); undefined off a Floor. */
  get glow(): GlowUniforms | undefined {
    return this.drawn?.userData.glow as GlowUniforms | undefined;
  }

  /** The kit the drawn Delver Floor or Duel room is lit as; null in any other Arena. */
  get kit(): KitName | null {
    return this.drawn ? ((this.drawn.userData.kit as KitName | undefined) ?? 'plain') : null;
  }

  /** The Doors' leaves as they stand now: the torches' light stops at them (`torchShade`). */
  shadeDoors(leaves: readonly Solid[]): void {
    this.shade?.setLeaves(leaves);
  }

  /** A blow, a wave or a shell lights up what is round it (`combatFlash`); nothing in a daylight Arena. */
  flash(flash: Flash): void {
    if (this.drawn) this.flashes.flash(flash, this.camera.position);
  }

  /** `seconds` of the Duel went by: its flash dies away. */
  fadeFlash(seconds: number): void {
    this.flashes.update(seconds);
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Resolves once the current Arena's model (if it has one) has loaded, or failed to. */
  ready(): Promise<void> {
    return this.loaded;
  }

  /**
   * Draw the Arena named `name`, from `tuning` if given (which Arenas, and jump Link arcs, then come from from now on:
   * e.g. a copy holding a Generated Arena, in the Arena Lab). A Generated Arena given with its `layout` is drawn from its
   * Kit's model (`tuning.kits`), if the Kit has one. Nothing changes if that geometry is already drawn.
   */
  setArena(name: string, tuning: TuningData = this.tuning, layout?: Layout): void {
    this.tuning = tuning;
    const geometry = arenaOf(arenaTuning(tuning, name), name);
    if (name === this.arena && geometry === this.geometry) return;
    this.scene.remove(this.setting);
    disposeHalos(this.setting);
    this.arena = name;
    this.geometry = geometry;
    this.layout = layout;
    this.setting = this.build(name, geometry);
    this.collider = this.colliderOf(geometry);
  }

  /**
   * Build ahead the drawn model of Delver Floor Arena `name` (`floorModelOf`, from `tuning`, its world's), without drawing it: the
   * `setArena` that later puts it on the Stage then takes it from the cache. Nothing for any other Arena.
   */
  prepare(name: string, tuning: TuningData): void {
    if (name !== this.arena) floorModelOf(tuning, name);
  }

  /** The camera's collider for the Arena just built: its drawn solids where `mapModel` drew it in the game (a Delver Floor, a Duel room), else its geometry's proxy. */
  private colliderOf(geometry: ArenaGeometry): CameraCollider {
    const solids = this.drawn && cameraSolidsOf(this.drawn);
    return new CameraCollider(solids ? { solids } : geometry);
  }

  /** Draw the Arena's Walk Surfaces and Walls over its model, made see-through (a developer view), or not. Kept across setArena. */
  setColliders(on: boolean): void {
    if (on === this.colliders) return;
    this.colliders = on;
    this.showColliders();
  }

  private showColliders(): void {
    if (this.overlay && this.colliders && !this.overlayJumps && this.overlayArena) {
      const arcs = jumpLinkArcs(this.overlayArena, this.tuning);
      if (arcs) this.overlay.add(arcs);
      this.overlayJumps = true;
    }
    if (this.overlay) this.overlay.visible = this.colliders;
    this.seeThrough?.(this.colliders);
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setPixelRatio(PS1_LINES / h);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // A tall (portrait) screen keeps at least MIN_HORIZONTAL_FOV across, so the opponent stays in view.
    const minVertical = 2 * Math.atan(Math.tan((MIN_HORIZONTAL_FOV * Math.PI) / 360) / this.camera.aspect) * (180 / Math.PI);
    this.baseFov = Math.max(VERTICAL_FOV, minVertical);
    this.camera.fov = this.baseFov + this.fovShift;
    this.camera.updateProjectionMatrix();
  }

  /** Widen the view by `degrees` (vertical; negative: narrow it) from the screen's own, until told otherwise (`FovShift`). */
  shiftFov(degrees: number): void {
    if (degrees === this.fovShift) return;
    this.fovShift = degrees;
    this.camera.fov = this.baseFov + degrees;
    this.camera.updateProjectionMatrix();
  }

  draw(): void {
    this.animate?.(performance.now() / 1000, this.camera);
    const far = this.far?.() ?? this.defaultFar;
    if (this.camera.far !== far) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
    bakeSkies(this.renderer);
    setToneMap(this.renderer, this.glow !== undefined && toneMapping.on);
    withFighterLight(this.glow, () => this.renderer.render(this.scene, this.camera));
  }

  private build(name: string, geometry: ArenaGeometry): THREE.Object3D {
    const look = ARENA_LOOKS[name];
    const layout = this.layout;
    const kitLook = layout && KIT_LOOKS[layout.kit];
    const kit = layout && kitLook ? this.tuning.kits[layout.kit] : undefined;
    const field = isBattleName(name) ? battlefieldOf(arenaTuning(this.tuning, name).battle, name) : null;
    this.defaultFar = field ? BATTLEFIELD_FAR : FAR;
    this.camera.far = this.defaultFar;
    this.camera.updateProjectionMatrix();
    const room = field ? null : roomModelOf(this.tuning, name);
    const floor = field ? floorModelOf(this.tuning, name) : null;
    this.drawn = floor ?? room;
    const setting: Setting = field
      ? battle(name, field, () => this.arena === name, floor)
      : room
        ? roomSetting(room, geometry)
        : look
        ? modelled(name, look, () => this.arena === name)
        : kit && kitLook && layout
          ? kitted(kit, layout, kitLook, geometry, () => this.geometry === geometry)
          : isGreybox(name)
            ? greybox(geometry)
            : outdoors(geometry);
    this.loaded = setting.loaded ?? Promise.resolve();
    this.animate = setting.animate;
    this.far = setting.far;
    this.shade = setting.shade;
    this.scene.background = setting.background;
    this.scene.fog = setting.fog;
    this.scene.add(setting.root);
    this.flashes.enter(setting.shade);
    if (this.drawn) setting.root.add(this.flashes.light);
    this.overlay = colliderView(geometry);
    this.overlayArena = geometry;
    this.overlayJumps = false;
    setting.root.add(this.overlay);
    this.seeThrough = setting.seeThrough;
    this.showColliders();
    return setting.root;
  }
}

interface Setting {
  readonly root: THREE.Object3D;
  readonly background: THREE.Color;
  readonly fog: THREE.Fog;
  /** What stands in its torches' light (a Delver Floor's, a Duel room's). */
  readonly shade?: TorchShade;
  /** Resolves when the model is in (modelled Arenas only). */
  readonly loaded?: Promise<void>;
  /** Moves its moving parts to the time given (s), and anything that follows the camera. */
  readonly animate?: (seconds: number, camera: THREE.Camera) => void;
  /** Draws the model see-through, or solid; applied to the model when it loads too (modelled Arenas only). */
  readonly seeThrough?: (on: boolean) => void;
  /**
   * The camera's far plane (m), when the setting sets one: once a skyless look is in, its haze (drawn in the background's colour) hides
   * everything past the fog's far end, so nothing there is drawn. Follows the fog, so a look's haze changed later moves it too.
   */
  readonly far?: () => number | undefined;
}

/** An open-air Arena: sky, sun, a grass plain and the Walk Surfaces as sand-coloured ground. */
function outdoors(arena: ArenaGeometry): Setting {
  const root = new THREE.Group();
  root.add(new THREE.HemisphereLight(0xffffff, 0x556644, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(5, 10, -3);
  root.add(sun);
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshLambertMaterial({ color: 0x6b8e4e }));
  grass.rotation.x = -Math.PI / 2;
  root.add(grass);
  root.add(walkSurfaces(arena, new THREE.MeshLambertMaterial({ color: 0xc8b48a, flatShading: true, side: THREE.DoubleSide })));
  return { root, background: new THREE.Color(0x9fc9e8), fog: new THREE.Fog(0x9fc9e8, 20, 60) };
}

/** The Walk Surfaces as triangle fans, a centimetre up. */
function walkSurfaces(arena: ArenaGeometry, material: THREE.Material): THREE.Mesh {
  const positions = walkFans(arena.walk, 0.01);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return new THREE.Mesh(geometry, material);
}

const models = new Map<string, Promise<THREE.Object3D>>();

/** Flat Lambert materials like the rest of the scene; glass and flames keep their glow. An unlit material (the Palace's: its light is baked into its vertex colours) stays as it is. */
function lambert(o: THREE.Mesh): void {
  if (o.material instanceof THREE.MeshBasicMaterial) return;
  const from = o.material as THREE.MeshStandardMaterial;
  o.material = new THREE.MeshLambertMaterial({ name: from.name, color: from.color, emissive: from.emissive, emissiveIntensity: from.emissiveIntensity, side: from.side });
}

function arenaModel(name: string, lamps: readonly Lamp[]): Promise<THREE.Object3D> {
  let p = models.get(name);
  if (!p) {
    p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/arenas/${name}.glb`).then((gltf) => prepared(gltf.scene, lamps));
    models.set(name, p);
  }
  return p;
}

/**
 * A Map Editor map's model (`mapModel`) made ready to draw as the game draws it once loaded (`setDraftBattleModel`): Lambert materials, the
 * torches' lamps, the triplanar textures. For the editor's 3D view; a model is made ready once.
 */
export function drawnMapModel(model: THREE.Object3D): THREE.Object3D {
  // Once: drawn again (an overlay toggled), it is already made ready.
  if (model.userData.drawn) return model;
  model.userData.drawn = true;
  texturedModel(prepared(model, BATTLE_LAMPS));
  return model;
}

/** A loaded model made ready to draw: Lambert materials, fixed transforms, and only the lamps listed (each set as listed). */
function prepared(root: THREE.Object3D, lamps: readonly Lamp[]): THREE.Object3D {
  const dropped: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      // The shade where Walls meet floor and ceiling keeps its own material (what a .glb holds of it lacks its polygon offset).
      if (o.name === SEAM_SHADE) o.material = seamShadeMaterial();
      // A Delver Floor's cobwebs and cracks (`delverClutter.ts`) are built in place, in their own unlit material.
      else if (o.name !== CLUTTER_SHADE) lambert(o);
      o.matrixAutoUpdate = false;
      o.updateMatrix();
    } else if (o instanceof THREE.PointLight) {
      const lamp = lamps.find((l) => o.name.startsWith(l.prefix));
      if (!lamp) {
        dropped.push(o);
        return;
      }
      o.intensity = lamp.intensity;
      o.distance = lamp.distance;
      o.decay = 1.6;
      o.color.set(lamp.color);
    }
  });
  for (const o of dropped) o.removeFromParent();
  return root;
}

/** The lamps a Battle map's model keeps: a Map Editor map's torches (the generators' models carry no lights). */
const BATTLE_LAMPS: readonly Lamp[] = [TORCH_LIGHT];

/** Models of Map Editor drafts, by map (and the file each was read from), drawn in place of any saved file while set (the play-test's, `setDraftBattleModel`). */
const draftModels = new Map<string, { readonly glb: ArrayBuffer; readonly model: Promise<THREE.Object3D> }>();

/**
 * Draw the Battle map `map` from `glb` (a Map Editor draft's model, as Save would write it: `exportMapModel`) until it is cleared
 * (`clearDraftBattleModel`), in place of its saved model or its greybox: the play-test draws the draft as the game will once it is saved.
 * Resolves once it is read.
 */
export function setDraftBattleModel(map: string, glb: ArrayBuffer): Promise<void> {
  const model = new GLTFLoader().parseAsync(glb, '').then((gltf) => prepared(gltf.scene, BATTLE_LAMPS));
  draftModels.set(map, { glb, model });
  return model.then(() => undefined);
}

/** Stop drawing `map` from the draft model read from `glb`; a later draft's (a play-test started since) is left as it is. */
export function clearDraftBattleModel(map: string, glb: ArrayBuffer): void {
  if (draftModels.get(map)?.glb === glb) draftModels.delete(map);
}

/** The sky a model names on its root (a Map Editor map's, and the Palace's; dusk for any other model). */
function skyOf(model: THREE.Object3D): BattleSky {
  const sky: unknown = model.getObjectByName(MAP_MODEL_ROOT)?.userData.sky;
  return (BATTLE_SKIES as readonly unknown[]).includes(sky) ? (sky as BattleSky) : 'dusk';
}

/** A modelled Arena: its room lights and air (`look`), and its model once loaded. */
function modelled(name: string, look: ArenaLook, current: () => boolean): Setting {
  const root = new THREE.Group();
  root.add(...look.lights());
  if (look.sky) root.add(sky(look.sky));
  if (look.snow) root.add(snowfall(look.snow));
  let bands: ScrollBand[] = [];
  // The model is shared by every Match in its Arena, so the see-through setting is applied to it whenever it is shown.
  let clear = false;
  let shown: THREE.Object3D | undefined;
  const loaded = arenaModel(name, look.lamps)
    .then((model) => {
      for (const node of look.unfogged ?? []) model.getObjectByName(node)?.traverse(unfog);
      if (look.windows) glaze(model, look.windows);
      if (look.scroll) bands = scrolling(model, look.scroll);
      // Shown only if this Arena is still the one drawn once it has loaded.
      if (current()) {
        shown = model;
        seeThrough(model, clear);
        root.add(model);
      }
    })
    .catch((e: unknown) => console.error(`Arena model "${name}" failed to load`, e));
  const speed = look.scroll?.speed ?? 0;
  const animate = look.scroll
    ? (seconds: number) => {
        for (const b of bands) b.group.position.z = -((seconds * speed * b.parallax) % b.length);
      }
    : undefined;
  const see = (on: boolean) => {
    clear = on;
    if (shown) seeThrough(shown, on);
  };
  return { root, background: new THREE.Color(look.background), fog: new THREE.Fog(look.fog.color, look.fog.near, look.fog.far), loaded, animate, seeThrough: see };
}

/**
 * A Battlefield's setting: the sky, light, ground and haze (`battlefieldSetting`), and on a hand-built Battle map (docs/plans/battle-objectives.md,
 * Stage 3a) its model, `public/models/arenas/battle_<map>.glb` (exported by `art/build_battle_<map>.py`, or by the Map Editor's Save), on the flat
 * ground once loaded, or, with no model (a draft in the Map Editor), its Walk Surfaces and Walls (`battleGreybox`). A draft being play-tested is
 * drawn from its own model (`setDraftBattleModel`). A Map Editor map's model names its sky and light (`BATTLE_LOOKS`), put in once it has loaded.
 */
function battle(name: string, field: Battlefield, current: () => boolean, floor: THREE.Object3D | null = null): Setting {
  const map = battleMapName(name);
  // A hand-built map models its own ground; the flat grass plane would only show through it and run on past its edge.
  const setting = battlefieldSetting(field.heights, map === null);
  if (map === null) return setting;
  /** The sky, lights (and snow) dusk put in, taken out again for another look. */
  const dusk = [...setting.root.children];
  const draft = draftModels.get(map)?.model;
  if (!floor && !draft && !hasBattleModel(map)) {
    setting.root.add(battleGreybox(field.arena));
    return setting;
  }
  const shade = floor ? new TorchShade(field.arena.walls) : undefined;
  let torches: TorchLights | undefined;
  let lava: LavaLights | undefined;
  /** What moves on the map by itself, if anything does. */
  let motion: ReturnType<typeof mapMotion> = null;
  /** A Delver Floor's clutter, shown or hidden each frame as the menu's setting says. */
  let clutter: THREE.Object3D | undefined;
  /** A Delver Floor's theme kit and its modelled rooms, and its meshes as wide as it: what of them is out of sight is left out. */
  let dressing: THREE.Object3D[] = [];
  let tiled: readonly TiledMesh[] = [];
  /** Whether the map's look has no sky, so its haze hides all past the fog (see `Setting.far`). */
  let skyless = false;
  const apply = (model: THREE.Object3D): void => {
    texturedModel(model);
    if (!current()) return;
    const sky = skyOf(model);
    if (sky !== 'dusk') {
      // The same root, fog and background the Stage holds, made over in the map's look.
      const look = lookSetting(battleLook(sky));
      setting.root.remove(...dusk);
      setting.root.add(...look.root.children);
      setting.fog.color.copy(look.fog.color);
      setting.fog.near = look.fog.near;
      setting.fog.far = look.fog.far;
      setting.background.copy(look.background);
      skyless = !battleLook(sky).sky;
    }
    setting.root.add(model);
    motion = mapMotion(model);
    clutter = model.getObjectByName(CLUTTER);
    dressing = [KIT_GROUP, ROOM_ART_GROUP].flatMap((n) => model.getObjectByName(n) ?? []);
    tiled = (model.userData.tiled as readonly TiledMesh[] | undefined) ?? [];
    // A Delver Floor's flames: its fires' static lights give way to the few that follow the camera from flame to flame.
    const flames = model.userData.flames as readonly Flame[] | undefined;
    if (flames) {
      const lit: THREE.Object3D[] = [];
      model.traverse((o) => {
        if (o instanceof THREE.PointLight) lit.push(o);
      });
      for (const o of lit) o.removeFromParent();
      torches = new TorchLights(flames, shade, kitLightOf(model));
      setting.root.add(torches.group);
    }
    // A Delver Floor's lava glows: a pair of warm lights that follow the camera over the lava Halls (`delverLava`); a Floor with none keeps the pair, dark,
    // so the number of lights never changes from Floor to Floor and no shader is recompiled.
    const lavaPoints = model.userData.lava as readonly LavaPoint[] | undefined;
    if (lavaPoints) {
      lava = new LavaLights(lavaPoints, model.userData.lavaLamp as number | undefined, shade, kitLightOf(model));
      setting.root.add(lava.group);
    }
    tintMotes(setting, model);
    // The look's dust, if it has any, is lit by the flames: a Delver Floor's that follow the camera, else the map's own torches.
    const dust = setting.root.children.find((o): o is Dustfall => o instanceof Dustfall);
    if (dust) {
      const own: THREE.PointLight[] = [];
      model.traverse((o) => {
        if (o instanceof THREE.PointLight) own.push(o);
      });
      dust.lights = torches ? torches.flameLights : own;
    }
  };
  const animate = (seconds: number, camera: THREE.Camera): void => {
    if (floor) lightRoom(setting, floor);
    torches?.update(camera, seconds);
    lava?.update(camera, seconds);
    animateLava(seconds);
    motion?.(seconds);
    if (clutter) clutter.visible = clutterEnabled();
    for (const g of dressing) cullRooms(g, camera);
    if (tiled.length > 0) {
      const inSight = sightOf(camera);
      for (const t of tiled) t.show(inSight);
    }
  };
  const far = (): number | undefined => (skyless ? setting.fog.far + PAST_FOG : undefined);
  // A Delver Floor is drawn from its generated source, built already (no file to load): put in at once, so its first frame is lit as every
  // other (a frame drawn without its lights would compile every shader on screen again for those, as the party arrives on the Floor).
  if (floor) {
    apply(floor);
    return { ...setting, loaded: floor.userData.loaded as Promise<void> | undefined, animate, far, ...(shade && { shade }) };
  }
  const loaded = (draft ?? arenaModel(`battle_${map}`, BATTLE_LAMPS))
    .then(apply)
    .catch((e: unknown) => {
      console.error(`Battle map model "${map}" failed to load`, e);
      // A map shipped without its model (its .glb not moved into public/ beside its files) is still drawn: from its Walk Surfaces and Walls.
      if (current()) setting.root.add(battleGreybox(field.arena));
    });
  return { ...setting, loaded, animate, far };
}

/** The last few Delver Floors' drawn models, by Arena name (most recently used last): a restart may rebuild a Floor, the model is the same. */
const KEPT_FLOOR_MODELS = 3;
const floorModels = new Map<string, THREE.Object3D>();

/** Frees a dropped model's geometries and materials (its textures are shared and stay). */
function disposeModel(model: THREE.Object3D): void {
  (model.userData.glow as GlowUniforms | undefined)?.glowMap.value.dispose();
  model.traverse((o) => {
    // (A mesh's depth is of its own geometry, in a material every model shares.)
    if (!(o instanceof THREE.Mesh) || o instanceof DepthFirst) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
  });
}

/**
 * The drawn model of Delver Floor Arena `name` (docs/plans/delver.md, Stage 2): the Floor's source compiled for its Battle Tuning and drawn as the
 * Map Editor's 3D view draws it (`mapModel`, `drawnMapModel`), kept per name. Null for any other name. `tuning` is the world's for the Floor
 * (`arenaTuning`), or its base: `floorOf` reads both.
 */
function floorModelOf(tuning: TuningData, name: string): THREE.Object3D | null {
  if (!parseFloorArena(name)) return null;
  let model = floorModels.get(name);
  if (model) {
    floorModels.delete(name);
  } else {
    const floor = floorOf(tuning, name);
    if (!floor) return null;
    const draft = compileDraft(floor.source, floor.battle);
    // Its Prisoner Hall's cage (docs/plans/prisoner.md) is drawn as bars (`PrisonerCage`), not as the solid Block it is.
    const cages = floorCages(floor.plan);
    // The Halls a Blender model dresses (`roomArt.ts`): it draws their Blocks, and brings its own flames in place of sconces and clutter.
    const dressed = dressedHalls(floor.plan);
    const theme = floor.plan.theme;
    const doors = floorDoors(floor.plan, tuning.delver.doors);
    // Its theme's kit (`themeKit.ts`) over every other Hall and every Passage: it draws their square pillars.
    const bareKit = hasKit(theme) ? kitFloorOf(floor.plan, floor.source.brushes, draft, doors, [], dressed) : null;
    const pillars = bareKit ? kitPillars(bareKit.halls, floor.source.brushes).filter((b) => !cages.has(b.id)) : [];
    const surface = pitSurface(floor.source, theme);
    const drawn = mapModel(madeOver(floor.source, theme, floor.plan), draft, cages, dressedBlocks(dressed.values(), pillars), deadlyLook(theme), surface);
    // What gives no light (a spiked pit) is left out of what is lit.
    const shown = (h: DelverHall): DelverHall['lava'] => {
      const r = h.lava?.rects[0];
      return h.lava && r && pitGlows(theme) ? { ...h.lava, y: surface((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2, h.lava.y) } : undefined;
    };
    const lit = pitLook(theme) === 'lava' ? floor.plan : { ...floor.plan, halls: floor.plan.halls.map((h) => ({ ...h, lava: shown(h) })) };
    const fittings = fittingsOf(theme);
    // Its wall and pillar sconces, the braziers at its features, and every flame (theirs and the fires') for the lights that follow the camera.
    const bare = { ...floor.plan, halls: floor.plan.halls.filter((_, k) => !dressed.has(k) || dressesRooms(theme)) };
    const sconces = [...sconcesOf(bare, draft.arena, doors, flameColours(theme)), ...pillarSconcesOf(floor.plan, draft.arena, flameColours(theme))];
    const braziers = braziersOf(floor.plan, draft.arena, sconces, flameColours(theme));
    drawn.add(...sconceMeshes(sconces, fittings), ...brazierMeshes(braziers, fittings));
    const fires: Flame[] = [];
    drawn.traverse((o) => {
      if (o instanceof THREE.PointLight) fires.push({ x: o.position.x, y: o.position.y, z: o.position.z, colour: o.color.getHex() });
    });
    const kitted = bareKit ? { ...bareKit, keep: [...sconces, ...braziers] } : null;
    const regions = kitted ? layKit(kitted) : [];
    drawn.userData.flames = [...sconces, ...braziers, ...artFlames(dressed.values()), ...(kitted ? kitFlames(kitted.theme, regions) : []), ...fires];
    drawn.userData.lavaColour = pitLight(theme);
    drawn.userData.lavaLamp = pitLamp(theme);
    drawn.userData.lava = lavaPointsOf(lit);
    bakeGlow(drawn, kitNameOf(theme), (strengths) => glowMapOf(lit, drawn.userData.flames as Flame[], strengths, pitLight(theme)));
    // Its clutter (rubble, bones, cobwebs, chains, cracked tiles), its webs lit by those flames.
    const clutter = clutterOf(floor.plan, draft.arena, { fireRadius: tuning.delver.fireRadius, flames: drawn.userData.flames as Flame[], braziers, dressed: new Set(dressed.keys()) });
    drawn.add(clutterModel(litterOf(clutter, floor.plan, fittings), fittings));
    model = drawnMapModel(drawn);
    model.userData.tiled = tileFloor(model);
    for (const air of [overPit(theme, draft, surface), breakSnow(regions)]) if (air) model.add(air);
    model.userData.motes = motesOf(theme);
    model.userData.kit = kitNameOf(theme);
    const { group, loaded } = roomArt(dressed.values(), drawn.userData.glow as GlowUniforms);
    model.add(group);
    const kit = kitted ? layTheme(model, kitted, pillars, drawn.userData.glow as GlowUniforms, regions) : undefined;
    const stone = model;
    drawDepthFirst(stone);
    // ...and what of it is still loading, once it is in.
    model.userData.loaded = Promise.all([loaded, kit]).then(() => drawDepthFirst(stone));
    if (floorModels.size >= KEPT_FLOOR_MODELS) {
      // The oldest goes: never the one just asked for, nor the one still drawn (one of the two latest before it: the Stage swaps settings in
      // order, and builds at most the next Floor's ahead, `prepare`).
      const oldest = floorModels.keys().next().value!;
      disposeModel(floorModels.get(oldest)!);
      floorModels.delete(oldest);
    }
  }
  floorModels.set(name, model);
  return model;
}


/** The last few Duel rooms' drawn models, by Arena name (most recently used last). */
const KEPT_ROOM_MODELS = 3;
const roomModels = new Map<string, THREE.Object3D>();

/**
 * The drawn model of Duel room Arena `name` (`room:<room>`, `sim/roomArena.ts`): its closed source drawn as a Delver Floor is (`mapModel`,
 * `drawnMapModel`), with sconces along its walls (it is one Hall, its Blocks its pillars) and a glow over its largest lava pool. Null for any other name.
 */
function roomModelOf(tuning: TuningData, name: string): THREE.Object3D | null {
  if (parseRoomArena(name) === null) return null;
  let model = roomModels.get(name);
  if (model) {
    roomModels.delete(name);
  } else {
    const built = roomArenaOf(tuning, name);
    if (!built) return null;
    const draft = compileDraft(built.source, tuning.battle);
    const room = built.source.brushes.find((b) => b.kind === 'enclosure')!;
    const art = dressedRoom(built.room.name, room.rect, built.source.brushes);
    const dressed = art ? [art] : [];
    const theme = built.room.theme;
    const pillars = built.source.brushes.flatMap((b) => (b.kind === 'block' ? [b.rect] : []));
    // Its theme's kit, as over a Delver Floor's Halls: every Brush is this one Hall's.
    const shelled = !art || dressesRooms(theme);
    const kit: KitFloor | null = shelled && hasKit(theme) ? { theme, seed: 1, depth: 2, halls: [kitHallOf(room, built.room.top, art?.name)], passages: [], brushes: built.source.brushes, draft, keep: [], bare: [], doors: [] } : null;
    const square = kit ? kitPillars(kit.halls, built.source.brushes) : [];
    const surface = pitSurface(built.source, theme);
    const drawn = mapModel(madeOver(built.source, theme), draft, new Set(), dressedBlocks(dressed, square), deadlyLook(theme), surface);
    const pools = !pitGlows(theme) ? [] : built.source.brushes.flatMap((b) => (b.kind === 'hazard' && b.hazard === 'lava' ? [b] : []));
    const sconces = !shelled ? [] : sconcesOf({ halls: [{ kind: 'Fight', rects: [room.rect], pillars, top: built.room.top }], passages: [] }, built.arena, [], flameColours(theme));
    if (sconces.length > 0) drawn.add(...sconceMeshes(sconces, fittingsOf(theme)));
    const fires: Flame[] = [];
    drawn.traverse((o) => {
      if (o instanceof THREE.PointLight) fires.push({ x: o.position.x, y: o.position.y, z: o.position.z, colour: o.color.getHex() });
    });
    const regions = kit ? layKit({ ...kit, keep: sconces }) : [];
    drawn.userData.flames = [...sconces, ...artFlames(dressed), ...(kit ? kitFlames(kit.theme, regions) : []), ...fires];
    const poolLava = pools.length > 0 ? { rects: pools.map((b) => b.rect), y: surface((pools[0]!.rect.x0 + pools[0]!.rect.x1) / 2, (pools[0]!.rect.z0 + pools[0]!.rect.z1) / 2, pools[0]!.y) } : undefined;
    drawn.userData.lavaColour = pitLight(theme);
    drawn.userData.lavaLamp = pitLamp(theme);
    drawn.userData.lava = poolLava ? lavaPointsOf({ halls: [{ lava: poolLava }] }) : [];
    bakeGlow(drawn, kitNameOf(theme), (strengths) => glowMapOf({ halls: [{ rect: room.rect, y: room.y, top: built.room.top, lava: poolLava }], passages: [] }, drawn.userData.flames as Flame[], strengths, pitLight(theme)));
    model = drawnMapModel(drawn);
    for (const air of [overPit(theme, draft, surface), breakSnow(regions)]) if (air) model.add(air);
    model.userData.motes = motesOf(theme);
    model.userData.kit = kitNameOf(theme);
    const { group, loaded } = roomArt(dressed, drawn.userData.glow as GlowUniforms);
    model.add(group);
    const kitted = kit ? layTheme(model, kit, square, drawn.userData.glow as GlowUniforms, regions) : undefined;
    const stone = model;
    drawDepthFirst(stone);
    // ...and what of it is still loading, once it is in.
    model.userData.loaded = Promise.all([loaded, kitted]).then(() => drawDepthFirst(stone));
    if (roomModels.size >= KEPT_ROOM_MODELS) {
      const oldest = roomModels.keys().next().value!;
      disposeModel(roomModels.get(oldest)!);
      roomModels.delete(oldest);
    }
  }
  roomModels.set(name, model);
  return model;
}

/** The room lights' colours with `coolShadows` off: brown, as bright. */
const WARM_TINT: Pick<KitLight, 'sky' | 'ground' | 'around' | 'sideA' | 'sideB'> = { sky: 0x8a7c6c, ground: 0x2a2018, around: 0x3a2e26, sideA: 0xffd2a0, sideB: 0x7a88b0 };

/** How a Floor's or a Duel room's drawn model is lit. */
const kitLightOf = (model: THREE.Object3D): KitLight => KIT_LIGHTS[(model.userData.kit as KitName | undefined) ?? 'plain'];

type Strengths = { readonly torchGlow: number; readonly lavaGlow: number };

/** Give `model` its baked glow, `map` of how strong its flames and what kills are; and `userData.reglow`, which bakes it again if those have changed since. */
function bakeGlow(model: THREE.Object3D, kit: KitName, map: (strengths: Strengths) => GlowMap): void {
  const now = (): Strengths => ({ torchGlow: DELVER_LOOK.torchGlow, lavaGlow: DELVER_LOOK.lavaGlow * KIT_LIGHTS[kit].pit });
  let baked = now();
  const glow = glowUniforms(map(baked));
  model.userData.glow = glow;
  model.userData.reglow = (): void => {
    const next = now();
    if (next.torchGlow === baked.torchGlow && next.lavaGlow === baked.lavaGlow) return;
    baked = next;
    reglow(glow, map(baked));
  };
}

/** Put `setting`'s room lights and haze as `model`'s kit has them now (and the player: Cool Shadows). Each frame: they may be turned as you play (`lightPanel.ts`). */
function lightRoom(setting: { readonly root: THREE.Object3D; readonly background: THREE.Color; readonly fog: THREE.Fog }, model: THREE.Object3D): void {
  const kit = kitLightOf(model);
  const tint = coolShadows.on || model.userData.motes !== undefined ? kit : WARM_TINT;
  let side = 0;
  for (const o of setting.root.children) {
    if (o instanceof THREE.HemisphereLight) (o.color.set(tint.sky), o.groundColor.set(tint.ground));
    else if (o instanceof THREE.AmbientLight) o.color.set(tint.around);
    else if (o instanceof THREE.DirectionalLight) o.color.set(side++ % 2 === 0 ? tint.sideA : tint.sideB);
    else continue;
    const light = o as THREE.Light;
    light.intensity = (light.userData.full ??= light.intensity) * kit.room;
  }
  setting.background.set(kit.haze);
  setting.fog.color.set(kit.haze);
  setting.fog.near = DELVER_LOOK.hazeNear;
  setting.fog.far = Math.max(DELVER_LOOK.hazeFar, DELVER_LOOK.hazeNear + 1);
  (model.userData.reglow as (() => void) | undefined)?.();
}

/** Put the motes in the air in the colour of `model`'s theme, if it has its own. */
function tintMotes(setting: { readonly root: THREE.Object3D }, model: THREE.Object3D): void {
  const motes = model.userData.motes as number | undefined;
  if (motes !== undefined) for (const o of setting.root.children) if (o instanceof Dustfall) o.tint(motes);
}

/** A Duel room's setting: its model in the look it names (the Delver's crypt), lit by its sconces' lights that follow the camera and its lava's glow. */
function roomSetting(model: THREE.Object3D, arena: ArenaGeometry): Setting {
  const shade = new TorchShade(arena.walls);
  texturedModel(model);
  const look = battleLook(skyOf(model));
  const setting = lookSetting(look);
  setting.root.add(model);
  const lit: THREE.Object3D[] = [];
  model.traverse((o) => {
    if (o instanceof THREE.PointLight) lit.push(o);
  });
  for (const o of lit) o.removeFromParent();
  const kit = kitLightOf(model);
  const torches = new TorchLights(model.userData.flames as readonly Flame[], shade, kit);
  setting.root.add(torches.group);
  const lava = new LavaLights(model.userData.lava as readonly LavaPoint[], model.userData.lavaColour as number | undefined, shade, kit);
  setting.root.add(lava.group);
  tintMotes(setting, model);
  const dust = setting.root.children.find((o): o is Dustfall => o instanceof Dustfall);
  if (dust) dust.lights = torches.flameLights;
  const clutter = model.getObjectByName(CLUTTER);
  return {
    ...setting,
    shade,
    loaded: model.userData.loaded as Promise<void> | undefined,
    animate: (seconds, camera) => {
      if (skyOf(model) === 'crypt') lightRoom(setting, model);
      torches.update(camera, seconds);
      lava.update(camera, seconds);
      animateLava(seconds);
      if (clutter) clutter.visible = clutterEnabled();
    },
    far: () => (look.sky ? undefined : setting.fog.far + PAST_FOG),
  };
}

const kitModels = new Map<string, Promise<THREE.Object3D>>();

/** A Kit's model (loaded once, shared by every Generated Arena of the Kit): a root node per Piece, holding its look. */
function kitModel(name: string): Promise<THREE.Object3D> {
  let p = kitModels.get(name);
  if (!p) {
    p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/kits/${name}.glb`).then((gltf) => {
      gltf.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) lambert(o);
      });
      gltf.scene.updateMatrixWorld(true);
      return gltf.scene;
    });
    kitModels.set(name, p);
  }
  return p;
}

/** The Kit model's parts placed as `placements` says: one InstancedMesh per mesh of each node, an instance per placement. */
function kitInstances(model: THREE.Object3D, placements: readonly KitPlacement[]): THREE.Group {
  const group = new THREE.Group();
  group.name = 'kit';
  const byNode = new Map<string, THREE.Matrix4[]>();
  for (const p of placements) {
    const list = byNode.get(p.node) ?? [];
    list.push(new THREE.Matrix4().fromArray(p.matrix));
    byNode.set(p.node, list);
  }
  for (const [node, matrices] of byNode) {
    const template = model.getObjectByName(node) ?? (STAND_IN_NODES[node] ? model.getObjectByName(STAND_IN_NODES[node]) : undefined);
    if (!template) {
      console.error(`Kit model has no node "${node}"`);
      continue;
    }
    // Each mesh relative to its Piece's root: where the root stands in the model file is ignored.
    const toRoot = template.matrixWorld.clone().invert();
    template.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const local = toRoot.clone().multiply(o.matrixWorld);
      const mesh = new THREE.InstancedMesh(o.geometry, o.material, matrices.length);
      mesh.name = `${node}:${o.name}`;
      matrices.forEach((m, i) => mesh.setMatrixAt(i, m.clone().multiply(local)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      group.add(mesh);
    });
  }
  return group;
}

/** A Generated Arena drawn from its Kit's model: the Kit's lights, air and sky (`look`), the Abyss, and each placed Piece once the model has loaded. */
function kitted(kit: Kit, layout: Layout, look: ArenaLook, arena: ArenaGeometry, current: () => boolean): Setting {
  const root = new THREE.Group();
  root.add(...look.lights());
  if (look.sky) root.add(sky(look.sky));
  const pit = abyss(arena);
  if (pit) root.add(pit);
  let clear = false;
  let shown: THREE.Object3D | undefined;
  const loaded = kitModel(kit.name)
    .then((model) => {
      if (!current()) return;
      shown = kitInstances(model, kitPlacements(kit, layout));
      seeThrough(shown, clear);
      root.add(shown);
    })
    .catch((e: unknown) => console.error(`Kit model "${kit.name}" failed to load`, e));
  const see = (on: boolean) => {
    clear = on;
    if (shown) seeThrough(shown, on);
  };
  return { root, background: new THREE.Color(look.background), fog: new THREE.Fog(look.fog.color, look.fog.near, look.fog.far), loaded, seeThrough: see };
}

/** Draws the windows' glass as the sky beyond it. */
function glaze(model: THREE.Object3D, windows: NonNullable<ArenaLook['windows']>): void {
  let pane: THREE.ShaderMaterial | undefined;
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || o.material.name !== windows.material) return;
    pane ??= skyPane(windows.sky, windows.tint, windows.amount);
    pane.name = windows.material;
    o.material = pane;
  });
}

function unfog(o: THREE.Object3D): void {
  if (o instanceof THREE.Mesh) (o.material as THREE.MeshLambertMaterial).fog = false;
}

interface ScrollBand {
  /** Holds the tile's copies end to end; slid back by up to a tile's length. */
  readonly group: THREE.Group;
  readonly length: number;
  readonly parallax: number;
}

/** Sets up `model`'s scrolling bands (once: the model is shared by every Match in its Arena). */
function scrolling(model: THREE.Object3D, look: ScrollLook): ScrollBand[] {
  const made = model.userData.scrollBands as ScrollBand[] | undefined;
  if (made) return made;
  const bands: ScrollBand[] = [];
  for (const { node, length, parallax } of look.bands) {
    const tile = model.getObjectByName(node);
    if (!tile) continue;
    const group = new THREE.Group();
    tile.parent!.add(group);
    // Copies one tile back, here and one ahead: slid back by up to a tile, they always cover a tile either side.
    for (const k of [-1, 0, 1]) {
      const copy = k === 0 ? tile : tile.clone();
      copy.position.z += k * length;
      copy.updateMatrix();
      group.add(copy);
    }
    bands.push({ group, length, parallax });
  }
  model.userData.scrollBands = bands;
  return bands;
}
