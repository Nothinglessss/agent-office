import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const avatarHeight = 1.04;

function disposeModel(scene: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    geometries.add(node.geometry);
    for (const material of [node.material].flat()) materials.add(material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) {
    for (const property of Object.values(material)) {
      if (property instanceof THREE.Texture) textures.add(property);
    }
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
}

export function attachWorkerAvatar(body: THREE.Group, defaultLook: THREE.Group, onLoad: () => void): () => void {
  let avatar: THREE.Group | undefined;
  let disposed = false;
  void new GLTFLoader().loadAsync('/raft-avatar.glb').then(({ scene }) => {
    const bounds = new THREE.Box3().setFromObject(scene);
    const height = bounds.max.y - bounds.min.y;
    if (disposed || !Number.isFinite(height) || height <= 0) {
      disposeModel(scene);
      return;
    }
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = avatarHeight / height;
    avatar = new THREE.Group();
    avatar.name = 'Raft desk avatar';
    avatar.scale.setScalar(scale);
    scene.position.sub(center.setY(bounds.min.y));
    avatar.add(scene);
    body.add(avatar);
    defaultLook.visible = false;
    onLoad();
  }).catch(() => { /* Keep the default worker if the optional model cannot load. */ });

  return () => {
    disposed = true;
    if (!avatar) return;
    avatar.removeFromParent();
    disposeModel(avatar);
    avatar = undefined;
  };
}
