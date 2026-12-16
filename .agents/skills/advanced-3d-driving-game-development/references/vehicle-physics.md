# Vehicle Physics Reference

Verified against `@dimforge/rapier3d-compat@0.21.0` (`dist/control/ray_cast_vehicle_controller.d.ts`), `mrdoob/three.js` (`examples/physics_rapier_vehicle_controller.html`), and `pmndrs/racing-game`.

## 1. SI Units & Fixed Timestep Invariants
- Always simulate in **metres, kilograms, seconds, radians**.
- Fixed physics step: `FIXED_DT = 1 / 60`.
- Clamp incoming frame delta (`<= 0.1s`) and cap accumulated physics time (`<= 4 * FIXED_DT`) to prevent spiral-of-death instability on low FPS or tab switches.
- Clear held inputs on `blur` and `visibilitychange`, and reset the accumulator after pause.
- Capture `prevPos/prevQuat` before stepping and `currPos/currQuat` after stepping; interpolate render transforms by `alpha = accumulator / FIXED_DT`.

## 2. Rapier `DynamicRayCastVehicleController` (v0.21.0 API)
- Create chassis rigid body (`RigidBodyDesc.dynamic().setCcdEnabled(true)`) with simplified `ColliderDesc.cuboid(...)` sized to real-world car dimensions and density tuned to `massKg`.
- Create controller: `const controller = world.createVehicleController(chassisBody)`.
- Exact axis setter names in `@dimforge/rapier3d-compat@0.21.0`:
  - `controller.indexUpAxis = 1;` (`+Y` up)
  - `controller.setIndexForwardAxis = 2;` (`+Z` forward — note the `setIndexForwardAxis` setter name!)
- Wheel setup (`addWheel(chassisConnectionCs, directionCs, axleCs, suspensionRestLength, radius)`):
  - `directionCs = { x: 0, y: -1, z: 0 }`
  - `axleCs = { x: -1, y: 0, z: 0 }`
  - Tune `setWheelSuspensionStiffness`, `setWheelSuspensionCompression`, `setWheelSuspensionRelaxation`, `setWheelMaxSuspensionTravel`, `setWheelMaxSuspensionForce`, `setWheelFrictionSlip`, `setWheelSideFrictionStiffness` **before** ramping up engine power.
- Per fixed step:
  1. Compute speed-sensitive steering (`targetSteer = steer * maxAngle / (1 + speed * k)`).
  2. Update automatic 6-speed + Reverse transmission and torque-curve RPM (`900–7400 RPM`).
  3. Apply `setWheelEngineForce`, `setWheelBrake`, `setWheelSteering`, and dynamic rear `setWheelSideFrictionStiffness` (handbrake / drift / wet asphalt scaling).
  4. Call `controller.updateVehicle(fixedDt)` then `world.step(eventQueue)`.
  5. Apply aerodynamic drag (`-k * v^2`) and high-speed downforce impulses on `chassisBody`.

## 3. Architectural Lesson from `pmndrs/racing-game`
- Keep simulation state imperative inside the physics/render loop and push throttled UI/HUD updates out separately so UI reconciliation never blocks 60 FPS driving.
- Reuse track spline/collider data consistently across vehicle recovery, AI traffic, checkpoints, and minimap rendering.
