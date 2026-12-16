# Project Rules — Terrain 3D Driving Game

Follow the `.agents/skills/advanced-3d-driving-game-development/SKILL.md` skill for all architecture, physics, rendering, procedural world, audio, UI, and QA standards.

Key invariants:
- Use SI units internally (metres, kilograms, seconds, radians).
- Fixed physics timestep `1 / 60` s with accumulator clamping and pause/blur reset.
- Never teleport a dynamic vehicle each frame during normal driving; drive it via Rapier raycast vehicle controller forces, suspension, and steering.
- Maintain a clean modular `src/` architecture matching Section 08, creating modules as features require them.
- Verify `tsc --noEmit`, `vite build`, and live browser runtime behavior after major milestones.
