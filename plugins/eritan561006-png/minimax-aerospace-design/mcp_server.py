#!/usr/bin/env python3
"""Local stdio MCP server for the MiniMax aerospace design plugin.

Pure standard library: one JSON-RPC message per line on stdin and stdout.
The prompt body lives in `prompt-template.txt` beside this file, so this server and
the Copilot CLI extension render byte-identical text for the same inputs.
"""

import json
import os
import re
import sys

SERVER_NAME = "minimax-aerospace-design"
SERVER_VERSION = "1.0.0"
TOOL_NAME = "minimax_aerospace_design_prompt"

TEMPLATE_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "prompt-template.txt")

DISCIPLINES = [
    "航空器总体与概念设计",
    "翼型设计与气动外形优化",
    "空气动力学",
    "流体力学与计算流体力学（CFD）",
    "飞行力学与飞行动力学",
]

RECOMMEND_TOOL_TEXT = (
    "如未指定软件，根据任务推荐合适的 CAD、网格、求解与后处理工具，"
    "说明选择理由、版本/许可证注意事项及可用替代方案；不要假定某软件已安装。"
)

DEFAULT_DELIVERABLES_TEXT = (
    "根据任务选择最小且充分的交付物，并说明文件格式与内容；"
    "可按需包括参数化 CAD/脚本、几何交换格式、网格与求解设置、分析脚本、"
    "结果图表、假设清单和技术说明。"
)

TOOLS = [
    {
        "name": TOOL_NAME,
        "description": (
            "Generate a copy-ready Chinese MiniMaxCode prompt for non-weapon aerospace "
            "research or engineering design, including aircraft/airfoil design, "
            "aerodynamics, CFD, and flight mechanics."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "task": {
                    "type": "string",
                    "minLength": 1,
                    "description": (
                        "The aerospace research or engineering task and any known "
                        "requirements or constraints."
                    ),
                },
                "cad_tool": {
                    "type": "string",
                    "description": "Preferred CAD/analysis tool and version, or 'recommend one'.",
                },
                "deliverables": {
                    "type": "string",
                    "description": (
                        "Requested outputs, such as a parametric model, CAD script, "
                        "analysis plan, or result plots."
                    ),
                },
            },
            "required": ["task"],
        },
    }
]


def load_template():
    """Read the shared prompt template, without the file's trailing newline."""
    with open(TEMPLATE_PATH, "r", encoding="utf-8") as handle:
        text = handle.read()
    if text.endswith("\n"):
        text = text[:-1]
    return text


def build_prompt(task, cad_tool=None, deliverables=None):
    """Render the prompt exactly like the Copilot CLI extension does."""
    requested_tool = (cad_tool or "").strip()
    recommend_tool = (not requested_tool) or bool(
        re.match(r"^recommend(?: one)?$", requested_tool, re.IGNORECASE)
    )
    requested_deliverables = (deliverables or "").strip()

    if recommend_tool:
        tool_policy = RECOMMEND_TOOL_TEXT
    else:
        tool_policy = (
            "优先使用指定工具：%s；如不可用，说明限制并提出兼容替代方案。" % requested_tool
        )

    deliverables_text = requested_deliverables or DEFAULT_DELIVERABLES_TEXT

    text = load_template()
    text = text.replace("@@DISCIPLINES@@", "、".join(DISCIPLINES))
    text = text.replace("@@TASK@@", (task or "").strip())
    text = text.replace("@@TOOL_POLICY@@", tool_policy)
    text = text.replace("@@DELIVERABLES@@", deliverables_text)
    return text


def call_tool(params):
    name = params.get("name")
    args = params.get("arguments") or {}
    if name != TOOL_NAME:
        return {
            "content": [{"type": "text", "text": "Unknown tool %s" % name}],
            "isError": True,
        }
    task = args.get("task")
    if not isinstance(task, str) or not task.strip():
        return {
            "content": [{"type": "text", "text": "task is required"}],
            "isError": True,
        }
    try:
        text = build_prompt(task, args.get("cad_tool"), args.get("deliverables"))
    except Exception as error:  # pragma: no cover - defensive
        return {
            "content": [
                {"type": "text", "text": "Failed to build the prompt: %s" % error}
            ],
            "isError": True,
        }
    return {"content": [{"type": "text", "text": text}]}


def handle(message):
    method = message.get("method")
    params = message.get("params") or {}
    if method == "initialize":
        return {
            "protocolVersion": params.get("protocolVersion") or "2025-06-18",
            "capabilities": {"tools": {}},
            "serverInfo": {"name": SERVER_NAME, "version": SERVER_VERSION},
        }
    if method == "tools/list":
        return {"tools": TOOLS}
    if method == "tools/call":
        return call_tool(params)
    if method == "ping":
        return {}
    return None


def send(payload):
    sys.stdout.write(json.dumps(payload, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    for stream in (sys.stdin, sys.stdout):
        try:
            stream.reconfigure(encoding="utf-8")
        except AttributeError:  # pragma: no cover - Python < 3.7
            pass

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            message = json.loads(line)
        except ValueError:
            continue
        if not isinstance(message, dict):
            continue
        if message.get("id") is None:
            continue  # a notification, such as notifications/initialized
        result = handle(message)
        if result is None:
            send(
                {
                    "jsonrpc": "2.0",
                    "id": message["id"],
                    "error": {
                        "code": -32601,
                        "message": "Unknown method %s" % message.get("method"),
                    },
                }
            )
        else:
            send({"jsonrpc": "2.0", "id": message["id"], "result": result})


if __name__ == "__main__":
    main()
