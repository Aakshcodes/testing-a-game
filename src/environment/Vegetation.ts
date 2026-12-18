import * as THREE from 'three';
import { AnyModelName, AssetManager, CoreModelName, getNetworkProfile } from '../core/AssetManager';
import { ResourceManager } from '../optimization/ResourceManager';
import { RoadGenerator } from './RoadGenerator';
import { TerrainGenerator } from './TerrainGenerator';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Vegetation {
  readonly group = new THREE.Group();
  private grassUniformTime = { value: 0 };
  private grassUniformWind = { value: 1.0 };

  constructor(
    terrain: TerrainGenerator,
    road: RoadGenerator,
    assets: AssetManager,
    treeCount: number,
    grassCount: number,
    seed: number,
    resources: ResourceManager,
  ) {
    this.group.name = 'AlpineVegetation';
    const rand = mulberry32(seed + 911);
    const dummy = new THREE.Object3D();
    const minRoadClearance = road.roadWidth * 0.5 + 3.4;

    const pickCorridorOrField = (
      nearRatio: number,
      nearMin: number,
      nearMax: number,
      fieldSpan: number,
    ): { x: number; z: number } => {
      if (rand() < nearRatio && road.samples.length > 0) {
        const s = road.samples[Math.floor(rand() * road.samples.length)];
        const side = rand() < 0.5 ? -1 : 1;
        const lat = side * (nearMin + rand() * (nearMax - nearMin));
        const along = (rand() - 0.5) * 6.0;
        return {
          x: s.position.x + s.right.x * lat + s.tangent.x * along,
          z: s.position.z + s.right.z * lat + s.tangent.z * along,
        };
      }
      return {
        x: (rand() - 0.5) * fieldSpan,
        z: (rand() - 0.5) * fieldSpan,
      };
    };

    const worldGen = resources.generation;
    const streamOrPlace = (
      modelName: AnyModelName,
      matrices: THREE.Matrix4[],
      castShadow: boolean,
      windSway: boolean,
    ) => {
      if (matrices.length === 0) return;
      if (assets.hasModel(modelName)) {
        this.spawnChunkedInstanced(assets, modelName, matrices, resources, castShadow, windSway);
        return;
      }
      void assets
        .ensureModelLoaded(modelName)
        .then(() => {
          if (resources.generation !== worldGen) return;
          this.spawnChunkedInstanced(assets, modelName, matrices, resources, castShadow, windSway);
        })
        .catch(() => {});
    };

    // 1. All 4 tree species — split into near-road shadow-casting band & far ridge non-shadow chunks
    const species: CoreModelName[] = ['Spruce', 'Fir', 'Young_Pine', 'Autumn_Maple'];
    const perSpecies = Math.max(40, Math.floor(treeCount / species.length));

    for (const modelName of species) {
      const nearMats: THREE.Matrix4[] = [];
      const farMats: THREE.Matrix4[] = [];
      let attempts = 0;
      while (nearMats.length + farMats.length < perSpecies && attempts < perSpecies * 16) {
        attempts++;
        const { x, z } = pickCorridorOrField(0.76, minRoadClearance + 0.8, 36, 920);
        const { height, roadDist } = terrain.sampleHeightAndRoadDist(x, z);
        if (roadDist < minRoadClearance + 0.8 || height < road.waterLevel + 1.6 || height > 54) {
          continue;
        }
        const { minH, span } = this.sampleFootprint(terrain, x, z, height, 1.4);
        if (span > 2.4) continue;

        const scale = 0.85 + rand() * 0.82;
        dummy.position.set(x, minH - 0.35, z);
        dummy.rotation.set((rand() - 0.5) * 0.04, rand() * Math.PI * 2, (rand() - 0.5) * 0.04);
        dummy.scale.set(scale, scale * (0.9 + rand() * 0.25), scale);
        dummy.updateMatrix();
        if (roadDist < 26) {
          nearMats.push(dummy.matrix.clone());
        } else {
          farMats.push(dummy.matrix.clone());
        }
      }
      streamOrPlace(modelName, nearMats, true, false);
      streamOrPlace(modelName, farMats, false, false);
    }

    // 2. Dense roadside, steep embankment scree & lake shoreline Boulders (Boulder_01, Boulder_02, Boulder_03)
    const boulderModels: CoreModelName[] = ['Boulder_01', 'Boulder_02', 'Boulder_03'];
    const perBoulder = Math.max(54, Math.floor((treeCount * 0.78) / 3));
    for (let bi = 0; bi < boulderModels.length; bi++) {
      const bName = boulderModels[bi];
      const nearMats: THREE.Matrix4[] = [];
      const farMats: THREE.Matrix4[] = [];
      let attempts = 0;
      while (nearMats.length + farMats.length < perBoulder && attempts < perBoulder * 16) {
        attempts++;
        const isScreeCluster = rand() < 0.32;
        const s = isScreeCluster ? 0.48 + rand() * 0.95 : 0.76 + rand() * 1.65;
        const minClear = road.roadWidth * 0.5 + (isScreeCluster ? 2.5 : 3.0) + s * 1.05;
        let x: number;
        let z: number;

        // Place ~24% of boulders naturally around the undulating alpine lake shore
        if (rand() < 0.24) {
          const ang = rand() * Math.PI * 2;
          const rad = 70 + rand() * 68;
          x = road.lakeCenter.x + Math.cos(ang) * rad;
          z = road.lakeCenter.z + Math.sin(ang) * rad;
        } else {
          const pt = pickCorridorOrField(0.86, minClear, isScreeCluster ? 18 : 28, 860);
          x = pt.x;
          z = pt.z;
        }

        const { height, roadDist } = terrain.sampleHeightAndRoadDist(x, z);
        if (roadDist < minClear || height < road.waterLevel - 0.35 || height > 56) continue;
        const { minH, span } = this.sampleFootprint(terrain, x, z, height, s * 0.8);
        if (span > (isScreeCluster ? 3.2 : 2.3)) continue;

        dummy.position.set(x, minH - (isScreeCluster ? 0.52 : 0.42) * s, z);
        dummy.rotation.set(rand() * 0.35, rand() * Math.PI * 2, rand() * 0.35);
        dummy.scale.set(
          s * (isScreeCluster ? 1.15 : 1.0),
          s * (isScreeCluster ? 0.55 + rand() * 0.35 : 0.72 + rand() * 0.4),
          s * (isScreeCluster ? 1.12 : 1.0),
        );
        dummy.updateMatrix();
        if (roadDist < 24) {
          nearMats.push(dummy.matrix.clone());
        } else {
          farMats.push(dummy.matrix.clone());
        }
      }
      streamOrPlace(bName, nearMats, true, false);
      streamOrPlace(bName, farMats, false, false);
    }

    // 3. Roadside Grass tufts hugging verges & clearings (zero shadow-map overhead)
    const grassMatrices: THREE.Matrix4[] = [];
    let gAttempts = 0;
    while (grassMatrices.length < grassCount && gAttempts < grassCount * 16) {
      gAttempts++;
      const { x, z } = pickCorridorOrField(0.92, road.roadWidth * 0.5 + 1.6, 16, 680);
      const { height, roadDist } = terrain.sampleHeightAndRoadDist(x, z);
      if (roadDist < road.roadWidth * 0.5 + 1.4 || height < road.waterLevel + 0.3 || height > 48) {
        continue;
      }

      const s = 0.8 + rand() * 0.9;
      dummy.position.set(x, height - 0.14, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      grassMatrices.push(dummy.matrix.clone());
    }
    streamOrPlace('Grass', grassMatrices, false, true);

    // 4. Roadside Cliff Outcrops & LowPoly_Forest groves (skipped on slow 2G/Save-Data networks)
    if (getNetworkProfile() !== 'slow') {
      void assets
        .ensureModelLoaded('Alpine_Rocks')
        .then(() => {
          if (resources.generation !== worldGen) return;
          this.placeCanyonRocks(terrain, road, assets, rand, resources);
        })
        .catch(() => {});

      void assets
        .ensureModelLoaded('LowPoly_Forest')
        .then(() => {
          if (resources.generation !== worldGen) return;
          this.placeLowPolyForestGroves(terrain, road, assets, rand, resources);
        })
        .catch(() => {});
    }
  }

  private sampleFootprint(
    terrain: TerrainGenerator,
    x: number,
    z: number,
    centerHeight: number,
    radius: number,
  ): { minH: number; span: number } {
    const h1 = terrain.sampleHeightAndRoadDist(x + radius, z).height;
    const h2 = terrain.sampleHeightAndRoadDist(x - radius, z).height;
    const h3 = terrain.sampleHeightAndRoadDist(x, z + radius).height;
    const h4 = terrain.sampleHeightAndRoadDist(x, z - radius).height;
    const minH = Math.min(centerHeight, h1, h2, h3, h4);
    const maxH = Math.max(centerHeight, h1, h2, h3, h4);
    return { minH, span: maxH - minH };
  }

  private placeCanyonRocks(
    terrain: TerrainGenerator,
    road: RoadGenerator,
    assets: AssetManager,
    rand: () => number,
    resources: ResourceManager,
  ): void {
    const raw = assets.getModelScene('Alpine_Rocks');
    const box = new THREE.Box3().setFromObject(raw);
    const size = new THREE.Vector3();
    box.getSize(size);
    const normScale = 13.5 / Math.max(1, size.x, size.z);

    const dummy = new THREE.Object3D();
    const matrices: THREE.Matrix4[] = [];
    let attempts = 0;
    const minDist = road.roadWidth * 0.5 + 10.5;

    while (matrices.length < 24 && attempts < 300) {
      attempts++;
      const s = road.samples[Math.floor(rand() * road.samples.length)];
      const side = rand() < 0.5 ? -1 : 1;
      const lat = side * (minDist + rand() * 22);
      const x = s.position.x + s.right.x * lat;
      const z = s.position.z + s.right.z * lat;
      const { height, roadDist } = terrain.sampleHeightAndRoadDist(x, z);
      if (roadDist < minDist || height < road.waterLevel + 0.5) continue;

      const { minH, span } = this.sampleFootprint(terrain, x, z, height, 5.5);
      if (span > 5.5) continue;

      const scale = normScale * (0.7 + rand() * 0.6);
      dummy.position.set(x, minH - box.min.y * scale - 0.85, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }
    this.spawnChunkedInstanced(assets, 'Alpine_Rocks', matrices, resources, false, false);
  }

  private placeLowPolyForestGroves(
    terrain: TerrainGenerator,
    road: RoadGenerator,
    assets: AssetManager,
    rand: () => number,
    resources: ResourceManager,
  ): void {
    const raw = assets.getModelScene('LowPoly_Forest');
    const box = new THREE.Box3().setFromObject(raw);
    const size = new THREE.Vector3();
    box.getSize(size);
    const normScale = 18.0 / Math.max(1, size.x, size.z);

    const dummy = new THREE.Object3D();
    const matrices: THREE.Matrix4[] = [];
    let attempts = 0;
    const minDist = road.roadWidth * 0.5 + 15.0;

    while (matrices.length < 12 && attempts < 280) {
      attempts++;
      const s = road.samples[Math.floor(rand() * road.samples.length)];
      const side = rand() < 0.5 ? -1 : 1;
      const lat = side * (minDist + rand() * 32);
      const x = s.position.x + s.right.x * lat;
      const z = s.position.z + s.right.z * lat;
      const { height, roadDist } = terrain.sampleHeightAndRoadDist(x, z);
      if (roadDist < minDist || height < road.waterLevel + 1.2 || height > 38) continue;

      const { minH, span } = this.sampleFootprint(terrain, x, z, height, 8.0);
      if (span > 3.0) continue;

      const scale = normScale * (0.85 + rand() * 0.3);
      dummy.position.set(x, minH - box.min.y * scale - 0.35, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      matrices.push(dummy.matrix.clone());
    }
    this.spawnChunkedInstanced(assets, 'LowPoly_Forest', matrices, resources, false, false);
  }

  private spawnChunkedInstanced(
    assets: AssetManager,
    name: AnyModelName,
    matrices: THREE.Matrix4[],
    resources: ResourceManager,
    castShadow: boolean,
    windSway: boolean,
  ): void {
    if (matrices.length === 0) return;
    const parts = assets.extractMeshParts(name, resources);

    // Spatial 200 m grid cells let Three.js hardware frustum culling skip off-screen forest/rock clusters
    const chunkSize = 200;
    const buckets = new Map<string, THREE.Matrix4[]>();
    const tmpPos = new THREE.Vector3();
    for (const m of matrices) {
      tmpPos.setFromMatrixPosition(m);
      const key = `${Math.floor(tmpPos.x / chunkSize)},${Math.floor(tmpPos.z / chunkSize)}`;
      const arr = buckets.get(key) ?? [];
      arr.push(m);
      buckets.set(key, arr);
    }

    for (const part of parts) {
      let mat = part.material;
      if (windSway && mat instanceof THREE.MeshStandardMaterial) {
        const cloned = resources.trackMaterial(mat.clone());
        cloned.onBeforeCompile = (shader) => {
          shader.uniforms.uTime = this.grassUniformTime;
          shader.uniforms.uWind = this.grassUniformWind;
          shader.vertexShader = shader.vertexShader
            .replace(
              '#include <common>',
              `#include <common>
               uniform float uTime;
               uniform float uWind;`,
            )
            .replace(
              '#include <begin_vertex>',
              `#include <begin_vertex>
               float sway = max(0.0, position.y);
               #ifdef USE_INSTANCING
                 float phase = instanceMatrix[3][0] * 0.3 + instanceMatrix[3][2] * 0.25;
               #else
                 float phase = 0.0;
               #endif
               transformed.x += sin(uTime * 2.2 + phase) * 0.14 * sway * uWind;`,
            );
        };
        mat = cloned;
      }

      for (const cellMatrices of buckets.values()) {
        const inst = new THREE.InstancedMesh(part.geometry, mat, cellMatrices.length);
        inst.castShadow = castShadow;
        inst.receiveShadow = true;
        inst.frustumCulled = true;
        for (let i = 0; i < cellMatrices.length; i++) {
          inst.setMatrixAt(i, cellMatrices[i]);
        }
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        this.group.add(inst);
      }
    }
  }

  update(time: number, windStrength: number): void {
    this.grassUniformTime.value = time;
    this.grassUniformWind.value = windStrength;
  }
}
