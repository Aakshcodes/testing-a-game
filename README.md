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

- **Cross-Device Scalability & Responsiveness**:
  - Automatic capability detection (`High` up to `1024px` PBR maps / `16x` anisotropy / `2048` shadows, `Adaptive` dynamic resolution scaling, and `Battery Saver`), WebGL context loss/recovery handling, `visualViewport` resize tracking, and automatic Canvas 2D fallback when WebGL 2 is unavailable.
  - Responsive layout across desktop, ultrawide, tablet, portrait phone, and compact landscape phone viewports with safe-area padding, scrollable selector chips, and simultaneous multi-touch pointer-captured controls + Gamepad API support.
- **High-Resolution PBR Graphics & Atmospheric Skies**:
  - Procedural `1024×1024` (High) / `512×512` (Adaptive/Battery) road & terrain albedo, roughness, and height-derived normal maps, clearcoat `MeshPhysicalMaterial` automotive paint and glass, and dynamic wet asphalt reflections.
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
