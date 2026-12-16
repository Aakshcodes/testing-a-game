import { createNoise2D } from 'simplex-noise';
import * as THREE from 'three';
import { RoutePreset } from '../config/GameConfig';
import { ResourceManager } from '../optimization/ResourceManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { ProceduralTextures } from '../rendering/ProceduralTextures';
import { RoadGenerator } from './RoadGenerator';

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export class TerrainGenerator {
  readonly mesh: THREE.Mesh;
  readonly worldSize = 1300;
  readonly segments = 220;
  private readonly noise2D: (x: number, y: number) => number;
  private readonly road: RoadGenerator;

  constructor(
    preset: RoutePreset,
    road: RoadGenerator,
    physics: PhysicsWorld,
    resources: ResourceManager,
    maxAnisotropy: number,
    textureSize = 512,
  ) {
    this.road = road;
    this.noise2D = createNoise2D(seededRandom(preset.seed));

    const geo = new THREE.PlaneGeometry(this.worldSize, this.worldSize, this.segments, this.segments);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    const isSnow = road.roadStyle === 'snow';
    const grassLow = new THREE.Color(isSnow ? 0xcad6e2 : 0x3a5834);
    const grassHigh = new THREE.Color(isSnow ? 0xdbe5ef : 0x4f683b);
    const dirtColor = new THREE.Color(isSnow ? 0xa3aeb8 : 0x6c5e4a);
    const rockColor = new THREE.Color(0x5b6069);
    const snowColor = new THREE.Color(0xedf3f8);
    const shoreColor = new THREE.Color(isSnow ? 0x99a6b5 : 0x8c8168);
    const tmpColor = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const { height, roadDist } = this.sampleHeightAndRoadDist(x, z);
      pos.setY(i, height);

      if (height < -1.2) {
        tmpColor.copy(shoreColor);
      } else if (height > (isSnow ? 18 : 60)) {
        tmpColor.copy(rockColor).lerp(snowColor, smoothstep(isSnow ? 18 : 60, isSnow ? 36 : 80, height));
      } else if (height > 34) {
        tmpColor.copy(grassHigh).lerp(rockColor, smoothstep(34, 52, height));
      } else {
        const n = this.noise2D(x * 0.014, z * 0.014) * 0.5 + 0.5;
        tmpColor.copy(grassLow).lerp(grassHigh, n);
      }

      if (roadDist < 10) {
        const shoulderBlend = 1 - smoothstep(4.5, 10, roadDist);
        tmpColor.lerp(dirtColor, shoulderBlend * 0.65);
      }

      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const normals = geo.getAttribute('normal') as THREE.BufferAttribute;
    const colorAttr = geo.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const ny = normals.getY(i);
      if (ny < 0.78) {
        const steep = smoothstep(0.78, 0.5, ny);
        tmpColor.setRGB(colorAttr.getX(i), colorAttr.getY(i), colorAttr.getZ(i));
        tmpColor.lerp(rockColor, steep * 0.85);
        colorAttr.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
      }
    }

    const detail = ProceduralTextures.createTerrainDetailTextures(resources, maxAnisotropy, textureSize);
    resources.trackGeometry(geo);
    const mat = resources.trackMaterial(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: detail.map,
        normalMap: detail.normalMap,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: detail.roughnessMap,
        roughness: 0.94,
        metalness: 0.02,
      }),
    );

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.mesh.name = 'AlpineTerrain';

    physics.addStaticTrimesh(geo, 0.76, 0.03);
  }

  sampleRawNoiseHeight(x: number, z: number): number {
    const distFromCenter = Math.hypot(x, z);
    const lakeDist = Math.hypot(x - this.road.lakeCenter.x, z - this.road.lakeCenter.z);
    const lakeDepression = (1 - smoothstep(55, 130, lakeDist)) * 21.0;

    const f1 = this.noise2D(x * 0.002, z * 0.002);
    const f2 = this.noise2D(x * 0.006, z * 0.006) * 0.45;
    const f3 = this.noise2D(x * 0.017, z * 0.017) * 0.14;
    const ridge = 1 - Math.abs(this.noise2D(x * 0.0032 + 11, z * 0.0032 - 7));

    const perimeterLift = smoothstep(230, 560, distFromCenter) * 95;
    const midHills = f1 * 18 + f2 * 10 + f3 * 4 + ridge * 16;

    return 2.0 + midHills + perimeterLift - lakeDepression;
  }

  sampleHeightAndRoadDist(x: number, z: number): { height: number; roadDist: number } {
    const rawHeight = this.sampleRawNoiseHeight(x, z);
    const { distanceSq, sample } = this.road.getNearestRoadInfo(x, z);
    const roadDist = Math.sqrt(distanceSq);

    const halfRoad = this.road.roadWidth * 0.5;
    const blendInner = halfRoad + 1.5;
    const blendOuter = halfRoad + 16.5;

    if (roadDist <= blendInner) {
      return { height: sample.position.y - 0.16, roadDist };
    }
    if (roadDist < blendOuter) {
      const t = smoothstep(blendInner, blendOuter, roadDist);
      return {
        height: THREE.MathUtils.lerp(sample.position.y - 0.16, rawHeight, t),
        roadDist,
      };
    }

    return { height: rawHeight, roadDist };
  }

  getHeightAt(x: number, z: number): number {
    return this.sampleHeightAndRoadDist(x, z).height;
  }
}
