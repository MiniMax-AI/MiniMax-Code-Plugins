"""E3/E17/E23/E25 subagent-model, fan-out, hosted DB, paid-spend, and GIF media guards."""

from __future__ import annotations

from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
from typing import Any, Callable, Mapping

from .shell_parse import detect_shell, has_flag, is_powershell, segments
from .state import load_spend_ledger, update_state
from .types import Verdict, allow, ask, deny, strongest, warn

DEFAULT_PAID_TOOL_PATTERN = r"(?:generate|model_run|text_to_|image_to_|creative_generate)"
_SQL_STRIP = re.compile(r"'(?:''|[^'])*'|--[^\n]*|/\*[\s\S]*?\*/")
_SQL_WRITE = re.compile(
    r"(?:^|;|\bAS\s+\$\$|\bDO\s+\$\$|\bBEGIN\b|\bTHEN\b|\bLOOP\b|[()]|\bANALYZE\b)\s*"
    r"(CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|INSERT|UPDATE|DELETE|MERGE|COMMENT\s+ON|COPY)\b",
    re.IGNORECASE,
)
_SQL_SELECT_INTO = re.compile(
    r"(?:^|;)\s*SELECT\b[^;]*?\bINTO\s+(?!STRICT\b)(?:TEMP(?:ORARY)?\s+|UNLOGGED\s+|TABLE\s+)?[A-Za-z_\"]",
    re.IGNORECASE,
)


def sql_writes(sql: str) -> str | None:
    """Detect mutating SQL verbs after stripping string literals and comments (PR #6 port)."""
    clean = _SQL_STRIP.sub(lambda m: "''" if m.group(0).startswith("'") else " ", sql or "")
    m = _SQL_WRITE.search(clean)
    if m:
        return m.group(1).upper()
    if _SQL_SELECT_INTO.search(clean):
        return "SELECT INTO"
    return None


def _profile_pins_model(subagent_type: str, cwd: str, home_dir: str | Path | None = None) -> bool:
    home = Path(home_dir) if home_dir is not None else Path.home()
    for d in (Path(cwd or ".") / ".claude" / "agents", home / ".claude" / "agents"):
        p = d / f"{subagent_type}.md"
        if p.is_file():
            try:
                text = p.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            parts = re.split(r"^---\s*$", text, flags=re.MULTILINE)
            if len(parts) >= 2 and re.search(r"^model:\s*\S+", parts[1], re.MULTILINE):
                return True
    return False


def _crossed_exceeding(after: int, step: int, limit: int) -> bool:
    """True when count crosses `limit + 1`, `2*limit + 1`, ... (matches 'Over 10 agents')."""
    if limit <= 0:
        return True
    before = after - step
    return ((after - 1) // limit) > ((before - 1) // limit) if after > limit else False


@dataclass
class AgentContext:
    cwd: str
    session_id: str = "unknown"
    fanout_limit: int = 10
    paid_tool_pattern: str = DEFAULT_PAID_TOOL_PATTERN
    state_dir: str | Path | None = None
    home_dir: str | Path | None = None
    config_dir: str | Path | None = None
    profile_pins_model: Callable[[str], bool] | None = None
    bump_agents: Callable[[int], int] | None = None
    env: Mapping[str, str] | None = None
    platform: str = "win32" if os.name == "nt" else "posix"


def _parse_csv_prefixes(raw: str | None) -> list[str]:
    if not raw:
        return []
    return [p.strip().lower() for p in str(raw).split(",") if p.strip()]


def _load_model_policy(ctx: AgentContext) -> tuple[list[str], list[str]]:
    """Load (allowed_prefixes, banned_prefixes) from env and local pawstack-policy.json."""
    env = ctx.env if ctx.env is not None else os.environ
    allowed = _parse_csv_prefixes(env.get("PAWSTACK_ALLOWED_MODELS"))
    banned = _parse_csv_prefixes(env.get("PAWSTACK_BANNED_MODELS"))
    if allowed or banned:
        return allowed, banned

    candidates: list[Path] = []
    if ctx.cwd:
        candidates.append(Path(ctx.cwd) / ".pawstack" / "policy.json")
    if ctx.config_dir is not None:
        candidates.append(Path(ctx.config_dir) / "pawstack-policy.json")
    home = Path(ctx.home_dir) if ctx.home_dir is not None else Path.home()
    candidates.append(home / ".pawstack" / "policy.json")

    for path in candidates:
        if not path.is_file():
            continue
        try:
            data = json.loads(path.read_text(encoding="utf-8", errors="replace"))
        except (OSError, ValueError):
            continue
        if not isinstance(data, dict):
            continue
        a = [str(x).strip().lower() for x in (data.get("allowed_model_prefixes") or []) if str(x).strip()]
        b = [str(x).strip().lower() for x in (data.get("banned_model_prefixes") or []) if str(x).strip()]
        if a or b:
            return a, b
    return [], []


def _model_disallowed(model_name: str, allowed: list[str], banned: list[str]) -> str | None:
    m = model_name.strip().lower()
    if not m:
        return None
    for b in banned:
        if m == b or m.startswith(b):
            return f"matches banned prefix `{b}`"
    if allowed and not any(m == a or m.startswith(a) for a in allowed):
        return f"not in allowed prefixes ({', '.join(allowed)})"
    return None


def check_model_policy(tool_name: str, tool_input: dict[str, Any], ctx: AgentContext) -> Verdict:
    """E1: block banned or disallowed model providers on agent/swarm/workflow calls."""
    allowed, banned = _load_model_policy(ctx)
    if not allowed and not banned:
        return allow()

    ti = tool_input if isinstance(tool_input, dict) else {}
    models_to_check: list[str] = []

    if tool_name == "swarm":
        action = str(ti.get("action") or "").strip().lower()
        if action in ("add", "model"):
            m = str(ti.get("model") or ti.get("Model") or "").strip()
            if m:
                models_to_check.append(m)
    elif tool_name in ("Agent", "Task", "invoke_subagent"):
        m = str(ti.get("model") or ti.get("Model") or "").strip()
        if m:
            models_to_check.append(m)
    elif tool_name in ("Workflow", "run_workflow"):
        script = str(ti.get("script") or ti.get("Script") or "")
        for match in re.finditer(r'\bmodel\s*[:=]\s*["\']([^"\']+)["\']', script):
            models_to_check.append(match.group(1).strip())

    for m in models_to_check:
        why = _model_disallowed(m, allowed, banned)
        if why:
            allow_hint = f" ({', '.join(allowed)})" if allowed else ""
            return deny(
                "E1:banned-model",
                f"Model `{m}` in `{tool_name}` is disallowed ({why}).",
                f"Use an allowed model{allow_hint} or omit `model` to inherit; ask the owner if quota runs out.",
            )
    return allow()


def check_agent_spawn(tool_name: str, tool_input: dict[str, Any], ctx: AgentContext) -> Verdict:
    """E1/E3/E17: guard `Agent`, legacy `Task`, `swarm`, and `Workflow` spawns for model policy, explicit model, and fan-out."""
    ti = tool_input if isinstance(tool_input, dict) else {}
    hits: list[Verdict] = []

    policy_v = check_model_policy(tool_name, ti, ctx)
    if not policy_v.is_allow:
        return policy_v

    def _pins(stype: str) -> bool:
        if ctx.profile_pins_model is not None:
            return ctx.profile_pins_model(stype)
        return _profile_pins_model(stype, ctx.cwd, home_dir=ctx.home_dir)

    def _bump(delta: int) -> int:
        if ctx.bump_agents is not None:
            return ctx.bump_agents(delta)
        st = update_state(
            ctx.session_id,
            lambda s: s.__setitem__("agents", int(s.get("agents", 0)) + delta),
            namespace="session",
            base_dir=ctx.state_dir,
        )
        return int(st.get("agents", delta))

    if tool_name == "delegate_task":
        # Hermes `delegate_task` uses the configured delegation model (no per-call `model` param).
        # Skip non-spawn management actions (`list`, `status`, `wait`, `cancel`, ...).
        action = str(ti.get("action") or "spawn").strip().lower()
        if action and action != "spawn":
            return allow()
        tasks = ti.get("tasks")
        batch = len(tasks) if isinstance(tasks, list) and tasks else 1
        after = _bump(batch)
        if _crossed_exceeding(after, batch, ctx.fanout_limit):
            hits.append(
                ask(
                    "E17:fan-out",
                    f"This session has exceeded {ctx.fanout_limit} spawned agents (attempt #{after}).",
                    "State `agents × model` and confirm the owner's fan-out cap before spawning more.",
                )
            )
    elif tool_name in ("Agent", "Task", "invoke_subagent"):
        stype = str(ti.get("subagent_type") or ti.get("SubagentType") or ti.get("name") or "general-purpose")
        model = ti.get("model") or ti.get("Model")
        if stype != "fork" and not model and not _pins(stype):
            return deny(
                "E3:subagent-model",
                f"Subagent `{stype}` ({tool_name}) omitted an explicit `model`.",
                "Specify `model` from the project's `MODELS.md` table (or pin `model:` in `.claude/agents/<type>.md`).",
            )
        after = _bump(1)
        if _crossed_exceeding(after, 1, ctx.fanout_limit):
            hits.append(
                ask(
                    "E17:fan-out",
                    f"This session has exceeded {ctx.fanout_limit} spawned agents (attempt #{after}).",
                    "State `agents × model` and confirm the owner's fan-out cap before spawning more.",
                )
            )

    if tool_name in ("Workflow", "run_workflow"):
        script = str(ti.get("script") or ti.get("Script") or "")
        calls = len(re.findall(r"\bagent\s*\(", script))
        if calls and not re.search(r"\bmodel\s*[:=]", script):
            return deny(
                "E3:subagent-model",
                f"Workflow invokes {calls} agent(s) without specifying `model`.",
                "Pass explicit `model` options from `MODELS.md` to every workflow agent call.",
            )
        if re.search(r'type_name\s*=\s*["\']self["\']', script):
            return deny(
                "E3:workflow-self-deadlock",
                'Workflow uses `type_name="self"`, which deadlocks under plan-execute turns.',
                'Use `type_name="research"` for read-only fan-outs or a custom write-enabled subagent type.',
            )
        if calls:
            after = _bump(calls)
            if _crossed_exceeding(after, calls, ctx.fanout_limit):
                hits.append(
                    ask(
                        "E17:fan-out",
                        f"Workflow pushes session total to {after} agents (limit > {ctx.fanout_limit}).",
                        "State `agents × rounds × model` and get the owner's go.",
                    )
                )

    return strongest(hits)


def check_mcp_and_media(
    tool_name: str,
    tool_input: dict[str, Any],
    ctx: AgentContext,
) -> Verdict:
    """E17/E23/E25: DB MCP guards, paid-spend MCP ledger cap, and GIF send block."""
    ti = tool_input if isinstance(tool_input, dict) else {}

    # E25: deny GIF review files (palette loss reads as a colour bug).
    if tool_name == "SendUserFile":
        files_val = ti.get("files") or ti.get("file") or []
        files = [files_val] if isinstance(files_val, str) else list(files_val) if isinstance(files_val, list) else []
        for f in files:
            if re.search(r"\.gif$", str(f), re.IGNORECASE):
                return deny(
                    "E25:gif-deny",
                    f"`{f}` is a GIF; palette quantization masks or mimics visual bugs.",
                    "Send an MP4 clip (motion) or PNG frames (stills) in true colour.",
                )
        return allow()

    if not tool_name.startswith("mcp__"):
        return allow()

    # E23: hosted database migrations/writes through MCP connectors.
    if tool_name.endswith("__apply_migration"):
        return deny(
            "E23:db-change",
            "Applying schema migrations directly through an MCP connector causes repo/remote history drift.",
            "Write a committed migration file in the repo and follow the `db-change` skill on the owner's go.",
        )
    if tool_name.endswith("__execute_sql"):
        verb = sql_writes(str(ti.get("query") or ti.get("sql") or ""))
        if verb:
            return ask(
                "E23:db-change",
                f"SQL `{verb}` through MCP connector writes directly to a live database.",
                "Put schema changes in a committed migration file, or get explicit owner approval for a live data write.",
            )

    # E17: paid MCP generation calls require `.pawstack/spend.json` (or `.claude/spend.json`) cap.
    try:
        paid_rx = re.compile(ctx.paid_tool_pattern, re.IGNORECASE)
    except re.error:
        paid_rx = re.compile(DEFAULT_PAID_TOOL_PATTERN, re.IGNORECASE)
    if paid_rx.search(tool_name):
        ledger_file, data = load_spend_ledger(ctx.cwd)
        if ledger_file is None or data is None:
            return deny(
                "E17:paid-spend",
                f"`{tool_name}` incurs paid credits and no spend cap is on file (`.pawstack/spend.json`).",
                "Load `paid-spend`, quote `count × cost` and balance after, and record the owner's cap in `.pawstack/spend.json`.",
            )
        cap = data.get("cap")
        if not isinstance(cap, (int, float)) or cap <= 0:
            return deny(
                "E17:paid-spend",
                f"`{ledger_file}` has no positive numeric `cap`.",
                "Ask the owner for a spend cap and record `{\"cap\": <N>, \"spent\": 0, \"unit\": \"credits\"}`.",
            )
        spent = float(data.get("spent") or 0)
        if spent >= float(cap):
            return deny(
                "E17:paid-spend",
                f"Spend cap reached: {spent:g} of {cap:g} {data.get('unit', 'credits')} spent.",
                "Stop paid calls, report what was produced, and ask the owner before raising the cap.",
            )
        return warn(
            "E17:paid-spend",
            f"Spend ledger: {spent:g} of {cap:g} {data.get('unit', 'credits')} used; log this call's cost in `{ledger_file.name}`.",
        )

    return allow()


def check_db_cli(
    command: str,
    tool_name: str = "Bash",
    host: str = "generic",
    platform: str | None = None,
    env: Mapping[str, str] | None = None,
) -> Verdict:
    """E23: ask before hosted Supabase CLI schema mutations."""
    if not command or not command.strip():
        return allow()
    shell = detect_shell(tool_name, host=host, platform=platform, env=env)
    ps = is_powershell(shell)
    for seg in segments(command, ps=ps):
        bin_name = re.sub(r"\.exe$", "", os.path.basename(seg[0]), flags=re.IGNORECASE).lower()
        if bin_name != "supabase" or len(seg) < 3:
            continue
        sub, sub2 = seg[1], seg[2]
        if (sub == "db" and (sub2 == "push" or (sub2 == "reset" and has_flag(seg, ["--linked"])))) or (
            sub == "migration" and sub2 == "repair"
        ):
            return ask(
                "E23:db-change",
                f"`supabase {sub} {sub2}` mutates a hosted database.",
                "Complete the `db-change` skill checklist and confirm the owner's go.",
            )
    return allow()
