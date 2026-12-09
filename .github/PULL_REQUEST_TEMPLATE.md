## What changes

<!-- Name the Plugin or repository tooling change. -->

## User value

<!-- What can a MiniMax Code user do after this change? Include an example prompt. -->

## Plugin submission checklist

- [ ] Plugin lives at `plugins/<github-owner>/<plugin-name>`.
- [ ] The manifest name matches the Plugin directory.
- [ ] `README.md` includes a real example prompt and expected result.
- [ ] `LICENSE` declares an open-source license and matches the portable manifest where applicable.
- [ ] Required executables, accounts, paid services, and supported platforms are disclosed.
- [ ] Network destinations and data handled by the plugin are disclosed.
- [ ] No credentials, private endpoints, hidden telemetry, installers, symlinks, or native binaries are included.
- [ ] Every scaffold `TODO` has been replaced.
- [ ] `npm run check` passes.

### Desktop Extensions

- [ ] `.minimax-plugin/plugin.json` lists contained `*.json` paths in `hooks` and the package omits root `plugin.json`.
- [ ] Exactly one declared hook file has a `modules` array with a single relative module path. The scaffold defaults to `hooks/hooks.json`.
- [ ] The package was verified in MiniMax Code Desktop with `extension` actions `test` and `preview`.
- [ ] Extension capabilities and outbound requests via `ctx.http.fetch` are disclosed, including destinations and data sent.

## Evidence

<!-- Paste concise validation output and describe any manual test. Do not include secrets. -->
