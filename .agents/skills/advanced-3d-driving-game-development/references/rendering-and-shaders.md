# Rendering, Postprocessing & Shaders Reference

Verified against installed `three@0.187.0`, `postprocessing@6.39.6`, `n8ao@2.1.1`, `three-mesh-bvh@0.10.1`, plus repository studies of `mrdoob/three.js`, `pmndrs/postprocessing`, `N8python/n8ao`, `FarazzShaikh/THREE-CustomShaderMaterial`, `takram-design-engineering/three-geospatial`, and `GPUOpen-Effects/FidelityFX-FSR`.

## 1. Renderer & Color Space Rules
- Set `renderer.outputColorSpace = THREE.SRGBColorSpace`.
- Mark color textures (`map`, `emissiveMap`) with `THREE.SRGBColorSpace`; leave scalar maps (`roughnessMap`, `metalnessMap`, `normalMap`, `aoMap`) linear.
- **Avoid double tone mapping**: when `postprocessing`'s `ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC })` is active, set `renderer.toneMapping = THREE.NoToneMapping`. Only use `renderer.toneMapping = THREE.ACESFilmicToneMapping` when postprocessing is disabled.
- Use `THREE.PCFSoftShadowMap` with a tight directional shadow frustum snapped to shadow-map texel increments around the player vehicle to eliminate shadow shimmer.

## 2. Postprocessing Chain (`pmndrs/postprocessing` + `n8ao`)
- Order: `RenderPass` → `N8AOPostPass` (High preset only, `halfRes: true`, `Performance` quality mode) → `EffectPass(BloomEffect, SMAAEffect, ToneMappingEffect, VignetteEffect)`.
- Keep bloom subtle (`luminanceThreshold > 1.0`, `intensity ~ 0.35–0.45`) so only headlights, brake lights, sun glare, and emissive markers bloom.
- Note on TypeScript: `n8ao@2.1.1` ships ESM (`dist/N8AO.js`) without `.d.ts` declarations; maintain `src/types/n8ao.d.ts` when using `strict: true`.

## 3. Custom Shaders & Environmental Materials
- **`THREE-CustomShaderMaterial` (`three-custom-shader-material/vanilla`)** or `Material.onBeforeCompile`: extend `MeshStandardMaterial` / `MeshPhysicalMaterial` for wind-swaying grass vertex displacement, wet-asphalt specular roughness variation, and shoreline effects while keeping built-in Three.js lighting/shadows.
- **Water (`ShaderMaterial`)**: compute analytical normal perturbations, Schlick Fresnel sky reflection, directional sun specular highlight, and exponential distance fog matching `scene.fog`.
- **Sky & Reflections**: procedural atmospheric sky dome (Rayleigh/Mie horizon blend, drifting clouds, night stars) mirrored into `THREE.PMREMGenerator` to populate `scene.environment` for realistic `MeshPhysicalMaterial` clearcoat car paint reflections.
- **Takram `three-geospatial` & AMD `FidelityFX-FSR` (Technical References)**:
  - `@takram/three-atmosphere` & `@takram/three-clouds` model Bruneton/Hillaire precomputed atmospheric scattering and volumetric Beer-Shadow-Map clouds for planetary/large-scale GIS scenes.
  - `GPUOpen-Effects/FidelityFX-FSR` provides EASU spatial upscaling + RCAS edge-adaptive sharpening; in WebGL2 browsers, balance resolution scale (`0.65–1.0`) directly on `renderer.setPixelRatio` before adding custom spatial-upscale passes.
