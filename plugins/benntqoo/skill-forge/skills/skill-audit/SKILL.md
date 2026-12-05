---
name: skill-audit
description: Audit the skill library for count, spec compliance, name shadowing, and overlapping scope. Use when the user says "audit my skills", "are there too many skills", "are any of these duplicated", or "is this skill written correctly". Read-only diagnosis; never modify anything by itself.
---

# Skill Audit

Audit the skill library. **Read-only diagnosis — do not modify anything**; what to change is the user's call.

By default, look only at **this project's** `.minimax/skills/`; include the user-level skill directory
only when the user explicitly asks for it.

## Why this matters

The host injects the list of available skills (name plus a description summary) into every turn.
Once that list exceeds the context budget, the surplus skills are listed **by name only, without
their descriptions** — the model can no longer tell when to use them, and automatic triggering
collapses. There is no UI warning for that cliff; only an audit finds it.

⚠️ That "over budget → names only" mechanism was measured on the upstream ZCode side; **it is not
verified on the MiniMax side**. Auditing as if it were true is safe (over-reporting costs nothing),
but do not state it as an established MiniMax behaviour in the report.

## Checks

### 1. Inventory and count

Resolve the repository root and the project skill directory.

**How the project root is decided**: the same rule the plugin's own Hooks use — the rule in
`hooks/lib/project.mjs` is **the nearest marker wins** (`.git`, `.minimax` and `.agents` carry
equal weight, walking up at most 40 levels), not "`.git` always wins". `git rev-parse
--show-toplevel` gives a different answer: a deeper `.minimax/skills` inside the workspace wins
there, and the two algorithms can point at different directories.

Prefer listing `<workspace>/.minimax/skills/` directly with the `glob` / `read` tools; when you
need a shell, pick the form for the host:

```powershell
# Windows PowerShell
Get-ChildItem -LiteralPath "<workspace>\.minimax\skills" -Force | Select-Object Mode,Name
```

```bash
# macOS / Linux / Git Bash
ls -la "<workspace>/.minimax/skills/" 2>/dev/null || echo "(this project has no .minimax/skills/)"
```

Report three counts separately:

- **real directories** — the ones that actually consume budget;
- **symbolic links** — point them at their source and check the target still resolves;
- the total.

### 1b. Name shadowing (only when both scopes are checked)

When the same name exists in the user-level skill directory and in the project's
`.minimax/skills/`, do not infer which one wins from a rule — read the current session's
`<available_skills>` block. It lists what is actually available and with which description.
Report every collision and let the user decide whether to rename the project copy or edit the
user-level one.

### 2. Spec compliance

| Field | Requirement | Consequence of a violation |
|---|---|---|
| `name` | required, and equal to the directory name | **the whole Skill can be dropped** |
| `description` | required, non-empty, **at most 1024 characters** | missing → dropped; over the limit is counted the way this repository's `scripts/validate.mjs` counts it |
| other fields | ignored | but `license` / `model` / `allowed-tools` are **forbidden keys** in the MiniMax Skill linter — delete them |
| body | recommended at most 500 lines | a longer body is judged non-compliant by the linter |

**The `description` limit is counted in characters, not bytes.** `wc -c` reports bytes, and one
Chinese character is three bytes — a perfectly normal 400-character description would be
misreported as 1200 "over the limit". Use PowerShell's `.Length`, Node's `String.length`, or
`wc -m` (by character), and **strip the `description:` key name first** (otherwise you count 12
characters for free).

⚠️ Both snippets below only take the single `description:` line. When the description is written
across several lines (YAML folding, or a `|` / `>` block scalar) they undercount — read the file
in that case and judge it the way this repository's `scripts/validate.mjs` parses the frontmatter.

```powershell
# Windows PowerShell: report the character count of each description
Get-ChildItem -LiteralPath "<workspace>\.minimax\skills" -Directory | ForEach-Object {
  $f = Join-Path $_.FullName 'SKILL.md'
  if (Test-Path -LiteralPath $f) {
    $line = (Select-String -LiteralPath $f -Pattern '^description:' | Select-Object -First 1).Line
    $d = $line -replace '^description:\s*', ''
    "{0,-30} desc={1}" -f $_.Name, $d.Length
  }
}
```

```bash
# macOS / Linux / Git Bash
D="<workspace>/.minimax/skills"
for f in "$D"/*/SKILL.md; do
  [ -e "$f" ] || continue
  n=$(basename "$(dirname "$f")")
  d=$(grep -m1 '^description:' "$f" | sed 's/^description:[[:space:]]*//' | wc -m)
  printf "%-30s desc=%s\n" "$n" "$d"
done
```

### 3. Overlapping scope

⚠️ **Do not judge duplication by keyword counts.** A skill repeating a word only means that word
is its topic.

Judge it by reading the sections: the question is

> **Is the same fact, or the same command, actually written in both files?**

### 4. Description quality

Spot-check `description`: does it say **when to use** it? A description that only says what it is
gets ignored.

## Output format

```
## Count
N real + M links = X total

## Non-compliant (these Skills can be dropped silently)
| skill | problem | fix |

## Overlapping scope (confirmed by reading the text)
| skill A | skill B | what overlaps | suggestion |

## Description quality
| skill | current description | problem |

## Suggestions
(nothing is applied automatically)
```
