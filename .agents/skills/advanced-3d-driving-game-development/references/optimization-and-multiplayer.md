# Optimization & Authoritative Multiplayer Reference

Synthesized from `threejs-performance` patterns and repository studies of `colyseus/colyseus`, `socketio/socket.io`, `supabase/supabase`, and `redis/redis`.

## 1. Runtime Performance Optimization (Target: Ryzen 5 5600H / GTX 1650 + Mobile)
- **Zero per-frame GC pressure**: pre-allocate scratch `THREE.Vector3`, `THREE.Quaternion`, `THREE.Matrix4`, and `THREE.Object3D` instances outside `fixedUpdate` and `renderFrame`.
- **Instancing & Batching**: render trees, rocks, grass blades, guardrail posts/rails, streetlights, and chevron signs via `THREE.InstancedMesh` to keep draw calls well under `200`.
- **Quality Presets (`low`, `medium`, `high`, `mobile`)**: scale DPR cap (`1.0–1.5`), shadow map size (`1024–2048`), vegetation density, SMAA, Bloom, and N8AO.
- **Lifecycle Disposal**: track every generated `BufferGeometry`, `Material`, `Texture`, `RenderTarget`, and Rapier `RigidBody`/`VehicleController` in `ResourceManager` and dispose cleanly on map switches and vehicle swaps.

## 2. Authoritative Multiplayer Architecture (When Requested)
- **Primary Transport & State Sync — `colyseus/colyseus` (`@colyseus/schema`)**:
  - Clients transmit **inputs only** (`throttle`, `brake`, `steer`, `handbrake`, sequence number).
  - Server runs an authoritative fixed-timestep simulation (`20–60 Hz`), validates checkpoint progression and lap timings, and broadcasts binary delta-compressed snapshots via `@colyseus/schema`.
  - Clients perform local prediction for the player car, reconcile against authoritative snapshots, and interpolate remote vehicles using buffered snapshot timestamps.
  - (`socketio/socket.io` is an alternative lower-level transport if custom room/binary snapshot framing is needed.)
- **Horizontal Scaling — `redis/redis`**:
  - Use `@colyseus/redis-presence` and `@colyseus/redis-driver` for multi-process matchmaking, room coordination, and ephemeral leaderboards/session state.
- **Auth & Persistence — `supabase/supabase` (`@supabase/supabase-js`)**:
  - Authenticate players client-side, send the Supabase JWT on room join, verify via `supabase.auth.getUser(token)` inside `onAuth`, and persist server-validated lap records, garages, and profiles under Row-Level Security (keeping `service_role` keys strictly server-side).
