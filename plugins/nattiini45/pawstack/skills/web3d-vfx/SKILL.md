---
name: web3d-vfx
description: Load before building combat or ability VFX in web 3D. Anticipation, impact and linger timing, one curve, pooling, budgets, proof in motion.
---
<!-- AUTO-GENERATED from skills/web3d-vfx/SKILL.md — do not edit directly -->
<!-- Adapted from threejs-game-skills (MIT), github.com/majidmanzarpour/threejs-game-skills at def2d5b, skills/threejs-aaa-vfx-builder. Licence notice: NOTICE.md in this skill's folder. -->
# Web 3D VFX

Hits, spells, shots and explosions in three.js, R3F or Babylon that read as made by hand, fit the frame budget and replay exactly. Run commands from this skill's folder.

1. **Brief each effect before code:** the game event, what the player must read, a silhouette no other effect uses (lane, cone, cage, tendril, chain, wave, swarm, drop, dome, rupture, arc), three values (dark edge, mid body, hot core), the socket it starts from, and beat times. It never hides a hitbox, a telegraph or the player's next decision.
2. **Time it in beats:** anticipation (energy gathers toward the socket), telegraph (where it lands), a 50-110 ms dip, impact (peak within 70 ms, 1-3 frames), payload, linger (400-1200 ms of embers, scorch, settling smoke). No flat loops, no symmetric fade on an impact. A bullet hit needs only impact and linger. `python3 scripts/vfx_check.py timing brief.json [--kind hit]`
3. **One curve drives it:** light, bloom, shake and sound cues read one pure function of effect age, `evaluate(t)`, with a seeded random source. Pause, hitstop, slow motion and captures then repeat frame for frame. No `Math.random()` in a trajectory.
4. **Shape before bloom:** the effect reads with bloom off. Render HDR into a half-float target and bloom only above 1.0, so hot cores glow and lit surfaces stay crisp.
5. **Pool, never allocate per frame:** geometry, instance buffers, trail vertices, scratch vectors and lights are made once. Pooled lights rest at intensity 0. Reset every uniform when an effect ends or restarts; `dispose()` frees each geometry, material, texture and render target.
6. **Shader safety:** guard fractional powers (`pow(max(1e-4, x), p)`) and `normalize(v + 1e-5)`; one NaN pixel blacks out the bloom buffer. Soft contacts sample a depth pre-pass; hide the VFX group during that pass or WebGL reports a feedback loop.
7. **Budget at peak combat:** VFX draw calls are `renderer.info.render.calls` at the busiest frame minus the same frame with VFX off. `python3 scripts/vfx_check.py budget --tier mobile peak.json --idle rest.json` fails over budget (desktop 45 calls, 3 lights; mobile 20, 1) and when a light, mesh or post uniform is still on at rest.
8. **Prove it in motion:** real-fps MP4 of anticipation, impact and linger from the player camera, bloom on and off, reduced motion on, desktop and mobile (`media-qa`, verify-and-qa pack). A new effect is a new look: two or three variants, the owner picks (`look-change`).

**Reply:** per effect the silhouette, palette and beat times with `vfx_check.py` output, peak and rest numbers per tier, motion captures, variants shown and the owner's pick, what was not run.
