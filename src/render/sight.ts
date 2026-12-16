import * as THREE from 'three';
import type { Sight } from '../sim';

const forward = new THREE.Vector3();

/**
 * The player's line of sight through `camera`, as last placed: its eye and the direction through the screen's centre (where the HUD's
 * crosshair sits). A Throw is thrown at what it meets (`LocalController.watchSight`).
 */
export function cameraSight(camera: THREE.Camera): () => Sight {
  return () => {
    camera.getWorldDirection(forward);
    const p = camera.position;
    return { from: { x: p.x, y: p.y, z: p.z }, dir: { x: forward.x, y: forward.y, z: forward.z } };
  };
}
