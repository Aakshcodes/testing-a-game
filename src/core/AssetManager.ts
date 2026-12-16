import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ResourceManager } from '../optimization/ResourceManager';

export const CORE_VELORA_MODELS = [
  'Vela_GT',
  'Road_Straight',
  'Road_PosX',
  'Road_NegX',
  'Chalet',
  'Guardrail',
  'Fence',
  'Delineator',
  'Streetlamp',
  'Cone',
  'Chevron_Left',
  'Chevron_Right',
  'Speed_50',
  'Boulder_01',
  'Boulder_02',
  'Boulder_03',
  'Spruce',
  'Fir',
  'Young_Pine',
  'Autumn_Maple',
  'Grass',
] as const;

export const EXTRA_USER_MODELS = [
  'Road_Roller',
  'Road_Roller_ARP35',
  'Alpine_Rocks',
  'Alpine_Villa',
  'Avenue_Road',
  'Russian_Roads',
  'LowPoly_Forest',
] as const;

export type CoreModelName = (typeof CORE_VELORA_MODELS)[number];
export type ExtraModelName = (typeof EXTRA_USER_MODELS)[number];
export type AnyModelName = CoreModelName | ExtraModelName;

export interface MeshPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  localMatrix: THREE.Matrix4;
  castShadow: boolean;
  receiveShadow: boolean;
}

export class AssetManager {
  private loader = new GLTFLoader();
  private texLoader = new THREE.TextureLoader();
  private scenes = new Map<AnyModelName, THREE.Group>();
  private loadingPromises = new Map<AnyModelName, Promise<THREE.Group>>();
  private textures = new Map<string, THREE.Texture>();

  constructor() {
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  async loadCoreAssets(
    onProgress?: (loaded: number, total: number, name: string) => void,
  ): Promise<void> {
    const total = CORE_VELORA_MODELS.length;
    let completed = 0;
    let cursor = 0;
    const concurrency = 6;

    const worker = async (): Promise<void> => {
      while (cursor < CORE_VELORA_MODELS.length) {
        const name = CORE_VELORA_MODELS[cursor++];
        await this.ensureModelLoaded(name);
        completed++;
        onProgress?.(completed, total, name);
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  }

  async loadExtraEnvironmentAssets(): Promise<void> {
    for (const name of ['Alpine_Rocks', 'Alpine_Villa', 'Avenue_Road', 'Russian_Roads', 'LowPoly_Forest'] as ExtraModelName[]) {
      await this.ensureModelLoaded(name).catch(() => null);
    }
  }

  private resolvePublicUrl(relativePath: string): string {
    const base = import.meta.env.BASE_URL || '/';
    const cleanBase = base.endsWith('/') ? base : `${base}/`;
    const cleanRel = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
    return `${cleanBase}${cleanRel}`;
  }

  async ensureModelLoaded(name: AnyModelName): Promise<THREE.Group> {
    const existing = this.scenes.get(name);
    if (existing) return existing;

    let promise = this.loadingPromises.get(name);
    if (!promise) {
      const url = this.resolvePublicUrl(`Models/${name}.glb`);
      const attemptLoad = async (): Promise<THREE.Group> => {
        try {
          const gltf = await this.loader.loadAsync(url);
          gltf.scene.updateMatrixWorld(true);
          this.scenes.set(name, gltf.scene);
          return gltf.scene;
        } catch (err) {
          await new Promise((r) => setTimeout(r, 150));
          const gltf = await this.loader.loadAsync(url);
          gltf.scene.updateMatrixWorld(true);
          this.scenes.set(name, gltf.scene);
          return gltf.scene;
        }
      };
      promise = attemptLoad().catch((err) => {
        this.loadingPromises.delete(name);
        throw err;
      });
      this.loadingPromises.set(name, promise);
    }
    return promise;
  }

  async loadTexture(url: string, isColor = true, anisotropy = 4): Promise<THREE.Texture | null> {
    const resolved = url.startsWith('http') || url.startsWith('data:') ? url : this.resolvePublicUrl(url);
    const cached = this.textures.get(resolved);
    if (cached) return cached;
    try {
      const tex = await this.texLoader.loadAsync(resolved);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = anisotropy;
      this.textures.set(resolved, tex);
      return tex;
    } catch {
      return null;
    }
  }

  hasModel(name: AnyModelName): boolean {
    return this.scenes.has(name);
  }

  getModelScene(name: AnyModelName): THREE.Group {
    const s = this.scenes.get(name);
    if (!s) {
      throw new Error(`Model not loaded: ${name}`);
    }
    return s;
  }

  cloneModel(name: AnyModelName): THREE.Group {
    return this.getModelScene(name).clone(true);
  }

  extractFirstMaterialTexture(name: AnyModelName): { map: THREE.Texture | null; normalMap: THREE.Texture | null; roughnessMap: THREE.Texture | null } {
    if (!this.scenes.has(name)) return { map: null, normalMap: null, roughnessMap: null };
    const root = this.getModelScene(name);
    let map: THREE.Texture | null = null;
    let normalMap: THREE.Texture | null = null;
    let roughnessMap: THREE.Texture | null = null;
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || map) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial && m.map) {
          map = m.map;
          normalMap = m.normalMap;
          roughnessMap = m.roughnessMap;
          break;
        }
      }
    });
    return { map, normalMap, roughnessMap };
  }

  extractMeshParts(name: AnyModelName, resources: ResourceManager): MeshPart[] {
    const root = this.getModelScene(name);
    root.updateMatrixWorld(true);
    const parts: MeshPart[] = [];
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const localMatrix = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld);
      const geo = obj.geometry.clone();
      geo.applyMatrix4(localMatrix);
      resources.trackGeometry(geo);

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const mat = mats[0] ?? new THREE.MeshStandardMaterial({ color: 0xcccccc });
      resources.trackMaterial(mat);

      parts.push({
        geometry: geo,
        material: mat,
        localMatrix: new THREE.Matrix4(),
        castShadow: !name.includes('Grass') && !name.includes('Road'),
        receiveShadow: true,
      });
    });

    return parts;
  }
}
