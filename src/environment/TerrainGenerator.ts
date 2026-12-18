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
  private readonly rainWetUniform = { value: 0 };
  private readonly snowWeatherUniform = { value: 0 };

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
    const roadDists = new Float32Array(pos.count);

    const isSnow = road.roadStyle === 'snow';
    this.snowWeatherUniform.value = isSnow ? 0.85 : 0.0;

    const grassLow = new THREE.Color(isSnow ? 0xc8d5e2 : 0x35542f);
    const grassWarm = new THREE.Color(isSnow ? 0xd4e0ec : 0x5d6e35);
    const grassHigh = new THREE.Color(isSnow ? 0xdbe5ef : 0x465d38);
    const dirtColor = new THREE.Color(isSnow ? 0x9aa6b2 : 0x6b5d49);
    const screeColor = new THREE.Color(isSnow ? 0x7c8794 : 0x606266);
    const rockColor = new THREE.Color(0x525761);
    const snowColor = new THREE.Color(0xeef4fa);
    const shoreColor = new THREE.Color(isSnow ? 0x8e9ba9 : 0x7f755f);
    const tmpColor = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const { height, roadDist } = this.sampleHeightAndRoadDist(x, z);
      pos.setY(i, height);
      roadDists[i] = roadDist;

      if (height < -1.0) {
        tmpColor.copy(shoreColor);
      } else if (height > (isSnow ? 16 : 54)) {
        tmpColor
          .copy(rockColor)
          .lerp(snowColor, smoothstep(isSnow ? 16 : 54, isSnow ? 34 : 74, height));
      } else if (height > 30) {
        tmpColor.copy(grassHigh).lerp(screeColor, smoothstep(30, 48, height));
      } else {
        const n = this.noise2D(x * 0.012, z * 0.012) * 0.5 + 0.5;
        const meadowShift = this.noise2D(x * 0.038 + 19, z * 0.038 - 13) * 0.5 + 0.5;
        tmpColor.copy(grassLow).lerp(grassWarm, n * 0.68).lerp(grassHigh, meadowShift * 0.34);
      }

      if (roadDist < 12.5) {
        const shoulderBlend = 1 - smoothstep(road.roadWidth * 0.5 + 0.8, 12.5, roadDist);
        tmpColor.lerp(dirtColor, shoulderBlend * 0.62);
      }

      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aRoadDist', new THREE.BufferAttribute(roadDists, 1));
    geo.computeVertexNormals();

    const normals = geo.getAttribute('normal') as THREE.BufferAttribute;
    const colorAttr = geo.getAttribute('color') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const ny = normals.getY(i);
      if (ny < 0.86) {
        const screeMix = smoothstep(0.86, 0.72, ny);
        const cliffMix = smoothstep(0.75, 0.48, ny);
        tmpColor.setRGB(colorAttr.getX(i), colorAttr.getY(i), colorAttr.getZ(i));
        tmpColor.lerp(screeColor, screeMix * 0.55);
        tmpColor.lerp(rockColor, cliffMix * 0.86);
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
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: detail.roughnessMap,
        roughness: 0.94,
        metalness: 0.02,
      }),
    );

    const halfRoadWidth = road.roadWidth * 0.5;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHalfRoadWidth = { value: halfRoadWidth };
      shader.uniforms.uRainWetness = this.rainWetUniform;
      shader.uniforms.uSnowWeather = this.snowWeatherUniform;
      shader.uniforms.uIsSnowBiome = { value: isSnow ? 1.0 : 0.0 };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           attribute float aRoadDist;
           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;
           varying float vTerrainRoadDist;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
           vTerrainWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
           vTerrainRoadDist = aRoadDist;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uHalfRoadWidth;
           uniform float uRainWetness;
           uniform float uSnowWeather;
           uniform float uIsSnowBiome;

           varying vec3 vTerrainWorldPos;
           varying vec3 vTerrainWorldNormal;
           varying float vTerrainRoadDist;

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
           }

           vec4 tSampleTriplanar(sampler2D tex, vec3 wPos, vec3 wNorm, float slope, float farMix) {
             mat2 rotUv = mat2(0.8, -0.6, 0.6, 0.8);
             vec4 nearS = texture2D(tex, wPos.xz * 0.19);
             vec4 midS = texture2D(tex, (rotUv * wPos.xz) * 0.052);
             vec4 topSample = mix(nearS, midS, farMix);
             if (slope <= 0.18) {
               return topSample;
             }
             vec3 bf = pow(abs(wNorm), vec3(4.0));
             bf /= max(bf.x + bf.y + bf.z, 0.0001);
             vec4 sideX = texture2D(tex, wPos.zy * 0.105);
             vec4 sideZ = texture2D(tex, wPos.xy * 0.105);
             vec4 tri = sideX * bf.x + topSample * bf.y + sideZ * bf.z;
             return mix(topSample, tri, smoothstep(0.18, 0.45, slope));
           }`,
        )
        .replace(
          '#include <map_fragment>',
          `vec2 wXZ = vTerrainWorldPos.xz;
           vec3 wNorm = normalize(vTerrainWorldNormal);
           float tSlope = 1.0 - clamp(abs(wNorm.y), 0.0, 1.0);
           float tCamDist = length(cameraPosition - vTerrainWorldPos);
           float tFarMix = 0.34 + smoothstep(20.0, 150.0, tCamDist) * 0.44;
           float tDetailFade = mix(1.0, 0.22, smoothstep(32.0, 210.0, tCamDist));

           #ifdef USE_MAP
             vec4 sampledDetail = tSampleTriplanar(map, vTerrainWorldPos, wNorm, tSlope, tFarMix);
             diffuseColor *= sampledDetail;
           #endif`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float macroBio = tFbm(wXZ * 0.028);
           float microBio = tFbm(wXZ * 0.24);
           float fineSoil = tNoise(wXZ * 1.45);
           float pebbleGrid = tNoise(wXZ * 3.6);
           float ridgeCrackN = abs(tNoise(wXZ * 0.18 + vTerrainWorldPos.y * 0.12) - 0.5);
           float rockCracks = 1.0 - smoothstep(0.0, 0.085, ridgeCrackN);

           // Organic biome variation across alpine meadows, mossy hollows, and warm dry ridges
           vec3 meadowWarm = vec3(0.12, 0.145, 0.045);
           vec3 meadowRich = vec3(0.036, 0.095, 0.036);
           vec3 mossPatch = vec3(0.048, 0.11, 0.042);
           float snowSuppr = max(uSnowWeather, uIsSnowBiome);
           float meadowMask =
             (1.0 - smoothstep(0.20, 0.46, tSlope)) *
             (1.0 - smoothstep(36.0, 58.0, vTerrainWorldPos.y)) *
             (1.0 - snowSuppr * 0.65);

           vec3 meadowTone = mix(meadowRich, meadowWarm, macroBio);
           meadowTone = mix(meadowTone, mossPatch, smoothstep(0.58, 0.85, microBio) * 0.55);
           diffuseColor.rgb = mix(diffuseColor.rgb, meadowTone, meadowMask * 0.42);
           diffuseColor.rgb *= 0.84 + microBio * 0.28 + (fineSoil - 0.5) * 0.10;

           // Subtle close-range alpine wildflowers & clover flecks in open meadows
           float flowerCell = tHash21(floor(wXZ * 2.4));
           float flowerSpot = smoothstep(0.32, 0.05, length(fract(wXZ * 2.4) - 0.5));
           float flowerVis =
             step(0.955, flowerCell) *
             flowerSpot *
             meadowMask *
             smoothstep(42.0, 12.0, tCamDist) *
             smoothstep(uHalfRoadWidth + 4.0, uHalfRoadWidth + 10.5, vTerrainRoadDist);
           vec3 flowerCol = mix(vec3(0.88, 0.72, 0.22), vec3(0.76, 0.62, 0.88), fract(flowerCell * 31.7));
           diffuseColor.rgb = mix(diffuseColor.rgb, flowerCol, flowerVis * 0.55);

           // Compacted crushed-limestone gravel verge hugging the roadbed
           float roadVerge = 1.0 - smoothstep(uHalfRoadWidth + 0.4, uHalfRoadWidth + 8.8, vTerrainRoadDist);
           float roadCurbShadow = (1.0 - smoothstep(uHalfRoadWidth + 0.4, uHalfRoadWidth + 2.3, vTerrainRoadDist)) * 0.22;
           vec3 gravelCol = vec3(0.16, 0.145, 0.125) * (0.76 + pebbleGrid * 0.45 + (fineSoil - 0.5) * 0.24);
           diffuseColor.rgb = mix(diffuseColor.rgb, gravelCol, roadVerge * 0.74 * (1.0 - tSlope * 0.5));
           diffuseColor.rgb *= (1.0 - roadCurbShadow);

           // Angular scree & talus cobbles on mid slopes and cut banks
           float screeMask = smoothstep(0.17, 0.36, tSlope) * (1.0 - smoothstep(0.45, 0.68, tSlope));
           vec3 screeTone = vec3(0.15, 0.155, 0.165) * (0.75 + pebbleGrid * 0.42);
           diffuseColor.rgb = mix(diffuseColor.rgb, screeTone, screeMask * 0.46);

           // Sedimentary rock strata, deep joints, and lichen on steep cliffs
           float rockMask = smoothstep(0.24, 0.58, tSlope);
           float strataWave = sin(vTerrainWorldPos.y * 1.35 + tFbm(wXZ * 0.085) * 3.8);
           float cliffLayer = tFbm(vec2(wXZ.x * 0.12 + vTerrainWorldPos.y * 0.24, wXZ.y * 0.12 - vTerrainWorldPos.y * 0.18));
           vec3 cliffTint = vec3(0.15, 0.155, 0.175) * (0.74 + strataWave * 0.18 + cliffLayer * 0.30);
           cliffTint = mix(cliffTint, cliffTint * 0.52, rockCracks * 0.58);
           float lichenMask = smoothstep(0.62, 0.85, microBio) * (1.0 - smoothstep(14.0, 42.0, vTerrainWorldPos.y));
           cliffTint = mix(cliffTint, vec3(0.08, 0.12, 0.06), lichenMask * 0.28);
           diffuseColor.rgb = mix(diffuseColor.rgb, cliffTint, rockMask * 0.72);

           // Damp shoreline silt & lakebed pebbles
           float shoreBand = 1.0 - smoothstep(-1.8, 0.95, vTerrainWorldPos.y);
           vec3 wetShore = vec3(0.10, 0.092, 0.078) * (0.78 + pebbleGrid * 0.42);
           diffuseColor.rgb = mix(diffuseColor.rgb, wetShore, shoreBand * 0.68);

           // High alpine snow & dynamic snowfall settling on flatter slopes & shelves
           float staticSnow = smoothstep(38.0, 62.0, vTerrainWorldPos.y) * (1.0 - smoothstep(0.32, 0.56, tSlope));
           float dynamicSnow = (uSnowWeather * 0.88 + uIsSnowBiome * 0.72) * (1.0 - smoothstep(0.28, 0.52, tSlope)) * smoothstep(-0.6, 2.8, vTerrainWorldPos.y);
           float snowCov = clamp(max(staticSnow, dynamicSnow * (0.65 + microBio * 0.35)), 0.0, 1.0);
           float glint = step(0.955, tHash21(floor(wXZ * 18.0))) * smoothstep(55.0, 8.0, tCamDist);
           vec3 snowCol = mix(vec3(0.66, 0.74, 0.84), vec3(0.84, 0.88, 0.94), microBio * 0.5 + 0.5);
           diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, snowCov * 0.82);
           diffuseColor.rgb += vec3(0.10, 0.11, 0.14) * glint * snowCov;

           // Rain darkening & storm dampness on porous soil and rock
           float groundWet = uRainWetness * (0.55 + 0.45 * (1.0 - tSlope));
           diffuseColor.rgb *= mix(1.0, 0.68, groundWet * 0.75 * (1.0 - snowCov * 0.8));`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
           #ifdef USE_ROUGHNESSMAP
             vec4 texelRoughness = tSampleTriplanar(roughnessMap, vTerrainWorldPos, wNorm, tSlope, tFarMix);
             roughnessFactor *= texelRoughness.g;
           #endif
           float puddleWaveR = smoothstep(0.58, 0.78, tFbm(wXZ * 0.24)) * (1.0 - smoothstep(0.05, 0.18, tSlope));
           float shoreWetR = 1.0 - smoothstep(-1.8, 0.25, vTerrainWorldPos.y);
           float cliffMineralR = smoothstep(0.32, 0.65, tSlope) * 0.12;
           roughnessFactor = clamp(roughnessFactor - cliffMineralR, 0.35, 0.98);
           roughnessFactor = mix(roughnessFactor, 0.28, shoreWetR * 0.72);
           roughnessFactor = mix(roughnessFactor, 0.16, puddleWaveR * uRainWetness * 0.85);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#ifdef USE_NORMALMAP_TANGENTSPACE
             mat2 rotN = mat2(0.8, -0.6, 0.6, 0.8);
             vec3 nTopA = texture2D(normalMap, wXZ * 0.19).xyz * 2.0 - 1.0;
             vec3 nTopB = texture2D(normalMap, (rotN * wXZ) * 0.052).xyz * 2.0 - 1.0;
             vec3 nTop = mix(nTopA, nTopB, tFarMix);
             nTop.xy *= normalScale * tDetailFade;
             vec3 worldN = vec3(nTop.x + wNorm.x, wNorm.y, nTop.y + wNorm.z);

             if (tSlope > 0.18) {
               vec3 bfN = pow(abs(wNorm), vec3(4.0));
               bfN /= max(bfN.x + bfN.y + bfN.z, 0.0001);
               vec3 nSideX = texture2D(normalMap, vTerrainWorldPos.zy * 0.105).xyz * 2.0 - 1.0;
               vec3 nSideZ = texture2D(normalMap, vTerrainWorldPos.xy * 0.105).xyz * 2.0 - 1.0;
               nSideX.xy *= normalScale * 1.15 * tDetailFade;
               nSideZ.xy *= normalScale * 1.15 * tDetailFade;
               vec3 worldX = vec3(wNorm.x, nSideX.y + wNorm.y, nSideX.x + wNorm.z);
               vec3 worldZ = vec3(nSideZ.x + wNorm.x, nSideZ.y + wNorm.y, wNorm.z);
               vec3 worldTri = normalize(worldX * bfN.x + worldN * bfN.y + worldZ * bfN.z);
               worldN = mix(worldN, worldTri, smoothstep(0.18, 0.45, tSlope));
             }

             // Analytic sedimentary strata ledges & close-range gravel relief
             float cliffStrataGrad = cos(vTerrainWorldPos.y * 1.35 + tFbm(wXZ * 0.085) * 3.8) * smoothstep(0.24, 0.58, tSlope);
             float fineGx = (tNoise(wXZ * 1.45 + vec2(0.12, 0.0)) - tNoise(wXZ * 1.45 - vec2(0.12, 0.0)));
             float fineGz = (tNoise(wXZ * 1.45 + vec2(0.0, 0.12)) - tNoise(wXZ * 1.45 - vec2(0.0, 0.12)));
             worldN += vec3(fineGx * 0.28 * tDetailFade, cliffStrataGrad * 0.36 * tDetailFade, fineGz * 0.28 * tDetailFade);
             normal = normalize(normalMatrix * normalize(worldN));
           #endif`,
        );
    };

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = castShadow;
    this.mesh.name = 'AlpineTerrain';

    physics.addStaticTrimesh(geo, 0.76, 0.03);
  }

  setAtmosphereState(wetness: number, isSnowWeather: boolean): void {
    this.rainWetUniform.value = THREE.MathUtils.clamp(wetness, 0, 1);
    const targetSnow = isSnowWeather ? 1.0 : this.road.roadStyle === 'snow' ? 0.85 : 0.0;
    this.snowWeatherUniform.value += (targetSnow - this.snowWeatherUniform.value) * 0.08;
  }

  sampleRawNoiseHeight(x: number, z: number): number {
    const distFromCenter = Math.hypot(x, z);
    const lakeCove = this.noise2D(x * 0.022 + 5, z * 0.022 - 9) * 11.0;
    const lakeDist = Math.hypot(x - this.road.lakeCenter.x, z - this.road.lakeCenter.z) + lakeCove;
    const lakeDepression = (1 - smoothstep(54, 134, lakeDist)) * 22.0;

    // Subtle geological domain warp turns uniform waves into alpine spurs & gullies
    const warpX = this.noise2D(x * 0.0018 + 31, z * 0.0018 - 17) * 26.0;
    const warpZ = this.noise2D(x * 0.0018 - 23, z * 0.0018 + 43) * 26.0;
    const wx = x + warpX;
    const wz = z + warpZ;

    const f1 = this.noise2D(wx * 0.002, wz * 0.002);
    const f2 = this.noise2D(wx * 0.0062, wz * 0.0062) * 0.48;
    const f3 = this.noise2D(x * 0.018, z * 0.018) * 0.16;
    const micro = this.noise2D(x * 0.044, z * 0.044) * 0.55;

    const ridgeA = 1 - Math.abs(this.noise2D(wx * 0.0033 + 11, wz * 0.0033 - 7));
    const ridgeB = 1 - Math.abs(this.noise2D(wx * 0.0078 - 19, wz * 0.0078 + 23));
    const ridge = Math.pow(ridgeA, 1.32) * 18.0 + ridgeB * ridgeA * 7.2;

    const perimeterLift = smoothstep(225, 555, distFromCenter) * 96.0;
    const terraceShelf =
      Math.sin((f1 * 15.0 + ridgeA * 13.0) * 0.46) *
      2.1 *
      smoothstep(210, 520, distFromCenter);
    const midHills = f1 * 17.5 + f2 * 10.5 + f3 * 4.2 + micro + ridge;

    return 2.0 + midHills + perimeterLift + terraceShelf - lakeDepression;
  }

  sampleHeightAndRoadDist(x: number, z: number): { height: number; roadDist: number } {
    const rawHeight = this.sampleRawNoiseHeight(x, z);
    const { distanceSq, sample } = this.road.getNearestRoadInfo(x, z);
    const roadDist = Math.sqrt(distanceSq);

    const halfRoad = this.road.roadWidth * 0.5;
    const isUrbanFlat = this.road.roadStyle === 'avenue' || sample.position.y < 14;
    const blendInner = halfRoad + (isUrbanFlat ? 3.2 : 1.9);
    const blendOuter = halfRoad + (isUrbanFlat ? 32.0 : 23.0);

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
