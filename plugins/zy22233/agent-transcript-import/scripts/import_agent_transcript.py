#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""import_agent_transcript.py

把其它 AI Agent（Codex / CodeBuddy / Claude Code / WorkBuddy 等）的会话转录
(JSONL) 转成可读 Markdown，便于导入 MiniMax Code 的上下文。

用法示例:
  py import_agent_transcript.py <源文件.jsonl> -o <输出.md>
  py import_agent_transcript.py <源文件.jsonl> --clean-only -o clean.md
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

TOOL_TEXT_KEYS = ("text", "output", "input_text", "output_text")


# ---------------------------------------------------------------- jsonl 读取
def iter_jsonl(path: Path):
    with path.open("r", encoding="utf-8", errors="replace") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(obj, dict):
                yield obj


def blocks_to_text(content) -> str:
    """把字符串或 content 块数组压成纯文本。"""
    if content is None:
        return ""
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, dict):
        content = [content]
    if not isinstance(content, list):
        return str(content).strip()
    parts = []
    for block in content:
        if isinstance(block, str):
            parts.append(block)
            continue
        if not isinstance(block, dict):
            continue
        btype = block.get("type")
        if btype in ("thinking", "reasoning"):
            continue
        if btype in ("tool_use", "tool_result", "function_call", "local_shell_call"):
            continue
        for key in TOOL_TEXT_KEYS:
            val = block.get(key)
            if isinstance(val, str) and val.strip():
                parts.append(val)
                break
    return "\n".join(parts).strip()


NOISE_TAGS = ("<environment_context>", "<app-context>", "<user_instructions>",
              "<system-reminder>", "<permissions instructions>", "<agents_md>")


def is_noise(text: str) -> bool:
    """整条消息只是环境/系统包装块时丢弃，避免导入后全是噪音。"""
    if not text:
        return True
    stripped = text.strip()
    if len(stripped) < 40:
        return False
    return any(stripped.startswith(tag.rstrip(">")) for tag in NOISE_TAGS)


def norm_ts(value) -> str:
    """时间戳可能是 ISO 字符串，也可能是 epoch 整数。"""
    if isinstance(value, (int, float)):
        try:
            return datetime.fromtimestamp(value).strftime("%Y-%m-%d %H:%M:%S")
        except (OverflowError, OSError, ValueError):
            return str(value)
    return str(value or "")


# ---------------------------------------------------------------- 格式识别
def detect_format(sample: list[dict]) -> str:
    for obj in sample:
        if obj.get("type") == "session_meta" and "payload" in obj:
            return "codex-rollout"
        if obj.get("type") == "response_item" and "payload" in obj:
            return "codex-rollout"
        if obj.get("type") in ("user", "assistant") and isinstance(obj.get("message"), dict):
            return "claude-style"
    for obj in sample:
        if "role" in obj and ("content" in obj or "text" in obj):
            return "generic"
    return "unknown"


# ---------------------------------------------------------------- 事件抽取
def extract_codex(obj: dict, events: list, meta: dict):
    t = obj.get("type")
    payload = obj.get("payload") or {}
    ts = norm_ts(obj.get("timestamp"))
    if t == "session_meta":
        meta["cwd"] = payload.get("cwd") or meta.get("cwd")
        meta["session_id"] = payload.get("session_id") or payload.get("id")
        return
    if t == "response_item":
        ptype = payload.get("type")
        if ptype == "message":
            role = payload.get("role", "assistant")
            text = blocks_to_text(payload.get("content"))
            if text and role in ("user", "assistant") and not is_noise(text):
                events.append({"ts": ts, "role": role, "kind": "message", "text": text})
        elif ptype in ("function_call", "custom_tool_call", "local_shell_call"):
            name = payload.get("name") or payload.get("tool_name") or ptype
            args = payload.get("arguments") or payload.get("input") or ""
            if isinstance(args, dict):
                args = json.dumps(args, ensure_ascii=False)
            events.append({"ts": ts, "role": "tool", "kind": "tool",
                           "tool": name, "text": str(args)})
        return
    if t == "event_msg":
        ptype = payload.get("type")
        if ptype in ("agent_message", "user_message"):
            role = "assistant" if ptype == "agent_message" else "user"
            text = payload.get("message") or payload.get("text") or ""
            if isinstance(text, str) and text.strip():
                events.append({"ts": ts, "role": role, "kind": "message", "text": text.strip()})
        elif ptype in ("agent_reasoning", "agent_reasoning_section_break"):
            return
        return


def extract_claude(obj: dict, events: list, meta: dict):
    t = obj.get("type")
    ts = norm_ts(obj.get("timestamp"))
    if t in ("user", "assistant"):
        msg = obj.get("message") or {}
        role = msg.get("role", t)
        content = msg.get("content")
        text = blocks_to_text(content)
        if text and not is_noise(text):
            events.append({"ts": ts, "role": role, "kind": "message", "text": text})
        if isinstance(content, list):
            for block in content:
                if isinstance(block, dict) and block.get("type") == "tool_use":
                    events.append({"ts": ts, "role": "tool", "kind": "tool",
                                   "tool": block.get("name", "tool"),
                                   "text": json.dumps(block.get("input", {}), ensure_ascii=False)})
        cwd = obj.get("cwd")
        if cwd:
            meta["cwd"] = cwd
    elif t == "summary":
        meta.setdefault("summary", obj.get("summary"))


def extract_generic(obj: dict, events: list, meta: dict):
    role = obj.get("role")
    if not role:
        return
    text = blocks_to_text(obj.get("content", obj.get("text")))
    if text and not is_noise(text):
        events.append({"ts": norm_ts(obj.get("timestamp")), "role": role,
                       "kind": "message", "text": text})


EXTRACTORS = {
    "codex-rollout": extract_codex,
    "claude-style": extract_claude,
    "generic": extract_generic,
}


# ---------------------------------------------------------------- 输出
def clip(text: str, limit: int) -> str:
    if limit and len(text) > limit:
        return text[:limit] + f"\n... [截断，原始 {len(text)} 字]"
    return text


def render(events: list[dict], meta: dict, src: Path, fmt: str,
           max_chars: int, include_tools: bool, clean_only: bool) -> str:
    users = sum(1 for e in events if e["kind"] == "message" and e["role"] == "user")
    assistants = sum(1 for e in events if e["kind"] == "message" and e["role"] == "assistant")
    tools = sum(1 for e in events if e["kind"] == "tool")
    out = []
    out.append(f"# 导入转录：{src.stem}")
    out.append("")
    out.append(f"- 来源文件：{src}")
    out.append(f"- 识别格式：{fmt}")
    out.append(f"- 源文件大小：{src.stat().st_size / 1024:.1f} KB")
    out.append(f"- 消息统计：用户 {users} / 助手 {assistants} / 工具调用 {tools}")
    if meta.get("cwd"):
        out.append(f"- 原工作目录：{meta['cwd']}")
    if meta.get("session_id"):
        out.append(f"- 原会话 ID：{meta['session_id']}")
    out.append(f"- 导出时间：{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}")
    out.append("")
    out.append("## 一、对话正文")
    out.append("")
    for ev in events:
        if ev["kind"] != "message":
            continue
        who = {"user": "用户", "assistant": "助手"}.get(ev["role"], ev["role"])
        stamp = ev["ts"][:19].replace("T", " ") if ev["ts"] else ""
        out.append(f"### {who}" + (f" ({stamp})" if stamp else ""))
        out.append("")
        out.append(clip(ev["text"], max_chars))
        out.append("")
    if include_tools and not clean_only:
        out.append("## 二、工具调用时间线")
        out.append("")
        for ev in events:
            if ev["kind"] != "tool":
                continue
            stamp = ev["ts"][:19].replace("T", " ") if ev["ts"] else ""
            out.append(f"- `{stamp}` **{ev['tool']}** :: {clip(ev['text'], 300)}")
        out.append("")
    return "\n".join(out)


def main() -> int:
    ap = argparse.ArgumentParser(description="把其它 Agent 的会话转录转成可读 Markdown")
    ap.add_argument("source", help="源转录文件（.jsonl）")
    ap.add_argument("-o", "--output", help="输出 Markdown 路径")
    ap.add_argument("--max-chars", type=int, default=6000, help="单条消息最大字符数，0 表示不截断")
    ap.add_argument("--clean-only", action="store_true", help="只输出对话正文，不含工具时间线")
    ap.add_argument("--tail", type=int, default=0, help="只保留最后 N 条消息（0 为全部）")
    ap.add_argument("--grep", help="只保留包含该关键词的消息")
    args = ap.parse_args()

    src = Path(args.source).expanduser()
    if not src.is_file():
        print(f"[x] 找不到文件: {src}", file=sys.stderr)
        return 2
    if src.suffix == ".zst":
        try:
            import zstandard  # noqa
        except ImportError:
            print("[x] .zst 需要 zstandard 模块：py -m pip install zstandard", file=sys.stderr)
            return 3

    sample = []
    events, meta = [], {}
    for obj in iter_jsonl(src):
        if len(sample) < 20:
            sample.append(obj)
        break
    for obj in iter_jsonl(src):
        if len(sample) < 20:
            sample.append(obj)

    events = []
    fmt = detect_format(sample)
    extractor = EXTRACTORS.get(fmt, extract_generic)
    for obj in iter_jsonl(src):
        extractor(obj, events, meta)

    msgs = [e for e in events if e["kind"] == "message"]
    if args.grep:
        msgs = [e for e in msgs if args.grep.lower() in e["text"].lower()]
        keep = {id(e) for e in msgs}
        events = [e for e in events if e["kind"] != "message" or id(e) in keep]
    if args.tail and len(msgs) > args.tail:
        keep_ids = {id(m) for m in msgs[-args.tail:]}
        events = [e for e in events if e["kind"] != "message" or id(e) in keep_ids]

    out_path = Path(args.output) if args.output else src.with_suffix(".imported.md")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(render(events, meta, src, fmt, args.max_chars,
                               include_tools=not args.clean_only, clean_only=args.clean_only),
                        encoding="utf-8")
    print(f"[ok] {fmt} -> {out_path} ({out_path.stat().st_size / 1024:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
