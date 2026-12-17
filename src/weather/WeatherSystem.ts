import * as THREE from 'three';
import { WeatherModeId } from '../config/GameConfig';
import { ResourceManager } from '../optimization/ResourceManager';

const BOX_W = 64;
const BOX_H = 28;
const BOX_D = 64;

export class WeatherSystem {
  readonly rainPoints: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.ShaderMaterial;
  private maxCount: number;
  private budgetCount: number;
  private currentMode: WeatherModeId = 'clear';
  private lightningTimer = 5.5;
  private thunderPending = false;
  wetness = 0;
  windStrength = 0.28;
  lightningFlash = 0;

  constructor(resources: ResourceManager, maxParticles: number) {
    this.maxCount = Math.max(1400, maxParticles);
    this.budgetCount = maxParticles;

    const positions = new Float32Array(this.maxCount * 3);
    const seeds = new Float32Array(this.maxCount * 3);

    for (let i = 0; i < this.maxCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * BOX_W;
      positions[i * 3 + 1] = Math.random() * BOX_H;
      positions[i * 3 + 2] = (Math.random() - 0.5) * BOX_D;

      seeds[i * 3] = Math.random();
      seeds[i * 3 + 1] = Math.random();
      seeds[i * 3 + 2] = Math.random();
    }

    this.geometry = resources.trackGeometry(new THREE.BufferGeometry());
    this.geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    this.geometry.setDrawRange(0, 0);

    this.material = resources.trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uFocusPos: { value: new THREE.Vector3() },
          uFallSpeed: { value: 26.0 },
          uWindVel: { value: new THREE.Vector2(3.2, 1.4) },
          uFlutter: { value: 0.0 },
          uPointScale: { value: 180.0 },
          uTilt: { value: 0.14 },
          uMode: { value: 2 },
          uOpacity: { value: 0.45 },
          uColor: { value: new THREE.Color(0xc7dcf2) },
          uLightning: { value: 0.0 },
          uPixelRatio: { value: 1.0 },
        },
        vertexShader: /* glsl */ `
          attribute vec3 aSeed;

          uniform float uTime;
          uniform vec3 uFocusPos;
          uniform float uFallSpeed;
          uniform vec2 uWindVel;
          uniform float uFlutter;
          uniform float uPointScale;
          uniform float uPixelRatio;

          varying vec3 vSeed;
          varying float vAlpha;

          void main() {
            vSeed = aSeed;
            vec3 box = vec3(${BOX_W.toFixed(1)}, ${BOX_H.toFixed(1)}, ${BOX_D.toFixed(1)});

            vec3 p = position;
            p.y -= uTime * uFallSpeed * (0.8 + aSeed.y * 0.4);
            p.x += uTime * uWindVel.x * (0.85 + aSeed.x * 0.3) + sin(uTime * 1.45 + aSeed.z * 6.2831) * uFlutter;
            p.z += uTime * uWindVel.y * (0.85 + aSeed.z * 0.3) + cos(uTime * 1.2 + aSeed.x * 6.2831) * uFlutter;

            vec3 center = uFocusPos + vec3(0.0, 9.5, 0.0);
            vec3 rel = mod(p - center + box * 0.5, box) - box * 0.5;
            vec3 worldPos = center + rel;

            float radialDist = length(rel.xz);
            float heightFade = smoothstep(-box.y * 0.5, -box.y * 0.35, rel.y) * smoothstep(box.y * 0.5, box.y * 0.32, rel.y);
            vAlpha = smoothstep(32.0, 6.0, radialDist) * heightFade;

            vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
            gl_Position = projectionMatrix * mvPosition;
            float sizeBoost = 0.72 + aSeed.y * 0.62;
            gl_PointSize = clamp((uPointScale * sizeBoost * uPixelRatio) / max(1.5, -mvPosition.z), 2.0, 64.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform int uMode;
          uniform float uOpacity;
          uniform float uTilt;
          uniform vec3 uColor;
          uniform float uLightning;

          varying vec3 vSeed;
          varying float vAlpha;

          void main() {
            vec2 uv = gl_PointCoord - 0.5;
            float mask = 0.0;

            if (uMode == 2) {
              // Tilted translucent rain streak
              float c = cos(uTilt);
              float s = sin(uTilt);
              vec2 ruv = vec2(uv.x * c - uv.y * s, uv.x * s + uv.y * c);
              float widthMask = smoothstep(0.09, 0.015, abs(ruv.x));
              float lengthMask = smoothstep(0.49, 0.08, abs(ruv.y));
              mask = widthMask * lengthMask;
            } else if (uMode == 3) {
              // Soft snowflake disc with gentle core brightness
              float d = length(uv);
              mask = smoothstep(0.48, 0.06, d);
              mask *= mask;
            } else if (uMode == 1) {
              // Soft valley mist wisp
              float d = length(uv);
              mask = smoothstep(0.5, 0.0, d);
              mask = mask * mask * 0.42;
            }

            if (mask < 0.01 || vAlpha < 0.01) discard;
            vec3 finalCol = uColor + vec3(0.45, 0.55, 0.75) * uLightning * 0.35;
            gl_FragColor = vec4(finalCol, mask * uOpacity * vAlpha);
          }
        `,
      }),
    );

    this.rainPoints = new THREE.Points(this.geometry, this.material);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
  }

  setParticleBudget(count: number): void {
    this.budgetCount = Math.min(this.maxCount, Math.max(0, Math.round(count)));
    this.applyModeVisuals(this.currentMode);
  }

  setWeather(mode: WeatherModeId): void {
    this.currentMode = mode;
    if (mode === 'storm') {
      this.wetness = 0.92;
      this.windStrength = 1.0;
    } else if (mode === 'rain') {
      this.wetness = 0.78;
      this.windStrength = 0.65;
    } else if (mode === 'snow') {
      this.wetness = 0.34;
      this.windStrength = 0.52;
    } else if (mode === 'mist') {
      this.wetness = 0.28;
      this.windStrength = 0.22;
    } else if (mode === 'overcast') {
      this.wetness = 0.22;
      this.windStrength = 0.42;
    } else {
      this.wetness = 0.0;
      this.windStrength = 0.24;
    }

    if (mode !== 'storm') {
      this.lightningFlash = 0;
      this.thunderPending = false;
    }
    this.applyModeVisuals(mode);
  }

  private applyModeVisuals(mode: WeatherModeId): void {
    const uniforms = this.material.uniforms;
    if (mode === 'rain') {
      this.rainPoints.visible = true;
      this.geometry.setDrawRange(0, this.budgetCount);
      uniforms.uMode.value = 2;
      uniforms.uFallSpeed.value = 26.0;
      uniforms.uWindVel.value.set(3.2, 1.4);
      uniforms.uFlutter.value = 0.08;
      uniforms.uPointScale.value = 175.0;
      uniforms.uTilt.value = 0.14;
      uniforms.uOpacity.value = 0.46;
      uniforms.uColor.value.setHex(0xc9dff4);
    } else if (mode === 'storm') {
      this.rainPoints.visible = true;
      this.geometry.setDrawRange(0, this.budgetCount);
      uniforms.uMode.value = 2;
      uniforms.uFallSpeed.value = 34.0;
      uniforms.uWindVel.value.set(7.4, 2.8);
      uniforms.uFlutter.value = 0.14;
      uniforms.uPointScale.value = 205.0;
      uniforms.uTilt.value = 0.25;
      uniforms.uOpacity.value = 0.56;
      uniforms.uColor.value.setHex(0xb8cfe8);
    } else if (mode === 'snow') {
      this.rainPoints.visible = true;
      this.geometry.setDrawRange(0, Math.round(this.budgetCount * 0.85));
      uniforms.uMode.value = 3;
      uniforms.uFallSpeed.value = 4.2;
      uniforms.uWindVel.value.set(2.1, 0.9);
      uniforms.uFlutter.value = 1.65;
      uniforms.uPointScale.value = 96.0;
      uniforms.uTilt.value = 0.0;
      uniforms.uOpacity.value = 0.82;
      uniforms.uColor.value.setHex(0xf2f7ff);
    } else if (mode === 'mist') {
      this.rainPoints.visible = true;
      this.geometry.setDrawRange(0, Math.round(this.budgetCount * 0.32));
      uniforms.uMode.value = 1;
      uniforms.uFallSpeed.value = 0.55;
      uniforms.uWindVel.value.set(1.4, 0.6);
      uniforms.uFlutter.value = 1.2;
      uniforms.uPointScale.value = 620.0;
      uniforms.uTilt.value = 0.0;
      uniforms.uOpacity.value = 0.24;
      uniforms.uColor.value.setHex(0xd6e1ed);
    } else {
      this.rainPoints.visible = false;
      this.geometry.setDrawRange(0, 0);
    }
  }

  consumeThunderStrike(): boolean {
    if (!this.thunderPending) return false;
    this.thunderPending = false;
    return true;
  }

  update(
    mode: WeatherModeId,
    focusPos: THREE.Vector3,
    dt: number,
    reducedMotion = false,
    pixelRatio = 1,
  ): void {
    if (mode !== this.currentMode) {
      this.setWeather(mode);
    }

    const targetWet =
      mode === 'storm'
        ? 0.94
        : mode === 'rain'
          ? 0.8
          : mode === 'snow'
            ? 0.36
            : mode === 'mist'
              ? 0.3
              : mode === 'overcast'
                ? 0.22
                : 0.0;
    const targetWind =
      mode === 'storm'
        ? 1.05
        : mode === 'rain'
          ? 0.65
          : mode === 'snow'
            ? 0.54
            : mode === 'overcast'
              ? 0.42
              : 0.24;

    this.wetness += (targetWet - this.wetness) * Math.min(1, dt * 0.6);
    this.windStrength += (targetWind - this.windStrength) * Math.min(1, dt * 1.2);

    if (mode === 'storm' && !reducedMotion) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningFlash = 1.3;
        this.thunderPending = true;
        this.lightningTimer = 4.8 + Math.random() * 6.5;
      }
      if (this.lightningFlash > 0) {
        this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);
      }
    } else {
      this.lightningFlash = 0;
      this.thunderPending = false;
    }

    if (!this.rainPoints.visible) return;

    this.material.uniforms.uTime.value += dt;
    this.material.uniforms.uFocusPos.value.copy(focusPos);
    this.material.uniforms.uLightning.value = this.lightningFlash;
    this.material.uniforms.uPixelRatio.value = Math.max(1, pixelRatio);
  }
}
