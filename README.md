# ALTAVIA — Velora Alpine Run

Scalable, cross-device 3D browser driving simulation and alpine time trial built with **Three.js**, **Rapier (`@dimforge/rapier3d-compat`)**, **TypeScript**, and **Vite**.

## Folder Structure

```text
.
├── .github/workflows/      # CI (typecheck, test, build) & GitHub Pages deployment
├── public/
│   ├── Models/             # Optimized GLB vehicle, road, foliage, rock & landmark assets + PROVENANCE.md
│   └── Textures/snow/      # High-res scanned snow asphalt albedo & roughness maps
├── src/
│   ├── audio/              # Procedural Web Audio synthesizer (RPM layers, skid, wind, rain, impact)
│   ├── camera/             # 4 camera modes, intro swoop, dynamic FOV, BVH occlusion raycasting
│   ├── config/             # Data-driven registries (types, vehicles, routes, settings, quality tiers)
│   ├── core/               # Engine lifecycle, fixed-timestep GameLoop, AssetManager, InputManager, Renderer
│   ├── dev/                # Dev-only F8 Stats.js + Tweakpane live tuning panel
│   ├── environment/        # Spline RoadGenerator, FBM TerrainGenerator, GLSL Water, Vegetation, Buildings
│   ├── gameplay/           # Time-trial RaceManager & loop/point-to-point TrafficAI
│   ├── optimization/       # ResourceManager with generation guards & GPU disposal
│   ├── physics/            # Rapier WASM PhysicsWorld & static trimesh/box colliders
│   ├── rendering/          # Atmospheric Sky shader, Lighting, PostProcessing, ProceduralTextures, FallbackRenderer
│   ├── styles/             # Responsive desktop, tablet, portrait & landscape mobile UI styles
│   ├── types/              # Module type declarations
│   ├── ui/                 # HUD, minimap, multi-touch controls, title/pause/settings/results menus
│   ├── vehicle/            # 4-wheel raycast Vehicle controller, EnginePhysics, Transmission, VehicleEffects
│   ├── weather/            # Rain particle system, surface wetness & wind dynamics
│   └── main.ts             # Application bootstrap & error boundary
├── tests/                  # Node unit, spline geometry & 120 Hz Rapier physics tests
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

## Key Features

- **Cross-Device & Weak-Network Optimization**:
  - Automatic capability detection (`High` up to `768px` PBR maps / `16x` anisotropy / `2048` shadows, `Adaptive` dynamic resolution scaling + automatic FPS guardian when frame times exceed 29 ms, and `Battery Saver`), WebGL context loss/recovery handling, `visualViewport` resize tracking, and Canvas 2D fallback when WebGL 2 is unavailable.
  - Network-aware progressive asset streaming (`AssetManager` loads only the active vehicle + 7 critical props to launch, streams secondary foliage/landmarks in the background with exponential-backoff retries, and respects `navigator.connection.saveData` / `2g`), paired with an offline/repeat-visit Service Worker (`public/sw.js`) and immutable CDN headers (`vercel.json`).
  - Responsive layout across desktop, ultrawide, tablet, portrait phone, and compact landscape phone viewports with safe-area padding, scrollable selector chips, and simultaneous multi-touch pointer-captured controls + Gamepad API support.
- **High-Resolution PBR Graphics & Custom Shaders**:
  - Procedural road & terrain albedo, roughness, and height-derived normal maps, custom `onBeforeCompile` wet-puddle mirror sheen & aggregate sparkle on asphalt, stratified cliff rock & snow glint on terrain, clearcoat `MeshPhysicalMaterial` automotive paint and glass.
  - Multi-stop atmospheric sky shader with solar Mie scattering, sculpted sun-lit clouds, layered mountain silhouettes, 3D starfield + Milky Way + moon, PMREM reflections, and **6 Time Zones**: *Golden Hour*, *Alpine Dawn*, *High Alpine Day*, *Alpenglow Sunset*, *Blue Hour*, and *Starlit Night*.
- **120 Hz Rapier Vehicle Physics**:
  - `1/120s` fixed physics timestep with bounded catch-up, render interpolation, 4-wheel suspension rays, speed-sensitive steering, aerodynamic drag/downforce, handbrake drifting, and gate recovery.

## Controls

| Action | Keys |
| :--- | :--- |
| Accelerate | `W` / `↑` |
| Brake / Reverse | `S` / `↓` |
| Steer | `A` / `D` or `←` / `→` |
| Handbrake / Drift | `Space` |
| Cycle Camera | `C` |
| Recover to Gate / Road | `R` |
| Toggle Headlights | `H` |
| Toggle Minimap | `M` |
| Pause / Resume | `Esc` |
| Start Drive (Title Screen) | `Enter` |
| Dev Stats & Tweakpane *(Dev only)* | `F8` |

## Setup & Commands

```bash
npm install
npm run dev        # Start Vite dev server
npm run typecheck  # Strict TypeScript check (tsc --noEmit)
npm test           # Run Node unit, spline, and physics tests
npm run build      # Typecheck + production Vite bundle in dist/
npm run preview    # Preview production build locally
```
