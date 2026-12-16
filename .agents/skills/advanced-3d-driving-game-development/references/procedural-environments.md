# Procedural Environments & Road Generation Reference

Verified against `three@0.187.0`, `simplex-noise@4.0.3`, `three-mesh-bvh@0.10.1`, plus repository studies of `mapbox/delaunator`, `mapbox/earcut`, and `NASA-AMMOS/3DTilesRendererJS`.

## 1. Closed-Loop Procedural Road (`THREE.CatmullRomCurve3`)
- Construct centerline with `new THREE.CatmullRomCurve3(points, true, 'centripetal', 0.5)` and resample uniformly by arc length (`getSpacedPoints(N)` — remember `getSpacedPoints(N)` returns `N + 1` points where the last equals the first).
- Maintain a continuous orientation frame `(tangent, right, up)` with corner banking (`right.applyAxisAngle(tangent, bankAngle)`), and build left/center/right surface vertices plus sunken shoulder skirts.
- **Verify triangle winding**: when `+Z` is forward and `+Y` is up, `tangent × worldUp = -X`. Ensure quad triangle indices wind counter-clockwise when viewed from `+Y` so asphalt meshes never backface-cull from above!
- Pass the exact road and shoulder `BufferGeometry` into Rapier `ColliderDesc.trimesh(vertices, indices)`.
- Place guardrail post/rail `InstancedMesh` plus simplified `ColliderDesc.cuboid` wall barriers along bridges, cliffs, and sharp curves.

## 2. Terrain Blending (`simplex-noise`)
- Use seeded `createNoise2D(seededRandom(seed))` multi-octave FBM + ridged noise for alpine peaks and canyon basins.
- Spatial-hash road samples into grid buckets (`cellSize = 32m`), query nearest road distance `d` for every terrain vertex, and `smoothstep` terrain elevation cleanly into `roadY - 0.14` across the road + shoulder width (except bridge spans, which carve down below `waterLevel`).
- Assign slope- and altitude-driven biome vertex colors (sand, grass, dirt shoulders, cliff rock, snow peaks).

## 3. Spatial Queries & Triangulation Tools
- **`three-mesh-bvh`**: call `computeBoundsTree()` on terrain/building geometries and override `THREE.Mesh.prototype.raycast = acceleratedRaycast` for sub-millisecond camera obstruction raycasts. Always call `disposeBoundsTree()` on geometry disposal.
- **`mapbox/delaunator`**: fast 2D Delaunay triangulation when generating irregular TIN terrain from scattered elevation samples.
- **`mapbox/earcut`**: fast polygon-with-holes triangulation for road junctions, architectural footprints, and city blocks.
- **`NASA-AMMOS/3DTilesRendererJS`**: reference architecture for streaming OGC 3D Tiles with hierarchical HLOD and LRU tile cache management on planetary/real-world scales.
