import { Mesh, Texture, type Object3D } from "three";

// Capture the GLTF's resources before the scene replaces materials or maps.
// Optional atlases, video textures and cloned bezel materials have separate owners.
function ownModelResources(model: Object3D) {
  const resources = new Set<{ dispose(): void }>();
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    resources.add(node.geometry);
    const materials = Array.isArray(node.material)
      ? node.material
      : [node.material];
    for (const material of materials) {
      resources.add(material);
      for (const value of Object.values(material)) {
        if (value instanceof Texture) resources.add(value);
      }
    }
  });
  return {
    model,
    dispose() {
      resources.forEach((resource) => resource.dispose());
      resources.clear();
    },
  };
}

// A load can finish after teardown. Rejected results never enter the scene;
// accepted results transfer to this owner until it closes.
export function createModelResourceOwner() {
  let closed = false;
  let owned: ReturnType<typeof ownModelResources> | null = null;
  return {
    accept(model: Object3D, valid: boolean) {
      const result = ownModelResources(model);
      if (closed || !valid) {
        result.dispose();
        return false;
      }
      owned?.dispose();
      owned = result;
      return true;
    },
    dispose() {
      closed = true;
      owned?.dispose();
      owned = null;
    },
  };
}
