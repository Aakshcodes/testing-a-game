import * as THREE from 'three';
import { ResourceManager } from '../optimization/ResourceManager';

export class Water {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;

  constructor(
    waterLevel: number,
    center: THREE.Vector3,
    resources: ResourceManager,
    segments = 48,
  ) {
    const geo = resources.trackGeometry(new THREE.PlaneGeometry(340, 340, segments, segments));
    geo.rotateX(-Math.PI / 2);

    this.material = resources.trackMaterial(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uLakeCenter: { value: new THREE.Vector2(center.x, center.z) },
          uSunDir: { value: new THREE.Vector3(-0.72, 0.28, -0.64).normalize() },
          uSunColor: { value: new THREE.Color(0xffca82) },
          uSkyColor: { value: new THREE.Color(0x3a6f9c) },
          uHorizonColor: { value: new THREE.Color(0x527d9e) },
          uDeepColor: { value: new THREE.Color(0x093c54) },
          uShallowColor: { value: new THREE.Color(0x166e7d) },
          uFogColor: { value: new THREE.Color(0xd5a888) },
          uFogDensity: { value: 0.001 },
        },
        vertexShader: /* glsl */ `
          uniform float uTime;
          varying vec3 vWorldPos;

          void main() {
            vec3 pos = position;
            vec4 wp = modelMatrix * vec4(pos, 1.0);
            float w1 = sin(wp.x * 0.09 + wp.z * 0.07 + uTime * 1.1) * 0.025;
            float w2 = cos(wp.z * 0.13 - wp.x * 0.11 + uTime * 0.9) * 0.020;
            pos.y += w1 + w2;
            vec4 worldPos = modelMatrix * vec4(pos, 1.0);
            vWorldPos = worldPos.xyz;
            gl_Position = projectionMatrix * viewMatrix * worldPos;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          uniform vec2 uLakeCenter;
          uniform vec3 uSunDir;
          uniform vec3 uSunColor;
          uniform vec3 uSkyColor;
          uniform vec3 uHorizonColor;
          uniform vec3 uDeepColor;
          uniform vec3 uShallowColor;
          uniform vec3 uFogColor;
          uniform float uFogDensity;

          varying vec3 vWorldPos;

          float hash21(vec2 p) {
            p = fract(p * vec2(123.34, 456.21));
            p += dot(p, p + 45.32);
            return fract(p.x * p.y);
          }

          float vnoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            vec2 u = f * f * (3.0 - 2.0 * f);
            float a = hash21(i);
            float b = hash21(i + vec2(1.0, 0.0));
            float c = hash21(i + vec2(0.0, 1.0));
            float d = hash21(i + vec2(1.0, 1.0));
            return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
          }

          // Non-periodic rotated multi-octave water ripple height (zero parallel striping)
          float waterRipple(vec2 p, float t) {
            mat2 rot1 = mat2(0.80, -0.60, 0.60, 0.80);
            mat2 rot2 = mat2(0.45, 0.89, -0.89, 0.45);
            float h = 0.0;
            vec2 q = p * 0.28 + vec2(t * 0.24, -t * 0.16);
            h += vnoise(q) * 0.50;
            q = rot1 * (p * 0.58) + vec2(-t * 0.34, t * 0.28);
            h += vnoise(q) * 0.28;
            q = rot2 * (p * 1.18) + vec2(t * 0.45, t * 0.31);
            h += vnoise(q) * 0.15;
            q = rot1 * (p * 2.35) - vec2(t * 0.55, -t * 0.42);
            h += vnoise(q) * 0.07;
            return h;
          }

          void main() {
            vec2 p = vWorldPos.xz;
            float dist = length(cameraPosition - vWorldPos);

            // Distance-adaptive normal step & damping prevent distant aliasing/banding
            float eps = mix(0.18, 0.75, clamp(dist / 220.0, 0.0, 1.0));
            float h0 = waterRipple(p, uTime);
            float hx = waterRipple(p + vec2(eps, 0.0), uTime);
            float hz = waterRipple(p + vec2(0.0, eps), uTime);
            float normalStrength = mix(0.42, 0.14, clamp(dist / 200.0, 0.0, 1.0));
            vec3 normal = normalize(vec3((h0 - hx) / eps * normalStrength, 1.0, (h0 - hz) / eps * normalStrength));

            vec3 viewDir = normalize(cameraPosition - vWorldPos);
            float ndotv = max(dot(viewDir, normal), 0.01);

            float fresnel = 0.03 + 0.44 * pow(1.0 - ndotv, 4.5);

            float radial = length(p - uLakeCenter);
            float depthFactor = smoothstep(138.0, 32.0, radial);
            vec3 waterBody = mix(uShallowColor, uDeepColor, depthFactor);

            // Subtle alpine glacial subsurface scatter on sunlit crests
            vec3 sunD = normalize(uSunDir);
            float scatter = pow(max(0.0, dot(viewDir, -sunD + normal * 0.35)), 3.0) * 0.14;
            waterBody += vec3(0.012, 0.085, 0.110) * scatter * (1.0 - depthFactor * 0.35);

            // Cool alpine sky & muted horizon reflection (avoids muddy brown blend)
            vec3 reflDir = reflect(-viewDir, normal);
            float skyVert = clamp(reflDir.y, 0.0, 1.0);
            vec3 envReflection = mix(uHorizonColor, uSkyColor, pow(skyVert, 0.6));

            vec3 color = mix(waterBody, envReflection, fresnel);

            // Tight sun glitter sparkle & soft forward sheen
            vec3 halfVec = normalize(sunD + viewDir);
            float ndoth = max(dot(normal, halfVec), 0.0);
            float glitter = pow(ndoth, 240.0) * 2.4;
            float sheen = pow(ndoth, 42.0) * 0.16;
            color += uSunColor * (glitter + sheen);

            // Distance exponential fog
            float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
            color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

            float alpha = mix(0.84, 0.96, depthFactor);
            gl_FragColor = vec4(color, alpha);
          }
        `,
      }),
    );

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.set(center.x, waterLevel, center.z);
    this.mesh.name = 'CanyonLakeWater';
  }

  private static readonly COOL_SKY = new THREE.Color(0x3a6f9c);
  private static readonly COOL_HORIZON = new THREE.Color(0x527d9e);

  update(
    time: number,
    sunDir: THREE.Vector3,
    sunColor: THREE.Color,
    skyColor: THREE.Color,
    horizonColor: THREE.Color,
    fogColor: THREE.Color,
    fogDensity: number,
  ): void {
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uSunDir.value.copy(sunDir);
    this.material.uniforms.uSunColor.value.copy(sunColor);
    this.material.uniforms.uSkyColor.value.copy(skyColor).lerp(Water.COOL_SKY, 0.55).multiplyScalar(0.75);
    this.material.uniforms.uHorizonColor.value.copy(horizonColor).lerp(Water.COOL_HORIZON, 0.65).multiplyScalar(0.55);
    this.material.uniforms.uFogColor.value.copy(fogColor);
    this.material.uniforms.uFogDensity.value = fogDensity;
  }
}
