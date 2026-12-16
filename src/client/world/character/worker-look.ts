import * as THREE from 'three';
import { mesh, toon } from '../toon';

export function workerLook(skin: THREE.MeshToonMaterial) {
  const defaultLook = new THREE.Group();
  const white = toon('#ffffff');
  const ink = toon('#1d1d1d');
  const eyes: THREE.Mesh[] = [];
  const pupils: THREE.Mesh[] = [];
  const feet: THREE.Mesh[] = [];
  const headset: THREE.Object3D[] = [];

  // Bean-shaped body
  const bean = mesh(new THREE.CapsuleGeometry(0.28, 0.3, 8, 16), skin, 0, 0.55, 0);
  defaultLook.add(bean);
  // Big cartoon eyes
  for (const sx of [-1, 1]) {
    const eye = mesh(new THREE.SphereGeometry(0.09, 12, 10), white, sx * 0.11, 0.7, 0.23, false);
    eye.scale.z = 0.6;
    defaultLook.add(eye);
    const pupil = mesh(new THREE.SphereGeometry(0.045, 10, 8), ink, sx * 0.11, 0.7, 0.29, false);
    defaultLook.add(pupil);
    eyes.push(eye, pupil);
    pupils.push(pupil);
  }
  // Headset: band + mic
  const band = mesh(new THREE.TorusGeometry(0.29, 0.025, 6, 20, Math.PI), toon('#2b2d42'), 0, 0.72, 0, false);
  band.rotation.y = Math.PI / 2;
  defaultLook.add(band);
  headset.push(band);
  for (const sx of [-1, 1]) {
    const cup = mesh(new THREE.SphereGeometry(0.07, 10, 8), toon('#2b2d42'), sx * 0.29, 0.72, 0, false);
    defaultLook.add(cup);
    headset.push(cup);
  }
  const arm = (x: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.55, 0.05);
    pivot.add(mesh(new THREE.CapsuleGeometry(0.055, 0.16, 4, 8), skin, 0, -0.12, 0));
    defaultLook.add(pivot);
    return pivot;
  };
  const armL = arm(-0.3);
  const armR = arm(0.3);
  for (const sx of [-1, 1]) {
    const foot = mesh(new THREE.CapsuleGeometry(0.06, 0.1, 4, 8), skin, sx * 0.12, 0.2, 0.05);
    defaultLook.add(foot);
    feet.push(foot);
  }
  return { defaultLook, armL, armR, eyes, pupils, feet, headset };
}
