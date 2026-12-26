import * as THREE from 'three';
import { effectShown, effectSteel } from './effectView';
import { carriesWave, sendingWave } from './waveView';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { arenaOf, BONES, fighterPose, JOINT_NAMES, shieldFrame, specialOn, TICK_SECONDS, weaponless, type BladeTransform, type ShieldFrame, type JointName, type SimState, type SkeletonPose, type Vec3 } from '../sim';
import { sizedTuning, weaponByName, type Grade, type Size, type SkeletonTuning, type TuningData, type WeaponTuning } from '../tuning';
import { BodyCut } from './bodyCut';
import { defaultBody, loadBodyModel, type Body, type BodyModel } from './bodyModel';
import { piecesOfFall, severing, type Pieces } from './dismember';
import { ragdollPose } from './ragdoll';
import { lostWeaponFrame, type LostWeaponFrame } from './lostWeapon';
import { offSwordIn, sheathedBlade, sheathedPose, sheathedShield } from './sheathed';
import { chainLinks, FLAIL_LINKS, flailBallRadius, flailChainOf, linkSpacing, reachOf, rigidBall, sheathedFlail, shaftEnd, shaftLength, type FlailChain } from './flailChain';
import { bladeSteel, STEEL_EMISSIVE } from './steel';
import { EnchantMotes, enchantTextures, enchantTint, glintUniforms, MAX_DRAWN_ENCHANTS, steelGlintPatch, type MoteStyle } from './enchantGlow';
import { patchShader } from './shaderPatch';
import { gradeTint } from './gradeColours';
import { MAX_MARKS, type BladeMark } from './bladeBlood';
import type { StrikeLook } from './strike';
import { bodyBloodShader, bodyBloodUniforms, restFrames, setBodyBlood, type BodyMark } from './bodyBlood';
import type { HeadTurn } from './headLook';
import { boneFrames, type BodyBone, type BoneFrame } from './bodyRig';
import { ditherMaterials } from './dither';
import { arenaTuning } from '../sim/delver';

export const FIGHTER_COLOURS = [0xf1c40f, 0x2e86c1];

/** Each team's colours: yellow for team 0, blue for team 1, a different shade for each teammate (the first is FIGHTER_COLOURS'). */
export const TEAM_COLOURS: readonly (readonly number[])[] = [
  [0xf1c40f, 0xf9e07a, 0xb7950b, 0xf39c12],
  [0x2e86c1, 0x76c3ee, 0x1b4f72, 0x16a085],
];

/** The colour of a team's `k`-th Fighter (in Fighter order). */
export function teamColour(team: number, k: number): number {
  const shades = TEAM_COLOURS[team] ?? FIGHTER_COLOURS;
  return shades[k % shades.length]!;
}

/** Every Fighter's colour: its team's, shaded by its place among its teammates. */
export function fighterColours(teams: readonly number[]): number[] {
  return teams.map((team, i) => teamColour(team, teams.slice(0, i).filter((t) => t === team).length));
}

/** The steel's emissive while its Primed Blade is on (docs/plans/primed-blade.md), over any Grade tint: a cold blue light every Player can read. */
export const PRIMED_EMISSIVE = 0x2f9fe0;
/** ...and while a wave is on (docs/plans/specials.md, Stage 6): rose, burning toward white. */
export const WAVE_EMISSIVE = 0xf03cb4;

/** The wood's emissive (none): the base its Grade tint (the staff's) moves from. */
const WOOD_EMISSIVE = 0x000000;
const UP = new THREE.Vector3(0, 1, 0);
const STANDARD: Size = { height: 1, thick: 1 };
/** Radius (m) of a joint's sphere on the bare Skeleton. */
const JOINT_RADIUS = 0.055;

/** Bone thickness (radius, metres) by bone; anything unlisted is a limb. */
function boneRadius(a: JointName, b: JointName): number {
  if (a === 'pelvis' && b === 'chest') return 0.13;
  if (a === 'chest' && b === 'head') return 0.045;
  if (b === 'leftToe' || b === 'rightToe') return 0.04;
  return 0.05;
}

/**
 * A Fighter drawn as its Body: the bare Skeleton from primitives (one
 * flat-shaded colour, a cylinder per bone, a sphere per joint), or a skinned
 * model whose bones follow the Skeleton, shown in place of the primitives once
 * it has loaded. Its Weapon is drawn to the Weapon's dimensions (a sword:
 * blade, crossguard, grip and pommel; a polearm: shaft, axe blade, spike and
 * back hook over the Head; a hammer: shaft, iron langets and a forged octagonal head across the tip, flared and bevelled at its faces and banded; a flail: shaft, chain and a spiked
 * ball, the ball's centre on the Head's). It only reads poses.
 */
/** The colour of a blow's flash on the body (`setStrike`): white-hot, a touch warm. */
const HIT_FLASH_COLOUR = new THREE.Color(1, 0.9, 0.78);
/** The colour of a resisted Knockdown's flash (Buckler Rim's): gold. */
const RESISTED_FLASH_COLOUR = new THREE.Color(1, 0.72, 0.12);
/** The flash of a Hit armour's Poise soaked: cold steel-blue, so it reads apart from a Hit that Staggers. */
const SOAK_FLASH_COLOUR = new THREE.Color(0.45, 0.7, 1.25);

export class FighterView {
  readonly root = new THREE.Group();
  private readonly skeleton = new THREE.Group();
  /** The Weapon's meshes and its blood: apart from the body, so a Lost Weapon does not shudder with it (`setStrike`). */
  private readonly armory = new THREE.Group();
  /** The Weapon was last drawn lost (`DrawnPose.lost`): flying off or lying, not in the hand. */
  private lost = false;
  private model: BodyModel | undefined;
  /** The model in pieces (Dismemberment), kept for as long as it is asked for the same cut: scrubbing over a Death cuts it once. */
  private cut: { readonly body: BodyCut; readonly of: Pieces; readonly size: Size } | undefined;
  /** Whether the body is drawn at all (`bodyVisible`), and whether the model was last drawn in pieces. */
  private bodyOn = true;
  private inPieces = false;
  /**
   * How much of it shows (`setFade`): the whole view (`view`: the Weapon and shield read it) and the body (`body`: the view's share
   * times its own, so the body can fade alone). Its materials read them once it has first faded (`fading`).
   */
  private readonly fade = { view: { value: 1 }, body: { value: 1 } };
  private fading = false;
  private readonly built: SkeletonTuning;
  private readonly bones: { mesh: THREE.Mesh; a: JointName; b: JointName }[] = [];
  /** A severed bone's far half on the bare Skeleton (its stump to its second joint), one per severed bone, made as needed. */
  private readonly stubs: THREE.Mesh[] = [];
  /** The flesh on each cut end of the bare Skeleton, two per severed bone, made as needed, sharing `fleshMaterial`. */
  private readonly caps: THREE.Mesh[] = [];
  private flesh: THREE.MeshLambertMaterial | undefined;
  private readonly primitive: { readonly material: THREE.Material; readonly cylinder: THREE.BufferGeometry };
  private readonly joints = new Map<JointName, THREE.Mesh>();
  private readonly head: THREE.Mesh;
  private readonly headRadius: number;
  private readonly sword: SwordMeshes;
  private readonly offSword: SwordMeshes;
  private readonly polearm: PolearmMeshes;
  private readonly hammer: HammerMeshes;
  private readonly staff: StaffMeshes;
  private readonly dagger: CurvedMeshes;
  /** The Twin Swords' scimitars: one in each hand. */
  private readonly scimitar: CurvedMeshes;
  private readonly offScimitar: CurvedMeshes;
  private readonly flail: FlailMeshes;
  /** A Weapon's shield (`WeaponTuning.shield`), drawn with whatever Weapon has one; its face is painted in the Fighter's colour. */
  private readonly shield: ShieldMeshes;
  /** Blood on the Weapon (`setBlood`): one mesh per mark, made as needed, sharing `bloodMaterial`. */
  private readonly bloodMeshes: THREE.Mesh[] = [];
  /** Made with the first mark (so a view that never bloodies draws no smear texture). */
  private bloodMaterial: THREE.MeshLambertMaterial | undefined;
  private readonly shapes: { readonly box: THREE.BufferGeometry; readonly point: THREE.BufferGeometry; readonly cone: THREE.BufferGeometry };
  private blood: readonly BladeMark[] = [];
  /** Blood on the body (`setWounds`), drawn by the body's own materials, which all read `woundUniforms`. */
  private wounds: readonly BodyMark[] = [];
  private readonly woundUniforms = bodyBloodUniforms();
  /** The frames of the pose the model is built in: where its shader sees its vertices. */
  private readonly rest: Record<BodyBone, BoneFrame>;
  /** The geometries and materials the primitives share (made in the constructor). */
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;
  /** The Weapon's Grade (`setGrade`), its materials (tinted by it) and whether the Weapon drawn is the staff, whose wood is tinted too. */
  private grade: Grade = 1;
  private readonly steel: THREE.MeshLambertMaterial;
  private readonly wood: THREE.MeshLambertMaterial;
  private staffLook = false;
  /** How many enchantments the Weapon holds (`setEnchants`), which deepen its tint, and their motes' styles round its blade, at `enchantSeconds`. */
  private enchants = 0;
  private enchantStyles: readonly MoteStyle[] = [];
  private enchantSeconds = 0;
  private readonly motes = new EnchantMotes();
  /** Whether its Primed Blade is drawn on. */
  private steelLight: number | null = null;
  /** The steel's glint (`steelGlintPatch`), lit from the motes' glint each `update`. */
  private readonly glint = glintUniforms();
  /** Resolves once its Body is drawn as it will stay: its model in (or failed to load), or at once for the bare Skeleton. */
  readonly ready: Promise<void>;

  constructor(colour: number, tuning: TuningData, wears: Body = defaultBody()) {
    const body = new THREE.MeshLambertMaterial({ color: colour, flatShading: true });
    const steel = bladeSteel();
    this.steel = steel;
    patchShader(steel, 'enchantGlint', steelGlintPatch(this.glint));
    const dark = new THREE.MeshLambertMaterial({ color: 0x3a2a1a, flatShading: true });
    const wood = new THREE.MeshLambertMaterial({ color: 0x7a5230, flatShading: true });
    this.wood = wood;
    const cylinder = new THREE.CylinderGeometry(1, 1, 1, 8);
    const sphere = new THREE.SphereGeometry(1, 10, 8);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cone = new THREE.ConeGeometry(1, 1, 8);
    // A four-sided pyramid whose base is the unit box's end face, so a sword's point meets its blade flush.
    const point = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, false, Math.PI / 4);
    this.shapes = { box, point, cone };
    this.primitive = { material: body, cylinder };
    this.owned.push(body, steel, dark, wood, cylinder, sphere, box, cone, point);
    bodyBloodShader(body, this.woundUniforms);
    this.rest = restFrames(tuning.skeleton);

    for (const [a, b] of BONES) {
      const mesh = new THREE.Mesh(cylinder, body);
      mesh.userData.radius = boneRadius(a, b);
      this.bones.push({ mesh, a, b });
      this.skeleton.add(mesh);
    }
    for (const name of JOINT_NAMES) {
      if (name === 'head' || name === 'chest' || name === 'pelvis') continue;
      const mesh = new THREE.Mesh(sphere, body);
      mesh.scale.setScalar(JOINT_RADIUS);
      this.joints.set(name, mesh);
      this.skeleton.add(mesh);
    }
    this.head = new THREE.Mesh(sphere, body);
    this.headRadius = tuning.skeleton.headRadius;
    this.built = tuning.skeleton;
    this.head.scale.setScalar(this.headRadius);
    this.skeleton.add(this.head);
    this.root.add(this.skeleton);
    this.ready = Promise.resolve();
    if (wears !== 'skeleton') {
      // Until it loads (or if it cannot), the Fighter is drawn as its Skeleton.
      this.ready = loadBodyModel(wears, colour, tuning.skeleton).then(
        (model) => {
          if (this.disposed) return;
          this.model = model;
          model.root.traverse((o) => {
            if (o instanceof THREE.SkinnedMesh) bodyBloodShader(o.material as THREE.Material, this.woundUniforms);
          });
          model.root.visible = this.bodyOn;
          this.skeleton.visible = false;
          this.root.add(model.root);
        },
        (e: unknown) => console.error(`Could not load the ${wears} Body model`, e),
      );
    }

    this.sword = {
      group: new THREE.Group(),
      blade: new THREE.Mesh(box, steel),
      point: new THREE.Mesh(point, steel),
      crossguard: new THREE.Mesh(box, dark),
      grip: new THREE.Mesh(cylinder, dark),
      pommel: new THREE.Mesh(sphere, steel),
    };
    this.sword.group.add(this.sword.blade, this.sword.point, this.sword.crossguard, this.sword.grip, this.sword.pommel);
    // A dual Weapon's (the Twin Swords') second sword, in the left hand.
    this.offSword = {
      group: new THREE.Group(),
      blade: new THREE.Mesh(box, steel),
      point: new THREE.Mesh(point, steel),
      crossguard: new THREE.Mesh(box, dark),
      grip: new THREE.Mesh(cylinder, dark),
      pommel: new THREE.Mesh(sphere, steel),
    };
    this.offSword.group.add(this.offSword.blade, this.offSword.point, this.offSword.crossguard, this.offSword.grip, this.offSword.pommel);
    this.polearm = {
      group: new THREE.Group(),
      shaft: new THREE.Mesh(cylinder, wood),
      axe: new THREE.Mesh(box, steel),
      hook: new THREE.Mesh(box, steel),
      spike: new THREE.Mesh(cone, steel),
    };
    this.polearm.group.add(this.polearm.shaft, this.polearm.axe, this.polearm.hook, this.polearm.spike);
    const sledgeBands = sledgeBandsGeometry();
    this.owned.push(sledgeBands, { dispose: () => this.hammer.head.geometry.dispose() });
    this.hammer = {
      group: new THREE.Group(),
      shaft: new THREE.Mesh(cylinder, wood),
      // Built for the Weapon's Head on the first `update` that draws a hammer (`placeHammer`).
      head: new THREE.Mesh(new THREE.BufferGeometry(), steel),
      headFor: -1,
      bands: new THREE.Mesh(sledgeBands, dark),
      collar: new THREE.Mesh(cylinder, dark),
    };
    this.hammer.group.add(this.hammer.shaft, this.hammer.head, this.hammer.bands, this.hammer.collar);
    this.staff = {
      group: new THREE.Group(),
      shaft: new THREE.Mesh(cylinder, wood),
      buttCap: new THREE.Mesh(cylinder, dark),
      tipCap: new THREE.Mesh(cylinder, dark),
    };
    this.staff.group.add(this.staff.shaft, this.staff.buttCap, this.staff.tipCap);
    const curved = (c: CurvedBlade): CurvedMeshes => {
      const m = {
        group: new THREE.Group(),
        blade: Array.from({ length: c.segments }, (_, i) => new THREE.Mesh(i === c.segments - 1 ? point : box, steel)),
        guard: new THREE.Mesh(box, dark),
        grip: new THREE.Mesh(cylinder, dark),
        pommel: new THREE.Mesh(sphere, steel),
      };
      m.group.add(...m.blade, m.guard, m.grip, m.pommel);
      return m;
    };
    this.dagger = curved(DAGGER);
    this.scimitar = curved(SCIMITAR);
    this.offScimitar = curved(SCIMITAR);
    // Drawn at 240 lines the links are a few pixels each and the ball a dozen across: the chain is one instanced draw and the ball
    // and its spikes one merged mesh, so a flail is four draws (shaft, cap, chain, ball), not two dozen.
    const link = new THREE.TorusGeometry(1, 0.28, 4, 6);
    const spikedBall = spikedBallGeometry();
    this.owned.push(link, spikedBall);
    const links = new THREE.InstancedMesh(link, dark, FLAIL_LINKS);
    // Its bounding sphere is worked out once from where the links first were; they move every frame, so it is never culled.
    links.frustumCulled = false;
    this.flail = {
      group: new THREE.Group(),
      shaft: new THREE.Mesh(cylinder, wood),
      cap: new THREE.Mesh(cylinder, dark),
      links,
      ball: new THREE.Mesh(spikedBall, steel),
    };
    this.flail.group.add(this.flail.shaft, this.flail.cap, this.flail.links, this.flail.ball);
    const paint = new THREE.MeshLambertMaterial({ color: colour, flatShading: true });
    const disc = new THREE.CylinderGeometry(1, 1, 1, 24);
    const rim = new THREE.TorusGeometry(1, SHIELD_RIM, 4, 24);
    // The torus lies round z; the shield's own frame faces along y, as the disc's axis does.
    rim.rotateX(Math.PI / 2);
    this.owned.push(paint, disc, rim);
    this.shield = { group: new THREE.Group(), face: new THREE.Mesh(disc, paint), rim: new THREE.Mesh(rim, dark), boss: new THREE.Mesh(sphere, steel) };
    this.shield.group.add(this.shield.face, this.shield.rim, this.shield.boss);
    // The motes' and the trail's positions are the world's (they stay where they were shed), though they hang off the root for its visibility.
    this.root.add(this.motes.points, this.motes.trail);
    this.owned.push(this.motes);
    this.root.add(this.armory);
    this.armory.add(this.sword.group, this.offSword.group, this.polearm.group, this.hammer.group, this.staff.group, this.dagger.group, this.scimitar.group, this.offScimitar.group, this.flail.group, this.shield.group);
  }

  /** Free what this view made: the primitives' geometries and materials, a loaded model's own materials (its geometry and textures are the shared template's), and its pieces. */
  dispose(): void {
    this.disposed = true;
    for (const o of this.owned) o.dispose();
    this.cut?.body.dispose();
    this.model?.root.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) (o.material as THREE.Material).dispose();
    });
  }

  /** The blood on its Weapon (`BladeBlood`), drawn from the next `update` on: none, a clean Weapon. */
  setBlood(marks: readonly BladeMark[]): void {
    this.blood = marks;
  }

  /** The blood on its body (`BodyBlood`), drawn from the next `update` on: none, a clean body. */
  setWounds(marks: readonly BodyMark[]): void {
    this.wounds = marks;
  }

  /** Draw the body (Skeleton or model) at all; off leaves only the Weapon, e.g. for a picture of it. */
  set bodyVisible(on: boolean) {
    this.bodyOn = on;
    this.skeleton.visible = on && !this.model;
    if (this.model) this.model.root.visible = on && !this.inPieces;
    if (this.cut) this.cut.body.root.visible = on && this.inPieces;
  }

  /**
   * A blow's look on the body (`strike.ts`): a flash of `look.flash` (0: none, gold for a resisted Knockdown, else white-hot) over the whole body, and the model, Weapon and all,
   * drawn `look.offset` off its place (the shudder), but for a Weapon that is lost. Drawing only: it never moves the Fighter.
   */
  setStrike(look: StrikeLook): void {
    const c = look.gold ? RESISTED_FLASH_COLOUR : look.soaked ? SOAK_FLASH_COLOUR : HIT_FLASH_COLOUR;
    this.woundUniforms.uHitFlash.value.setRGB(c.r * look.flash, c.g * look.flash, c.b * look.flash);
    this.root.position.set(look.offset.x, look.offset.y, look.offset.z);
    if (this.lost) this.armory.position.copy(this.root.position).negate();
    else this.armory.position.set(0, 0, 0);
  }

  /**
   * How much of it shows, 0 (none) to 1 (all): between them it is dithered (`dither.ts`), crossfading with a Soldier's impostor.
   * `body`: how much of its body shows besides (the player's own with the camera close in): the Weapon and shield stay as `fade` has them.
   */
  setFade(fade: number, body = 1): void {
    if (fade >= 1 && body >= 1 && !this.fading) return;
    this.fade.view.value = fade;
    this.fade.body.value = fade * body;
    this.fading = true;
    this.ditherAll();
  }

  /** Have every material read its fade (`setFade`), the body's first, any made since included (a model loaded, a body cut). */
  private ditherAll(): void {
    for (const part of [this.skeleton, this.model?.root, this.cut?.body.root]) if (part) ditherMaterials(part, this.fade.body);
    ditherMaterials(this.root, this.fade.view);
  }

  /** Tint the Weapon as Grade `g` (steel's glow, and the staff's wood): from the next `update` too, as the look drawn may change. Cheap: nothing is allocated. */
  setGrade(g: Grade): void {
    if (g === this.grade) return;
    this.grade = g;
    this.tint();
  }

  /**
   * Draw the Weapon holding enchantments of `styles` (docs/plans/delver.md, "Enchanting Weapons"; `wieldedStyles`): a violet engraving on its steel (one pattern
   * per enchantment, over its Grade tint), and motes round its blade in each enchantment's style, both growing with the count, their drift at `seconds`.
   * From the next `update`. Cheap: nothing is allocated.
   */
  setEnchants(styles: readonly MoteStyle[], seconds: number): void {
    this.enchantSeconds = seconds;
    this.enchantStyles = styles;
    const count = styles.length;
    if (count === this.enchants) return;
    const was = this.enchants;
    this.enchants = count;
    this.engrave(was);
    this.tint();
  }

  /** Engrave the steel with the pattern of `this.enchants` (none: bare), lit by the same map so the engraving shows on its shadowed faces too. */
  private engrave(was: number): void {
    const level = Math.min(MAX_DRAWN_ENCHANTS, this.enchants);
    const map = level > 0 ? enchantTextures()[level - 1]! : null;
    this.steel.map = this.steel.emissiveMap = map;
    // A material compiles with or without a map: only crossing between none and some needs it again.
    if ((Math.min(MAX_DRAWN_ENCHANTS, was) > 0) !== (level > 0)) this.steel.needsUpdate = true;
  }

  private tint(): void {
    this.steel.emissive.setHex(this.steelLight ?? gradeTint(STEEL_EMISSIVE, this.grade));
    this.wood.emissive.setHex(this.staffLook ? enchantTint(gradeTint(WOOD_EMISSIVE, this.grade), this.enchants) : WOOD_EMISSIVE);
  }

  /**
   * Draw a solved pose, holding `weapon` (the Fighter's Weapon from Tuning Data, at the Fighter's Size when it has one), in a body
   * `size` tall and thick (default: the standard body): limbs, joints and the head are drawn that much thicker.
   * `pieces`: its Death Ragdoll is in pieces (Dismemberment, `drawnPose`). On the bare Skeleton each severed bone is drawn
   * as its two halves, joint to cut end, with flesh on each cut end; a model's mesh is cut where the bones are (`BodyCut`),
   * once per Death, and each piece follows its own pose.
   */
  update(pose: SkeletonPose, weapon: WeaponTuning, size: Size = STANDARD, pieces?: Pieces): void {
    const p = pose.joints;
    let cut = 0;
    for (const { mesh, a, b } of this.bones) {
      const radius = (mesh.userData.radius as number) * size.thick;
      const stump = pieces?.stumps.find((s) => s.bone[0] === a && s.bone[1] === b);
      if (!stump) {
        placeCylinder(mesh, p[a], p[b], radius);
        continue;
      }
      placeCylinder(mesh, p[a], stump.ends[0], radius);
      placeCylinder(this.stub(cut), stump.ends[1], p[b], radius);
      placeCap(this.cap(2 * cut), p[a], stump.ends[0], radius);
      placeCap(this.cap(2 * cut + 1), p[b], stump.ends[1], radius);
      cut++;
    }
    for (let k = 0; k < this.stubs.length; k++) this.stubs[k]!.visible = k < cut;
    for (let k = 0; k < this.caps.length; k++) this.caps[k]!.visible = k < 2 * cut;
    for (const [name, mesh] of this.joints) {
      mesh.position.set(p[name].x, p[name].y, p[name].z);
      // No wider than the body is tall, so a short wide Fighter's ankles stay above the floor.
      mesh.scale.setScalar(JOINT_RADIUS * Math.min(size.thick, size.height));
    }
    this.head.position.set(p.head.x, p.head.y, p.head.z);
    this.head.scale.setScalar(this.headRadius * size.height);
    if (this.model) {
      const cut = pieces && pieces.severed.length > 0 ? this.cutBody(this.model, pieces, size) : undefined;
      this.inPieces = cut !== undefined;
      if (this.cut) this.cut.body.root.visible = this.bodyOn && this.inPieces;
      this.model.root.visible = this.bodyOn && !this.inPieces;
      if (cut) cut.pose(pieces!, pose.blade, size);
      else this.model.rig.pose(p, pose.blade, size, pose.offBlade, (pose as DrawnPose).look);
    }
    if ((weapon.look === 'staff') !== this.staffLook) {
      this.staffLook = !this.staffLook;
      this.tint();
    }
    const light = (pose as DrawnPose).steelLight ?? null;
    if (light !== this.steelLight) {
      this.steelLight = light;
      this.tint();
    }
    // Its Weapon where it flies or lies, if it is lost: the same meshes, so it keeps its Grade, its enchantments and its blood.
    const lost = (pose as DrawnPose).lost;
    this.lost = lost !== undefined;
    const armed = lost !== undefined || (pose as DrawnPose).weaponless !== true;
    const { blade: held, offBlade } = lost ?? pose;
    const { flail, shield } = lost ?? (pose as DrawnPose);
    this.sword.group.visible = armed && weapon.look === 'sword';
    this.polearm.group.visible = armed && weapon.look === 'polearm';
    this.hammer.group.visible = armed && weapon.look === 'hammer';
    this.staff.group.visible = armed && weapon.look === 'staff';
    this.dagger.group.visible = armed && weapon.look === 'dagger';
    this.scimitar.group.visible = armed && weapon.look === 'scimitar';
    this.flail.group.visible = armed && weapon.look === 'flail';
    if (weapon.look === 'polearm') placePolearm(this.polearm, held, weapon);
    else if (weapon.look === 'hammer') placeHammer(this.hammer, held, weapon);
    else if (weapon.look === 'staff') placeStaff(this.staff, held, weapon);
    else if (weapon.look === 'dagger') placeCurved(this.dagger, DAGGER, held, weapon);
    else if (weapon.look === 'scimitar') placeCurved(this.scimitar, SCIMITAR, held, weapon);
    else if (weapon.look === 'flail') placeFlail(this.flail, held, weapon, flail);
    else placeSword(this.sword, held, weapon);
    this.shield.group.visible = armed && weapon.shield !== undefined;
    if (weapon.shield) placeShield(this.shield, shield ?? shieldFrame(p, weapon.shield));
    this.offSword.group.visible = armed && weapon.look === 'sword' && offBlade !== undefined;
    if (this.offSword.group.visible) placeSword(this.offSword, offBlade!, weapon);
    this.offScimitar.group.visible = armed && weapon.look === 'scimitar' && offBlade !== undefined;
    if (this.offScimitar.group.visible) placeCurved(this.offScimitar, SCIMITAR, offBlade!, weapon);
    if (armed) this.placeBlood(held, weapon, flail);
    else for (const mesh of this.bloodMeshes) mesh.visible = false;
    this.motes.update(this.fade.view.value < 1 ? NO_STYLES : this.enchantStyles, held.hilt, held.tip, this.enchantSeconds, lost ? STILL : this.root.position);
    const { hilt, tip } = held;
    const at = lost ? STILL : this.root.position;
    this.glint.uGlintHilt.value.set(hilt.x + at.x, hilt.y + at.y, hilt.z + at.z);
    this.glint.uGlintAxis.value.set(tip.x - hilt.x, tip.y - hilt.y, tip.z - hilt.z);
    this.glint.uGlintAt.value = this.motes.glint.on ? this.motes.glint.along : -10;
    this.glint.uGlintColour.value.copy(this.motes.glintColour);
    this.glint.uGlowColour.value.copy(this.motes.glowColour);
    // The shader bloodies a model's skin where it stands before its bones move it (the rest pose; in pieces, the pose it was
    // cut in), and the bare Skeleton's primitives where they are drawn.
    if (this.wounds.length === 0) this.woundUniforms.uBloodCount.value = 0;
    else if (!this.model) setBodyBlood(this.woundUniforms, this.wounds, boneFrames(p), size);
    else if (this.inPieces) setBodyBlood(this.woundUniforms, this.wounds, boneFrames(pieces!.fellIn.joints), size);
    else setBodyBlood(this.woundUniforms, this.wounds, this.rest);
  }

  /** The model cut into `pieces`: the one already made, if it is of the same cut (the same bones, cut at the same places of the same pose). */
  private cutBody(model: BodyModel, pieces: Pieces, size: Size): BodyCut {
    if (this.cut && this.cut.size.height === size.height && this.cut.size.thick === size.thick && sameCut(this.cut.of, pieces)) return this.cut.body;
    if (this.cut) {
      this.root.remove(this.cut.body.root);
      this.cut.body.dispose();
    }
    const body = new BodyCut(model, this.built, pieces, size, this.fleshOf());
    this.cut = { body, of: pieces, size };
    this.root.add(body.root);
    // Faded with the rest of the view, if it is fading.
    if (this.fading) this.ditherAll();
    return body;
  }

  /** The view's flesh material, made the first time something is cut. */
  private fleshOf(): THREE.MeshLambertMaterial {
    if (!this.flesh) {
      this.flesh = fleshMaterial();
      this.owned.push(this.flesh);
    }
    return this.flesh;
  }

  /** The `k`-th severed bone's far half on the bare Skeleton, made the first time it is needed. */
  private stub(k: number): THREE.Mesh {
    while (this.stubs.length <= k) {
      const mesh = new THREE.Mesh(this.primitive.cylinder, this.primitive.material);
      this.stubs.push(mesh);
      this.skeleton.add(mesh);
    }
    return this.stubs[k]!;
  }

  /** The `k`-th cut end's flesh on the bare Skeleton, made the first time it is needed. */
  private cap(k: number): THREE.Mesh {
    if (this.caps.length > k) return this.caps[k]!;
    while (this.caps.length <= k) {
      const mesh = new THREE.Mesh(this.primitive.cylinder, this.fleshOf());
      this.caps.push(mesh);
      this.skeleton.add(mesh);
    }
    // Faded with the rest of the view, if it is fading.
    if (this.fading) this.ditherAll();
    return this.caps[k]!;
  }

  /** Lay each blood mark on the striking part nearest where it struck. */
  private placeBlood(b: BladeTransform, w: WeaponTuning, chain?: FlailChain): void {
    const marks = this.blood;
    const n = Math.min(marks.length, MAX_MARKS);
    if (n > 0 && !this.bloodMaterial) {
      this.bloodMaterial = bladeBloodMaterial();
      this.owned.push(this.bloodMaterial);
      // Faded with the rest of the view, if it is fading.
      if (this.fading) this.ditherAll();
    }
    while (this.bloodMeshes.length < n) {
      const mesh = new THREE.Mesh(this.shapes.box, this.bloodMaterial);
      this.bloodMeshes.push(mesh);
      this.armory.add(mesh);
    }
    for (let k = 0; k < this.bloodMeshes.length; k++) this.bloodMeshes[k]!.visible = k < n;
    if (n === 0) return;
    const len = weaponFrame(b);
    for (let k = 0; k < n; k++) {
      const m = marks[k]!;
      const mesh = this.bloodMeshes[k]!;
      // Each a hair proud of the last, so overlapping marks do not fight.
      const proud = 1.06 + k * 0.012;
      const at = m.t * len;
      // Mirrored by its look, so the one smear does not repeat.
      const flipX = m.look < 0.5 ? -1 : 1;
      const flipY = (m.look * 4) % 1 < 0.5 ? -1 : 1;
      if (w.look === 'flail') {
        const r = flailBallRadius(w);
        const end = shaftLength(w, len);
        mesh.geometry = this.shapes.box;
        if (at < end) {
          // A shaft contact: a smear round the shaft where it struck.
          const l = Math.min(end, markLength(m));
          placeInFrame(mesh, clampCentre(at, 0, end, l), 0, [0.022 * proud * flipX, l * flipY, 0.022 * proud]);
        } else {
          // On the ball: a patch on its leading face, moved round it by its look; it rides the ball where it is drawn.
          const l = r * (0.5 + 0.6 * m.strength);
          placeInFrame(mesh, len - w.head / 2 + (m.look - 0.5) * r, r * 0.92 * proud, [l * flipX, l * flipY, r * 0.25]);
          if (chain) {
            // Carried from the rigid ball to the drawn one and turned with it, as `placeFlail` turns the ball and its spikes.
            const rigid = rigidBall(b, w);
            const last = chain.links[chain.links.length - 1] ?? shaftEnd(b, w);
            chainDir.set(chain.ball.x - last.x, chain.ball.y - last.y, chain.ball.z - last.z);
            if (chainDir.lengthSq() < 1e-12) chainDir.copy(yAxis);
            ballTurn.setFromUnitVectors(yAxis, chainDir.normalize());
            mesh.position.sub(tmpA.set(rigid.x, rigid.y, rigid.z)).applyQuaternion(ballTurn).add(tmpB.set(chain.ball.x, chain.ball.y, chain.ball.z));
            mesh.quaternion.premultiply(ballTurn);
          }
        }
      } else if (w.look === 'staff') {
        // A smear round the shaft where it struck.
        const l = Math.min(len + w.gripLength, markLength(m));
        mesh.geometry = this.shapes.box;
        placeInFrame(mesh, clampCentre(at, -w.gripLength, len, l), 0, [0.026 * proud * flipX, l * flipY, 0.026 * proud]);
      } else if (w.look === 'dagger' || w.look === 'scimitar') {
        // On the curved blade: a smear at `at`, bent out with it and tilted along it.
        const c = w.look === 'dagger' ? DAGGER : SCIMITAR;
        const reach = Math.max(len - c.guard, 0.01);
        const l = Math.min(reach * 0.5, markLength(m));
        const centre = clampCentre(at, c.guard, len, l);
        mesh.geometry = this.shapes.box;
        placeInFrame(mesh, centre, curvedBend(c, len, centre), [(c.thickness + 0.001) * proud * flipX, l * flipY, curvedWidth(c, len, centre) * 1.02]);
        mesh.quaternion.multiply(curvedTilt.setFromAxisAngle(tiltAxis, curvedSlope(c, len, centre)));
      } else if (w.look === 'hammer') {
        const head = Math.max(w.head, 0.05);
        const l = head * (0.45 + 0.55 * m.strength);
        mesh.geometry = this.shapes.box;
        placeInFrame(mesh, clampCentre(at, len - head, len, l), 0, [head * 0.85 * proud * flipX, l * flipY, head * 2.4 * 1.02]);
      } else if (w.look === 'polearm') {
        const spike = Math.min(0.18, w.head * 0.5);
        const axe = Math.max(w.head - spike, 0.05) * 0.8;
        if (at > len - spike) {
          mesh.geometry = this.shapes.cone;
          placeInFrame(mesh, len - spike / 2, 0, [0.02 * proud * flipX, spike * 1.02, 0.02 * proud]);
        } else {
          const l = Math.min(axe, markLength(m));
          const axeStart = len - spike - axe;
          mesh.geometry = this.shapes.box;
          placeInFrame(mesh, clampCentre(at, axeStart, axeStart + axe, l), 0.09, [0.01 * proud * flipX, l * flipY, 0.16 * 1.02]);
        }
      } else {
        const reach = Math.max(len - GUARD, 0.01);
        const point = Math.min(SWORD_POINT, reach * 0.5);
        const blade = reach - point;
        if (at > GUARD + blade + point * 0.4) {
          mesh.geometry = this.shapes.point;
          placeInFrame(mesh, GUARD + blade + point / 2, 0, [0.012 * proud * flipX, point * 1.01, 0.045 * 1.02]);
        } else {
          const l = Math.min(blade, markLength(m));
          mesh.geometry = this.shapes.box;
          placeInFrame(mesh, clampCentre(at, GUARD, GUARD + blade, l), 0, [0.012 * proud * flipX, l * flipY, 0.045 * 1.02]);
        }
      }
    }
  }
}

/** How long a blood mark runs along a blade (m): longer the bloodier, and varied by its look. */
const markLength = (m: BladeMark): number => (0.08 + 0.14 * m.strength) * (0.75 + 0.5 * m.look);

/** The centre nearest `at` for a mark `length` long that stays within [from, to] (centred on it if it is longer). */
function clampCentre(at: number, from: number, to: number, length: number): number {
  if (length >= to - from) return (from + to) / 2;
  return Math.min(to - length / 2, Math.max(from + length / 2, at));
}

/** The smear drawn on a bloody Weapon: made once, shared by every view's blood material. */
let smear: THREE.Texture | undefined;

/**
 * A blade's blood smear, greyscale with ragged alpha (the material tints it): a smeared patch across the whole width (it is
 * mapped across the blade's face, so nothing pokes past the edges), runs streaking from it towards one end, and flecks.
 */
function smearTexture(): THREE.Texture {
  if (smear) return smear;
  const W = 64;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  // A fixed seed: every smear is the same picture (mirrored per mark).
  let seed = 7;
  const rand = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const shade = (): string => `rgb(${Math.round(195 + 60 * rand())},${Math.round(195 + 60 * rand())},${Math.round(195 + 60 * rand())})`;
  const blob = (x: number, y: number, r: number): void => {
    g.fillStyle = shade();
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  for (let k = 0; k < 70; k++) blob(rand() * W, 70 + rand() * 120, 6 + rand() * 14);
  for (let k = 0; k < 7; k++) {
    // A run, thinning as it goes.
    const x = 4 + rand() * (W - 8);
    const from = 120 + rand() * 60;
    const to = Math.min(H - 4, from + 40 + rand() * 80);
    const width = 2 + rand() * 4;
    for (let y = from; y < to; y += 2) blob(x + Math.sin(y * 0.05) * 1.5, y, (width * (to - y)) / (to - from) + 0.8);
  }
  for (let k = 0; k < 40; k++) blob(rand() * W, 20 + rand() * (H - 40), 1 + rand() * 2.5);
  smear = new THREE.CanvasTexture(c);
  smear.colorSpace = THREE.SRGBColorSpace;
  smear.anisotropy = 4;
  return smear;
}

/** A view's blood material (its own, so its Fighter's dither fade reaches it; the texture is shared). */
export function bladeBloodMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({
    color: 0xc8141a,
    emissive: 0x4a0000,
    map: smearTexture(),
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

/**
 * The flesh of a cut (Dismemberment): dark red, a little emissive so it reads in shadow, like the blood on a blade
 * (`bladeBloodMaterial`) but darker and without its smear. A view's own, so its Fighter's dither fade reaches it.
 */
export function fleshMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({ color: 0x8e0e14, emissive: 0x3a0000, flatShading: true });
}

interface ShieldMeshes {
  readonly group: THREE.Group;
  readonly face: THREE.Mesh;
  readonly rim: THREE.Mesh;
  readonly boss: THREE.Mesh;
}

/** The rim's tube, as a share of the shield's radius. */
const SHIELD_RIM = 0.06;
const shieldTurn = new THREE.Quaternion();
const shieldNormal = new THREE.Vector3();

/** A round shield on `frame`: a painted disc, an iron rim round it and a steel boss on its face. */
function placeShield(m: ShieldMeshes, frame: ShieldFrame): void {
  const { centre, normal, radius, thickness } = frame;
  m.group.position.set(centre.x, centre.y, centre.z);
  m.group.quaternion.copy(shieldTurn.setFromUnitVectors(UP, shieldNormal.set(normal.x, normal.y, normal.z)));
  m.face.scale.set(radius, thickness, radius);
  m.rim.scale.setScalar(radius);
  m.boss.position.set(0, thickness / 2, 0);
  m.boss.scale.set(radius * 0.25, radius * 0.18, radius * 0.25);
}

interface SwordMeshes {
  readonly group: THREE.Group;
  readonly blade: THREE.Mesh;
  readonly point: THREE.Mesh;
  readonly crossguard: THREE.Mesh;
  readonly grip: THREE.Mesh;
  readonly pommel: THREE.Mesh;
}

/** A curved-blade Weapon's meshes (the dagger, a scimitar). */
interface CurvedMeshes {
  readonly group: THREE.Group;
  /** The curved blade's segments, guard to point; the last is the tapered point. */
  readonly blade: THREE.Mesh[];
  readonly guard: THREE.Mesh;
  readonly grip: THREE.Mesh;
  readonly pommel: THREE.Mesh;
}

interface PolearmMeshes {
  readonly group: THREE.Group;
  readonly shaft: THREE.Mesh;
  readonly axe: THREE.Mesh;
  readonly hook: THREE.Mesh;
  readonly spike: THREE.Mesh;
}

interface StaffMeshes {
  readonly group: THREE.Group;
  readonly shaft: THREE.Mesh;
  /** The iron caps on the butt and on the tip. */
  readonly buttCap: THREE.Mesh;
  readonly tipCap: THREE.Mesh;
}

interface HammerMeshes {
  readonly group: THREE.Group;
  readonly shaft: THREE.Mesh;
  /** The forged head and the steel langets down either side of the shaft from it, one mesh (`sledgeHeadGeometry`). */
  readonly head: THREE.Mesh;
  /** The Head (m) `head`'s geometry was built for: the langets are sized in metres, so a new Head builds it again. */
  headFor: number;
  /** The two iron bands round the head, one mesh (`sledgeBandsGeometry`). */
  readonly bands: THREE.Mesh;
  readonly collar: THREE.Mesh;
}

/**
 * A sledge head's cross-section (frame x, y) as shares of the head's size: at the eye (an octagon of radius 1.02, its flats 0.942 out)
 * the head is the box the blood marks are drawn on, `head * 0.85` thick and `head` tall; the flared faces stand a little proud of it.
 */
const SLEDGE_SECTION: readonly [number, number] = [0.451, 0.531];
/** Where along the head (frame z, as a share of the Head) the body ends, the flare ends and the bevelled face ends. */
const SLEDGE_BODY = 0.78;
const SLEDGE_FLARE = 1.02;
const SLEDGE_FACE = 1.2;

/** An octagonal frustum along z from `z0` to `z1`, its radius going from `r0` to `r1`, flats facing up and to the sides. */
function octagonAlongZ(z0: number, z1: number, r0: number, r1: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, z1 - z0, 8);
  g.rotateY(Math.PI / 8);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, (z0 + z1) / 2);
  return g;
}

/** Merge `parts` into one flat-shaded geometry, the octagons (`sectioned`) scaled to the head's cross-section first. */
function mergedSledge(sectioned: THREE.BufferGeometry[], what: string, rest: THREE.BufferGeometry[] = []): THREE.BufferGeometry {
  for (const g of sectioned) g.scale(SLEDGE_SECTION[0], SLEDGE_SECTION[1], 1);
  const parts = [...sectioned, ...rest];
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  for (const g of parts) g.dispose();
  if (!merged) throw new Error(`Could not merge the sledge ${what}`);
  merged.computeVertexNormals();
  return merged;
}

/** A langet (m): how far it runs down the shaft below the head as a share of the Head, how far it reaches up into the head, its thickness and width, and how far its centre stands off the shaft's axis (flush on the shaft's flats). */
const LANGET_SHARE = 0.9;
const LANGET_INTO = 0.01;
const LANGET_SIZE: readonly [number, number] = [0.006, 0.026];
const LANGET_SIDE = 0.0235;

/**
 * A sledge hammer's head as one geometry, centred on the head and the Head across (scale it by `head`): a forged octagonal body across
 * the tip, its long axis along the edge, flaring out to a striking face at each end with a bevel round it, and a langet down each flat
 * side of the shaft below it (sized in metres for this `head`, so one draw holds all the hammer's steel). The head fills the box the
 * blood marks are drawn on.
 */
function sledgeHeadGeometry(head: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [octagonAlongZ(-SLEDGE_BODY, 0, 0.94, 1.02), octagonAlongZ(0, SLEDGE_BODY, 1.02, 0.94)];
  for (const side of [1, -1]) {
    const flare = octagonAlongZ(SLEDGE_BODY, SLEDGE_FLARE, 0.94, 1.12);
    const bevel = octagonAlongZ(SLEDGE_FLARE, SLEDGE_FACE, 1.12, 0.88);
    if (side < 0) for (const g of [flare, bevel]) g.rotateY(Math.PI);
    parts.push(flare, bevel);
  }
  // The langets, in the head's units: from LANGET_INTO up inside the head's bottom down to LANGET_SHARE of the Head below it.
  const reach = (LANGET_SHARE * head + LANGET_INTO) / head;
  const langets = [1, -1].map((side) => {
    const g = new THREE.BoxGeometry(LANGET_SIZE[0] / head, reach, LANGET_SIZE[1] / head);
    g.translate((side * LANGET_SIDE) / head, -0.5 + LANGET_INTO / head - reach / 2, 0);
    return g;
  });
  return mergedSledge(parts, 'head', langets);
}

/** The two iron bands round the sledge head where its body meets the flares, a little proud of it (scale it by `head`). */
function sledgeBandsGeometry(): THREE.BufferGeometry {
  const w = 0.09;
  return mergedSledge([octagonAlongZ(SLEDGE_BODY - w - 0.04, SLEDGE_BODY - 0.04, 1.07, 1.07), octagonAlongZ(-SLEDGE_BODY + 0.04, -SLEDGE_BODY + w + 0.04, 1.07, 1.07)], 'bands');
}

interface FlailMeshes {
  readonly group: THREE.Group;
  readonly shaft: THREE.Mesh;
  /** The iron cap on the shaft's end, which the chain hangs from. */
  readonly cap: THREE.Mesh;
  /** One instance per link. */
  readonly links: THREE.InstancedMesh;
  /** The ball with its spikes, one mesh (`spikedBallGeometry`). */
  readonly ball: THREE.Mesh;
}

/** A flail ball's spikes, as directions in the ball's frame: the six faces and the eight corners. */
const FLAIL_SPIKES: readonly (readonly [number, number, number])[] = [
  [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ...[-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z] as const))),
];
/** The ball's radius, and the bottom of a spike (buried a little in it), as shares of the Head's half (`flailBallRadius`). */
const BALL_SHARE = 0.6;
const SPIKE_ROOT = 0.53;
/** A spike's base radius, as a share of the ball's radius. */
const SPIKE_WIDTH = 0.32;

/**
 * The ball and its spikes as one geometry, the Head's half across (scale it by `head / 2`): a low sphere and four-sided spikes, all
 * that shows of either at 240 lines (the ball a dozen pixels across at most, a spike two to four).
 */
function spikedBallGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.SphereGeometry(BALL_SHARE, 8, 6)];
  const along = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  for (const [x, y, z] of FLAIL_SPIKES) {
    along.set(x, y, z).normalize();
    const spike = new THREE.ConeGeometry(BALL_SHARE * SPIKE_WIDTH, 1 - SPIKE_ROOT, 4);
    turn.setFromUnitVectors(UP, along);
    spike.applyQuaternion(turn).translate(along.x * ((1 + SPIKE_ROOT) / 2), along.y * ((1 + SPIKE_ROOT) / 2), along.z * ((1 + SPIKE_ROOT) / 2));
    parts.push(spike);
  }
  const merged = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  for (const g of parts) g.dispose();
  if (!merged) throw new Error('Could not merge the flail ball');
  return merged;
}

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

function placeCylinder(mesh: THREE.Mesh, a: Vec3, b: Vec3, radius: number): void {
  tmpA.set(a.x, a.y, a.z);
  tmpB.set(b.x, b.y, b.z);
  const len = tmpA.distanceTo(tmpB);
  mesh.position.copy(tmpA).add(tmpB).multiplyScalar(0.5);
  mesh.scale.set(radius, Math.max(len, 1e-4), radius);
  if (len > 1e-6) mesh.quaternion.setFromUnitVectors(UP, tmpB.sub(tmpA).divideScalar(len));
}

/** How thick (m) the flesh on a cut end of the bare Skeleton is, and how much wider than its bone. */
const CAP_THICKNESS = 0.012;
const CAP_WIDEN = 1.08;

/** A cut end's flesh: a disc square to the bone from `joint` to the cut end `end`, flush with that end. */
function placeCap(mesh: THREE.Mesh, joint: Vec3, end: Vec3, radius: number): void {
  tmpA.set(end.x - joint.x, end.y - joint.y, end.z - joint.z);
  const len = tmpA.length();
  if (len > 1e-6) tmpA.divideScalar(len);
  else tmpA.copy(UP);
  mesh.quaternion.setFromUnitVectors(UP, tmpA);
  mesh.position.set(end.x, end.y, end.z).addScaledVector(tmpA, -CAP_THICKNESS / 2 + 0.002);
  mesh.scale.set(radius * CAP_WIDEN, CAP_THICKNESS, radius * CAP_WIDEN);
}

const basis = new THREE.Matrix4();
const orientation = new THREE.Quaternion();
const hilt = new THREE.Vector3();
const xAxis = new THREE.Vector3();
const yAxis = new THREE.Vector3();
const zAxis = new THREE.Vector3();

/** The Weapon's frame (y: hand → tip, z: the edge, which leads), into `hilt`, the axes and `orientation`; returns its length. */
function weaponFrame(b: BladeTransform): number {
  hilt.set(b.hilt.x, b.hilt.y, b.hilt.z);
  yAxis.set(b.tip.x - b.hilt.x, b.tip.y - b.hilt.y, b.tip.z - b.hilt.z);
  const len = yAxis.length();
  yAxis.divideScalar(len || 1);
  zAxis.set(b.edge.x, b.edge.y, b.edge.z);
  xAxis.crossVectors(yAxis, zAxis).normalize();
  zAxis.crossVectors(xAxis, yAxis).normalize();
  basis.makeBasis(xAxis, yAxis, zAxis);
  orientation.setFromRotationMatrix(basis);
  return len;
}

/** Place a mesh in the Weapon's frame: centred `along` the axis from the hand and `out` along the edge, scaled `size` (frame x, y, z). */
function placeInFrame(mesh: THREE.Mesh, along: number, out: number, size: readonly [number, number, number]): void {
  mesh.quaternion.copy(orientation);
  mesh.position.copy(hilt).addScaledVector(yAxis, along).addScaledVector(zAxis, out);
  mesh.scale.set(size[0], size[1], size[2]);
}

/** Where the crossguard sits, in front of the sword hand (m). */
const GUARD = 0.07;
/** How long a sword's tapered point is (m). */
const SWORD_POINT = 0.1;

function placeSword(m: SwordMeshes, b: BladeTransform, w: WeaponTuning): void {
  const len = weaponFrame(b);
  // The blade runs from the guard and tapers to a point at the tip.
  const reach = Math.max(len - GUARD, 0.01);
  const point = Math.min(SWORD_POINT, reach * 0.5);
  const blade = reach - point;
  placeInFrame(m.blade, GUARD + blade / 2, 0, [0.012, blade, 0.045]);
  placeInFrame(m.point, GUARD + blade + point / 2, 0, [0.012, point, 0.045]);
  placeInFrame(m.crossguard, GUARD, 0, [0.03, 0.025, 0.18]);
  const grip = w.gripLength + GUARD;
  placeInFrame(m.grip, GUARD - grip / 2, 0, [0.016, grip, 0.016]);
  placeInFrame(m.pommel, -w.gripLength, 0, [0.028, 0.028, 0.028]);
}

/**
 * A curved blade, drawn as `segments` boxes from the guard to the tip, each turned along the curve; the last is the tapered point.
 * `curve` is how far (m) the blade has bent sideways by its tip, bending more toward the point: positive toward the edge side (its edge
 * on the inside of the curve, as a sickle's), negative away from it (the dagger's and a scimitar's, the edge on the outside, the
 * point sweeping back). A few cm, so the drawing stays close to the Blade Sweep, which is straight.
 */
interface CurvedBlade {
  /** Where the guard sits, in front of the hand (m), and its size (frame x, y, z). */
  readonly guard: number;
  readonly guardSize: readonly [number, number, number];
  readonly segments: number;
  readonly curve: number;
  /** The blade's width (m) at the guard, how much of it is gone by the tip, and how late it narrows (1: evenly; higher: near the point). */
  readonly width: number;
  readonly taper: number;
  readonly taperPower: number;
  /** The blade's thickness (m), flat side to flat side. */
  readonly thickness: number;
  /** The pommel's diameter (m). */
  readonly pommel: number;
}

/** The dagger: a short blade that curves back away from its edge, as a scimitar's does, as it tapers evenly to the tip. */
const DAGGER: CurvedBlade = { guard: 0.04, guardSize: [0.026, 0.02, 0.1], segments: 5, curve: -0.03, width: 0.036, taper: 0.85, taperPower: 1, thickness: 0.011, pommel: 0.026 };
/** A scimitar (each of the Twin Swords): a long blade that sweeps back away from its edge, broad until it narrows near the point. */
const SCIMITAR: CurvedBlade = { guard: 0.07, guardSize: [0.03, 0.025, 0.15], segments: 9, curve: -0.08, width: 0.042, taper: 0.8, taperPower: 3, thickness: 0.012, pommel: 0.028 };

const curvedTilt = new THREE.Quaternion();
const tiltAxis = new THREE.Vector3(1, 0, 0);

/** How far along the blade `along` is, from the guard (0) to the tip `len` (1). */
function curvedShare(c: CurvedBlade, len: number, along: number): number {
  return Math.min(1, Math.max(0, (along - c.guard) / Math.max(len - c.guard, 0.01)));
}

/** The blade's sideways offset (m, toward the edge side) at `along` the Weapon: nothing at the guard, `curve` at the tip `len`. */
function curvedBend(c: CurvedBlade, len: number, along: number): number {
  const t = curvedShare(c, len, along);
  return c.curve * t * t;
}

/** The angle (radians) the blade has turned toward the edge side at `along`: the slope of `curvedBend`. */
function curvedSlope(c: CurvedBlade, len: number, along: number): number {
  return Math.atan((2 * c.curve * curvedShare(c, len, along)) / Math.max(len - c.guard, 0.01));
}

/** The blade's width (m) at `along`: broad at the guard, narrowing toward the point. */
function curvedWidth(c: CurvedBlade, len: number, along: number): number {
  return c.width * (1 - c.taper * curvedShare(c, len, along) ** c.taperPower);
}

/** A curved-blade Weapon: the blade from the guard to the tip (`len`), a guard, a grip and a pommel. */
function placeCurved(m: CurvedMeshes, c: CurvedBlade, b: BladeTransform, w: WeaponTuning): void {
  const len = weaponFrame(b);
  const reach = Math.max(len - c.guard, 0.01);
  const seg = reach / c.segments;
  m.blade.forEach((mesh, i) => {
    const centre = c.guard + seg * (i + 0.5);
    const last = i === m.blade.length - 1;
    // Each segment is as wide as the blade at its start; the last one is the point, closing on the tip.
    placeInFrame(mesh, centre, curvedBend(c, len, centre), [c.thickness, seg * 1.12, curvedWidth(c, len, last ? centre - seg / 2 : centre)]);
    mesh.quaternion.multiply(curvedTilt.setFromAxisAngle(tiltAxis, curvedSlope(c, len, centre)));
  });
  placeInFrame(m.guard, c.guard, 0, c.guardSize);
  const grip = w.gripLength + c.guard;
  placeInFrame(m.grip, c.guard - grip / 2, 0, [0.016, grip, 0.016]);
  placeInFrame(m.pommel, -w.gripLength, 0, [c.pommel, c.pommel, c.pommel]);
}

function placePolearm(m: PolearmMeshes, b: BladeTransform, w: WeaponTuning): void {
  const len = weaponFrame(b);
  const spike = Math.min(0.18, w.head * 0.5);
  const shaft = w.gripLength + len - spike;
  placeInFrame(m.shaft, -w.gripLength + shaft / 2, 0, [0.018, shaft, 0.018]);
  placeInFrame(m.spike, len - spike / 2, 0, [0.02, spike, 0.02]);
  // The axe blade leads on the edge side, below the spike; the hook juts out behind it.
  const axe = Math.max(w.head - spike, 0.05) * 0.8;
  const at = len - spike - axe / 2;
  placeInFrame(m.axe, at, 0.09, [0.01, axe, 0.16]);
  placeInFrame(m.hook, at, -0.06, [0.01, 0.04, 0.12]);
}

/** A quarterstaff: one wooden shaft from the butt to the tip, a little thicker than the polearm's, with an iron cap on each end. */
function placeStaff(m: StaffMeshes, b: BladeTransform, w: WeaponTuning): void {
  const len = weaponFrame(b);
  const cap = 0.06;
  placeInFrame(m.shaft, (len - w.gripLength) / 2, 0, [0.022, len + w.gripLength, 0.022]);
  placeInFrame(m.buttCap, -w.gripLength + cap / 2, 0, [0.027, cap, 0.027]);
  placeInFrame(m.tipCap, len - cap / 2, 0, [0.027, cap, 0.027]);
}

function placeHammer(m: HammerMeshes, b: BladeTransform, w: WeaponTuning): void {
  const len = weaponFrame(b);
  // The head is forged steel across the tip, its long axis along the edge (the faces strike); the shaft runs into it, held by a
  // langet down each flat side and an iron collar below them.
  const head = Math.max(w.head, 0.05);
  // The shaft stops in the middle of the head: the head's top is below the tip, so running on to it would poke out through the top.
  const top = len - head / 2;
  placeInFrame(m.shaft, (top - w.gripLength) / 2, 0, [0.02, top + w.gripLength, 0.02]);
  if (m.headFor !== head) {
    m.head.geometry.dispose();
    m.head.geometry = sledgeHeadGeometry(head);
    m.headFor = head;
  }
  placeInFrame(m.head, len - head / 2, 0, [head, head, head]);
  placeInFrame(m.bands, len - head / 2, 0, [head, head, head]);
  placeInFrame(m.collar, len - head - LANGET_SHARE * head - 0.02, 0, [0.026, 0.05, 0.026]);
}

const linkTurn = new THREE.Quaternion();
const linkOrientation = new THREE.Quaternion();
const linkPosition = new THREE.Vector3();
const linkScale = new THREE.Vector3();
const linkMatrix = new THREE.Matrix4();
const chainDir = new THREE.Vector3();
const ballTurn = new THREE.Quaternion();

/**
 * A flail: the shaft from the butt to `length - chain - head` along the Weapon, an iron cap on its end, and the chain and ball from there
 * where `chain` has them (`flailChainOf`, docs/plans/flail.md Stage 3: whirling, on the simulated ball in Release, hanging otherwise).
 * Without one (the Motion Editor, a thumbnail) the chain runs straight on along the Weapon, the ball's centre where the Head's is, as
 * the Simulation has it.
 */
function placeFlail(m: FlailMeshes, b: BladeTransform, w: WeaponTuning, chain?: FlailChain): void {
  const len = weaponFrame(b);
  const end = shaftLength(w, len);
  const r = flailBallRadius(w);
  placeInFrame(m.shaft, (end - w.gripLength) / 2, 0, [0.02, end + w.gripLength, 0.02]);
  placeInFrame(m.cap, end - 0.02, 0, [0.026, 0.06, 0.026]);
  const from = shaftEnd(b, w);
  const reach = reachOf(b, w);
  const drawn = chain ?? { ball: rigidBall(b, w), links: chainLinks(from, rigidBall(b, w), w, reach) };
  // The links from the cap to the ball, each along the chain where it is and turned a quarter from the last, so they read as interlocked.
  const size = Math.max(linkSpacing(reach, w).size, 0.005);
  linkScale.set(size * 0.45, size, size * 0.45);
  for (let k = 0; k < FLAIL_LINKS; k++) {
    const at = drawn.links[k]!;
    const before = k === 0 ? from : drawn.links[k - 1]!;
    const after = k === drawn.links.length - 1 ? drawn.ball : drawn.links[k + 1]!;
    chainDir.set(after.x - before.x, after.y - before.y, after.z - before.z);
    if (chainDir.lengthSq() < 1e-12) chainDir.copy(yAxis);
    chainDir.normalize();
    // A torus lies in its own xy plane: stand it along the chain, then a quarter turn every other link.
    linkOrientation.setFromUnitVectors(yAxis, chainDir).multiply(orientation);
    linkTurn.setFromAxisAngle(chainDir, k % 2 === 0 ? 0 : Math.PI / 2);
    linkOrientation.premultiply(linkTurn);
    linkPosition.set(at.x, at.y, at.z);
    m.links.setMatrixAt(k, linkMatrix.compose(linkPosition, linkOrientation, linkScale));
  }
  m.links.instanceMatrix.needsUpdate = true;
  // The ball and its spikes, turned with the chain's last stretch (so they and its blood ride round with it).
  const last = drawn.links[drawn.links.length - 1] ?? from;
  chainDir.set(drawn.ball.x - last.x, drawn.ball.y - last.y, drawn.ball.z - last.z);
  if (chainDir.lengthSq() < 1e-12) chainDir.copy(yAxis);
  chainDir.normalize();
  ballTurn.setFromUnitVectors(yAxis, chainDir);
  m.ball.quaternion.copy(ballTurn).multiply(orientation);
  m.ball.position.set(drawn.ball.x, drawn.ball.y, drawn.ball.z);
  m.ball.scale.setScalar(r / BALL_SHARE);
}

/** Interpolate two solved poses (render-only smoothing between Ticks). */
export function lerpPose(a: SkeletonPose, b: SkeletonPose, t: number): SkeletonPose {
  const l = (u: Vec3, v: Vec3): Vec3 => ({ x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t, z: u.z + (v.z - u.z) * t });
  const joints = {} as Record<JointName, Vec3>;
  for (const n of JOINT_NAMES) joints[n] = l(a.joints[n], b.joints[n]);
  const blade = (u: BladeTransform, v: BladeTransform): BladeTransform => ({ hilt: l(u.hilt, v.hilt), tip: l(u.tip, v.tip), edge: l(u.edge, v.edge) });
  return { joints, blade: blade(a.blade, b.blade), ...(a.offBlade && b.offBlade && { offBlade: blade(a.offBlade, b.offBlade) }) };
}

const sameVec = (a: Vec3, b: Vec3): boolean => a.x === b.x && a.y === b.y && a.z === b.z;

/** Whether two bodies in pieces are of one cut: the same bones severed at the same places, of the same pose. */
function sameCut(a: Pieces, b: Pieces): boolean {
  if (a === b) return true;
  if (a.severed.length !== b.severed.length) return false;
  for (let k = 0; k < a.severed.length; k++) {
    const [s, t] = [a.severed[k]!, b.severed[k]!];
    if (s.bone[0] !== t.bone[0] || s.bone[1] !== t.bone[1] || s.girth !== t.girth || !sameVec(s.at, t.at) || !sameVec(s.normal, t.normal)) return false;
  }
  return JOINT_NAMES.every((n) => sameVec(a.fellIn.joints[n], b.fellIn.joints[n]));
}

/** A pose as `drawnPose` draws it: a Death Ragdoll in pieces (Dismemberment) has its `pieces`, and how long ago it fell. */
export interface DrawnPose extends SkeletonPose {
  readonly pieces?: Pieces;
  /** With `pieces`: seconds of Duel time since the Death (its stumps gush for a while, `stumpPulses`). */
  readonly since?: number;
  /** A shield drawn somewhere other than on the off forearm (on the back while Sheathed; laid out in a thumbnail). Absent: `shieldFrame` of the joints. */
  readonly shield?: ShieldFrame;
  /** A Weapon drawn as a flail: its loose chain and ball where they are drawn (`flailChainOf`; absent: rigid, as the Simulation has it). */
  readonly flail?: FlailChain;
  /** How far its head is turned toward the enemy it faces (`HeadLooks`), on a Body model (the bare Skeleton's head has no face). Absent: straight ahead. */
  readonly look?: HeadTurn;
  /** The Fighter has no Weapon at all: none is drawn, in hand or in its slot. */
  readonly weaponless?: true;
  /** Its Primed Blade or a wave is on, or an effect runs, with the Weapon in hand: the light in its steel (0xRRGGBB). */
  readonly steelLight?: number;
  /** Its Weapon was struck from its hand (`weaponless` too): where it flies or lies, in place of the hand's. */
  readonly lost?: LostWeaponFrame;
}

/** Each Death Ragdoll pose's pieces, so a body lying still is not taken apart again every frame. */
const piecesCache = new WeakMap<SkeletonPose, Pieces>();

/**
 * The pose to draw for Fighter `i` a share `alpha` of the way from Tick `from` to Tick `to` (the same Duel):
 * its solved Skeletons interpolated, or once it has fallen, its Death Ragdoll at that moment. While it is Sheathed (as of `to`),
 * the Weapon is in its slot on the body, not in the hand (ADR 0017: only drawing moves it there). While it is lost (ADR 0038) it is
 * where it flies or lies (`lost`), also once its Fighter has fallen.
 * `dismember`: a Death whose cut severs bones falls in pieces, and the pose has its `pieces` (pass them on to
 * `FighterView.update`); off (a thumbnail, a Soldier's impostor clip), every Death falls whole.
 * `sway`: moves a standing Fighter's interpolated pose (`BodySways`), before its Weapon is slotted or its chain hung from it.
 */
export function drawnPose(from: SimState, to: SimState, i: number, alpha: number, tuning: TuningData, dismember = false, sway?: (pose: SkeletonPose) => SkeletonPose): DrawnPose {
  const pose = poseWithWeapon(from, to, i, alpha, tuning, dismember, sway);
  const f = to.fighters[i]!;
  if (!weaponless(f)) {
    // A Weapon burns with the wave it charges, and keeps its light as the wave leaves it.
    if (sendingWave(f) || (carriesWave(f) && !f.sheathed)) return { ...pose, steelLight: WAVE_EMISSIVE };
    if (!f.special || f.sheathed || f.death) return pose;
    const effect = effectShown(f, from.tick + (to.tick - from.tick) * alpha, tuning);
    const light = specialOn(f, 'primed', tuning) ? PRIMED_EMISSIVE : effect && effect.strength === 1 ? effectSteel(effect.effect) : null;
    return light === null ? pose : { ...pose, steelLight: light };
  }
  if (!f.lost) return { ...pose, weaponless: true };
  const sized = sizedTuning(tuning, f.size);
  const lost = lostWeaponFrame(f.lost, from.tick + (to.tick - from.tick) * alpha, weaponByName(sized, f.weapon), tuning, arenaOf(arenaTuning(tuning, to.arena), to.arena));
  // (A flail's chain goes with it: none hangs from the slot on the back.)
  const { flail: _, ...rest } = pose;
  return { ...rest, weaponless: true, lost };
}

/** `drawnPose`, its Weapon where it would be if the Fighter had one. */
function poseWithWeapon(from: SimState, to: SimState, i: number, alpha: number, tuning: TuningData, dismember: boolean, sway?: (pose: SkeletonPose) => SkeletonPose): DrawnPose {
  const f = to.fighters[i]!;
  const sized = sizedTuning(tuning, f.size);
  const weapon = weaponByName(sized, f.weapon);
  if (f.death) {
    const ticks = from.tick + (to.tick - from.tick) * alpha - f.death.tick;
    const fellIn = fighterPose(f, tuning);
    const severed = dismember ? severing(fellIn, f.death.blow, sized) : [];
    const fall = ragdollPose(fellIn, f.death, ticks * TICK_SECONDS, weapon, sized, arenaOf(arenaTuning(tuning, to.arena), to.arena), f.sheathed, severed);
    // A flail's ball hangs from the falling Weapon onto the floor, or stays on the back with it.
    const flail = weapon.look !== 'flail' ? undefined : f.sheathed ? sheathedFlail(fall.blade, weapon, fall.joints.chest) : flailChainOf(from, to, i, alpha, tuning, fall);
    // A Sheathed shield stays on the back as it falls; a drawn one is on the falling forearm (`shieldFrame` of its joints).
    const shield = f.sheathed && weapon.shield ? { shield: sheathedShield(fall, weapon.shield) } : {};
    // A dual Weapon's off sword stays in the left hand as it falls, or in its slot.
    const offBlade = weapon.grip !== 'dual' ? undefined : f.sheathed ? sheathedBlade(fall, weapon, true) : offSwordIn(fellIn, fall);
    const off = offBlade && { offBlade };
    // Whole, or still whole before the Death's own Tick.
    if (!fall.stumps) return { ...fall, ...(flail ? { flail } : {}), ...off, ...shield };
    let pieces = piecesCache.get(fall);
    if (!pieces) {
      pieces = piecesOfFall(f.sheathed ? { ...fellIn, blade: sheathedBlade(fellIn, weapon) } : fellIn, fall, severed, sized);
      piecesCache.set(fall, pieces);
    }
    return { ...fall, pieces, since: ticks * TICK_SECONDS, ...(flail ? { flail } : {}), ...off, ...shield };
  }
  const solved = lerpPose(fighterPose(from.fighters[i] ?? f, tuning), fighterPose(f, tuning), alpha);
  const pose = sway ? sway(solved) : solved;
  if (f.sheathed) {
    // Its Weapon (and shield) in its slot.
    const slotted = sheathedPose(pose, weapon);
    return weapon.look === 'flail' ? { ...slotted, flail: sheathedFlail(slotted.blade, weapon, pose.joints.chest) } : slotted;
  }
  if (weapon.look !== 'flail') return pose;
  const flail = flailChainOf(from, to, i, alpha, tuning, pose);
  return flail ? { ...pose, flail } : pose;
}

/** Where a Lost Weapon's own effects are drawn from: it does not shudder with the body. */
const STILL = new THREE.Vector3();
/** No enchantments' motes (a fading Fighter sheds none). */
const NO_STYLES: readonly MoteStyle[] = [];
