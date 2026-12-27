# Models (single source — E3)

Copy this file to your org or workspace `MODELS.md` and point briefs here instead of hardcoding model IDs in prompts or rules. Keep every provider/model ID verified against your harness's live model list before dispatching subagents.

| Role | Primary model | Effort / reasoning | Fallback (requires owner go if metered) | Notes |
|---|---|---|---|---|
| Lead / architecture / review | `<lead-model-id>` | high | `<fallback-model-id>` | Never copy raw IDs into agent rule files |
| Implementation worker | `<worker-model-id>` | medium | `<fallback-model-id>` | Fresh subagent per task by default |
| Non-author verifier / critic | `<verifier-model-id>` | high | `<lead-model-id>` | Prefer cross-vendor or fresh context |
| Fast read-only scout / triage | `<scout-model-id>` | low | `<worker-model-id>` | Read-only tools only |
| Disabled / banned providers | `none` | — | — | Enforce in harness Settings -> Models (`E1`) |

## Preflight checklist before spawning a subagent

1. Confirm the named model ID and effort level exist on the active harness/provider.
2. Confirm the subagent's toolset matches its role (read-only vs write).
3. Never silently fall back to a different model or metered provider without recording the deviation or getting owner approval.
