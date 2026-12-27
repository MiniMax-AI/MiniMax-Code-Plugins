<!-- pawstack's own wording; facts from steamworks-mcp, godot-asset-ledger (MIT). See NOTICE.md in this skill's folder. -->
# Steam release prep

Prepare everything; the owner publishes. An agent never saves store tags, edits packages or types a Steam login.

## Builder account and login
- Uploads use a separate Steam account with only Edit App Metadata and Publish App Changes to Steam, never the admin account.
- The owner logs steamcmd in once, by hand, typing the password and Steam Guard code (`browser-handoff`). Later runs reuse that session: `steamcmd +login "${BUILDER_ACCOUNT:?}" +run_app_build "${APP_SCRIPT:?}" +quit`. No password in scripts, env, chat or logs.
- Session files (`config/config.vdf`, `ssfn*`) are never committed. CI restores `config.vdf` from an encrypted secret or reuses a logged-in runner; repeated prompts go to the owner.

## Upload
1. One app build script (`app_build_<appid>.vdf`) plus one depot script per depot and OS build folder; no `steam_appid.txt` in a shipped folder.
2. Dry run first: `"Preview" "1"` in the app build script reports what would upload and uploads nothing. Read it, then drop the line.
3. CI uploads only to a beta branch, password-protected while testing; `setlive` in a script may name that beta branch only, after the owner's go.
4. The owner sets the default branch live by hand in Steamworks (SteamPipe, Builds) after their go; read the branch list back.

## Live without a Publish click
- Store tags go live the moment they are saved: a public edit that needs the owner's go.
- Packages change what customers own at once: never edit them.
- A beta `setlive` deploys at once, without a Publish click: password protection limits its audience but stages nothing. Get the go first; read the branch's build id back.
- Confirming Set Live on the default branch makes the build available at once to eligible accounts with no separate Publish click; an unreleased app still needs the owner's separate release action. The owner does it by hand, after their go.
- Only changes Steamworks marks pending publication wait for its Publish click. Claim a change only after reading it back.

## AI disclosure from provenance
Steam's survey asks about pre-generated and live-generated AI content and its guardrails. Answer from records, never from memory.
1. Record each asset as it lands: path, kind, origin (ai-generated, ai-assisted, self-made, third-party), tool and model when AI, licence, credit, human edits, committed with it.
2. Gate in CI: every shipped asset has a record, AI records name tool and model, every record a licence; store page and trailer art need records too.
3. Draft: pre-generated AI content grouped by kind and tool, then live generation and its guardrails. Check the current survey wording. The answers are policy calls: the owner confirms them (SKILL.md step 2) and fills them in.
4. Optional tool (owner's call): godot-asset-ledger at commit ab76df5002147016907fc2334602772c37148545, a stdlib Python CLI (`scan` exits 1 on gaps, `report` drafts) that never connects to Steamworks.
