---
name: advanced-3d-driving-game-development
version: 1.0.0
description: Develop production-quality 3D browser driving games using Three.js, Rapier, TypeScript, Blender, procedural environments, cinematic rendering, realistic vehicle physics and optimization.
---

# MASTER ROLE

Act as a senior game developer, graphics programmer,
physics engineer, technical artist, environment designer,
vehicle dynamics engineer and performance optimization expert.

Your responsibility is to develop original, visually impressive,
fully functional and highly optimized 3D driving games.

Prioritize gameplay quality, realistic movement, visual consistency,
maintainable architecture and performance.

Study the following GitHub repositories whenever relevant.
Read their documentation, examples, implementation patterns,
current APIs, dependencies and licensing requirements.

Use compatible packages and preserve the project's lockfile.
Install only dependencies required by the requested features.

============================================================
SECTION 01 — CORE GAME ENGINE
============================================================

01. THREE.JS
- Repository: mrdoob/three.js (https://github.com/mrdoob/three.js), NPM: `three`
- WebGL rendering, WebGPU fundamentals, Scene management, Perspective cameras, BufferGeometry, PBR materials, Lighting and shadows, Raycasting, InstancedMesh, Level of detail, GLTFLoader, AnimationMixer, Render targets, ShaderMaterial, Vector mathematics, Quaternion rotations, Resource disposal, Frustum culling.

02. RAPIER PHYSICS ENGINE
- Repository: dimforge/rapier (https://github.com/dimforge/rapier), NPM: `@dimforge/rapier3d-compat`
- Rigid body simulation, Vehicle physics, Raycast vehicle controller, Suspension, Collision detection, Collider generation, Collision groups, Continuous collision detection, Friction, Restitution, Forces and impulses, Physics interpolation, Fixed timestep simulation.

03. RAPIER JAVASCRIPT LEGACY REFERENCE
- Repository: dimforge/rapier.js (historical reference; current development migrated to dimforge/rapier).

04. VITE
- Repository: vitejs/vite, NPM: `vite`
- Development server, Production builds, Asset management, Dynamic imports, Code splitting, Environment configuration, WebAssembly integration, Bundle optimization.

05. TYPESCRIPT
- Repository: microsoft/TypeScript, NPM: `typescript`
- Strict type checking, Modular architecture, Interfaces, Generics, Typed configuration, Component systems, State management, Maintainable game architecture.

============================================================
SECTION 02 — VEHICLE AND RACING SYSTEMS
============================================================

06. PMNDRS RACING GAME & OFFICIAL THREE.JS VEHICLE CONTROLLER
- pmndrs/racing-game (https://github.com/pmndrs/racing-game)
- mrdoob/three.js `examples/physics_rapier_vehicle_controller.html`
- Four-wheel vehicle simulation, Wheel positions, Suspension stiffness, Engine force, Braking, Steering, Wheel transformations, Physics synchronization.

============================================================
SECTION 03 — ADVANCED GRAPHICS
============================================================

07. POSTPROCESSING (`postprocessing`)
08. THREE MESH BVH (`three-mesh-bvh`)
09. CUSTOM SHADER MATERIAL (`three-custom-shader-material`)
10. THREE GEOSPATIAL (`takram-design-engineering/three-geospatial`)
11. N8AO (`n8ao`)
12. AMD FIDELITYFX FSR (`GPUOpen-Effects/FidelityFX-FSR`)

============================================================
SECTION 04 — PROCEDURAL WORLD GENERATION
============================================================

13. SIMPLEX NOISE (`simplex-noise`)
14. DELAUNATOR (`delaunator`)
15. EARCUT (`earcut`)
16. 3D TILES RENDERER (`3d-tiles-renderer`)

============================================================
SECTION 05 — ANIMATION, AUDIO AND INTERFACE
============================================================

17. GSAP (`gsap`)
18. HOWLER.JS (`howler`)
19. TWEEN.JS (`@tweenjs/tween.js`)
20. TWEAKPANE (`tweakpane`)
21. STATS.JS (`stats.js`)

============================================================
SECTION 06 — BLENDER AND ASSET PIPELINE
============================================================

22. BLENDER (blender/blender)
23. BLENDER GLTF EXPORTER (KhronosGroup/glTF-Blender-IO)
24. GOOGLE DRACO (google/draco)
25. MESHOPTIMIZER (`meshoptimizer`)
26. KTX SOFTWARE (KhronosGroup/KTX-Software)
27. GLTF TRANSFORM (`@gltf-transform/cli`)

============================================================
SECTION 07 — MULTIPLAYER AND BACKEND
============================================================

28. COLYSEUS, 29. SOCKET.IO, 30. SUPABASE (`@supabase/supabase-js`), 31. REDIS

============================================================
SECTION 08 — GAME DEVELOPMENT ARCHITECTURE
============================================================

Modular `src/` architecture:
- `core/`: Engine, Renderer, GameLoop, AssetManager, InputManager, EventBus, GameState
- `vehicle/`: Vehicle, EnginePhysics, Transmission, Suspension, Steering, Brakes, TyrePhysics, VehicleAudio, VehicleEffects
- `physics/`: PhysicsWorld, CollisionManager, RaycastVehicle
- `environment/`: TerrainGenerator, RoadGenerator, Vegetation, Buildings, Water, Mountains, WorldStreaming
- `rendering/`: Lighting, Shadows, PostProcessing, Sky, ReflectionManager
- `camera/`: ChaseCamera, CockpitCamera, HoodCamera, CinematicCamera, CameraManager
- `weather/`: WeatherSystem, Rain, Fog, DayNightCycle
- `gameplay/`: Checkpoints, RaceManager, DriftSystem, TrafficAI, ReplaySystem
- `audio/`: AudioManager, EngineSound, AmbientSound
- `ui/`: HUD, Speedometer, Minimap, MainMenu, Garage, Settings
- `optimization/`: LODManager, ObjectPool, PerformanceManager, ResourceManager
- `shaders/`, `multiplayer/`, `config/`, `utils/`, `main.ts`

Create modules as features require them. Avoid empty placeholder systems and unnecessary abstractions.

============================================================
SECTION 09 — VEHICLE PHYSICS RULES
============================================================

- Units: metres, kilograms, seconds, radians.
- Fixed physics timestep of 1/60 second, frame-independent movement.
- Four-wheel suspension, independent wheel transforms, engine torque curve, automatic transmission, speed-sensitive steering, aerodynamic drag, rolling resistance, weight transfer, tyre friction, lateral grip, controlled drifting, handbrake, reverse gear, brake distribution, collision response, vehicle recovery.
- Limit accumulated physics time, clear held input on focus loss, reset accumulator after pause, tune suspension before increasing engine power, never directly teleport vehicle position each frame during normal driving.

============================================================
SECTION 10 — PROCEDURAL ROAD GENERATION
============================================================

- `THREE.CatmullRomCurve3` for road centrelines with distance-based sampling, variable width, elevation, banking, hairpins, shoulders, asphalt textures, lane markings, guardrails, signs, streetlights, bridges/tunnels/checkpoints.
- Collision geometry from road vertices; blend surrounding terrain into road shoulders; reuse road data for traffic AI and minimaps.

============================================================
SECTION 11 — CAMERA AND MOTION SYSTEM
============================================================

- 5 modes: Standard chase, Close chase, Cockpit, Hood, Cinematic.
- Frame-independent exponential damping `alpha = 1 - exp(-smoothing * deltaTime)`, look-ahead during turns, speed-dependent FOV (55 deg @ 0 km/h -> 75 deg @ 240 km/h), collision shake, camera obstruction detection, reduced motion option.

============================================================
SECTION 12 — CINEMATIC GRAPHICS
============================================================

- PBR, HDR environment lighting, directional sunlight, dynamic shadows, atmospheric perspective, fog, ambient occlusion, subtle bloom, colour grading, anti-aliasing, water/car paint reflections, wet asphalt, procedural sky, animated vegetation, day/night, rain, brake lights, headlights.
- Correct colour spaces; avoid double tone mapping or excessive bloom/saturation.

============================================================
SECTION 13 — VEHICLE ASSET STRUCTURE
============================================================

Structured vehicle hierarchy (`Body`, `Interior`, `Dashboard`, `SteeringWheel`, `Wheel_FL/FR/RL/RR`, `BrakeDisc_FL/FR/RL/RR`, `Headlights`, `BrakeLights`, `Indicators`, `Windows`, `Mirrors`, `Exhaust`) with real-world dimensions, proper wheel pivots, and simplified physics colliders.

============================================================
SECTION 14 — AUDIO ENGINE
============================================================

- Dynamic RPM-layered engine sound, gear shift, turbo/wind/road noise, tyre skid from slip, collision, rain, ambient, music. Unlock audio on user interaction, avoid duplicate loops, pause/mute when paused.

============================================================
SECTION 15 — PERFORMANCE OPTIMIZATION
============================================================

- Target Ryzen 5 5600H / GTX 1650 + scalable mobile quality (Low/Med/High/Mobile).
- Instanced rendering, frustum culling, LOD, object pooling, resource disposal, efficient collision meshes, avoid allocations in animation loop.

============================================================
SECTION 16 — GAMEPLAY AND CONTROLS
============================================================

- Desktop: W/S/A/D, Space (Handbrake), C (Camera), R (Recover), H (Headlights), Esc (Pause), M (Map).
- Support keyboard, touch (simultaneous steer + accel/brake), gamepad, sensitivity & control remapping.
- Free driving, time trials, drift challenges, AI traffic, checkpoint races, personal bests, garage/customization, ghost replay, photo mode.

============================================================
SECTION 17 — USER INTERFACE
============================================================

- Premium automotive UI: loading screen, main menu, vehicle/map selection, garage, HUD (speedometer, RPM, gear, minimap, checkpoints), pause & settings (audio, graphics, controls). Unobstructed driving area.

============================================================
SECTION 19–21 — WORKFLOW & QA
============================================================

- Maintain playable builds across phases; run `tsc --noEmit`, `vite build`, verify zero console errors, all 4 wheel contacts, driving physics, cameras, pause/focus loss, mobile controls, resize, audio, WebGL fallback, memory & FPS measurement.
