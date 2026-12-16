# Audio, Cinematic Animation & Automotive UI Reference

Verified against `howler@2.2.4`, `gsap@3.15.1`, `tweakpane@4.0.5`, `stats.js@0.17.0`, and `@tweenjs/tween.js`.

## 1. Dynamic Multi-Layer Vehicle Audio (`howler` + Web Audio API)
- Unlock browser `AudioContext` (reusing `Howler.ctx` when present) on the first `pointerdown` / `keydown` gesture.
- Layer structure:
  - **Engine**: 3 RPM-crossfaded harmonic oscillators (idle/low, mid, high) routed through a throttle-modulated low-pass filter (`260–2000 Hz`).
  - **Drivetrain**: subtle low-frequency shift thump on gear changes.
  - **Tyres & Surface**: bandpass-filtered noise loop driven by `slipRatio` and wheel ground contact (lower pitch on wet asphalt).
  - **Environment**: speed-scaled wind noise, contact-gated road rolling noise, rain high-pass loop, and velocity-scaled one-shot collision thuds.
- Always mute/suspend master gain cleanly when gameplay is paused (`Esc`) or tab focus is lost.

## 2. Camera, Motion & UI (`gsap` / `@tweenjs/tween.js`)
- Five camera modes: `chase`, `close`, `cockpit`, `hood`, `cinematic`.
- Frame-independent exponential damping: `alpha = 1 - Math.exp(-smoothing * dt)`.
- Speed-dependent FOV curve (`55°` at `0 km/h` → `75°` at `240 km/h`), corner look-ahead, BVH occlusion pullback, and `reducedMotion` accessibility flag.
- Use `gsap` for restrained, high-contrast UI transitions (`0.2s–0.35s`) without blocking the driving viewport.
- Ensure mobile touch controls bind `pointerdown`/`pointerup`/`pointercancel` with `setPointerCapture` so simultaneous steering + throttle/brake/handbrake works reliably.

## 3. Development Profiling (`stats.js` & `tweakpane`)
- Load `stats.js` and `tweakpane` **strictly inside `import.meta.env.DEV`** via dynamic `import()` so production runtime bundles remain clean.
- Note on `tweakpane@4.0.5`: `Pane.addBinding` works at runtime, while its TypeScript `.d.ts` references internal `@tweakpane/core`; wrap `Pane` with a small typed interface if using strict `tsc --noEmit`.
