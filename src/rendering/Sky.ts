import * as THREE from 'three';
import { TimeOfDayId, WeatherModeId } from '../config/GameConfig';
import { ResourceManager } from '../optimization/ResourceManager';

export interface SkyState {
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
  skyZenithColor: THREE.Color;
  skyHorizonColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  isNight: boolean;
}

interface TimeZonePreset {
  zenith: number;
  midSky: number;
  horizon: number;
  glow: number;
  mtnFar: number;
  mtnMid: number;
  snowTint: number;
  sunColor: number;
  sunDir: [number, number, number];
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  fogColor: number;
  fogDensity: number;
  envIntensity: number;
  nightMix: number;
  twilightMix: number;
  isNight: boolean;
}

const TIME_ZONE_PRESETS: Record<TimeOfDayId, TimeZonePreset> = {
  golden: {
    zenith: 0x133c7a,
    midSky: 0x3b6eab,
    horizon: 0xf4b26b,
    glow: 0xffcf7a,
    mtnFar: 0x455f8c,
    mtnMid: 0x2c4268,
    snowTint: 0xffe4c2,
    sunColor: 0xffcb78,
    sunDir: [-0.68, 0.24, -0.69],
    sunIntensity: 3.15,
    hemiSky: 0x6c9bd9,
    hemiGround: 0x2b3640,
    hemiIntensity: 0.95,
    fogColor: 0xdfac7c,
    fogDensity: 0.00062,
    envIntensity: 1.15,
    nightMix: 0.0,
    twilightMix: 0.12,
    isNight: false,
  },
  dawn: {
    zenith: 0x1a376e,
    midSky: 0x6277a8,
    horizon: 0xffbfa0,
    glow: 0xffa37a,
    mtnFar: 0x52618c,
    mtnMid: 0x364369,
    snowTint: 0xffd7cc,
    sunColor: 0xffb780,
    sunDir: [0.74, 0.19, -0.64],
    sunIntensity: 2.55,
    hemiSky: 0x809ad4,
    hemiGround: 0x262d38,
    hemiIntensity: 0.88,
    fogColor: 0xdcaea0,
    fogDensity: 0.00072,
    envIntensity: 1.05,
    nightMix: 0.0,
    twilightMix: 0.25,
    isNight: false,
  },
  day: {
    zenith: 0x0e4da4,
    midSky: 0x4692db,
    horizon: 0xbde2fa,
    glow: 0xfff6e0,
    mtnFar: 0x587da8,
    mtnMid: 0x3c5d82,
    snowTint: 0xf5f9ff,
    sunColor: 0xfff6e5,
    sunDir: [0.42, 0.74, -0.52],
    sunIntensity: 2.95,
    hemiSky: 0x82bef2,
    hemiGround: 0x384632,
    hemiIntensity: 0.9,
    fogColor: 0xaad0ed,
    fogDensity: 0.00054,
    envIntensity: 1.18,
    nightMix: 0.0,
    twilightMix: 0.0,
    isNight: false,
  },
  sunset: {
    zenith: 0x161d4a,
    midSky: 0x70386e,
    horizon: 0xff7443,
    glow: 0xff8c42,
    mtnFar: 0x4b3c69,
    mtnMid: 0x2d2445,
    snowTint: 0xffb38f,
    sunColor: 0xff8742,
    sunDir: [-0.77, 0.14, -0.62],
    sunIntensity: 2.45,
    hemiSky: 0x7e83ba,
    hemiGround: 0x241d24,
    hemiIntensity: 0.78,
    fogColor: 0xd4785b,
    fogDensity: 0.00068,
    envIntensity: 0.98,
    nightMix: 0.08,
    twilightMix: 0.55,
    isNight: false,
  },
  twilight: {
    zenith: 0x081330,
    midSky: 0x1b3c70,
    horizon: 0x8f5b78,
    glow: 0xd46e68,
    mtnFar: 0x203152,
    mtnMid: 0x142038,
    snowTint: 0xa8b8db,
    sunColor: 0xb5c4eb,
    sunDir: [-0.62, 0.22, -0.75],
    sunIntensity: 1.05,
    hemiSky: 0x3f5e96,
    hemiGround: 0x141824,
    hemiIntensity: 0.58,
    fogColor: 0x4a4969,
    fogDensity: 0.00072,
    envIntensity: 0.72,
    nightMix: 0.55,
    twilightMix: 0.9,
    isNight: true,
  },
  night: {
    zenith: 0x030714,
    midSky: 0x0a162e,
    horizon: 0x162947,
    glow: 0x335385,
    mtnFar: 0x152238,
    mtnMid: 0x0c1524,
    snowTint: 0x7996bf,
    sunColor: 0x9ec0f5,
    sunDir: [-0.36, 0.58, -0.73],
    sunIntensity: 0.78,
    hemiSky: 0x2c4470,
    hemiGround: 0x0c1018,
    hemiIntensity: 0.48,
    fogColor: 0x122036,
    fogDensity: 0.00078,
    envIntensity: 0.52,
    nightMix: 1.0,
    twilightMix: 0.3,
    isNight: true,
  },
};

export class Sky {
  readonly dome: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly state: SkyState;
  private pmremGenerator: THREE.PMREMGenerator;
  private envScene: THREE.Scene;
  private envDome: THREE.Mesh;
  private currentEnvTarget: THREE.WebGLRenderTarget | null = null;

  constructor(renderer: THREE.WebGLRenderer, resources: ResourceManager) {
    this.pmremGenerator = new THREE.PMREMGenerator(renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.state = {
      sunDirection: new THREE.Vector3(-0.68, 0.24, -0.69).normalize(),
      sunColor: new THREE.Color(0xffcb78),
      sunIntensity: 3.15,
      hemiSkyColor: new THREE.Color(0x6c9bd9),
      hemiGroundColor: new THREE.Color(0x2b3640),
      hemiIntensity: 0.95,
      skyZenithColor: new THREE.Color(0x133c7a),
      skyHorizonColor: new THREE.Color(0xf4b26b),
      fogColor: new THREE.Color(0xdfac7c),
      fogDensity: 0.00062,
      isNight: false,
    };

    const geo = resources.trackGeometry(new THREE.SphereGeometry(1500, 48, 28));
    this.material = resources.trackMaterial(
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {
          uZenithColor: { value: new THREE.Color(0x133c7a) },
          uMidSkyColor: { value: new THREE.Color(0x3b6eab) },
          uHorizonColor: { value: new THREE.Color(0xf4b26b) },
          uGlowColor: { value: new THREE.Color(0xffcf7a) },
          uMountainFarColor: { value: new THREE.Color(0x455f8c) },
          uMountainMidColor: { value: new THREE.Color(0x2c4268) },
          uSnowTint: { value: new THREE.Color(0xffe4c2) },
          uSunDir: { value: this.state.sunDirection.clone() },
          uMoonDir: { value: new THREE.Vector3(0.42, 0.46, -0.78).normalize() },
          uSunColor: { value: new THREE.Color(0xffcb78) },
          uNightMix: { value: 0.0 },
          uTwilightMix: { value: 0.12 },
          uOvercast: { value: 0.0 },
          uMist: { value: 0.0 },
          uSnow: { value: 0.0 },
          uLightning: { value: 0.0 },
          uTime: { value: 0.0 },
        },
        vertexShader: /* glsl */ `
          varying vec3 vWorldDir;
          void main() {
            vWorldDir = normalize(position);
            gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uZenithColor;
          uniform vec3 uMidSkyColor;
          uniform vec3 uHorizonColor;
          uniform vec3 uGlowColor;
          uniform vec3 uMountainFarColor;
          uniform vec3 uMountainMidColor;
          uniform vec3 uSnowTint;
          uniform vec3 uSunDir;
          uniform vec3 uMoonDir;
          uniform vec3 uSunColor;
          uniform float uNightMix;
          uniform float uTwilightMix;
          uniform float uOvercast;
          uniform float uMist;
          uniform float uSnow;
          uniform float uLightning;
          uniform float uTime;

          varying vec3 vWorldDir;

          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          vec3 hash33(vec3 p) {
            p = fract(p * vec3(0.1031, 0.1030, 0.0973));
            p += dot(p, p.yxz + 33.33);
            return fract((p.xxy + p.yxx) * p.zyx);
          }

          float noise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
          }

          float fbm(vec2 p) {
            float v = 0.0;
            float a = 0.5;
            mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
            for (int i = 0; i < 3; i++) {
              v += a * noise(p);
              p = rot * p * 2.04 + vec2(13.7, 7.3);
              a *= 0.5;
            }
            return v;
          }

          float ridgeNoise(vec2 p, float seed) {
            float n1 = 1.0 - abs(noise(p * 2.9 + vec2(seed, seed * 0.7)) * 2.0 - 1.0);
            float n2 = 1.0 - abs(noise(p * 6.8 + vec2(seed * 1.3, 4.9)) * 2.0 - 1.0);
            float n3 = 1.0 - abs(noise(p * 14.5 + vec2(seed * 2.1, 9.1)) * 2.0 - 1.0);
            return n1 * 0.58 + n2 * 0.28 + n3 * 0.14;
          }

          float starLayer(vec3 dir, float scale, float density) {
            vec3 p = dir * scale;
            vec3 id = floor(p);
            vec3 f = fract(p) - 0.5;
            vec3 rnd = hash33(id);
            if (rnd.x < density) return 0.0;
            vec3 offset = (rnd - 0.5) * 0.55;
            float d = length(f - offset);
            float core = smoothstep(0.24, 0.02, d);
            float twinkle = 0.76 + 0.24 * sin(uTime * (1.5 + rnd.y * 2.5) + rnd.z * 62.8);
            return core * twinkle * (0.45 + rnd.y * 0.95);
          }

          void main() {
            vec3 dir = normalize(vWorldDir);
            vec3 sunDir = normalize(uSunDir);
            float h = clamp(dir.y, 0.0, 1.0);

            // Multi-stop vertical sky gradient
            vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.24, h));
            sky = mix(sky, uZenithColor, pow(smoothstep(0.08, 0.92, h), 0.78));

            // Solar Mie scattering lobe + warm horizon glow
            float sunDot = max(dot(dir, sunDir), 0.0);
            float horizonBand = pow(1.0 - clamp(abs(dir.y), 0.0, 1.0), 3.2);
            float mieGlow = pow(sunDot, 3.0) * (0.32 + 0.68 * horizonBand);
            sky += uGlowColor * mieGlow * (1.0 - uOvercast * 0.72) * (1.0 - uNightMix * 0.85);

            // Anti-solar Belt of Venus warm rose band during twilight / golden hour
            float antiSun = max(dot(dir, -sunDir), 0.0);
            float venusBand = smoothstep(0.0, 0.06, dir.y) * smoothstep(0.26, 0.03, dir.y);
            sky += vec3(0.45, 0.22, 0.34) * venusBand * pow(antiSun, 1.4) * uTwilightMix * (1.0 - uOvercast);

            // Crisp solar disc + warm corona
            float sunVis = (1.0 - uOvercast * 0.88) * (1.0 - smoothstep(0.32, 0.88, uNightMix));
            float corona = pow(sunDot, 18.0) * 0.48 + pow(sunDot, 140.0) * 1.15;
            float disc = smoothstep(0.9992, 0.99975, sunDot);
            sky += uSunColor * (corona * 0.85 + disc * 3.8) * sunVis;

            // Night stars, Milky Way band, and Moon
            float cloudCover = clamp(max(uOvercast, max(uMist * 0.75, uSnow * 0.85)), 0.0, 1.0);
            float starVis = clamp(max(uNightMix, uTwilightMix * 0.65), 0.0, 1.0) * (1.0 - cloudCover * 0.94);
            if (starVis > 0.02 && dir.y > -0.02) {
              float elevFade = smoothstep(0.0, 0.22, dir.y);
              float s1 = starLayer(dir, 220.0, 0.986);
              float s2 = starLayer(dir, 130.0, 0.992) * 1.45;
              vec3 starCell = hash33(floor(dir * 130.0));
              vec3 starColor = mix(vec3(0.82, 0.89, 1.0), vec3(1.0, 0.94, 0.84), starCell.y);
              sky += starColor * (s1 + s2) * starVis * elevFade;

              // Subtle Milky Way galactic band
              float galPlane = 1.0 - abs(dot(dir, normalize(vec3(0.42, 0.56, -0.71))));
              float galBand = pow(clamp(galPlane, 0.0, 1.0), 4.5);
              float galDust = fbm(dir.xz * 4.5 + dir.y * 3.0);
              sky += vec3(0.09, 0.13, 0.22) * galBand * galDust * uNightMix * elevFade;

              // Moon disc & cool lunar halo
              vec3 moonDir = normalize(uMoonDir);
              float moonDot = max(dot(dir, moonDir), 0.0);
              float moonHalo = pow(moonDot, 42.0) * 0.24 + pow(moonDot, 8.0) * 0.05;
              float moonDisc = smoothstep(0.99935, 0.99968, moonDot);
              float mare = 0.82 + 0.18 * noise(dir.xy * 35.0);
              sky += vec3(0.82, 0.90, 1.0) * (moonHalo + moonDisc * 2.1 * mare) * starVis;
            }

            // Sculpted volumetric-style clouds with sun-facing silver/gold rim lighting
            float cloudCoverMix = clamp(max(uOvercast, max(uMist * 0.35, uSnow * 0.72)), 0.0, 1.0);
            float cloudMask = 0.0;
            if (dir.y > 0.005) {
              vec2 cloudUv = dir.xz / (dir.y + 0.19);
              vec2 wind = vec2(uTime * 0.009, uTime * 0.0035);
              float warp = fbm(cloudUv * 0.55 + wind * 0.5);
              float density = fbm(cloudUv * 0.95 + warp * 0.45 + wind);
              float detail = noise(cloudUv * 2.25 - wind * 1.1) * 0.32;
              float cloudShape = density + detail * 0.45;

              float threshold = mix(0.58, 0.31, cloudCoverMix);
              cloudMask = smoothstep(threshold, threshold + 0.33, cloudShape);
              cloudMask *= smoothstep(0.005, 0.16, dir.y) * mix(0.76, 0.95, cloudCoverMix);

              // Directional rim approximation without extra full FBM pass
              vec2 sunStep = sunDir.xz * 0.08;
              float litSample = noise((cloudUv + sunStep) * 1.18 + warp * 0.45 + wind) * 0.72 + detail * 0.28;
              float edgeLight = clamp((density - litSample) * 3.0 + 0.48, 0.0, 1.0);
              float forwardScatter = pow(sunDot, 5.0) * 0.65 + 0.35;

              vec3 cloudShadow = mix(uMidSkyColor * 0.88, uHorizonColor * 0.72, 0.35);
              vec3 cloudBright = mix(vec3(1.0, 0.97, 0.94), uSunColor * 1.18, 0.42 + uTwilightMix * 0.25);
              cloudBright = mix(cloudBright, vec3(0.60, 0.66, 0.75), uOvercast * 0.72);
              cloudShadow = mix(cloudShadow, vec3(0.28, 0.34, 0.42), uOvercast * 0.70);
              cloudBright = mix(cloudBright, vec3(0.84, 0.89, 0.95), uSnow * 0.62);
              cloudShadow = mix(cloudShadow, vec3(0.46, 0.54, 0.64), uSnow * 0.58);

              vec3 cloudCol = mix(cloudShadow, cloudBright, clamp(edgeLight * forwardScatter, 0.0, 1.0));
              cloudCol = mix(cloudCol, vec3(0.11, 0.15, 0.24), uNightMix * 0.84);
              cloudCol += vec3(0.72, 0.84, 1.0) * uLightning * (0.35 + edgeLight * 0.65);

              sky = mix(sky, cloudCol, cloudMask);
            }

            if (uLightning > 0.001) {
              float horizonScatter = pow(1.0 - h, 2.4);
              sky += vec3(0.55, 0.68, 0.92) * uLightning * (0.14 + horizonScatter * 0.26 + cloudMask * 0.22);
            }

            // Layered seamless 360-degree sun-lit alpine panorama using unit-circle XZ coordinates
            vec2 ridgeDir = normalize(dir.xz + vec2(1e-5));
            vec2 tangentXZ = normalize(ridgeDir + vec2(-ridgeDir.y, ridgeDir.x) * 0.02);
            float farH = 0.045 + ridgeNoise(ridgeDir, 1.2) * 0.19;
            float farH2 = 0.045 + ridgeNoise(tangentXZ, 1.2) * 0.19;
            float farSlope = (farH2 - farH) * 28.0;

            if (dir.y < farH) {
              float crestRatio = clamp((dir.y - 0.02) / max(0.02, farH - 0.02), 0.0, 1.0);
              float sunAspect = dot(vec2(-ridgeDir.y, ridgeDir.x), normalize(sunDir.xz + vec2(1e-5)));
              float ridgeLit = clamp(0.5 + farSlope * sunAspect * 0.45, 0.15, 1.0);

              float snowThreshold = mix(0.50, 0.22, uSnow);
              float snowCap = smoothstep(snowThreshold, snowThreshold + 0.34, crestRatio);
              vec3 rockCol = mix(uMountainFarColor * 0.78, uMountainFarColor * 1.16, ridgeLit);
              vec3 snowCol = mix(uMountainFarColor * 0.95, uSnowTint, 0.78 * ridgeLit + 0.15);
              vec3 farCol = mix(rockCol, snowCol, snowCap * mix(0.75, 0.95, uSnow) * (1.0 - uOvercast * 0.38));
              // Atmospheric aerial perspective haze toward horizon
              farCol = mix(farCol, uHorizonColor, (1.0 - crestRatio) * (0.42 + uMist * 0.42));
              sky = mix(sky, farCol, smoothstep(farH, farH - 0.004, dir.y));
            }

            float midH = 0.004 + ridgeNoise(ridgeDir * 1.55, 5.4) * 0.125;
            if (dir.y < midH) {
              float midRatio = clamp((dir.y + 0.01) / max(0.02, midH + 0.01), 0.0, 1.0);
              vec3 midCol = mix(uHorizonColor * 0.84, uMountainMidColor, 0.68 + midRatio * 0.28);
              midCol = mix(midCol, uHorizonColor, uMist * 0.45 * (1.0 - midRatio * 0.5));
              sky = mix(sky, midCol, smoothstep(midH, midH - 0.0035, dir.y));
            }

            // Soft valley mist band around horizon for seamless 3D terrain transition
            float mistTop = mix(0.018, 0.085, uMist);
            if (dir.y < mistTop) {
              float mistMix = smoothstep(mistTop, -0.06, dir.y);
              vec3 valleyHaze = mix(uMountainMidColor, uHorizonColor, 0.52 + uMist * 0.35);
              sky = mix(sky, valleyHaze, mistMix * mix(0.72, 0.92, uMist));
            }

            gl_FragColor = vec4(sky, 1.0);
          }
        `,
      }),
    );

    this.dome = new THREE.Mesh(geo, this.material);
    this.dome.frustumCulled = false;
    this.dome.name = 'AlpineAtmosphereSky';

    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), this.material);
    this.envScene.add(this.envDome);
  }

  applyAtmosphere(scene: THREE.Scene, timeOfDay: TimeOfDayId, weather: WeatherModeId): void {
    const preset = TIME_ZONE_PRESETS[timeOfDay] ?? TIME_ZONE_PRESETS.golden;
    const overcastMap: Record<WeatherModeId, number> = {
      clear: 0,
      overcast: 0.62,
      mist: 0.34,
      rain: 0.82,
      snow: 0.56,
      storm: 0.94,
    };
    const fogMap: Record<WeatherModeId, number> = {
      clear: preset.fogDensity,
      overcast: 0.00145,
      mist: 0.0031,
      rain: 0.0022,
      snow: 0.0025,
      storm: 0.0028,
    };

    const overcast = overcastMap[weather] ?? 0;
    const mistMix = weather === 'mist' ? 1.0 : weather === 'rain' ? 0.35 : weather === 'storm' ? 0.45 : 0.0;
    const snowMix = weather === 'snow' ? 1.0 : 0.0;
    this.material.uniforms.uOvercast.value = overcast;
    this.material.uniforms.uMist.value = mistMix;
    this.material.uniforms.uSnow.value = snowMix;

    const zenith = new THREE.Color(preset.zenith);
    const midSky = new THREE.Color(preset.midSky);
    const horizon = new THREE.Color(preset.horizon);
    const glow = new THREE.Color(preset.glow);
    const mtnFar = new THREE.Color(preset.mtnFar);
    const mtnMid = new THREE.Color(preset.mtnMid);
    const snowTint = new THREE.Color(preset.snowTint);
    const sunCol = new THREE.Color(preset.sunColor);
    const sunDir = new THREE.Vector3(...preset.sunDir).normalize();
    const hemiSky = new THREE.Color(preset.hemiSky);
    const hemiGround = new THREE.Color(preset.hemiGround);
    const fogColor = new THREE.Color(preset.fogColor);

    let sunIntensity = preset.sunIntensity;
    let hemiIntensity = preset.hemiIntensity;

    if (overcast > 0) {
      const tintHex =
        weather === 'snow'
          ? preset.nightMix > 0.5
            ? 0x1a263a
            : 0xc2d1e2
          : weather === 'mist'
            ? preset.nightMix > 0.5
              ? 0x1c283d
              : 0xbac7d4
            : weather === 'storm'
              ? preset.nightMix > 0.5
                ? 0x090d16
                : 0x4b5868
              : preset.nightMix > 0.5
                ? 0x0d1320
                : 0x7c8b9c;
      const weatherTint = new THREE.Color(tintHex);
      zenith.lerp(weatherTint, overcast * 0.68);
      midSky.lerp(weatherTint, overcast * 0.72);
      horizon.lerp(weatherTint, overcast * 0.76);
      glow.lerp(weatherTint, overcast * 0.78);
      mtnFar.lerp(weatherTint, overcast * 0.58);
      mtnMid.lerp(weatherTint, overcast * 0.48);
      fogColor.lerp(weatherTint, Math.max(overcast, mistMix * 0.85) * 0.78);
      sunIntensity *= 1 - overcast * 0.58;
      hemiIntensity *= 1 - overcast * 0.14;
    }

    if (weather === 'snow' && preset.nightMix <= 0.5) {
      snowTint.lerp(new THREE.Color(0xf4f8ff), 0.7);
      hemiIntensity *= 1.08;
    }

    this.material.uniforms.uZenithColor.value.copy(zenith);
    this.material.uniforms.uMidSkyColor.value.copy(midSky);
    this.material.uniforms.uHorizonColor.value.copy(horizon);
    this.material.uniforms.uGlowColor.value.copy(glow);
    this.material.uniforms.uMountainFarColor.value.copy(mtnFar);
    this.material.uniforms.uMountainMidColor.value.copy(mtnMid);
    this.material.uniforms.uSnowTint.value.copy(snowTint);
    this.material.uniforms.uSunDir.value.copy(sunDir);
    this.material.uniforms.uSunColor.value.copy(sunCol);
    this.material.uniforms.uNightMix.value = preset.nightMix;
    this.material.uniforms.uTwilightMix.value = preset.twilightMix;

    this.state.sunDirection.copy(sunDir);
    this.state.sunColor.copy(sunCol);
    this.state.sunIntensity = sunIntensity;
    this.state.hemiSkyColor.copy(hemiSky);
    this.state.hemiGroundColor.copy(hemiGround);
    this.state.hemiIntensity = hemiIntensity;
    this.state.skyZenithColor.copy(midSky);
    this.state.skyHorizonColor.copy(horizon);
    this.state.fogColor.copy(fogColor);
    this.state.fogDensity = fogMap[weather] ?? preset.fogDensity;
    this.state.isNight = preset.isNight;

    scene.fog = new THREE.FogExp2(this.state.fogColor.getHex(), this.state.fogDensity);

    const newEnv = this.pmremGenerator.fromScene(this.envScene, 0.04);
    scene.environment = newEnv.texture;
    scene.environmentIntensity = preset.envIntensity * (1 - overcast * 0.25);
    if (this.currentEnvTarget) {
      this.currentEnvTarget.dispose();
    }
    this.currentEnvTarget = newEnv;
  }

  setLightning(intensity: number): void {
    this.material.uniforms.uLightning.value = THREE.MathUtils.clamp(intensity, 0, 1.5);
  }

  update(time: number, cameraPos: THREE.Vector3): void {
    this.material.uniforms.uTime.value = time;
    this.dome.position.copy(cameraPos);
  }

  dispose(): void {
    if (this.currentEnvTarget) {
      this.currentEnvTarget.dispose();
      this.currentEnvTarget = null;
    }
    this.envDome.geometry.dispose();
    this.pmremGenerator.dispose();
  }
}
