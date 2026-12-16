# Blender & glTF Asset Pipeline Reference

Synthesized from `threejs-asset-pipeline` skill and repository studies of `KhronosGroup/glTF-Blender-IO`, `donmccurdy/glTF-Transform`, `google/draco`, `zeux/meshoptimizer`, and `KhronosGroup/KTX-Software`.

## 1. Blender Vehicle Hierarchy & Export Rules
Match Section 13 node naming so loaders can bind wheels, lights, brake discs, and steering wheels deterministically:
```
Car.glb
  Body
  Interior / Dashboard / SteeringWheel
  Wheel_FL / Wheel_FR / Wheel_RL / Wheel_RR
  BrakeDisc_FL / BrakeDisc_FR / BrakeDisc_RL / BrakeDisc_RR
  Headlights / BrakeLights / Indicators
  Windows / Mirrors / Exhaust
```
- Apply all transforms (`Ctrl+A` scale & rotation), model to real-world metre dimensions (`+Z` forward, `+Y` up), center wheel origins at exact axle pivots, and keep physics colliders as simplified primitives.
- Export via `glTF-Blender-IO` (`GLB` binary, PBR Principled BSDF, tangents enabled where normal maps are used).

## 2. Compression & Optimization CLI Workflow (`@gltf-transform/cli`)
```bash
npx @gltf-transform/cli inspect model.glb
npx @gltf-transform/cli optimize model.glb model.opt.glb --compress meshopt --texture-compress webp --texture-size 2048
npx @gltf-transform/cli validate model.opt.glb
```
- **Draco (`KHR_draco_mesh_compression`)**: smallest download for static meshes; wire `GLTFLoader.setDRACOLoader(dracoLoader)`.
- **Meshoptimizer (`EXT_meshopt_compression`)**: fast decode + GPU vertex cache/overdraw optimization + LOD simplification; wire `GLTFLoader.setMeshoptDecoder(MeshoptDecoder)`.
- **KTX2 / Basis Universal (`KHR_texture_basisu`)**: GPU-native compressed VRAM textures (`UASTC` for normals/hero paint, `ETC1S` for diffuse/roughness); wire `GLTFLoader.setKTX2Loader(ktx2Loader.detectSupport(renderer))`.

## 3. Starting Triangle Budgets
- Player vehicle: `40,000–80,000`
- Traffic vehicle: `5,000–15,000`
- Detailed tree: `1,000–3,000` (Distant tree: `50–200`)
- Building: `1,000–8,000` | Rock: `100–800`
- Overall targets: `< 25 MB` initial download, `< 800,000` visible triangles, `< 200` draw calls, `16.67 ms` frame budget at 60 FPS.
