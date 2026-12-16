import * as THREE from 'three';

export class ResourceManager {
  private geometries = new Set<THREE.BufferGeometry>();
  private materials = new Set<THREE.Material>();
  private textures = new Set<THREE.Texture>();
  private _generation = 0;

  /**
   * Increments on every disposeAll() so async asset callbacks can bail out cleanly
   * if the world/vehicle was rebuilt before loading finished.
   */
  get generation(): number {
    return this._generation;
  }

  trackGeometry<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.add(g);
    return g;
  }

  trackMaterial<T extends THREE.Material>(m: T): T {
    this.materials.add(m);
    return m;
  }

  trackTexture<T extends THREE.Texture>(t: T): T {
    this.textures.add(t);
    return t;
  }

  trackObject(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh || child instanceof THREE.InstancedMesh || child instanceof THREE.Points) {
        if (child.geometry) this.geometries.add(child.geometry);
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (mat) this.materials.add(mat);
        }
      }
    });
  }

  disposeAll(): void {
    this._generation++;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.clear();
    this.materials.clear();
    this.textures.clear();
  }
}
