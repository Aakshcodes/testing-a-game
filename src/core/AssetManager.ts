import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ResourceManager } from '../optimization/ResourceManager';

export const CRITICAL_VELORA_MODELS = [
  'Vela_GT',
  'Guardrail',
  'Delineator',
  'Streetlamp',
  'Chalet',
  'Spruce',
  'Boulder_01',
  'Grass',
] as const;

export const SECONDARY_VELORA_MODELS = [
  'Fir',
  'Young_Pine',
  'Autumn_Maple',
  'Boulder_02',
  'Boulder_03',
  'Fence',
  'Cone',
  'Chevron_Left',
  'Chevron_Right',
  'Speed_50',
] as const;

export const EXTRA_USER_MODELS = [
  'Mercedes_C63_DTM',
  'Road_Roller',
  'Road_Roller_ARP35',
  'Alpine_Rocks',
  'Alpine_Villa',
  'Avenue_Road',
  'Russian_Roads',
  'LowPoly_Forest',
  'Desert_Houses',
  'Old_Concrete_Buildings',
  'City_Building_Pack',
] as const;

export type CriticalModelName = (typeof CRITICAL_VELORA_MODELS)[number];
export type SecondaryModelName = (typeof SECONDARY_VELORA_MODELS)[number];
export type CoreModelName = CriticalModelName | SecondaryModelName;
export type ExtraModelName = (typeof EXTRA_USER_MODELS)[number];
export type AnyModelName = CoreModelName | ExtraModelName;
export type NetworkProfile = 'slow' | 'medium' | 'fast';

interface NetworkConnectionLike {
  saveData?: boolean;
  effectiveType?: string;
}

export function getNetworkProfile(): NetworkProfile {
  if (typeof navigator === 'undefined') return 'fast';
  const conn = (navigator as unknown as { connection?: NetworkConnectionLike }).connection;
  if (!conn) return 'fast';
  if (conn.saveData) return 'slow';
  const eff = conn.effectiveType ?? '4g';
  if (eff === 'slow-2g' || eff === '2g') return 'slow';
  if (eff === '3g') return 'medium';
  return 'fast';
}

export interface MeshPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  localMatrix: THREE.Matrix4;
  castShadow: boolean;
  receiveShadow: boolean;
}

export interface BuildingArchetype {
  id: string;
  parts: MeshPart[];
  size: THREE.Vector3;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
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

  private resolvePublicUrl(relativePath: string): string {
    const base = import.meta.env.BASE_URL || '/';
    const cleanBase = base.endsWith('/') ? base : `${base}/`;
    const cleanRel = relativePath.startsWith('/') ? relativePath.slice(1) : relativePath;
    return `${cleanBase}${cleanRel}`;
  }

  private async runWithRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
    let lastError: unknown;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        if (i < attempts - 1) {
          await sleep(350 * Math.pow(2, i));
        }
      }
    }
    throw lastError;
  }

  async loadCriticalAssets(
    selectedVehicleModel: AnyModelName,
    onProgress?: (loaded: number, total: number, name: string) => void,
  ): Promise<void> {
    const queue: AnyModelName[] = [...CRITICAL_VELORA_MODELS];
    if (!queue.includes(selectedVehicleModel)) {
      queue.unshift(selectedVehicleModel);
    }
    const total = queue.length;
    let completed = 0;

    // Limit concurrency on slow networks so critical models don't starve each other
    const profile = getNetworkProfile();
    const concurrency = profile === 'slow' ? 2 : profile === 'medium' ? 4 : 8;
    let cursor = 0;

    const worker = async () => {
      while (cursor < queue.length) {
        const name = queue[cursor++];
        try {
          await this.ensureModelLoaded(name);
        } catch (err) {
          if (name === selectedVehicleModel) {
            throw err;
          }
          // Non-vehicle props fail gracefully so weak networks never block game startup
          console.warn(`Optional critical prop skipped (${name}):`, err);
        }
        completed++;
        onProgress?.(completed, total, name);
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()));
  }

  async loadSecondaryAssets(): Promise<void> {
    const profile = getNetworkProfile();
    const concurrency = profile === 'slow' ? 1 : profile === 'medium' ? 2 : 4;
    const queue: AnyModelName[] = [
      'Mercedes_C63_DTM',
      ...SECONDARY_VELORA_MODELS,
      'Desert_Houses',
    ];
    if (profile !== 'slow') {
      queue.push(
        'Alpine_Villa',
        'Old_Concrete_Buildings',
        'City_Building_Pack',
        'Alpine_Rocks',
        'LowPoly_Forest',
        'Road_Roller',
        'Road_Roller_ARP35',
      );
    }

    let cursor = 0;
    const worker = async () => {
      while (cursor < queue.length) {
        const name = queue[cursor++];
        await this.ensureModelLoaded(name).catch(() => null);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, () => worker()));
  }

  async ensureModelLoaded(name: AnyModelName): Promise<THREE.Group> {
    const existing = this.scenes.get(name);
    if (existing) return existing;

    let promise = this.loadingPromises.get(name);
    if (!promise) {
      const url = this.resolvePublicUrl(`Models/${name}.glb`);
      promise = this.runWithRetry(() => this.loader.loadAsync(url), 3)
        .then((gltf) => {
          gltf.scene.updateMatrixWorld(true);
          this.scenes.set(name, gltf.scene);
          return gltf.scene;
        })
        .catch((err) => {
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
      const tex = await this.runWithRetry(() => this.texLoader.loadAsync(resolved), 3);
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

  private dequantizeGeometry(geo: THREE.BufferGeometry): void {
    const v = new THREE.Vector3();
    for (const attrName of ['position', 'normal'] as const) {
      const attr = geo.getAttribute(attrName);
      if (attr && !(attr.array instanceof Float32Array)) {
        const floats = new Float32Array(attr.count * 3);
        for (let i = 0; i < attr.count; i++) {
          v.fromBufferAttribute(attr, i);
          floats[i * 3] = v.x;
          floats[i * 3 + 1] = v.y;
          floats[i * 3 + 2] = v.z;
        }
        geo.setAttribute(attrName, new THREE.BufferAttribute(floats, 3));
      }
    }
  }

  extractMeshParts(name: AnyModelName, resources: ResourceManager): MeshPart[] {
    if (!this.scenes.has(name)) return [];
    const root = this.getModelScene(name);
    root.updateMatrixWorld(true);
    const parts: MeshPart[] = [];
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const localMatrix = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld);
      const geo = obj.geometry.clone();
      this.dequantizeGeometry(geo);
      geo.applyMatrix4(localMatrix);
      resources.trackGeometry(geo);

      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      const mat = mats[0] ?? resources.trackMaterial(new THREE.MeshStandardMaterial({ color: 0xcccccc }));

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

  /**
   * Extracts individual centered & ground-aligned building archetypes from multi-building GLB packs.
   * Supports prefix grouping (e.g. Old_Concrete_Buildings), per-node splitting (Desert_Houses),
   * and spatial XZ bounding-box clustering (City_Building_Pack).
   */
  extractBuildingArchetypes(
    name: AnyModelName,
    resources: ResourceManager,
    mode: 'per-node' | 'by-prefix' | 'spatial-cluster',
    targetHeightRange: [number, number],
  ): BuildingArchetype[] {
    if (!this.scenes.has(name)) return [];
    const root = this.getModelScene(name);
    root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();

    interface RawMeshItem {
      mesh: THREE.Mesh;
      localMatrix: THREE.Matrix4;
      box: THREE.Box3;
      groupKey: string;
    }

    const items: RawMeshItem[] = [];
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const localMatrix = new THREE.Matrix4().multiplyMatrices(rootInv, obj.matrixWorld);
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
      const box = obj.geometry.boundingBox!.clone().applyMatrix4(localMatrix);
      const sz = new THREE.Vector3();
      box.getSize(sz);
      if (sz.y < 0.05 || Math.max(sz.x, sz.z) < 0.05) return;
      if (mode === 'spatial-cluster' && Math.max(sz.x, sz.z) > 250) return;

      let groupKey = obj.name || `node_${items.length}`;
      if (mode === 'by-prefix') {
        const m = obj.name.match(/^(building[\s_]*\d+)/i);
        groupKey = m ? m[1].toLowerCase() : obj.name;
      }
      items.push({ mesh: obj, localMatrix, box, groupKey });
    });

    if (items.length === 0) return [];

    const groups = new Map<string, RawMeshItem[]>();
    if (mode === 'spatial-cluster') {
      const parent = items.map((_, i) => i);
      const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      const unite = (a: number, b: number) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[rb] = ra;
      };
      const margin = 4.5;
      for (let i = 0; i < items.length; i++) {
        const a = items[i].box;
        for (let j = i + 1; j < items.length; j++) {
          const b = items[j].box;
          const overlapX = a.max.x + margin >= b.min.x && b.max.x + margin >= a.min.x;
          const overlapZ = a.max.z + margin >= b.min.z && b.max.z + margin >= a.min.z;
          const overlapY = a.max.y + margin >= b.min.y && b.max.y + margin >= a.min.y;
          if (overlapX && overlapZ && overlapY) {
            unite(i, j);
          }
        }
      }
      for (let i = 0; i < items.length; i++) {
        const key = `cluster_${find(i)}`;
        const arr = groups.get(key) ?? [];
        arr.push(items[i]);
        groups.set(key, arr);
      }
    } else {
      for (const item of items) {
        const arr = groups.get(item.groupKey) ?? [];
        arr.push(item);
        groups.set(item.groupKey, arr);
      }
    }

    const archetypes: BuildingArchetype[] = [];
    const [minTargetH, maxTargetH] = targetHeightRange;

    for (const [id, groupItems] of groups.entries()) {
      const totalBox = new THREE.Box3();
      for (const it of groupItems) totalBox.union(it.box);
      const rawSize = new THREE.Vector3();
      totalBox.getSize(rawSize);
      if (rawSize.y <= 0.1 || Math.max(rawSize.x, rawSize.z) > rawSize.y * 4.5) continue;
      if (mode === 'spatial-cluster' && Math.min(rawSize.x, rawSize.z) < rawSize.y * 0.18) continue;

      const rawCenter = new THREE.Vector3();
      totalBox.getCenter(rawCenter);

      // Normalize scale uniformly into realistic architectural height range
      const desiredH = THREE.MathUtils.clamp(
        minTargetH + ((archetypes.length * 0.37) % 1) * (maxTargetH - minTargetH),
        minTargetH,
        maxTargetH,
      );
      const scale = desiredH / rawSize.y;
      const centerOffset = new THREE.Matrix4().makeTranslation(-rawCenter.x, -totalBox.min.y, -rawCenter.z);
      const scaleMat = new THREE.Matrix4().makeScale(scale, scale, scale);
      const bakeRoot = new THREE.Matrix4().multiplyMatrices(scaleMat, centerOffset);

      const parts: MeshPart[] = [];
      for (const it of groupItems) {
        const geo = it.mesh.geometry.clone();
        this.dequantizeGeometry(geo);
        const combined = new THREE.Matrix4().multiplyMatrices(bakeRoot, it.localMatrix);
        geo.applyMatrix4(combined);
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
        resources.trackGeometry(geo);
        const mats = Array.isArray(it.mesh.material) ? it.mesh.material : [it.mesh.material];
        const mat = mats[0] ?? resources.trackMaterial(new THREE.MeshStandardMaterial({ color: 0x999999 }));
        parts.push({
          geometry: geo,
          material: mat,
          localMatrix: new THREE.Matrix4(),
          castShadow: true,
          receiveShadow: true,
        });
      }

      archetypes.push({
        id,
        parts,
        size: new THREE.Vector3(rawSize.x * scale, rawSize.y * scale, rawSize.z * scale),
      });
    }

    return archetypes;
  }
}
