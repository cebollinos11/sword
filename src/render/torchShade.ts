/**
 * What stands in a Delver Floor's torchlight (render-only): the shadows its Walls, Blocks and Doors cast from the few flames that carry a light, so a pillar
 * throws its shadow over the floor and no light comes through a Wall. No shadow is drawn: a flame never moves and a Floor's solids stand upright, so
 * for each light it is enough to know how far its light gets each way round, as seen from above. That is one row of a small texture, worked out on
 * the CPU when the light moves to another flame (or a Door turns) and read by every lit material with two texel fetches a light a pixel: no extra
 * pass, no extra draw call.
 *
 * Each of a row's `STEPS` directions holds two solids: the nearest tall one (`TALL`), and the low one that hides the most beyond it. Each has its
 * top, so the light passes over a Platform's edge or a low Block. What hangs over a flame (a lintel, a Deck) casts nothing, nor does a Rail,
 * furniture or a Fighter (`BlobShadows`).
 *
 * three.js's own point light code is changed once, here, for every lit material (the Floor, its kit, its Doors, the Fighters): a light says which row is
 * its own by its `decay` (`shadedDecay`), so the order three.js sends the lights in does not matter, and a light with a plain decay is as it always was.
 */
import * as THREE from 'three';
import type { WallSegment } from '../tuning';

/** The directions a row holds, and how many lights may have one. */
export const STEPS = 512;
export const ROWS = 11;
/** The row of a fight's flashes (`combatFlash.ts`): the torches have those before it, the lava those after. */
export const FLASH_ROW = 8;
/** A solid whose top is this far (m) over the light hides all there is behind it nearly to the roof: the nearest one is enough. */
const TALL = 2.5;
/** A solid lower than this (m, foot to top) is a Rail or a kerb: light goes through or over it. */
const LEAST_HEIGHT = 1.2;
/** A distance no light reaches: nothing that way. */
const NONE = 1000;
/** A light's row is told by its decay: `ROW_DECAY` for each row past none. */
const ROW_DECAY = 16;
/** Nearer (m) than this to a solid's own line a light is on it, and is not hidden by it. */
const ON_LINE = 1e-3;

/** What a solid is to a light: a stretch of line on the ground, its foot and its top (m). */
export type Solid = Pick<WallSegment, 'a' | 'b' | 'bottom' | 'top'>;
/** Where a light stands (m). */
type Place = { readonly x: number; readonly y: number; readonly z: number };

/** The decay a light of falloff `decay` is given to be shaded by row `row`. */
export const shadedDecay = (decay: number, row: number): number => decay + ROW_DECAY * (row + 1);

/** A row with nothing in the light's way: [tall one's distance, its top over the light, low one's distance, its top] a direction. */
function clear(row: Float32Array): void {
  for (let k = 0; k < STEPS * 4; k += 4) {
    row[k] = row[k + 2] = NONE;
    row[k + 1] = row[k + 3] = -NONE;
  }
}

/** Call `hit` with each direction solid `s` lies in from a light at `at` that reaches `reach` (m), and how far off it is that way; nothing for one that casts no shadow. */
function sweep(at: Place, reach: number, s: Solid, hit: (step: number, far: number) => void): void {
  if (s.bottom > at.y || s.top - s.bottom < LEAST_HEIGHT) return;
  const [ax, az] = [s.a.x - at.x, s.a.z - at.z];
  const [bx, bz] = [s.b.x - at.x, s.b.z - at.z];
  const [dx, dz] = [bx - ax, bz - az];
  const long = Math.hypot(dx, dz);
  if (long < 1e-6) return;
  // The line's own way out, and how far off it the light is.
  const [nx, nz] = [dz / long, -dx / long];
  const off = ax * nx + az * nz;
  if (Math.abs(off) < ON_LINE || Math.abs(off) > reach) return;
  const t = Math.min(1, Math.max(0, -(ax * dx + az * dz) / (long * long)));
  if (Math.hypot(ax + dx * t, az + dz * t) > reach) return;
  const from = Math.atan2(az, ax);
  let turn = Math.atan2(bz, bx) - from;
  if (turn > Math.PI) turn -= 2 * Math.PI;
  else if (turn < -Math.PI) turn += 2 * Math.PI;
  const step = (2 * Math.PI) / STEPS;
  const first = Math.ceil(Math.min(from, from + turn) / step - 0.5 - 1e-6);
  const last = Math.floor(Math.max(from, from + turn) / step - 0.5 + 1e-6);
  for (let i = first; i <= last; i++) {
    const a = (i + 0.5) * step;
    const d = off / (nx * Math.cos(a) + nz * Math.sin(a));
    if (d > 0) hit((i + STEPS) % STEPS, d);
  }
}

/** Put in `row` a solid `d` off in direction `step`, its top `top` over the light. */
function put(row: Float32Array, step: number, d: number, top: number): void {
  const k = step * 4;
  if (top >= TALL) {
    if (d < row[k]!) [row[k], row[k + 1]] = [d, top];
  } else if (top / d > row[k + 3]! / row[k + 2]!) [row[k + 2], row[k + 3]] = [d, top];
}

const putWall = (row: Float32Array, at: Place, reach: number, s: Solid): void => sweep(at, reach, s, (step, d) => put(row, step, d, s.top - at.y));

/**
 * Put in `row` the Block whose outline is `sides`. Its shadow starts at its far side, not its near: a kit draws a pillar slimmer than its Block, and
 * would stand in the Block's own shadow. What faces away from the light is dark as it is.
 */
function putBlock(row: Float32Array, at: Place, reach: number, sides: readonly Solid[]): void {
  const far = new Map<number, number>();
  for (const s of sides) sweep(at, reach, s, (step, d) => far.set(step, Math.max(d, far.get(step) ?? 0)));
  for (const [step, d] of far) put(row, step, d, sides[0]!.top - at.y);
}

/** Whether (x, z) is inside the closed outline `sides` make (even-odd). */
function inside(sides: readonly Solid[], x: number, z: number): boolean {
  let odd = false;
  for (const { a, b } of sides) if (a.z > z !== b.z > z && x < a.x + ((z - a.z) / (b.z - a.z)) * (b.x - a.x)) odd = !odd;
  return odd;
}

/** The row of a light at `at` that reaches `reach` (m), among `walls` and `blocks` (each its sides). */
export function shadeRow(at: Place, reach: number, walls: readonly Solid[], blocks: Iterable<readonly Solid[]> = []): Float32Array {
  const row = new Float32Array(STEPS * 4);
  clear(row);
  for (const w of walls) putWall(row, at, reach, w);
  // A flame in a Block's own outline (a hearth in the chimney a drawn room stands there, a brazier on a plinth) is not shut in by it.
  for (const sides of blocks) if (!inside(sides, at.x, at.z)) putBlock(row, at, reach, sides);
  return row;
}

/**
 * The one texture every material reads, in place whatever Arena is drawn (so none is compiled again for another). A material's uniforms are
 * copies of its kind's, textures and all: this one is its own copy, so they all read the same.
 */
const data = new Float32Array(STEPS * ROWS * 4);
for (let r = 0; r < ROWS; r++) clear(data.subarray(r * STEPS * 4, (r + 1) * STEPS * 4));
const texture = new THREE.DataTexture(data, STEPS, ROWS, THREE.RGBAFormat, THREE.FloatType);
texture.clone = () => texture;
texture.needsUpdate = true;

/** The shadows of one Arena's solids, for the lights that say they have a row (`shadedDecay`). */
export class TorchShade {
  /** The Walls that stand alone, and each Block's sides. */
  private readonly walls: Solid[] = [];
  private readonly blocks = new Map<string, Solid[]>();
  /** Each row's light, and its row without the Doors. */
  private readonly rows = new Map<number, { readonly at: Place; readonly reach: number; readonly still: Float32Array }>();
  private leaves: readonly Solid[] = [];

  constructor(walls: readonly WallSegment[]) {
    for (const w of walls) {
      if (!w.id.startsWith('BLOCK_')) {
        this.walls.push(w);
        continue;
      }
      const block = w.id.slice(0, w.id.lastIndexOf('_'));
      const sides = this.blocks.get(block);
      if (sides) sides.push(w);
      else this.blocks.set(block, [w]);
    }
  }

  /** Light row `row` is now at `at`, reaching `reach` (m). */
  place(row: number, at: Place, reach: number): void {
    this.rows.set(row, { at: { x: at.x, y: at.y, z: at.z }, reach, still: shadeRow(at, reach, this.walls, this.blocks.values()) });
    this.write(row);
  }

  /** The Doors' leaves as they stand now (`DoorsView.leaves`: another array whenever one has turned). */
  setLeaves(leaves: readonly Solid[]): void {
    if (leaves === this.leaves) return;
    this.leaves = leaves;
    for (const row of this.rows.keys()) this.write(row);
  }

  private write(row: number): void {
    const { at, reach, still } = this.rows.get(row)!;
    const out = data.subarray(row * STEPS * 4, (row + 1) * STEPS * 4);
    out.set(still);
    for (const leaf of this.leaves) putWall(out, at, reach, leaf);
    texture.needsUpdate = true;
  }
}

/** The shader's part. `away`: from the light to the pixel (m, in the world's axes); `n`: the way the pixel faces. */
const DECLARE = /* glsl */ `
uniform highp sampler2D torchShade;
float torchShadeBy( const in vec4 s, const in float far, const in float y ) {
	// Hidden when past the solid, and lower there than its top; a little soft at the top, and with room for what is modelled on a Wall's face.
	vec2 past = step( s.xz + 0.3, vec2( far ) );
	vec2 under = smoothstep( -0.06, 0.06, s.yw - y * s.xz / far );
	return ( 1.0 - past.x * under.x ) * ( 1.0 - past.y * under.y );
}
float torchShadeAt( const in int row, in vec3 away, const in vec3 n ) {
	// Read a little out from the face, so a Wall is not hidden by itself.
	away += n * 0.2;
	float far = max( length( away.xz ), 0.01 );
	float at = atan( away.z, away.x ) * ${(STEPS / (2 * Math.PI)).toFixed(6)} - 0.5;
	float first = floor( at );
	int i = int( first );
	float a = torchShadeBy( texelFetch( torchShade, ivec2( i & ${STEPS - 1}, row ), 0 ), far, away.y );
	float b = torchShadeBy( texelFetch( torchShade, ivec2( ( i + 1 ) & ${STEPS - 1}, row ), 0 ), far, away.y );
	return mix( a, b, at - first );
}
`;
const LIGHT = 'getPointLightInfo( pointLight, geometryPosition, directLight );';
/** Once a pixel, before its lights: the way from the eye's axes to the world's, where the pixel is from the eye in those, and the way it faces. */
const FIRST = 'PointLight pointLight;';
const PLACE = /* glsl */ `
	#if NUM_POINT_LIGHTS >= ${ROWS}
	mat3 shadeTurn = mat3( viewMatrix );
	vec3 shadeAt = geometryPosition * shadeTurn;
	vec3 shadeOut = geometryNormal * shadeTurn;
	#endif`;
/**
 * Only where there are as many lights as rows, as wherever there are torches: the menus, portraits and impostors have one light and no shade, so
 * theirs are compiled without this.
 */
const SHADED = /* glsl */ `
		// A light that is out, too far off or behind the face gives it nothing: found out first, before anything is worked out for it.
		vec3 toLight = pointLight.position - geometryPosition;
		if ( pointLight.color == vec3( 0.0 ) || ( pointLight.distance > 0.0 && dot( toLight, toLight ) >= pointLight.distance * pointLight.distance ) ) continue;
		#if defined( LAMBERT ) || defined( PHONG )
		if ( dot( geometryNormal, toLight ) <= 0.0 ) continue;
		#endif
		#if NUM_POINT_LIGHTS >= ${ROWS}
		float shadeRow = floor( pointLight.decay / ${ROW_DECAY}.0 );
		pointLight.decay -= shadeRow * ${ROW_DECAY}.0;
		#endif
		${LIGHT}
		#if NUM_POINT_LIGHTS >= ${ROWS}
		if ( shadeRow > 0.5 && directLight.visible && dot( geometryNormal, directLight.direction ) > 0.0 )
			directLight.color *= torchShadeAt( int( shadeRow ) - 1, shadeAt - pointLight.position * shadeTurn, shadeOut );
		#endif
`;

const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
/**
 * three.js writes its point lights' loop out once for every light, so what is added to it, and all a material does with a light, would be compiled up to 17
 * times over in every lit shader. Here it stays a loop, and a light that does not reach a pixel costs it no more than finding that out.
 * (It is written out only for the shadow maps of point lights, which nothing here has.)
 */
const LOOP = /#pragma unroll_loop_start(\s+for \( int i = 0; i < NUM_POINT_LIGHTS; i \+\+ \) \{[\s\S]*?)#if defined\( USE_SHADOWMAP \)[\s\S]*?#endif([\s\S]*?)#pragma unroll_loop_end/;
const begin = chunks.lights_fragment_begin!;
if (!begin.includes(LIGHT) || !begin.includes(FIRST) || !LOOP.test(begin)) throw new Error('three.js lights its points another way now: torchShade.ts must follow');
chunks.lights_fragment_begin = begin.replace(LOOP, '$1if ( ! directLight.visible ) continue;$2').replace(LIGHT, `{${SHADED}}`).replace(FIRST, `${FIRST}${PLACE}`);
chunks.lights_pars_begin = `${chunks.lights_pars_begin}\n#if NUM_POINT_LIGHTS >= ${ROWS}\n${DECLARE}\n#endif\n`;
for (const kind of ['lambert', 'phong', 'standard', 'physical', 'toon'] as const) THREE.ShaderLib[kind]!.uniforms.torchShade = { value: texture };
