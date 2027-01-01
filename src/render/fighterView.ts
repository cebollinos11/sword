import * as THREE from 'three';
import { effectShown, effectSteel } from './effectView';
import { holdTell } from './castView';
import { carriesWave, sendingWave } from './waveView';
import { arenaOf, BONES, fighterPose, JOINT_NAMES, shieldFrame, specialOn, TICK_SECONDS, weaponless, type BladeTransform, type ShieldFrame, type JointName, type SimState, type SkeletonPose, type Vec3 } from '../sim';
import { sizedTuning, weaponByName, type Grade, type Size, type SkeletonTuning, type TuningData, type WeaponTuning } from '../tuning';
import { BodyCut } from './bodyCut';
import { defaultBody, isBloodless, loadBodyModel, type Body, type BodyModel } from './bodyModel';
import { piecesOfFall, severing, type Pieces } from './dismember';
import { ragdollPose } from './ragdoll';
import { lostWeaponFrame, type LostWeaponFrame } from './lostWeapon';
import { offSwordIn, sheathedBlade, sheathedPose, sheathedShield } from './sheathed';
import { chainLinks, FLAIL_LINKS, flailChainOf, linkSpacing, reachOf, rigidBall, sheathedFlail, shaftEnd, shaftLength, type FlailChain } from './flailChain';
import { whiteOutShader, type WhiteOutUniform } from './whiteOut';
import { bladeSteel, STEEL_EMISSIVE } from './steel';
import { EnchantMotes, enchantTextures, enchantTint, glintUniforms, MAX_DRAWN_ENCHANTS, steelGlintPatch, type MoteStyle } from './enchantGlow';
import { patchShader } from './shaderPatch';
import { gradeTint } from './gradeColours';
import { MAX_MARKS, type BladeMark } from './bladeBlood';
import { flailBall, IRON, modelScale, shieldModel, shieldScale, weaponModel, WOOD, type WeaponModel } from './weaponModels';
import type { StrikeLook } from './strike';
import { bodyBloodShader, bodyBloodUniforms, restFrames, setBodyBlood, type BodyMark } from './bodyBlood';
import type { HeadTurn } from './headLook';
import { boneFrames, type BodyBone, type BoneFrame } from './bodyRig';
import { ditherMaterials } from './dither';
import { fighterLightShader } from './fighterLight';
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
/** ...and through a hold's tell, until it reaches out (a Hook and Fling): venom green. */
export const HOOK_EMISSIVE = 0x9be01c;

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
 * it has loaded. Its Weapon is drawn as its low-poly model (`weaponModels.ts`), a flail's chain and ball where they swing. It only reads poses.
 */
/** The colour of a blow's flash on the body (`setStrike`): white-hot, a touch warm. */
const HIT_FLASH_COLOUR = new THREE.Color(1, 0.9, 0.78);
/** The colour of a resisted Knockdown's flash (Buckler Rim's): gold. */
const RESISTED_FLASH_COLOUR = new THREE.Color(1, 0.72, 0.12);
/** The flash of a Hit armour's Poise soaked: cold steel-blue, so it reads apart from a Hit that Staggers. */
const SOAK_FLASH_COLOUR = new THREE.Color(0.45, 0.7, 1.25);
/** The flash of one that ducked a Special: mint, no blow's colour. */
const DUCKED_FLASH_COLOUR = new THREE.Color(0.2, 1.2, 0.75);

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
  /** Its Body never bleeds (`isBloodless`): its cut ends are dry. */
  private readonly bloodless: boolean;
  private readonly primitive: { readonly material: THREE.Material; readonly cylinder: THREE.BufferGeometry };
  private readonly joints = new Map<JointName, THREE.Mesh>();
  private readonly head: THREE.Mesh;
  private readonly headRadius: number;
  /** The Weapon in the sword hand, and a dual Weapon's (the Twin Swords') second in the left. */
  private readonly held: HeldMeshes;
  private readonly offHeld: HeldMeshes;
  /** A flail's chain and ball, which swing apart from its shaft. */
  private readonly flail: FlailMeshes;
  /** A Weapon's shield (`WeaponTuning.shield`), drawn with whatever Weapon has one; its face is painted in the Fighter's colour. */
  private readonly shield: THREE.Group;
  /** Blood on the Weapon (`setBlood`): its striking mesh again, and a flail's ball, drawn only where they are smeared. Made with the first mark. */
  private gore: { readonly weapon: THREE.Mesh; readonly ball: THREE.Mesh } | undefined;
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
    this.bloodless = isBloodless(wears);
    const steel = bladeSteel();
    this.steel = steel;
    patchShader(steel, 'enchantGlint', steelGlintPatch(this.glint));
    const wood = new THREE.MeshLambertMaterial({ color: WOOD, flatShading: true });
    const fittings = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const chain = new THREE.MeshLambertMaterial({ color: IRON, flatShading: true });
    this.wood = wood;
    const cylinder = new THREE.CylinderGeometry(1, 1, 1, 8);
    const sphere = new THREE.SphereGeometry(1, 10, 8);
    this.primitive = { material: body, cylinder };
    this.owned.push(body, steel, wood, fittings, chain, cylinder, sphere);
    for (const m of [steel, wood, fittings, chain]) whiteOutShader(m, this.woundUniforms);
    bodyBloodShader(body, this.woundUniforms);
    // Not the steel: it is bright enough by itself.
    for (const m of [body, wood, fittings, chain]) fighterLightShader(m);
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
            if (!(o instanceof THREE.SkinnedMesh)) return;
            bodyBloodShader(o.material as THREE.Material, this.woundUniforms);
            fighterLightShader(o.material as THREE.Material);
          });
          model.root.visible = this.bodyOn;
          this.skeleton.visible = false;
          this.root.add(model.root);
        },
        (e: unknown) => console.error(`Could not load the ${wears} Body model`, e),
      );
    }

    const hold = (): HeldMeshes => {
      const m = { group: new THREE.Group(), steel: new THREE.Mesh(NOTHING, steel), wood: new THREE.Mesh(NOTHING, wood), fittings: new THREE.Mesh(NOTHING, fittings), model: undefined };
      m.group.add(m.steel, m.wood, m.fittings);
      return m;
    };
    this.held = hold();
    this.offHeld = hold();
    // Drawn at 240 lines the links are a few pixels each and the ball a dozen across: the chain is one instanced draw and the ball
    // and its spikes one merged mesh.
    const link = new THREE.TorusGeometry(1, 0.28, 4, 6);
    this.owned.push(link);
    const links = new THREE.InstancedMesh(link, chain, FLAIL_LINKS);
    // Its bounding sphere is worked out once from where the links first were; they move every frame, so it is never culled.
    links.frustumCulled = false;
    this.flail = { group: new THREE.Group(), links, ball: new THREE.Mesh(flailBall(), steel) };
    this.flail.group.add(this.flail.links, this.flail.ball);
    const paint = new THREE.MeshLambertMaterial({ color: colour, vertexColors: true, flatShading: true });
    this.owned.push(paint);
    whiteOutShader(paint, this.woundUniforms);
    fighterLightShader(paint);
    const { face, fittings: rim, steel: boss } = shieldModel();
    this.shield = new THREE.Group();
    this.shield.add(new THREE.Mesh(face, paint), new THREE.Mesh(rim, fittings), new THREE.Mesh(boss, steel));
    // The motes' and the trail's positions are the world's (they stay where they were shed), though they hang off the root for its visibility.
    this.root.add(this.motes.points, this.motes.trail);
    this.owned.push(this.motes);
    this.root.add(this.armory);
    this.armory.add(this.held.group, this.offHeld.group, this.flail.group, this.shield);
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
   * A blow's look on the body (`strike.ts`): a flash of `look.flash` (0: none, gold for a resisted Knockdown, mint for a Special ducked, else white-hot) over the whole body, and the model, Weapon and all,
   * drawn `look.offset` off its place (the shudder), but for a Weapon that is lost. Drawing only: it never moves the Fighter.
   */
  setStrike(look: StrikeLook): void {
    const c = look.gold ? RESISTED_FLASH_COLOUR : look.soaked ? SOAK_FLASH_COLOUR : look.ducked ? DUCKED_FLASH_COLOUR : HIT_FLASH_COLOUR;
    this.woundUniforms.uHitFlash.value.setRGB(c.r * look.flash, c.g * look.flash, c.b * look.flash);
    this.root.position.set(look.offset.x, look.offset.y, look.offset.z);
    if (this.lost) this.armory.position.copy(this.root.position).negate();
    else this.armory.position.set(0, 0, 0);
  }

  /** How white all of it is, unlit, 0 to 1 (`whiteOut.ts`): a Fighter changing Size. */
  setWhiteOut(level: number): void {
    this.woundUniforms.uWhiteOut.value = level;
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
      else this.model.rig.pose(p, pose.blade, size, pose.offBlade, (pose as DrawnPose).look, pose.reverse);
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
    placeHeld(this.held, armed ? held : undefined, weapon);
    placeHeld(this.offHeld, armed ? offBlade : undefined, weapon);
    this.flail.group.visible = armed && weapon.look === 'flail';
    if (this.flail.group.visible) placeFlail(this.flail, held, weapon, flail);
    this.shield.visible = armed && weapon.shield !== undefined;
    if (weapon.shield) placeShield(this.shield, shield ?? shieldFrame(p, weapon.shield));
    this.placeBlood(armed, weapon);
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
      this.flesh = fleshMaterial(this.bloodless);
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

  /** Lay each blood mark on the striking part nearest where it struck, on the very faces of the Weapon as it was just placed. */
  private placeBlood(armed: boolean, w: WeaponTuning): void {
    const n = armed ? Math.min(this.blood.length, MAX_MARKS) : 0;
    if (n === 0) {
      if (this.gore) this.gore.weapon.visible = this.gore.ball.visible = false;
      return;
    }
    if (!this.gore) {
      const bloody = (parent: THREE.Object3D): THREE.Mesh => {
        const material = bladeBloodMaterial(this.woundUniforms);
        this.owned.push(material);
        const mesh = new THREE.Mesh(NOTHING, material);
        parent.add(mesh);
        return mesh;
      };
      this.gore = { weapon: bloody(this.held.group), ball: bloody(this.flail.ball) };
      this.gore.ball.geometry = flailBall();
      // Faded with the rest of the view, if it is fading.
      if (this.fading) this.ditherAll();
    }
    const { weapon, ball } = this.gore;
    const { strikes } = this.held.model!;
    const { along } = modelScale(this.held.model!, w);
    // (A flail's marks past its shaft are its ball's.)
    const end = w.look === 'flail' ? shaftLength(w, w.length) : Infinity;
    const [onWeapon, onBall] = [marksOn(weapon), marksOn(ball)];
    weapon.geometry = this.held[strikes.on].geometry;
    let k = 0;
    let b = 0;
    for (let i = 0; i < n; i++) {
      const m = this.blood[i]!;
      const at = m.t * w.length;
      // Mirrored by its look, so the one smear does not repeat.
      const flipX = m.look < 0.5 ? -1 : 1;
      const flipY = (m.look * 4) % 1 < 0.5 ? -1 : 1;
      if (at >= end) {
        // On the ball, moved over it by its look; it rides the ball where it is drawn.
        onBall.uSmears.value[b++]!.set((m.look - 0.5) * 0.7, 0.5 + 0.5 * m.strength, flipX, flipY);
        continue;
      }
      const l = Math.min((strikes.to - strikes.from) * along * 0.5, markLength(m));
      onWeapon.uSmears.value[k++]!.set(clampCentre(at, strikes.from * along, strikes.to * along, l) / along, l / along / 2, flipX, flipY);
    }
    onWeapon.uSmearCount.value = k;
    onBall.uSmearCount.value = b;
    weapon.visible = k > 0;
    ball.visible = b > 0;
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

/** Where a blood material smears the mesh it is on: each its middle and half its length along the mesh (y, in the mesh's own metres), and which way it is mirrored. */
interface Smears {
  readonly uSmears: { readonly value: readonly THREE.Vector4[] };
  readonly uSmearCount: { value: number };
}

const marksOn = (mesh: THREE.Mesh): Smears => (mesh.material as THREE.Material).userData.smears as Smears;

/**
 * A view's blood material (its own, so its Fighter's dither fade reaches it; the texture is shared). It is worn by the striking mesh itself,
 * drawn once more and only where a mark covers it (across by the mesh's uv, along by its height), so blood lies on whatever shape the Weapon has.
 */
export function bladeBloodMaterial(white: WhiteOutUniform = { uWhiteOut: { value: 0 } }): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({
    color: 0xc8141a,
    emissive: 0x4a0000,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const smears: Smears = { uSmears: { value: Array.from({ length: MAX_MARKS }, () => new THREE.Vector4()) }, uSmearCount: { value: 0 } };
  material.userData.smears = smears;
  whiteOutShader(material, white);
  patchShader(material, 'bladeBlood', (shader) => {
    Object.assign(shader.uniforms, smears, { uSmear: { value: smearTexture() } });
    shader.vertexShader = `varying vec2 vSmear;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSmear = vec2(uv.x, position.y);');
    shader.fragmentShader = `varying vec2 vSmear;\nuniform sampler2D uSmear;\nuniform vec4 uSmears[${MAX_MARKS}];\nuniform int uSmearCount;\n${shader.fragmentShader}`.replace(
      '#include <map_fragment>',
      `{
    vec4 worst = vec4(0.0);
    for (int i = 0; i < uSmearCount; i++) {
      vec4 m = uSmears[i];
      vec2 at = vec2((vSmear.x - 0.5) * m.z, (vSmear.y - m.x) / (2.0 * m.y) * m.w);
      vec4 s = texture2D(uSmear, at + 0.5) * step(abs(at.y), 0.5);
      if (s.a > worst.a) worst = s;
    }
    diffuseColor *= worst;
  }`,
    );
  });
  return material;
}

/**
 * The flesh of a cut (Dismemberment): dark red, a little emissive so it reads in shadow, like the blood on a blade
 * (`bladeBloodMaterial`) but darker and without its smear; on a `bloodless` Body, dry old bone. A view's own, so its Fighter's dither fade reaches it.
 */
export function fleshMaterial(bloodless = false): THREE.MeshLambertMaterial {
  if (bloodless) return new THREE.MeshLambertMaterial({ color: 0xb0a48c, flatShading: true });
  return new THREE.MeshLambertMaterial({ color: 0x8e0e14, emissive: 0x3a0000, flatShading: true });
}

const shieldTurn = new THREE.Quaternion();
const shieldBasis = new THREE.Matrix4();

/** The shield's model on `frame`, its quarters upright along the forearm. */
function placeShield(m: THREE.Group, { centre, normal, up, radius, thickness }: ShieldFrame): void {
  yAxis.set(normal.x, normal.y, normal.z);
  xAxis.crossVectors(yAxis, zAxis.set(up.x, up.y, up.z)).normalize();
  zAxis.crossVectors(xAxis, yAxis).normalize();
  m.position.set(centre.x, centre.y, centre.z);
  m.quaternion.copy(shieldTurn.setFromRotationMatrix(shieldBasis.makeBasis(xAxis, yAxis, zAxis)));
  const [across, deep] = shieldScale(radius, thickness);
  m.scale.set(across, deep, across);
}

/** Drawn where a Weapon's model has no such part. */
const NOTHING = new THREE.BufferGeometry();

/** One held Weapon's meshes: its model's parts, put on as the Weapon drawn changes. */
interface HeldMeshes {
  readonly group: THREE.Group;
  readonly steel: THREE.Mesh;
  readonly wood: THREE.Mesh;
  readonly fittings: THREE.Mesh;
  model: WeaponModel | undefined;
}

interface FlailMeshes {
  readonly group: THREE.Group;
  /** One instance per link. */
  readonly links: THREE.InstancedMesh;
  /** The ball with its spikes, one mesh (`flailBall`). */
  readonly ball: THREE.Mesh;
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

/** Draw `w`'s model in the hand of `b` (none: nothing is held there). */
function placeHeld(m: HeldMeshes, b: BladeTransform | undefined, w: WeaponTuning): void {
  m.group.visible = b !== undefined;
  if (!b) return;
  const model = weaponModel(w);
  if (m.model !== model) {
    m.model = model;
    for (const part of ['steel', 'wood', 'fittings'] as const) {
      m[part].geometry = model[part] ?? NOTHING;
      m[part].visible = model[part] !== undefined;
    }
  }
  weaponFrame(b);
  const { along, across } = modelScale(model, w);
  m.group.position.copy(hilt);
  m.group.quaternion.copy(orientation);
  m.group.scale.set(across, along, across);
}

const linkTurn = new THREE.Quaternion();
const linkOrientation = new THREE.Quaternion();
const linkPosition = new THREE.Vector3();
const linkScale = new THREE.Vector3();
const linkMatrix = new THREE.Matrix4();
const chainDir = new THREE.Vector3();
const ballTurn = new THREE.Quaternion();

/**
 * A flail's chain and ball, from the end of its shaft where `chain` has them (`flailChainOf`, docs/plans/flail.md Stage 3: whirling, on the
 * simulated ball in Release, hanging otherwise). Without one (the Motion Editor, a thumbnail) the chain runs straight on along the Weapon, the
 * ball's centre where the Head's is, as the Simulation has it.
 */
function placeFlail(m: FlailMeshes, b: BladeTransform, w: WeaponTuning, chain?: FlailChain): void {
  weaponFrame(b);
  const from = shaftEnd(b, w);
  const reach = reachOf(b, w);
  const drawn = chain ?? { ball: rigidBall(b, w), links: chainLinks(from, rigidBall(b, w), w, reach) };
  // The links from the cap to the ball, each along the chain where it is and turned a quarter from the last, so they read as interlocked.
  const size = Math.max(linkSpacing(reach, w).size, 0.005);
  linkScale.set(size * 0.62, size, size * 0.62);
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
  m.ball.scale.setScalar(w.head / 2);
}

/** Interpolate two solved poses (render-only smoothing between Ticks). */
export function lerpPose(a: SkeletonPose, b: SkeletonPose, t: number): SkeletonPose {
  const l = (u: Vec3, v: Vec3): Vec3 => ({ x: u.x + (v.x - u.x) * t, y: u.y + (v.y - u.y) * t, z: u.z + (v.z - u.z) * t });
  const joints = {} as Record<JointName, Vec3>;
  for (const n of JOINT_NAMES) joints[n] = l(a.joints[n], b.joints[n]);
  const blade = (u: BladeTransform, v: BladeTransform): BladeTransform => ({ hilt: l(u.hilt, v.hilt), tip: l(u.tip, v.tip), edge: l(u.edge, v.edge) });
  return { joints, blade: blade(a.blade, b.blade), ...(a.offBlade && b.offBlade && { offBlade: blade(a.offBlade, b.offBlade) }), ...((a.reverse || b.reverse) && { reverse: (a.reverse ?? 0) + ((b.reverse ?? 0) - (a.reverse ?? 0)) * t }) };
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
    if (holdTell(f, to.tick, to.tick, tuning)) return { ...pose, steelLight: HOOK_EMISSIVE };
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
