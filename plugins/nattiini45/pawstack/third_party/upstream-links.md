# Upstream link pointers (MIT and Apache-2.0)

Pinned pointers from the starred-repo review, read as data at the commits below on 2026-12-21 and registered as `"kind": "link"` families in `scripts/upstream_refs.py`. No skill routes to them and pawstack copies no text, code or licence from any of them: nothing is bundled, downloaded or run unless the owner asks, and each project's own licence stays in its repository. `upstream_refs.py fetch all` skips them; `fetch <family>` reads one as data on request, verifying the commit and tree and serving Markdown only. Installing or running any of these tools is the owner's call. Held until the owner asks: Unity's skills (Unity Companion License).

| Family | Upstream | Pinned commit | Family root read | Licence | Topic |
|---|---|---|---|---|---|
| `godot-skill` | `github.com/haxqer/godot-skill` | `037c03e9858ae748bf66c010aeb9942dbe9b93d6` | `skill/godot` | MIT | Godot: stdlib GDScript linter and API lookup (game-and-media) |
| `godot-agent-gda` | `github.com/aigengame/godot-agent` | `ae208aebd47b23cfe94debde67329dde799c9b25` | `skills/gda` | MIT | Godot: `gda` CLI for live in-game checks without an MCP server |
| `gdharness` | `github.com/Aureliolo/gdharness` | `fe660acc980cc760f92814d092066ce48a3cda4a` | `docs` | MIT | Godot: editor-attached debugger (an MCP server; pointer only, nothing configured) |
| `godot-mcp-bridge` | `github.com/TomasLucasUTN/godot-mcp-bridge` | `dcaed680bc3bb696fd423ad7a1ddadc94d4e019c` | `docs` | MIT | Godot: live-editor bridge with breakpoints (an MCP server; pointer only, nothing configured) |
| `godot-mcp-native-gdmcp` | `github.com/yurineko73/Godot-MCP-Native` | `ea776cf5b7dfbe67604236b16232d50e93b05e63` | `skills/gdmcp` | MIT | Godot: `gdmcp` CLI to a live editor |
| `rider-skills` | `github.com/JetBrains/rider-skills` | `3d333c9730a800630b3afd61145458f017d9d953` | `skills` | Apache-2.0 | JetBrains Rider skills, Unreal ones included (needs Rider and its MCP server) |
| `cinetic` | `github.com/Leonxlnx/cinetic` | `3f7836b6b7b49f09c4b9768d8930b1ca8004164b` | `skills` | MIT | Launch and explainer film direction (music sourcing is the owner's call) |
| `scenario-blender-expert` | `github.com/scenario-labs/skills` | `208936255772598e9e64f83a5f6873ea882c474f` | `skills/dcc/blender/scenario-blender-expert` | MIT | Blender: headless `bx_audit` delivery gate; never the MCP bridge |
| `img2threejs` | `github.com/img2threejs/img2threejs` | `959fb8ee7efb1d6a3fa29c670866517c60c0814f` | `docs` | Apache-2.0 | Image to three.js, a one-off project install (optional paid generation) |
| `gltf-transform` | `github.com/donmccurdy/glTF-Transform` | `c5cfdeb0d57162b4d920104d2e8c203331f2810b` | `packages/docs/src/lib/pages` | MIT | glTF-Transform CLI docs: GLB inspect, compress, resize |
| `stylized-components` | `github.com/cortiz2894/stylized-components` | `1cece0a296b29299d1380c34feb5c158b2f04500` | `src/components` | MIT | Lookdev reference: stylized water, grass and light components |
| `handcast-abilities` | `github.com/achrefelouafi/HandCastAbilityThreeJS` | `3431252f7ad88059681d4b9b6484cb7483f7d0d6` | `src` | MIT | VFX reference: aimed-ability effects in three.js |
| `ashfox` | `github.com/sigee-min/ashfox` | `53bc999e02b92f004700b7802d358ec6119a4037` | `docs/skills/ashfox` | MIT | Assets as code: voxel and low-poly props, sprites and SFX from source |
| `modly-cli` | `github.com/lightningpixel/modly` | `2adc5fce1be39d7b06dac5e606df5d43ea8334eb` | `tools/modly-cli` | MIT | Local image-to-3D CLI; Hunyuan3D weights are reportedly not licensed in the EU (unverified) |
| `reference-asset-compiler` | `github.com/raydeStar/reference-asset-compiler` | `53cc8e338dc0b16211b914674d5f72aed7c45fdb` | `skills/reference-asset-compiler` | MIT | Staged, hash-logged 3D generation; Hunyuan3D EU caveat as above |
| `meshy-modeling-spec` | `github.com/meshy-dev/meshy-dcc-core` | `85dd20edcfc07102afed167c168e08011ea32ca6` | `python/meshy_dcc_core/skills/modeling-spec` | MIT | Spec-first modeling with measured proportions (pointer only; its gateway is not used) |
| `anydoc` | `github.com/firecrawl/anydoc` | `6feb6c2aedd69b97fa8af112ffeb187dcf79986e` | `skills/convert-documents-to-markdown` | MIT | Document to Markdown converter (hosted OCR uploads files: owner's call) |
| `botmaker` | `github.com/techjanitor/botmaker` | `93eb3b6d3976b115a372598fa5c02c4f6ab63ed2` | `skills/autonomous-ai-agents/botmaker` | MIT | Hermes only: bot profile setup |
| `unreal-engine-skills` | `github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin` | `0e27bde2b55c5d3f6948532f4296aaa3654d8f4b` | `skills` | MIT | Unreal: Epic's editor toolset flow (its MCP is a pointer only; pawstack's Unreal path is CLI and commandlets, no MCP configured; the plugin's SessionStart hook sits outside the sparse checkout, so the resolver never checks it out or runs it) |
| `hermes-gameforge` | `github.com/DECRUX9812/hermes-plugin-gameforge` | `ee4a07a7fdf26139ae53ad23156b8b275e99743b` | `skills` | MIT | Hermes only: game workflow plugin (optional paid APIs) |
| `notfair-plugin` | `github.com/nowork-studio/notfair-plugin` | `9a489f5120dc3f69cde9d2b2c9e5ce9ed1dc4190` | `skills` | MIT | SEO, GEO, analytics and marketing skills (`.mcp.json`, `mcp.json`, `server.json` and `install/` sit outside the sparse checkout, so the resolver never checks them out or runs them; optional paid ad platforms) |
