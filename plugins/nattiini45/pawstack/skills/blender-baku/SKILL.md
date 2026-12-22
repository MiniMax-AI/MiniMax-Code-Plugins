---
name: blender-baku
description: Load for Blender scene work through Baku's ba CLI. Named session, snapshots, contact sheet, save to a new path; plain headless Blender when ba is missing.
---
<!-- AUTO-GENERATED from skills/blender-baku/SKILL.md — do not edit directly -->
<!-- pawstack's own wording. Runs Baku (github.com/anomalyco/baku, GPL-3.0-or-later) as a separate program; none of its text, code or skill is copied. See THIRD_PARTY.md. -->
# Blender with Baku
Baku's `ba` keeps a warm Blender 5.3 per named session: edit the live scene with JavaScript in `script.run`, snapshot, render, save. Without `ba`, use plain headless Blender (`blender -b --python-exit-code 1 --python <script>`), as `bird-rig` (blender-rigs pack) does.

1. **Check, never assume.** `ba --version`, then `ba --session <job> session.ping`: pass is `"pong":true` with a `blender_version`. `ba` missing or any nonzero exit (1 failure, 2 usage or parse error, 3 not found, 5 state, 6 check failed): say so and fall back to plain Blender. Never report a Baku step that did not run.
2. **Install only with the owner's go** (user-level setup, `ops-change`). Linux x86_64, macOS on Apple silicon or Windows x64. Download the official script (`https://anoma.ly/release/baku/cli/stable/install`; PowerShell: `install-ps1`) into a new empty folder, read it, then run the file. Where `~/.baku` is not writable, set `BAKU_RUNTIME_DIR`.
3. **Learn it in place:** Baku's own skill at `~/.local/share/baku/current/skills/baku/SKILL.md` (Windows: `%LOCALAPPDATA%\baku\current\skills\baku\SKILL.md`), `ba guide`, `ba describe <command>`. Never copy that skill into a skills folder: it goes stale on `ba update` and its name `baku` collides.
4. **One unique session per job** (`--session shot04-lookdev` or `BAKU_SESSION`) on every command, never the shared `default`: a command without it acts on `default`. Any command starts it; `--no-start` does not.
5. **Edit with a way back:** `snapshot.save --name <n>` before a risky edit, `snapshot.restore --name <n>` to undo. A throwing `script.run` rolls back and exits 1. Scripts are JavaScript over the bpy API; Python fails to parse, so Python pipelines (`bird-rig`, blender-rigs pack) stay on plain Blender.
6. **Look before the final render:** `render.contact_sheet` with `views` (no new cameras); open the PNG. Workbench and EEVEE previews need a GPU (exit 5): without one, set the scene engine to Cycles in `script.run` and pass `--preset scene --device CPU`. Look changes follow `game-lookdev` and `look-change`.
7. **Save, then stop your own session:** `ba --session <job> session.save --path <new file>` overwrites silently, so check the path is free. Then `ba --session <job> session.shutdown` and `ba session.list`. Never stop a session you did not start.
8. **Check before handing over** in plain headless Blender: `python3 scripts/run_check.py mesh --blend <file>` (normals, geometry, UVs, weights, floating parts, z-fighting), then `run_check.py roundtrip --blend <file> --format glb|fbx` (skinned vertices per frame, bones, actions after re-import). Exit 0 pass, 1 fail, 2 no verdict. Prove a new Blender with `scripts/make_test_asset.py --defect`. Contract: `references/asset-checks.md`, which also holds the bounds fit for a generated replacement of an existing mesh and the measure-the-reference rule.

## Rules
- Baku is Blender 5.3. If the project pins any other Blender version, never save its `.blend` with Baku (`game-headless-qa` rule 1): use the pinned Blender, or work on a copy and say so.
- MCP is optional, added by hand from Baku's README with a unique session name; pawstack configures none.
- One heavy render per machine (`heavy-run`, ops-and-platform pack).

**Reply:** `ba --version`, session name and ping, commands with exit codes, snapshots, contact sheet (opened), saved file, shutdown, check exit codes and `failed`, any fallback and why.
