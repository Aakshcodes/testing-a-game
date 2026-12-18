import * as THREE from 'three';
import { ROAD_STYLES, RoadStyleId, RoutePreset } from '../config/GameConfig';
import { AnyModelName, AssetManager } from '../core/AssetManager';
import { ResourceManager } from '../optimization/ResourceManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { ProceduralTextures } from '../rendering/ProceduralTextures';

export interface RoadSample {
  index: number;
  t: number;
  distance: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  width: number;
  curvature: number;
  bankAngle: number;
  isLakeView: boolean;
}

export interface CheckpointData {
  index: number;
  sample: RoadSample;
  width: number;
}

function addInstancedModelGroup(
  parent: THREE.Group,
  assets: AssetManager,
  name: AnyModelName,
  matrices: THREE.Matrix4[],
  resources: ResourceManager,
  castShadow = true,
): THREE.Material[] {
  if (matrices.length === 0) return [];
  const parts = assets.extractMeshParts(name, resources);
  const mats: THREE.Material[] = [];

  for (const part of parts) {
    const inst = new THREE.InstancedMesh(part.geometry, part.material, matrices.length);
    inst.castShadow = castShadow && part.castShadow;
    inst.receiveShadow = part.receiveShadow;
    for (let i = 0; i < matrices.length; i++) {
      inst.setMatrixAt(i, matrices[i]);
    }
    inst.instanceMatrix.needsUpdate = true;
    parent.add(inst);
    mats.push(part.material);
  }
  return mats;
}

export class RoadGenerator {
  readonly group = new THREE.Group();
  readonly samples: RoadSample[] = [];
  readonly checkpoints: CheckpointData[] = [];
  readonly totalLength: number;
  readonly closedLoop: boolean;
  readonly roadWidth: number;
  readonly roadStyle: RoadStyleId;
  readonly baseGripMultiplier: number;
  readonly roadMesh: THREE.Mesh;
  readonly roadMaterial: THREE.MeshStandardMaterial;
  readonly shoulderMaterial: THREE.MeshStandardMaterial;
  readonly waterLevel: number;
  readonly lakeCenter: THREE.Vector3;

  private curve: THREE.CatmullRomCurve3;
  private gridBuckets = new Map<string, number[]>();
  private readonly cellSize = 28;
  private lampLedMaterials: THREE.MeshStandardMaterial[] = [];
  private roadWetUniform = { value: 0 };

  constructor(
    preset: RoutePreset,
    roadStyle: RoadStyleId,
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
    maxAnisotropy: number,
    textureSize = 1024,
  ) {
    this.group.name = 'AlpineRoadSystem';
    this.closedLoop = preset.closedLoop;
    this.roadStyle = roadStyle;
    this.waterLevel = preset.waterLevel;
    this.lakeCenter = new THREE.Vector3(...preset.lakeCenter);
    const styleCfg = ROAD_STYLES.find((s) => s.id === roadStyle) ?? ROAD_STYLES[0];
    this.roadWidth = styleCfg.width;
    this.baseGripMultiplier = styleCfg.gripMultiplier;

    const controlPoints = this.buildControlPoints(preset);
    this.curve = new THREE.CatmullRomCurve3(controlPoints, preset.closedLoop, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();

    const sampleCount = Math.max(360, Math.round(this.totalLength / 3.5));
    const rawPoints = this.curve.getSpacedPoints(sampleCount);
    if (preset.closedLoop) rawPoints.pop();

    const worldUp = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i < rawPoints.length; i++) {
      const prevIdx = preset.closedLoop ? (i - 1 + rawPoints.length) % rawPoints.length : Math.max(0, i - 1);
      const nextIdx = preset.closedLoop ? (i + 1) % rawPoints.length : Math.min(rawPoints.length - 1, i + 1);
      const prev = rawPoints[prevIdx];
      const curr = rawPoints[i];
      const next = rawPoints[nextIdx];

      const tangent = new THREE.Vector3().subVectors(next, prev).normalize();
      const t1 = new THREE.Vector3().subVectors(curr, prev);
      const t2 = new THREE.Vector3().subVectors(next, curr);
      if (t1.lengthSq() > 1e-6) t1.normalize();
      if (t2.lengthSq() > 1e-6) t2.normalize();
      const crossY = t1.x * t2.z - t1.z * t2.x;
      const curvature = Math.max(-1, Math.min(1, crossY * 18));
      const bankAngle = THREE.MathUtils.clamp(curvature * 0.1, -0.095, 0.095);

      const flatRight = new THREE.Vector3().crossVectors(tangent, worldUp).normalize();
      const right = flatRight.clone().applyAxisAngle(tangent, bankAngle).normalize();
      const up = new THREE.Vector3().crossVectors(right, tangent).normalize();

      const t = i / (preset.closedLoop ? rawPoints.length : Math.max(1, rawPoints.length - 1));
      const distToLake = Math.hypot(curr.x - this.lakeCenter.x, curr.z - this.lakeCenter.z);

      this.samples.push({
        index: i,
        t,
        distance: t * this.totalLength,
        position: curr.clone(),
        tangent,
        right,
        up,
        width: this.roadWidth,
        curvature,
        bankAngle,
        isLakeView: distToLake < 130,
      });

      const key = this.cellKey(curr.x, curr.z);
      let bucket = this.gridBuckets.get(key);
      if (!bucket) {
        bucket = [];
        this.gridBuckets.set(key, bucket);
      }
      bucket.push(i);
    }

    const texSet =
      roadStyle === 'avenue'
        ? ProceduralTextures.createAvenueTextures(resources, maxAnisotropy, textureSize)
        : roadStyle === 'cobble'
          ? ProceduralTextures.createCobbleTextures(resources, maxAnisotropy, textureSize)
          : ProceduralTextures.createRoadTextures(resources, maxAnisotropy, textureSize);

    this.roadMaterial = resources.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: texSet.colorMap,
        normalMap: texSet.normalMap,
        normalScale: new THREE.Vector2(0.7, 0.7),
        roughnessMap: texSet.roughnessMap,
        roughness: 0.9,
        metalness: 0.05,
        envMapIntensity: 1.05,
      }),
    );

    this.roadMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uWetness = this.roadWetUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vRoadWorldPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWetness;
           varying vec3 vRoadWorldPos;
           float rHash(vec2 p) {
             p = fract(p * vec2(123.34, 456.21));
             p += dot(p, p + 45.32);
             return fract(p.x * p.y);
           }
           float rNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(rHash(i), rHash(i + vec2(1.0, 0.0)), u.x),
               mix(rHash(i + vec2(0.0, 1.0)), rHash(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float aggSparkle = fract(sin(dot(floor(vRoadWorldPos.xz * 24.0), vec2(12.9898, 78.233))) * 43758.5453);
           float microBreakup = rNoise(vRoadWorldPos.xz * 0.75) * 0.65 + rNoise(vRoadWorldPos.xz * 3.2) * 0.35;
           diffuseColor.rgb *= (0.91 + microBreakup * 0.16) * (0.95 + step(0.92, aggSparkle) * 0.13);
           diffuseColor.rgb *= mix(1.0, 0.62, clamp(uWetness, 0.0, 1.0));`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float puddleWave = sin(vRoadWorldPos.x * 0.17 + vRoadWorldPos.z * 0.11) * cos(vRoadWorldPos.z * 0.23 - vRoadWorldPos.x * 0.13);
           float puddleMask = smoothstep(0.16, 0.56, puddleWave) * clamp(uWetness, 0.0, 1.0);
           roughnessFactor = mix(roughnessFactor, 0.08, puddleMask * 0.94);`,
        );
    };

    this.shoulderMaterial = resources.trackMaterial(
      new THREE.MeshStandardMaterial({
        map: texSet.shoulderMap,
        normalMap: texSet.shoulderNormalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.92,
        metalness: 0.02,
      }),
    );

    this.applyRoadStyleTextures(roadStyle, assets, resources, maxAnisotropy);

    const roadGeometry = this.buildRoadSurfaceGeometry(resources);
    this.roadMesh = new THREE.Mesh(roadGeometry, this.roadMaterial);
    this.roadMesh.receiveShadow = true;
    this.roadMesh.name = 'RoadSurface';
    this.group.add(this.roadMesh);

    const shoulderGeo = this.buildShoulderGeometry(resources);
    const shoulderMesh = new THREE.Mesh(shoulderGeo, this.shoulderMaterial);
    shoulderMesh.receiveShadow = true;
    this.group.add(shoulderMesh);

    physics.addStaticTrimesh(roadGeometry, 1.18 * this.baseGripMultiplier, 0.02);
    physics.addStaticTrimesh(shoulderGeo, 0.84, 0.04);

    this.placeRoadsideProps(assets, physics, resources);
    this.buildCheckpoints(preset.gateCount);
  }

  private applyRoadStyleTextures(
    style: RoadStyleId,
    assets: AssetManager,
    resources: ResourceManager,
    anisotropy: number,
  ): void {
    if (style === 'tarmac' || style === 'cobble') {
      this.roadMaterial.color.setHex(0xffffff);
      this.shoulderMaterial.color.setHex(style === 'cobble' ? 0x9c8e78 : 0xffffff);
      return;
    }

    if (style === 'snow') {
      this.roadMaterial.color.setHex(0xdce6f2);
      this.shoulderMaterial.color.setHex(0xeaf2fa);
      const gen = resources.generation;
      void Promise.all([
        assets.loadTexture('Textures/snow/snow_road_albedo.jpg', true, anisotropy),
        assets.loadTexture('Textures/snow/snow_road_roughness.jpg', false, anisotropy),
      ]).then(([alb, rough]) => {
        if (resources.generation !== gen) return;
        if (alb) {
          this.roadMaterial.map = alb;
          this.roadMaterial.needsUpdate = true;
        }
        if (rough) {
          this.roadMaterial.roughnessMap = rough;
          this.roadMaterial.needsUpdate = true;
        }
      });
      return;
    }

    if (style === 'avenue') {
      this.roadMaterial.color.setHex(0xffffff);
      this.shoulderMaterial.color.setHex(0xa8afb8);
    }
  }

  private buildControlPoints(preset: RoutePreset): THREE.Vector3[] {
    return preset.controlPoints.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  }

  private buildRoadSurfaceGeometry(resources: ResourceManager): THREE.BufferGeometry {
    const n = this.samples.length;
    const segCount = this.closedLoop ? n : n - 1;
    const cols = 3;
    const positions = new Float32Array((segCount + 1) * cols * 3);
    const uvs = new Float32Array((segCount + 1) * cols * 2);
    const indices: number[] = [];

    for (let i = 0; i <= segCount; i++) {
      const sample = this.samples[this.closedLoop ? i % n : Math.min(i, n - 1)];
      const halfW = this.roadWidth * 0.5;
      const vCoord =
        sample.distance / 12.0 +
        (i === segCount && this.closedLoop ? this.totalLength / 12.0 : 0);

      for (let c = 0; c < cols; c++) {
        const uRatio = c / (cols - 1);
        const lateral = (uRatio - 0.5) * 2 * halfW;
        const crown = c === 1 ? 0.035 : 0;

        const vIdx = i * cols + c;
        positions[vIdx * 3] = sample.position.x + sample.right.x * lateral + sample.up.x * crown;
        positions[vIdx * 3 + 1] = sample.position.y + sample.right.y * lateral + sample.up.y * crown;
        positions[vIdx * 3 + 2] = sample.position.z + sample.right.z * lateral + sample.up.z * crown;

        uvs[vIdx * 2] = uRatio;
        uvs[vIdx * 2 + 1] = vCoord;
      }

      if (i < segCount) {
        const r0 = i * cols;
        const r1 = (i + 1) * cols;
        for (let c = 0; c < cols - 1; c++) {
          indices.push(r0 + c, r0 + c + 1, r1 + c);
          indices.push(r0 + c + 1, r1 + c + 1, r1 + c);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return resources.trackGeometry(geo);
  }

  private buildShoulderGeometry(resources: ResourceManager): THREE.BufferGeometry {
    const n = this.samples.length;
    const segCount = this.closedLoop ? n : n - 1;
    const cols = 4;
    const positions = new Float32Array((segCount + 1) * cols * 3);
    const uvs = new Float32Array((segCount + 1) * cols * 2);
    const indices: number[] = [];

    const curbRise = this.roadStyle === 'avenue' ? 0.14 : -0.02;

    for (let i = 0; i <= segCount; i++) {
      const sample = this.samples[this.closedLoop ? i % n : Math.min(i, n - 1)];
      const halfW = this.roadWidth * 0.5;
      const outerW = halfW + (this.roadStyle === 'avenue' ? 2.0 : 1.65);
      const vCoord = i * 0.5;

      const offsets = [
        { lat: -outerW, yOff: -0.28 },
        { lat: -halfW + 0.04, yOff: curbRise },
        { lat: halfW - 0.04, yOff: curbRise },
        { lat: outerW, yOff: -0.28 },
      ];

      for (let c = 0; c < cols; c++) {
        const o = offsets[c];
        const vIdx = i * cols + c;
        positions[vIdx * 3] = sample.position.x + sample.right.x * o.lat + sample.up.x * o.yOff;
        positions[vIdx * 3 + 1] = sample.position.y + sample.right.y * o.lat + sample.up.y * o.yOff;
        positions[vIdx * 3 + 2] = sample.position.z + sample.right.z * o.lat + sample.up.z * o.yOff;
        uvs[vIdx * 2] = c % 2;
        uvs[vIdx * 2 + 1] = vCoord;
      }

      if (i < segCount) {
        const r0 = i * cols;
        const r1 = (i + 1) * cols;
        indices.push(r0 + 0, r0 + 1, r1 + 0);
        indices.push(r0 + 1, r1 + 1, r1 + 0);
        indices.push(r0 + 2, r0 + 3, r1 + 2);
        indices.push(r0 + 3, r1 + 3, r1 + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return resources.trackGeometry(geo);
  }

  private placeRoadsideProps(
    assets: AssetManager,
    physics: PhysicsWorld,
    resources: ResourceManager,
  ): void {
    const guardrailMats: THREE.Matrix4[] = [];
    const delineatorMats: THREE.Matrix4[] = [];
    const lampMats: THREE.Matrix4[] = [];
    const chevronLeftMats: THREE.Matrix4[] = [];
    const chevronRightMats: THREE.Matrix4[] = [];
    const speed50Mats: THREE.Matrix4[] = [];
    const fenceMats: THREE.Matrix4[] = [];
    const coneMats: THREE.Matrix4[] = [];

    const dummy = new THREE.Object3D();
    const n = this.samples.length;
    const halfRoad = this.roadWidth * 0.5;

    let nextGuardrailDist = 0;
    let nextDelineatorDist = 0;
    let nextLampDist = 12;

    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const next = this.samples[this.closedLoop ? (i + 1) % n : Math.min(n - 1, i + 1)];

      if (s.distance >= nextGuardrailDist) {
        nextGuardrailDist = s.distance + 6.0;
        const needsRail = s.position.y > 10 || Math.abs(s.curvature) > 0.16;

        if (needsRail) {
          for (const side of [-1, 1] as const) {
            if (s.position.y <= 10) {
              if (side === 1 && s.curvature < 0.16) continue;
              if (side === -1 && s.curvature > -0.16) continue;
            }
            const pos = s.position.clone().addScaledVector(s.right, side * (halfRoad + 0.58));
            const nextPos = next.position.clone().addScaledVector(next.right, side * (halfRoad + 0.58));
            dummy.position.copy(pos);
            dummy.up.copy(s.up);
            dummy.lookAt(nextPos);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();

            if (this.roadStyle === 'cobble') {
              fenceMats.push(dummy.matrix.clone());
            } else {
              guardrailMats.push(dummy.matrix.clone());
            }

            const boxPos = pos.clone().addScaledVector(s.up, 0.42);
            physics.addStaticBox(0.22, 0.62, 3.1, boxPos, dummy.quaternion, 0.14, 0.18);
          }
        }
      }

      if (s.distance >= nextDelineatorDist) {
        nextDelineatorDist = s.distance + 18.0;
        for (const side of [-1, 1] as const) {
          const pos = s.position.clone().addScaledVector(s.right, side * (halfRoad + 0.5));
          dummy.position.copy(pos);
          dummy.up.copy(s.up);
          dummy.lookAt(pos.clone().add(s.tangent));
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          delineatorMats.push(dummy.matrix.clone());
        }
      }

      const lampStep = this.roadStyle === 'avenue' ? 28.0 : 42.0;
      if (s.distance >= nextLampDist) {
        nextLampDist = s.distance + lampStep;
        const pos = s.position.clone().addScaledVector(s.right, halfRoad + 1.1);
        dummy.position.copy(pos);
        dummy.up.set(0, 1, 0);
        dummy.lookAt(pos.clone().add(new THREE.Vector3(s.tangent.x, 0, s.tangent.z).normalize()));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        lampMats.push(dummy.matrix.clone());
      }

      if (Math.abs(s.curvature) > 0.34 && i % 6 === 0) {
        const outerSide = s.curvature > 0 ? 1 : -1;
        const pos = s.position.clone().addScaledVector(s.right, outerSide * (halfRoad + 1.3));
        dummy.position.copy(pos);
        dummy.up.set(0, 1, 0);
        dummy.lookAt(s.position.clone().sub(s.tangent));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        if (s.curvature > 0) chevronRightMats.push(dummy.matrix.clone());
        else chevronLeftMats.push(dummy.matrix.clone());
      }

      if (i === 18 || i === Math.floor(n * 0.32) || i === Math.floor(n * 0.65)) {
        const pos = s.position.clone().addScaledVector(s.right, halfRoad + 1.2);
        dummy.position.copy(pos);
        dummy.up.set(0, 1, 0);
        dummy.lookAt(pos.clone().sub(s.tangent));
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        speed50Mats.push(dummy.matrix.clone());
      }
    }

    const placeOrStreamProp = (
      name: AnyModelName,
      mats: THREE.Matrix4[],
      castShadow: boolean,
      onMaterials?: (list: THREE.Material[]) => void,
    ) => {
      if (mats.length === 0) return;
      if (assets.hasModel(name)) {
        const list = addInstancedModelGroup(this.group, assets, name, mats, resources, castShadow);
        onMaterials?.(list);
        return;
      }
      const gen = resources.generation;
      void assets
        .ensureModelLoaded(name)
        .then(() => {
          if (resources.generation !== gen) return;
          const list = addInstancedModelGroup(this.group, assets, name, mats, resources, castShadow);
          onMaterials?.(list);
        })
        .catch(() => {});
    };

    placeOrStreamProp('Guardrail', guardrailMats, true);
    placeOrStreamProp('Delineator', delineatorMats, false);
    placeOrStreamProp('Streetlamp', lampMats, true, (lampMatList) => {
      for (const m of lampMatList) {
        if (m instanceof THREE.MeshStandardMaterial && m.name.toLowerCase().includes('led')) {
          this.lampLedMaterials.push(m);
        }
      }
    });
    placeOrStreamProp('Chevron_Left', chevronLeftMats, true);
    placeOrStreamProp('Chevron_Right', chevronRightMats, true);
    placeOrStreamProp('Speed_50', speed50Mats, true);
    placeOrStreamProp('Fence', fenceMats, true);
    placeOrStreamProp('Cone', coneMats, true);
  }

  private buildCheckpoints(gateCount: number): void {
    const n = this.samples.length;
    if (this.closedLoop) {
      for (let i = 0; i < gateCount; i++) {
        const idx = Math.floor((i / gateCount) * n);
        this.checkpoints.push({
          index: i,
          sample: this.samples[idx],
          width: this.roadWidth + 4,
        });
      }
    } else {
      for (let i = 0; i <= gateCount; i++) {
        const idx = Math.min(n - 2, Math.floor((i / gateCount) * (n - 3)));
        this.checkpoints.push({
          index: i,
          sample: this.samples[idx],
          width: this.roadWidth + 4,
        });
      }
    }
  }

  setNightMode(isNight: boolean): void {
    for (const m of this.lampLedMaterials) {
      m.emissiveIntensity = isNight ? 3.2 : 0.35;
    }
  }

  setWetness(wetness: number): void {
    this.roadWetUniform.value = wetness;
    const baseRough = this.roadStyle === 'snow' ? 0.72 : 0.9;
    this.roadMaterial.roughness = THREE.MathUtils.lerp(baseRough, 0.34, wetness);
    this.roadMaterial.metalness = THREE.MathUtils.lerp(0.05, 0.24, wetness);
    this.roadMaterial.envMapIntensity = THREE.MathUtils.lerp(1.05, 1.9, wetness);
  }

  getNearestRoadInfo(x: number, z: number): { distanceSq: number; sample: RoadSample } {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let bestIdx = -1;
    let bestDistSq = Infinity;

    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const bucket = this.gridBuckets.get(`${cx + dx},${cz + dz}`);
        if (!bucket) continue;
        for (const idx of bucket) {
          const p = this.samples[idx].position;
          const distSq = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
          if (distSq < bestDistSq) {
            bestDistSq = distSq;
            bestIdx = idx;
          }
        }
      }
    }

    if (bestIdx === -1) {
      for (let i = 0; i < this.samples.length; i += 2) {
        const p = this.samples[i].position;
        const distSq = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          bestIdx = i;
        }
      }
    }

    return { distanceSq: bestDistSq, sample: this.samples[Math.max(0, bestIdx)] };
  }

  private cellKey(x: number, z: number): string {
    return `${Math.floor(x / this.cellSize)},${Math.floor(z / this.cellSize)}`;
  }
}
