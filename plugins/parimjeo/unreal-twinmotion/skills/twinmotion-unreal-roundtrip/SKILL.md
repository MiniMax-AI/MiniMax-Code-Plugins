---
name: twinmotion-unreal-roundtrip
description: Move a scene between Twinmotion 2027.1 and Unreal Engine 5.9 using Datasmith - export from Twinmotion, import into Unreal, enable Datasmith Direct Link for live sync, reimport changed assets, and export to BCF. Use when the user asks to send a scene to Unreal, sync Twinmotion changes into Unreal, or troubleshoot a Datasmith import.
---

# Twinmotion to Unreal Datasmith Round-trip

## Preconditions

- Twinmotion 2027.1 running with the MCP server enabled.
- Unreal Engine 5.9 open on the target project with the Unreal MCP plugin enabled (default 127.0.0.1:8000/mcp).
- Both applications must be able to read the same Datasmith file. If a version mismatch is reported, surface it instead of retrying.

## Workflow

1. **Audit the source scene** - list the assets, materials, vegetation, lights and animations in the Twinmotion project. Anything that cannot survive the export is the user's decision to make, not yours.
2. **Export Datasmith** - export the scene to the Datasmith format. Record the exact output path and the export options used.
3. **Import into Unreal** - import the Datasmith file into the intended folder of the Unreal project, then verify that the expected actors, materials and lights landed.
4. **Enable Direct Link** - turn on the Datasmith Direct Link so later Twinmotion edits can be pushed. Confirm the link is live before promising the user a sync.
5. **Reimport on change** - when the user changes the Twinmotion scene, reimport only the changed files and confirm the update in Unreal.
6. **BCF and resources** - export to the BIM Collaboration Format and collect the project resources when the model has to be handed to other tools.

## Rules

- Never overwrite an existing Datasmith export without saying so first. Write to a new file or a new folder.
- Do not reimport the whole scene when a partial update is enough - a full reimport replaces user-authored Unreal-side edits.
- After every import, report the actor count and any materials or meshes that came in as missing.
- Unreal MCP calls run one at a time on the game thread, so never fire overlapping Unreal tool calls.
