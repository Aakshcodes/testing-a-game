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
  readonly segments: number;
  private readonly noise2D: (x: number, y: number) => number;
  private readonly road: RoadGenerator;

  constructor(
    preset: RoutePreset,
    road: RoadGenerator,
    physics: PhysicsWorld,
    resources: ResourceManager,
    maxAnisotropy: number,
    textureSize = 512,
    segments = 160,
    castShadow = true,
  ) {
    this.road = road;
    this.segments = segments;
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
      } else if (height > (isSnow ? 18 : 56)) {
        tmpColor.copy(rockColor).lerp(snowColor, smoothstep(isSnow ? 18 : 56, isSnow ? 36 : 76, height));
      } else if (height > 32) {
        tmpColor.copy(grassHigh).lerp(rockColor, smoothstep(32, 50, height));
      } else {
        const n = this.noise2D(x * 0.014, z * 0.014) * 0.5 + 0.5;
        const meadowShift = this.noise2D(x * 0.045 + 19, z * 0.045 - 13) * 0.5 + 0.5;
        tmpColor.copy(grassLow).lerp(grassHigh, n * 0.72 + meadowShift * 0.28);
      }

      if (roadDist < 12) {
        const shoulderBlend = 1 - smoothstep(4.5, 12, roadDist);
        tmpColor.lerp(dirtColor, shoulderBlend * 0.58);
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
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughnessMap: detail.roughnessMap,
        roughness: 0.94,
        metalness: 0.02,
      }),
    );

    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;
           float tHash21(vec2 p) {
             p = fract(p * vec2(127.1, 311.7));
             p += dot(p, p + 34.23);
             return fract(p.x * p.y);
           }
           float tNoise(vec2 p) {
             vec2 i = floor(p);
             vec2 f = fract(p);
             vec2 u = f * f * (3.0 - 2.0 * f);
             return mix(
               mix(tHash21(i), tHash21(i + vec2(1.0, 0.0)), u.x),
               mix(tHash21(i + vec2(0.0, 1.0)), tHash21(i + vec2(1.0, 1.0)), u.x),
               u.y
             );
           }
           float tFbm(vec2 p) {
             return tNoise(p) * 0.62 + tNoise(p * 2.13 + 7.4) * 0.28 + tNoise(p * 4.41 - 3.1) * 0.10;
           }`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           vec2 wXZ = vTerrainWorldPos.xz;
           float macroBio = tFbm(wXZ * 0.035);
           float microBio = tFbm(wXZ * 0.26);
           float fineSoil = tNoise(wXZ * 1.45);
           float slope = 1.0 - clamp(abs(vTerrainWorldNormal.y), 0.0, 1.0);

           // Organic biome variation across grassy alpine meadows & hillsides
           vec3 meadowWarm = vec3(0.095, 0.135, 0.045);
           vec3 meadowRich = vec3(0.042, 0.095, 0.038);
           float meadowMask = (1.0 - smoothstep(0.24, 0.50, slope)) * (1.0 - smoothstep(40.0, 62.0, vTerrainWorldPos.y));
           diffuseColor.rgb = mix(diffuseColor.rgb, mix(meadowRich, meadowWarm, macroBio), meadowMask * 0.34);
           diffuseColor.rgb *= 0.86 + microBio * 0.26 + (fineSoil - 0.5) * 0.08;

           // Sedimentary rock strata & crevice shading on steep cliffs
           float rockMask = smoothstep(0.22, 0.56, slope);
           float strata = sin(vTerrainWorldPos.y * 1.4 + tNoise(wXZ * 0.09) * 3.2);
           float cliffCracks = tFbm(vec2(wXZ.x * 0.14 + vTerrainWorldPos.y * 0.22, wXZ.y * 0.14));
           vec3 cliffTint = vec3(0.16, 0.17, 0.19) * (0.78 + strata * 0.16 + cliffCracks * 0.26);
           diffuseColor.rgb = mix(diffuseColor.rgb, cliffTint, rockMask * 0.62);

           // Damp shoreline pebbles near canyon lake
           float shoreBand = (1.0 - smoothstep(-1.8, 0.85, vTerrainWorldPos.y));
           vec3 wetShore = vec3(0.11, 0.10, 0.085) * (0.8 + fineSoil * 0.35);
           diffuseColor.rgb = mix(diffuseColor.rgb, wetShore, shoreBand * 0.55);

           // Crisp alpine snow sparkle on high ridges
           float snowElev = smoothstep(40.0, 62.0, vTerrainWorldPos.y) * (1.0 - smoothstep(0.32, 0.58, slope));
           float glint = step(0.95, fract(sin(dot(floor(wXZ * 16.0), vec2(41.1, 91.7))) * 19384.2));
           diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.80, 0.86), snowElev * 0.55);
           diffuseColor.rgb += vec3(0.08, 0.09, 0.11) * glint * snowElev;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           float shoreWetR = 1.0 - smoothstep(-1.8, 0.2, vTerrainWorldPos.y);
           roughnessFactor = mix(roughnessFactor, 0.38, shoreWetR * 0.65);`,
        );
    };

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = castShadow;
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
    const blendInner = halfRoad + 1.8;
    const blendOuter = halfRoad + 22.0;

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
