/**
 * Tone mapping for the dark Arenas (render-only): what is brighter than the screen can show is eased down to it, so a flame's
 * Wall stays orange where it used to burn out to flat yellow. What is not bright is left exactly as it is, the dark above all. A faint ordered
 * dither, a single step of the screen's 256, hides the bands in the slow fades.
 *
 * It is three.js's own tone mapping step, so no pass and no draw call: a few sums a pixel. Every material the Stage draws has it, and three.js's exposure
 * says whether it is on (1) or does nothing at all (0), so neither the setting (`toneMapping`) nor another Arena compiles anything.
 */
import * as THREE from 'three';

/** Brighter than this (linear, 0 to 1) is eased. */
const KNEE = 0.5;

/** A brightness as it is shown: itself up to `KNEE`, then ever slower toward 1. (The shader's own sum, for the tests.) */
export const eased = (peak: number): number => (peak <= KNEE ? peak : KNEE + (1 - KNEE) * (1 - Math.exp((KNEE - peak) / (1 - KNEE))));

const PLAIN = 'vec3 CustomToneMapping( vec3 color ) { return color; }';
const MAPPED = /* glsl */ `
vec3 toneEased( const in vec3 c ) {
	return mix( c, ${KNEE.toFixed(2)} + ${(1 - KNEE).toFixed(2)} * ( 1.0 - exp( ( ${KNEE.toFixed(2)} - c ) / ${(1 - KNEE).toFixed(2)} ) ), step( ${KNEE.toFixed(2)}, c ) );
}
vec3 CustomToneMapping( vec3 color ) {
	if ( toneMappingExposure < 0.5 ) return color;
	float peak = max( color.r, max( color.g, color.b ) );
	// Half by its brightest colour, which keeps its hue, and half each colour by itself, so what is far past white still looks hotter: orange goes to gold.
	if ( peak > ${KNEE.toFixed(2)} ) color = 0.5 * ( color * toneEased( vec3( peak ) ).r / peak + toneEased( color ) );
	// A 4 by 4 Bayer grid, half a step either way, in the screen's own steps (wider in linear light the brighter it is).
	ivec2 p = ivec2( gl_FragCoord.xy ) & 3;
	int q = p.x ^ p.y;
	int grid = ( ( q & 1 ) << 3 ) | ( ( p.y & 1 ) << 2 ) | ( q & 2 ) | ( p.y >> 1 );
	float by = ( float( grid ) + 0.5 ) / 16.0 - 0.5;
	return max( color + by / 255.0 * ( 0.077 + 2.1 * pow( max( color, 0.0 ), vec3( 0.58 ) ) ) * step( 1e-5, peak ), 0.0 );
}`;

const chunks = THREE.ShaderChunk as unknown as Record<string, string>;
if (!chunks.tonemapping_pars_fragment!.includes(PLAIN)) throw new Error('three.js maps its tones another way now: toneMap.ts must follow');
chunks.tonemapping_pars_fragment = chunks.tonemapping_pars_fragment!.replace(PLAIN, MAPPED);

/** Have `renderer` draw with it: off until `setToneMap`. Once, before anything is drawn. */
export function useToneMap(renderer: THREE.WebGLRenderer): void {
  renderer.toneMapping = THREE.CustomToneMapping;
  renderer.toneMappingExposure = 0;
}

/** On or off, from the next draw. */
export const setToneMap = (renderer: THREE.WebGLRenderer, on: boolean): void => void (renderer.toneMappingExposure = on ? 1 : 0);
