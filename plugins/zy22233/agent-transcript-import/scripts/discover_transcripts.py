#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""列出本机其它 AI Agent 的会话转录候选，供导入流程选择。"""
from __future__ import annotations

import argparse
import json
import os
import time
from pathlib import Path

STORES = [
    ("codex", ".codex/sessions", "Codex 完整会话（含思考与工具调用）"),
    ("claude-code", ".claude/projects", "Claude Code 项目会话"),
    ("codebuddy", ".codebuddy/projects", "CodeBuddy 项目会话"),
    ("trae-cn", ".trae-cn/memory/projects", "Trae CN 会话记忆摘要"),
    ("workbuddy", ".workbuddy/projects", "WorkBuddy 项目会话"),
    ("qoder", ".qoder/logs/sessions", "Qoder 会话分片"),
]


def scan(label: str, root: Path, limit: int, results: list):
    if not root.is_dir():
        return
    try:
        files = [p for p in root.rglob("*.jsonl") if p.is_file()]
    except OSError:
        return
    for p in files:
        try:
            st = p.stat()
        except OSError:
            continue
        results.append({
            "source": label,
            "path": str(p),
            "size_kb": round(st.st_size / 1024, 1),
            "mtime": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(st.st_mtime)),
            "epoch": st.st_mtime,
        })


def main() -> int:
    ap = argparse.ArgumentParser(description="列出其它 Agent 的会话转录候选")
    ap.add_argument("--home", default=str(Path.home()), help="用户主目录")
    ap.add_argument("--extra", action="append", default=[], help="额外扫描目录，格式 标签=路径")
    ap.add_argument("--mcode-data-dir", default=os.environ.get("MINIMAX_DATA_DIR", ""),
                    help="MiniMax Code 数据目录，用于扫描内部会话")
    ap.add_argument("--limit", type=int, default=40, help="最多输出多少条")
    args = ap.parse_args()

    home = Path(args.home)
    results: list = []
    for label, rel, _desc in STORES:
        scan(label, home / rel, args.limit, results)

    for spec in args.extra:
        if "=" in spec:
            label, path = spec.split("=", 1)
        else:
            label, path = "extra", spec
        scan(label, Path(path), args.limit, results)

    if args.mcode_data_dir:
        scan("mcode", Path(args.mcode_data_dir) / "v2" / "sessions", args.limit, results)

    results.sort(key=lambda r: r["epoch"], reverse=True)
    for r in results[:args.limit]:
        r.pop("epoch", None)
        print(json.dumps(r, ensure_ascii=False))
    print(f"[total] {len(results)} 个候选，已按时间倒序输出前 {min(len(results), args.limit)} 个")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
