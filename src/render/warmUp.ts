/**
 * Shader warm-up. three.js compiles a material's shader the first frame that material is drawn, and on a real GPU driver a
 * handful of compiles holds that frame for a visible hitch. A Delver Run's first frames hide behind its loading bar, but much
 * of what it draws is first drawn later: the Soldiers' impostors as the bar lifts, a promoted Soldier's Body dithering in
 * (`dither.ts`), the first Hit's blood on a blade and the floor. `ShaderWarmUp` compiles all of it up front, against the
 * scene's own lights and fog (which a shader is compiled for), and uploads the textures it reads.
 *
 * It keeps a stand-in of each kind of material alive for as long as it lives: three.js deletes a shader once no material
 * uses it, so without them the last view of a Body dropped (a Pool slot rebound to a Soldier wearing another) would compile
 * its shader again the next time that Body is promoted.
 *
 * A Body model's shader depends on its materials, not on its mesh: Lambert or metal, with a texture or not, one-sided or
 * two, a ghost's dithered see-through or not (`bodyMaterial`). So the models are stood in for by one small mesh per such material, made through `bodyMaterial` itself,
 * and no model need be loaded to warm up for it (a Match waits only for the models it draws). Render only.
 */
import * as THREE from 'three';
import type { TuningData } from '../tuning';
import { fighterLightShader } from './fighterLight';
import { bodyMaterial } from './bodyModel';
import { bodyBloodShader, bodyBloodUniforms } from './bodyBlood';
import { setDitherFade } from './dither';
import { bladeBloodMaterial, fleshMaterial, FighterView } from './fighterView';
import { RopeLine } from './ropeLine';
import { bladeSteel } from './steel';
import { ribbonMaterial } from './swingTrail';

/** The share of a model a warm-up stand-in is faded to: anything below 1 compiles the dithered shader. */
const FADED = 0.5;

export class ShaderWarmUp {
  /** Every stand-in, never drawn: only compiled. */
  private readonly root = new THREE.Group();
  private readonly views: FighterView[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private built: Promise<void> | null = null;

  constructor(private readonly tuning: TuningData) {}

  /**
   * Compile, for `scene` as it is now (its lights and fog), every shader it draws and every one a Fighter or an effect may
   * come to draw in it, and upload their textures. Resolves once the shaders are ready (sooner where the browser cannot
   * compile in parallel: then it is all done before this returns).
   */
  async compile(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    await this.build();
    await Promise.all([gl.compileAsync(this.root, camera, scene), gl.compileAsync(scene, camera)]);
    uploadTextures(gl, this.root);
    uploadTextures(gl, scene);
  }

  /** Let go of the stand-ins (their shaders are then freed with the last material using them). */
  dispose(): void {
    for (const v of this.views) v.dispose();
    for (const o of this.owned) o.dispose();
    this.views.length = 0;
    this.owned.length = 0;
    this.root.clear();
    this.built = null;
  }

  private build(): Promise<void> {
    return (this.built ??= this.make());
  }

  private async make(): Promise<void> {
    // A Fighter drawn as its Skeleton, with its Weapons, whole (a party member, a Fighter in full view) and fading (a Soldier
    // being promoted or demoted).
    const whole = new FighterView(0xffffff, this.tuning, 'skeleton');
    const faded = new FighterView(0xffffff, this.tuning, 'skeleton');
    faded.setFade(FADED);
    for (const v of [whole, faded]) {
      this.views.push(v);
      this.root.add(v.root);
    }

    const box = new THREE.BoxGeometry(1, 1, 1);
    this.owned.push(box);
    // Empty-handed, a view's Weapon meshes hold no vertices, and a shader compiled for those is not the one a Weapon in hand needs.
    for (const v of this.views)
      v.root.traverse((o) => {
        if (o instanceof THREE.Mesh && !(o.geometry as THREE.BufferGeometry).getAttribute('position')) o.geometry = box;
      });

    // Every kind of material a Body model is drawn with, whole and fading, bloodied as a Fighter's view bloodies it.
    const texture = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    // As GLTFLoader loads a model's colour texture.
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.flipY = false;
    texture.needsUpdate = true;
    this.owned.push(texture);
    for (const fade of [1, FADED]) {
      const group = new THREE.Group();
      for (const metalness of [0, 1])
        for (const map of [null, texture])
          for (const side of [THREE.FrontSide, THREE.DoubleSide])
            for (const ghost of [false, true]) {
              const from = new THREE.MeshStandardMaterial({ metalness, map, side });
              const material = bodyMaterial(from, 0xffffff, ghost);
              from.dispose();
              bodyBloodShader(material, bodyBloodUniforms());
              fighterLightShader(material);
              this.owned.push(material);
              group.add(skinnedStandIn(box, material, this.owned));
            }
      if (fade < 1) setDitherFade(group, fade);
      this.root.add(group);
    }

    // What a view makes only when it is first needed: the blood on its Weapon and the flesh of a cut, whole and fading.
    const lazy = (): THREE.Group => {
      const group = new THREE.Group();
      const blood = bladeBloodMaterial();
      const flesh = fleshMaterial();
      this.owned.push(blood, flesh);
      group.add(new THREE.Mesh(box, blood), new THREE.Mesh(box, flesh), skinnedStandIn(box, flesh, this.owned));
      return group;
    };
    const wholeLazy = lazy();
    const fading = lazy();
    setDitherFade(fading, FADED);

    // A plain see-through material (what is made as it is first needed: marks, flights) and a swing's ribbon.
    const spark = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
    const ribbon = ribbonMaterial();
    // What is thrown (`daggerView.ts`): its steel, and its grip or paint; a hook's rope; and the glow of a card that stuck.
    const steel = bladeSteel();
    const fittings = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const glow = new THREE.SpriteMaterial({ map: texture, blending: THREE.AdditiveBlending, depthWrite: false });
    const rope = new RopeLine().mesh;
    this.owned.push(spark, ribbon, rope, steel, fittings, glow);
    this.root.add(wholeLazy, fading, new THREE.Mesh(box, steel), new THREE.Mesh(box, fittings), rope, new THREE.Sprite(glow), new THREE.Mesh(box, spark), new THREE.Mesh(box, ribbon));
  }
}

/** A skinned mesh of `material` (a cut's flesh is skinned to the body's bones), bound to a one-bone skeleton: compiled only, never drawn. */
function skinnedStandIn(geometry: THREE.BufferGeometry, material: THREE.Material, owned: { dispose(): void }[]): THREE.SkinnedMesh {
  const skinned = geometry.clone();
  const n = skinned.getAttribute('position').count;
  skinned.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  skinned.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  owned.push(skinned);
  const mesh = new THREE.SkinnedMesh(skinned, material);
  const bone = new THREE.Bone();
  mesh.add(bone);
  const skeleton = new THREE.Skeleton([bone]);
  owned.push(skeleton);
  mesh.bind(skeleton);
  return mesh;
}

/** Upload every texture the materials under `root` read, so none is first sent to the GPU in the middle of play. */
function uploadTextures(gl: THREE.WebGLRenderer, root: THREE.Object3D): void {
  const seen = new Set<THREE.Texture>();
  const take = (value: unknown) => {
    if (value instanceof THREE.Texture && !seen.has(value) && !(value as { isRenderTargetTexture?: boolean }).isRenderTargetTexture) seen.add(value);
  };
  root.traverse((o) => {
    const material = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) {
      for (const value of Object.values(m)) take(value);
      if (m instanceof THREE.ShaderMaterial) for (const u of Object.values(m.uniforms)) take(u.value);
    }
  });
  // A texture still loading has nothing to send yet; it is uploaded when first drawn.
  for (const t of seen) if (t.image) gl.initTexture(t);
}
