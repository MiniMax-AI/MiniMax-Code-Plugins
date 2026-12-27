---
name: render-export
description: Produce final output from Twinmotion 2027.1 and Unreal Engine 5.9 - set the camera, render images, panoramas, videos and sequences, choose resolution and quality, export Datasmith or BCF, and measure or optimize scene cost. Use when the user asks to render, export an image, panorama, video or sequence, or check scene weight.
---

# Render and Export

## Which application owns the output

- **Twinmotion** for archviz: stills, 360 panoramas, videos, sequences and scene-cost measurement.
- **Unreal** for engine-side capture: Sequencer renders, high-resolution shots and Movie Render Queue work driven through the Unreal MCP server.

## Workflow

1. **Set the camera** - position the camera, set the focal length and confirm the framing before rendering anything expensive.
2. **Pick the output** - still image, panorama, video or image sequence. A panorama needs a full 360 sweep, not a single frame.
3. **Set quality** - resolution, sample count and render mode (standard, Lumen or path tracer). Raise the sample count for stills, keep it lower for sequences.
4. **Render** - start the render, then report the output path, resolution and duration once it completes.
5. **Optimize** - measure the scene cost, then share identical meshes, lower mesh detail or cut unused assets before a heavy render. When the user wants the cost audit as a visual comparison, compose with the runtime-qualified Skill `unreal-twinmotion:twinmotion-scene-build-visualizer` after the measurement is complete.
6. **Verify** - confirm the exported file exists at the reported path and is a valid image or video.

## Rules

- Confirm resolution and format before a long render. A 4K path-traced sequence can take hours.
- Report real output paths. Never claim a render finished without the file present on disk.
- Keep renders sequential. Twinmotion and Unreal MCP calls are not safe to overlap.
- When a render fails or is cancelled, say so plainly instead of reporting a partial result as success.
