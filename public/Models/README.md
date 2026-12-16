# Velora / Alpine collection 01

21 original stylized exterior models, one assembled showcase and Blender project. The GLBs are self-contained. Inventory.csv lists the triangle and primitive counts reported by the Khronos validator. Materials use solid PBR colours, metallic and roughness values and emissive accents. No bitmap textures, UV unwrap, cockpit, collision bodies or pre-baked animation clips are included.

## Start here

Open Velora.blend in Blender 4.3 or newer for the composed scene. Select the camera view with Numpad 0. Import individual models from Models using glTF import. Pass.glb is the static showcase with a car already placed. Add scene lighting and an environment map in your engine. Use the separate car file for driving.

For Vite and Three.js copy Models to public/Models and velora.mjs into src. Install three. In a browser module with your lit scene initialized, use

```js
import { loadGT, road } from './velora.mjs'
const { car, pose } = await loadGT()
const { track } = await road(['Straight', 'PosX', 'NegX', 'Straight'])
scene.add(track, car)
car.position.set(1.8, 0, -5)
car.rotation.y = Math.PI
pose(0, 0)
```

Update pose with total signed travel in metres and steering in radians each frame. Use wheel transforms directly when integrating suspension. The helper only sets wheel rotations. Supply vehicle motion, controls, lights and physics in the game.

## Scale

GLB coordinates use metres and Y up. The car faces +Z. The origin sits on the ground halfway between axles. Wheels rotate about local X with 0.356 m radius, 2.70 m wheelbase and 1.706 m track. Mesh labels FL and RL are on the negative X side. Use the actual X sign to map your controller. The chassis is Body. The four wheels are Wheel_FL, Wheel_FR, Wheel_RL and Wheel_RR. Adjust LED and Tail material emission to control the running lights.

Road modules start at the origin facing -Z. Straight spans 12 m. Turns have 32 m radius and sweep 22.5 degrees toward the named X axis. Each road has 8 m of pavement plus 0.36 m shoulders. Place the guardrail every 6 m. Instance repeated props by material for longer courses.

## Regenerate

Source.py is an optional Blender generator. Run from a fresh Blender process in a copy of this folder with Models present. It clears the active scene and replaces generated models, the showcase and Pass.png. The two studio renders are included as separate previews.
