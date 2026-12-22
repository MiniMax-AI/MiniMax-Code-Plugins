#!/usr/bin/env python3
"""mcp_pin_check.py - static pin check of MCP server configs (Python 3.10+, standard library only).

  mcp_pin_check.py [PATH ...] [--json] [--strict] [--allow-empty]

PATH is a config file or a directory searched for known config names (default: the current directory;
.git, node_modules and virtualenvs are skipped). Reads JSON and JSONC (`mcpServers`, `servers`,
`mcp_servers`, `context_servers`, `mcp.servers`) and Codex TOML (`[mcp_servers.*]`, Python 3.11+).
Every recognised section is read on its own; a name that appears in two sections of one file is
reported as `<section>.<name>`. A config whose server map has an unsupported shape gets a REVIEW row
rather than being skipped silently.

Each package or image a server would start is classified, as text only:
  SAFE    exact version (npm `pkg@1.2.3`, Python `pkg==1.2.3` or `pkg@1.2.3`) or a full sha256 image digest
  MEDIUM  a version range (`^`, `~`, `>=`, `==1.*`, ...)
  HIGH    no version, a dist-tag such as `@latest` or `@next`, or an image tag without a digest
  REVIEW  anything a version rule cannot judge: local paths, URLs, VCS sources, shells, unknown launchers
SAFE covers the direct selector only, not the dependency tree, provenance or the server's behaviour.

Nothing found in a config is ever executed, installed or resolved, and no network call is made.
Values of env and headers are never printed, and URL references lose userinfo, query and fragment.
Exit status: 0 no HIGH or MEDIUM (and no REVIEW with --strict), 1 otherwise, 2 usage, read or parse error,
or nothing checked (no config, or no server reference) without --allow-empty.
"""
# pawstack's own code. Classification rules adapted from ECC's mcp-dependency-review skill (MIT); licence notice: NOTICE.md in this skill's folder.
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

CONFIG_NAMES = {".mcp.json", "mcp.json", "mcp_config.json", ".mcp.json.example", "mcp.json.example"}
CONFIG_DIRS = {".codex", ".vscode", ".cursor", ".github"}
SKIP_DIRS = {".git", "node_modules", ".venv", "venv", "__pycache__", "dist", "build", ".tox"}
SERVER_KEYS = ("mcpServers", "servers", "mcp_servers", "context_servers")
SHELLS = {"sh", "bash", "zsh", "dash", "fish", "cmd", "powershell", "pwsh"}
NPM_VALUE_FLAGS = {"--registry", "--cache", "--prefix", "--userconfig", "-w", "--workspace", "--node-options",
                   "--loglevel", "--tag", "--location", "--script-shell", "--shell", "--before", "--cpu", "--os", "--libc",
                   "--logs-dir", "--logs-max", "--fetch-retries", "--fetch-timeout", "--cafile", "--proxy",
                   "--https-proxy", "--noproxy", "--user-agent", "--auth-type", "--cert", "--key", "--maxsockets",
                   "--min-release-age", "--otp", "--scope", "--which", "--cwd", "--dir", "--filter", "--config",
                   "--config-file", "--omit", "--include"}
NPM_BOOL_FLAGS = {"-y", "--yes", "--no", "-q", "--quiet", "-s", "--silent", "-d", "--dd", "--ddd", "-v", "--verbose",
                  "--offline", "--prefer-offline", "--prefer-online", "--ignore-scripts", "--no-install", "--install",
                  "--workspaces", "--include-workspace-root", "--no-workspaces", "--no-package-lock", "--package-lock",
                  "--omit-dev", "--production", "--no-audit", "--no-fund", "--fund", "--audit", "--color", "--no-color",
                  "--unicode", "--no-unicode", "--timing", "--json", "--parseable", "-p", "--no-save", "--dry-run",
                  "--force", "-f", "--global", "-g", "--bun", "--smol", "--hot", "--watch", "--no-clear-screen",
                  "--allow-scripts", "--prefer-frozen-lockfile", "--frozen-lockfile", "--no-lockfile",
                  "--pure-lockfile", "-h", "--help", "-V", "--version", "--all", "--if-present"}
NPM_PKG_FLAGS = {"-p", "--package"}
NPM_CALL_FLAGS = {"-c", "--call", "--shell-mode"}
CMD_VAR_RE = re.compile(r"%(?:[^%\s]+%|~?[0-9*])|![^!\s]+!")
UV_VALUE_FLAGS = {"-p", "--python", "--index", "--index-url", "--default-index", "--extra-index-url", "--find-links",
                  "-f", "--constraint", "-c", "--override", "--cache-dir", "--directory", "--project", "--env-file",
                  "--upgrade-package", "-P", "--config-file", "--exclude-newer", "--exclude-newer-package", "--color",
                  "--refresh-package", "--reinstall-package", "--index-strategy", "--resolution", "--prerelease",
                  "--fork-strategy", "--link-mode", "--python-preference", "--python-downloads",
                  "--allow-insecure-host", "--keyring-provider", "--no-binary-package", "--only-binary-package",
                  "--no-build-isolation-package", "--no-build-package", "--no-sources-package", "--torch-backend",
                  "-C", "--config-setting", "--config-settings-package", "-b", "--build-constraint",
                  "--python-platform", "--install-dir", "--ca-certs", "--pip-args"}
UV_SHORT_VALUE_FLAGS = {"-C", "-p", "-f", "-c", "-P", "-b"}
UV_BOOL_FLAGS = {"-q", "--quiet", "-v", "--verbose", "-n", "--no-cache", "--refresh", "--reinstall", "--offline",
                 "--no-offline", "--isolated", "--no-config", "--no-env-file", "--no-progress", "--no-color",
                 "--native-tls", "--no-native-tls", "--allow-existing", "--managed-python", "--no-managed-python",
                 "--no-python-downloads", "--allow-python-downloads", "--compile-bytecode", "--no-compile-bytecode",
                 "--no-build", "--no-binary", "--no-build-isolation", "--no-sources",
                 "--show-resolution", "--preview", "--no-preview", "-h", "--help", "-V", "--version",
                 "--no-cache-dir", "--system-site-packages", "--fetch-missing-python", "--no-project",
                 "--no-workspace", "--locked", "--frozen", "--all-extras", "--no-default-groups", "--no-dev",
                 "--no-installer-metadata", "--lfs"}
UV_REVIEW_FLAGS = {"--with-editable", "--with-requirements", "--editable", "-e"}
_NUM = r"(?:0|[1-9][0-9]*)"
_PRE = r"(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)"
_BLD = r"[0-9A-Za-z-]+"
SEMVER = re.compile(rf"^[=v]?{_NUM}\.{_NUM}\.{_NUM}(?:-{_PRE}(?:\.{_PRE})*)?(?:\+{_BLD}(?:\.{_BLD})*)?$", re.ASCII)
PEP440 = re.compile(r"^(?:[0-9]+!)?[0-9]+(?:\.[0-9]+)*(?:(?:a|b|rc)[0-9]+)?(?:\.post[0-9]+)?(?:\.dev[0-9]+)?(?:\+[0-9A-Za-z]+(?:[._-][0-9A-Za-z]+)*)?$", re.ASCII)
_PY_IDENT = r"[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?"
PY_DIST_NAME = re.compile(rf"^{_PY_IDENT}$", re.ASCII)
PY_LEADING_EXTRAS = re.compile(rf"^({_PY_IDENT})[ \t]*\[(?:\s*{_PY_IDENT}(?:\s*,\s*{_PY_IDENT})*)?\s*\](@.*|\s*[=<>!~].*|\s*)$", re.ASCII)
MAX_CMD_UNWRAP = 8
DIGEST = re.compile(r"@sha256:([0-9a-f]{64})$")


URL_RE = re.compile(r"([A-Za-z][A-Za-z0-9+.-]*://)(?:[^@/?#\s]*@)?([^/?#\s]*)([^?#\s]*)(?:[?#]\S*)?")
DOCKER_BOOL_LONG = {"--rm", "--init", "--interactive", "--tty", "--detach", "--privileged", "--read-only",
                    "--publish-all", "--no-healthcheck", "--oom-kill-disable", "--sig-proxy",
                    "--disable-content-trust", "--quiet", "--help", "--debug", "--no-color",
                    "--env-host", "--replace", "--http-proxy"}
DOCKER_VALUE_LONG = {"--env", "--volume", "--publish", "--name", "--network", "--net", "--user", "--workdir",
                     "--entrypoint", "--label", "--mount", "--add-host", "--env-file", "--cap-add", "--cap-drop",
                     "--device", "--hostname", "--ip", "--ip6", "--memory", "--cpus", "--restart", "--log-driver",
                     "--platform", "--ulimit", "--secret", "--config", "--cidfile", "--dns", "--dns-option", "--gpus",
                     "--pid", "--pids-limit", "--ipc", "--uts", "--shm-size", "--stop-signal", "--stop-timeout",
                     "--tmpfs", "--volumes-from", "--link", "--expose", "--health-cmd", "--health-interval",
                     "--health-timeout", "--health-retries", "--health-start-period", "--health-start-interval",
                     "--runtime", "--security-opt", "--sysctl", "--memory-swap", "--memory-reservation",
                     "--memory-swappiness", "--kernel-memory", "--oom-score-adj", "--cpu-shares", "--cpu-quota",
                     "--cpu-period", "--cpu-rt-period", "--cpu-rt-runtime", "--cpuset-cpus", "--cpuset-mems",
                     "--blkio-weight", "--blkio-weight-device", "--device-read-bps", "--device-write-bps",
                     "--device-read-iops", "--device-write-iops", "--group-add", "--pull", "--log-opt",
                     "--label-file", "--dns-search", "--attach", "--annotation", "--mac-address", "--domainname",
                     "--cgroup-parent", "--cgroupns", "--isolation", "--userns", "--storage-opt", "--detach-keys",
                     "--pod", "--tz", "--umask", "--uidmap", "--gidmap", "--authfile", "--cgroups", "--sdnotify",
                     "--subuidname", "--subgidname", "--device-cgroup-rule", "--env-merge", "--network-alias",
                     "--net-alias", "--preserve-fds"}
DOCKER_BOOL_SHORT = set("itdPq")
DOCKER_VALUE_SHORT = set("cevpuhwlma")
DOCKER_GLOBAL_BOOL = {"-D", "--debug", "--tls", "--tlsverify", "-v", "--version", "-h", "--help", "--remote", "-r",
                      "--rootless-cni", "--transient-store"}
DOCKER_GLOBAL_VALUE = {"-c", "--context", "-H", "--host", "-l", "--log-level", "--config", "--tlscacert", "--tlscert",
                       "--tlskey", "--connection", "--url", "--identity", "--root", "--runroot", "--storage-driver",
                       "--storage-opt", "--runtime", "--events-backend", "--cgroup-manager", "--log-opt",
                       "--network-config-dir", "--module", "--tmpdir", "--volumepath", "--hooks-dir"}


class UsageError(Exception):
    pass


def redact(text: str) -> str:
    """Drop userinfo, query and fragment from every URL in text, keeping scheme, host and path."""
    return URL_RE.sub(lambda m: f"{m.group(1)}{m.group(2)}{m.group(3)}", text)


def finding(result: str, reference: str, why: str) -> dict:
    return {"result": result, "reference": redact(reference), "why": why}


def classify_npm(spec: str) -> dict:
    if spec.startswith((".", "/", "~", "file:", "link:")) or re.match(r"^[A-Za-z]:[\\/]", spec):
        return finding("REVIEW", spec, "local path: no version rule applies")
    if "://" in spec or spec.startswith(("git+", "git:", "github:", "gitlab:", "bitbucket:", "npm:")) or \
            (not spec.startswith("@") and "/" in spec):
        return finding("REVIEW", spec, "URL, VCS or alias source: review the source and its integrity")
    pkg_name, sep, version = spec[1:].partition("@") if spec.startswith("@") else spec.partition("@")
    if "$" in pkg_name or "{" in pkg_name or not pkg_name or any(ch.isspace() for ch in pkg_name):
        return finding("REVIEW", spec, "unresolved substitution or non-literal package name")
    if not sep or not version:
        return finding("HIGH", spec, "no version: a later run can start different code")
    if version.startswith(("npm:", "jsr:", "file:", "link:", "git+", "git:", "github:", "gitlab:", "bitbucket:")) or \
            "://" in version:
        return finding("REVIEW", spec, "URL, VCS or alias source: review the source and its integrity")
    if SEMVER.match(version):
        return finding("SAFE", spec, "exact version (direct selector only)")
    if re.search(r"[\^~<>=*| ,]", version) or re.fullmatch(rf"[xX]|{_NUM}(?:\.(?:{_NUM}|[xX])){{0,2}}", version):
        return finding("MEDIUM", spec, "version range: resolution can move inside it")
    return finding("HIGH", spec, f"dist-tag '{version}' can be moved to other code")


def classify_python(spec: str) -> dict:
    raw = spec.strip()
    if raw.startswith(("-e", ".", "/", "~", "git+", "hg+", "svn+", "bzr+")) or "://" in raw or " @ " in raw or \
            "/" in raw or "\\" in raw or re.match(r"^[A-Za-z]:[\\/]", raw) or \
            raw.endswith((".whl", ".tar.gz", ".zip")):
        return finding("REVIEW", spec, "local, URL or VCS source: review the source and its integrity")
    m_extra = PY_LEADING_EXTRAS.match(raw)
    name = (m_extra.group(1) + m_extra.group(2)).strip() if m_extra else raw
    if "[" in name or "]" in name:
        return finding("REVIEW", spec, "malformed extras or unexpected brackets in selector")
    if "$" in name or "{" in name:
        return finding("REVIEW", spec, "unresolved substitution in the selector")
    if "@" in name:
        dist_name, version = name.split("@", 1)
        if not PY_DIST_NAME.fullmatch(dist_name):
            return finding("REVIEW", spec, "non-literal distribution name")
        if version == "latest":
            return finding("HIGH", spec, "'@latest' resolves to whatever is newest")
        if PEP440.match(version):
            return finding("SAFE", spec, "exact version (direct selector only)")
        return finding("REVIEW", spec, "unrecognised version selector")
    m = re.match(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?\s*(===?)\s*(\S+)$", name)
    if m:
        operand = m.group(2)
        if PEP440.match(operand):
            return finding("SAFE", spec, "exact version (direct selector only)")
        if re.search(r"[*<>=!~,]", operand):
            return finding("MEDIUM", spec, "version range: resolution can move inside it")
        return finding("REVIEW", spec, "unresolved substitution or unknown version syntax")
    if re.search(r"[<>=!~,*]", name):
        return finding("MEDIUM", spec, "version range: resolution can move inside it")
    if re.match(r"^[A-Za-z0-9._-]+$", name):
        return finding("HIGH", spec, "no version: a later run can start different code")
    return finding("REVIEW", spec, "unrecognised selector")


def classify_image(image: str) -> dict:
    if "$" in image or "{" in image:
        return finding("REVIEW", image, "image name comes from a variable")
    if DIGEST.search(image):
        return finding("SAFE", image, "full sha256 digest (direct image only)")
    if "@sha256:" in image or "@" in image:
        return finding("REVIEW", image, "malformed digest: needs 64 hex characters")
    return finding("HIGH", image, "tag without digest: tags, 'latest' included, can move")


def npm_like(args: list[str], label: str, exec_first: bool = False, scan_all: bool = False,
             pkg_flags: set[str] = NPM_PKG_FLAGS) -> list[dict]:
    packages, positional, extra, has_call, ambiguous, i = [], [], [], False, False, 0
    while i < len(args):
        a = args[i]
        if a == "--":
            if not ambiguous:
                positional.extend(args[i + 1:])
            break
        key = a.split("=", 1)[0]
        if key in NPM_CALL_FLAGS:
            extra.append(finding("REVIEW", f"{label} {key}", "shell string: the package cannot be isolated"))
            if key in ("-c", "--call"):
                has_call = True
                if "=" not in a:
                    i += 1
        elif key in pkg_flags:
            if "=" in a:
                packages.append(a.split("=", 1)[1])
            elif i + 1 < len(args):
                packages.append(args[i + 1])
                i += 1
        elif key in NPM_VALUE_FLAGS:
            i += 0 if "=" in a else 1
        elif key in NPM_BOOL_FLAGS or ("=" in a and a.startswith("-")) or (
                a.startswith("-") and not a.startswith("--") and len(a) > 1 and set(a[1:]) <= set("yqsdfvghV")):
            pass
        elif a.startswith("-") and len(a) > 1:
            extra.append(finding("REVIEW", f"{label} {key}",
                                 "unknown option: review whether its operand hides the package"))
            ambiguous = True
        elif not a.startswith("-"):
            if not ambiguous:
                positional.append(a)
                if exec_first or (not scan_all and not packages):
                    break
        i += 1
    if packages:
        return [*[classify_npm(p) for p in packages], *extra]
    if positional and not has_call:
        return [classify_npm(positional[0]), *extra]
    if extra:
        return extra
    return [finding("REVIEW", label, "no package found in the arguments")]


def docker_like(args: list[str], label: str) -> list[dict]:
    i = 0
    while i < len(args):
        a = args[i]
        if a == "--":
            i += 1
            break
        if not a.startswith("-") or a == "-":
            break
        if a.startswith("--"):
            key = a.split("=", 1)[0]
            if "=" in a or key in DOCKER_BOOL_LONG:
                i += 1
            elif key in DOCKER_VALUE_LONG:
                i += 2
            else:
                return [finding("REVIEW", f"{label} {key}",
                                "unknown container option: review without echoing its operand")]
        else:
            step = 1
            rest = a[1:]
            for idx, ch in enumerate(rest):
                if ch in DOCKER_BOOL_SHORT:
                    if idx + 1 < len(rest) and rest[idx + 1] == "=":
                        break
                    continue
                if ch in DOCKER_VALUE_SHORT:
                    step = 2 if idx == len(rest) - 1 else 1
                    break
                return [finding("REVIEW", f"{label} -{ch}",
                                "unknown container option: review without echoing its operand")]
            i += step
    if i >= len(args):
        return [finding("REVIEW", label, "no image found in the arguments")]
    return [classify_image(args[i])]


def _is_known_uv_flag(token: str) -> bool:
    if token == "--":
        return True
    key = token.split("=", 1)[0]
    if key in ("--with", "-w", "--from", "--spec") or key in UV_REVIEW_FLAGS or key in UV_VALUE_FLAGS or \
            key in UV_BOOL_FLAGS:
        return True
    if len(token) > 2 and (token.startswith(("-w", "-e")) or token[:2] in UV_SHORT_VALUE_FLAGS):
        return True
    return token.startswith("-") and not token.startswith("--") and len(token) > 1 and set(token[1:]) <= set("qvnhV")


def uv_like(args: list[str], label: str) -> list[dict]:
    out, base, i, after_unknown = [], None, 0, False
    while i < len(args):
        a = args[i]
        if a == "--":
            if base is None and i + 1 < len(args):
                base = args[i + 1]
            break
        key, has_eq = a.split("=", 1)[0], a.startswith("-") and "=" in a
        value = a.split("=", 1)[1] if has_eq else (args[i + 1] if i + 1 < len(args) else "")
        if key in ("--with", "-w"):
            out.append(classify_python(value))
            i += 1 if has_eq else 2
            after_unknown = False
            continue
        if a.startswith("-w") and len(a) > 2:
            out.append(classify_python(a[3:] if a[2] == "=" else a[2:]))
            i += 1
            after_unknown = False
            continue
        if key in ("--from", "--spec"):
            base = value
            i += 1 if has_eq else 2
            after_unknown = False
            continue
        if key in UV_REVIEW_FLAGS or (a.startswith("-e") and len(a) > 2):
            flag_name = key if key in UV_REVIEW_FLAGS else "-e"
            out.append(finding("REVIEW", f"{label} {flag_name}", "editable or requirements file: review the source"))
            i += 1 if (has_eq or (a.startswith("-e") and len(a) > 2)) else 2
            after_unknown = False
            continue
        if key in UV_VALUE_FLAGS:
            i += 1 if has_eq else 2
            after_unknown = False
            continue
        if len(a) > 2 and a[:2] in UV_SHORT_VALUE_FLAGS:
            i += 1
            after_unknown = False
            continue
        if key in UV_BOOL_FLAGS or (a.startswith("-") and not a.startswith("--") and len(a) > 1
                                    and set(a[1:]) <= set("qvnhV")):
            i += 1
            after_unknown = False
            continue
        if a.startswith("-") and len(a) > 1:
            out.append(finding("REVIEW", f"{label} {key}",
                               "unknown option: review whether its operand hides a package or dependency"))
            after_unknown = not has_eq
            i += 1
            continue
        if after_unknown:
            after_unknown = False
            if base is not None or (i + 1 < len(args) and _is_known_uv_flag(args[i + 1])):
                i += 1
                continue
        if base is None:
            base = a
        break
    if base is None:
        return [finding("REVIEW", label, "no package found in the arguments"), *out]
    return [classify_python(base), *out]


def tool_name(command: str) -> str:
    name = re.split(r"[\\/]", command.strip())[-1].lower()
    return re.sub(r"\.(cmd|exe|bat|ps1)$", "", name)


def _consume_npm_prefix(args: list[str], tool: str, pkg_flags: set[str], value_flags: set[str],
                        bool_flags: set[str], call_flags: set[str],
                        short_bools: set[str] | None = None) -> tuple[list[str], list[str], list[dict]]:
    """Consume recognized runner options before a subcommand; preserve package/call flags for npm_like."""
    short_set = set("yqsdfvghV") if short_bools is None else short_bools
    preserved: list[str] = []
    extra: list[dict] = []
    i = 0
    while i < len(args) and args[i].startswith("-") and len(args[i]) > 1 and args[i] != "--":
        a = args[i]
        key = a.split("=", 1)[0]
        if key in pkg_flags:
            preserved.append(a)
            if "=" not in a and i + 1 < len(args):
                preserved.append(args[i + 1])
                i += 2
            else:
                i += 1
        elif key in call_flags:
            preserved.append(a)
            if key in ("-c", "--call") and "=" not in a and i + 1 < len(args):
                preserved.append(args[i + 1])
                i += 2
            else:
                i += 1
        elif key in value_flags:
            i += 1 if "=" in a else 2
        elif key in bool_flags or ("=" in a and a.startswith("-")) or (
                a.startswith("-") and not a.startswith("--") and set(a[1:]) <= short_set):
            i += 1
        else:
            extra.append(finding("REVIEW", f"{tool} {key}",
                                 "unknown global option before subcommand: review before approving"))
            return preserved, [], extra
    return preserved, args[i:], extra


def _consume_uv_prefix(args: list[str], tool: str) -> tuple[list[str], list[dict]]:
    """Consume recognized uv global options before matching subcommands."""
    i = 0
    while i < len(args) and args[i].startswith("-") and len(args[i]) > 1 and args[i] != "--":
        a = args[i]
        key, has_eq = a.split("=", 1)[0], "=" in a
        if key in UV_VALUE_FLAGS:
            i += 1 if has_eq else 2
        elif len(a) > 2 and a[:2] in UV_SHORT_VALUE_FLAGS:
            i += 1
        elif key in UV_BOOL_FLAGS or (a.startswith("-") and not a.startswith("--") and set(a[1:]) <= set("qvnhV")):
            i += 1
        else:
            return [], [finding("REVIEW", f"{tool} {key}",
                                "unknown global option before subcommand: review before approving")]
    return args[i:], []


def classify_command(argv: list[str]) -> list[dict]:
    if not argv or not isinstance(argv[0], str) or not argv[0].strip():
        return [finding("REVIEW", "(none)", "no command")]
    if "://" in argv[0]:
        return [finding("REVIEW", argv[0], "URL command: review the source and its integrity")]
    tool, args = tool_name(argv[0]), [str(a) for a in argv[1:]]
    unwraps = 0
    while tool == "cmd" and args[:1] and args[0].lower() in ("/c", "/k") and len(args) > 1:
        if unwraps >= MAX_CMD_UNWRAP:
            return [finding("REVIEW", f"{tool} {args[0]}",
                            "nested shell wrapper depth exceeded: review before approving")]
        rest = args[1:]
        if (any(ch in tok for tok in rest for ch in "&|;<>\r\n")
                or any(CMD_VAR_RE.search(tok) for tok in rest)
                or any(ch.isspace() for ch in rest[0])):
            break
        if not rest[0].strip():
            return [finding("REVIEW", "(none)", "no command")]
        if "://" in rest[0]:
            return [finding("REVIEW", rest[0], "URL command: review the source and its integrity")]
        tool, args = tool_name(rest[0]), rest[1:]
        unwraps += 1
    if tool in SHELLS:
        flag = next((a for a in args if a.lower() in ("-c", "-command", "/c", "/k", "-lc")), "")
        return [finding("REVIEW", f"{tool} {flag}".strip(), "shell wrapper: the started code cannot be isolated")]
    if tool == "npx" or tool == "bunx":
        return npm_like(args, tool, exec_first=True)
    if tool == "npm":
        preserved, sub, extra = _consume_npm_prefix(
            args, tool, {"--package"}, NPM_VALUE_FLAGS, NPM_BOOL_FLAGS, NPM_CALL_FLAGS)
        if extra:
            return extra
        if sub[:1] in (["exec"], ["x"]):
            return npm_like([*preserved, *sub[1:]], f"{tool} {sub[0]}", scan_all=True, pkg_flags={"--package"})
    if tool == "pnpm":
        preserved, sub, extra = _consume_npm_prefix(
            args, tool, NPM_PKG_FLAGS,
            (NPM_VALUE_FLAGS - {"-w"}) | {"-C", "-F", "--store-dir", "--allow-build", "--reporter", "--workspace-concurrency"},
            NPM_BOOL_FLAGS | {"-w", "-r", "--recursive", "--workspace-root", "--stream", "--aggregate-output",
                              "--use-stderr"},
            NPM_CALL_FLAGS,
            short_bools=set("yqsdfvghVwr"))
        if extra:
            return extra
        if sub[:1] == ["dlx"]:
            return npm_like([*preserved, *sub[1:]], f"{tool} {sub[0]}", exec_first=True)
    if tool == "yarn":
        preserved, sub, extra = _consume_npm_prefix(
            args, tool, NPM_PKG_FLAGS, NPM_VALUE_FLAGS | {"--mode"}, NPM_BOOL_FLAGS, NPM_CALL_FLAGS)
        if extra:
            return extra
        if sub[:1] == ["dlx"]:
            return npm_like([*preserved, *sub[1:]], f"{tool} {sub[0]}", exec_first=True)
    if tool == "bun":
        preserved, sub, extra = _consume_npm_prefix(
            args, tool, NPM_PKG_FLAGS,
            NPM_VALUE_FLAGS | {"--env-file", "--preload", "-r", "-c"},
            NPM_BOOL_FLAGS, {"--call", "--shell-mode"})
        if extra:
            return extra
        if sub[:1] == ["x"]:
            return npm_like([*preserved, *sub[1:]], f"{tool} {sub[0]}", exec_first=True)
    if tool in ("docker", "podman", "nerdctl"):
        j = 0
        while j < len(args) and args[j].startswith("-") and len(args[j]) > 1:
            opt = args[j]
            key = opt.split("=", 1)[0]
            if key in DOCKER_GLOBAL_BOOL and "=" not in opt:
                j += 1
            elif key in DOCKER_GLOBAL_VALUE:
                j += 1 if "=" in opt else 2
            else:
                return [finding("REVIEW", f"{tool} {key}", "unknown global container option: review before approving")]
        sub = args[j:]
        if sub[:1] == ["run"]:
            return docker_like(sub[1:], tool)
        if sub[:2] == ["container", "run"]:
            return docker_like(sub[2:], tool)
        return [finding("REVIEW", f"{tool} {' '.join(sub[:1])}".strip(), "container command other than run")]
    if tool == "uvx":
        return uv_like(args, tool)
    if tool == "uv":
        sub, extra = _consume_uv_prefix(args, tool)
        if extra:
            return extra
        if sub[:1] == ["tool"]:
            sub2, extra2 = _consume_uv_prefix(sub[1:], "uv tool")
            if extra2:
                return extra2
            if sub2[:1] == ["run"]:
                return uv_like(sub2[1:], "uv tool run")
    if tool == "pipx":
        j = 0
        while j < len(args) and args[j] in ("-q", "--quiet", "-v", "--verbose", "--global"):
            j += 1
        if args[j:j + 1] == ["run"]:
            return uv_like(args[j + 1:], "pipx run")
    return [finding("REVIEW", tool, "local binary or unknown launcher: no version rule applies")]


def safe_url(url: str) -> str:
    m = re.match(r"^([A-Za-z][A-Za-z0-9+.-]*://)?(?:[^@/?#]*@)?([^/?#]*)([^?#]*)", url.strip())
    if not m or not m.group(2):
        return "(unparsable url)"
    return redact(f"{m.group(1) or ''}{m.group(2)}{m.group(3)}")


def server_args(value) -> tuple[list[str] | None, str | None]:
    """Strings for args, or (None, problem) when args is not a list of scalars."""
    if value is None:
        return [], None
    if not isinstance(value, list):
        return None, "args is not a list"
    out = []
    for item in value:
        if isinstance(item, bool) or not isinstance(item, (str, int, float)):
            return None, "args holds a value that is not a string or number"
        out.append(str(item))
    return out, None


def classify_server(entry) -> list[dict]:
    if not isinstance(entry, dict):
        return [finding("REVIEW", "(entry)", "server entry is not an object")]
    out = []
    if isinstance(entry.get("image"), str):
        out.append(classify_image(entry["image"]))
    url = next((entry[k] for k in ("url", "serverUrl", "httpUrl") if isinstance(entry.get(k), str)), None)
    if url:
        out.append(finding("REVIEW", safe_url(url), "remote server: its host decides what code runs"))
    command = entry.get("command")
    if isinstance(command, list):
        if not command or not all(isinstance(c, str) for c in command):
            out.append(finding("REVIEW", "(command)", "command list must hold strings"))
        else:
            args, problem = server_args(entry.get("args"))
            if problem:
                out.append(finding("REVIEW", "(args)", problem))
            else:
                out.extend(classify_command(list(command) + args))
    elif isinstance(command, str):
        args, problem = server_args(entry.get("args"))
        if problem:
            out.append(finding("REVIEW", "(args)", problem))
        else:
            out.extend(classify_command([command] + args))
    return out or [finding("REVIEW", "(entry)", "no command, image or url")]


def strip_jsonc(text: str) -> str:
    out, i, n, in_str = [], 0, len(text), False
    while i < n:
        c = text[i]
        if in_str:
            out.append(c)
            if c == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 1
            elif c == '"':
                in_str = False
        elif c == '"':
            in_str = True
            out.append(c)
        elif text.startswith("//", i):
            while i < n and text[i] != "\n":
                i += 1
            continue
        elif text.startswith("/*", i):
            end = text.find("*/", i + 2)
            if end < 0:
                raise json.JSONDecodeError("unterminated block comment", text, i)
            nl = text.count("\n", i + 2, end)
            out.append("\n" * nl if nl else " ")
            i = end + 2
            continue
        else:
            out.append(c)
        i += 1
    text, kept, in_str, i = "".join(out), [], False, 0
    while i < len(text):
        c = text[i]
        if in_str:
            kept.append(c)
            if c == "\\" and i + 1 < len(text):
                kept.append(text[i + 1])
                i += 1
            elif c == '"':
                in_str = False
        elif c == '"':
            in_str = True
            kept.append(c)
        elif c == ",":
            prev = next((ch for ch in reversed(kept) if ch not in " \t\r\n"), "")
            j = i + 1
            while j < len(text) and text[j] in " \t\r\n":
                j += 1
            if prev not in ("", "{", "[", ",") and j < len(text) and text[j] in "}]":
                i += 1
                continue
            kept.append(c)
        else:
            kept.append(c)
        i += 1
    return "".join(kept)


def _reject_json_constant(token: str) -> None:
    raise ValueError(f"invalid JSON constant: {token}")


def load(path: Path) -> dict:
    try:
        text = path.read_text(encoding="utf-8-sig")
    except (OSError, UnicodeDecodeError) as exc:
        raise UsageError(f"{path}: cannot read ({exc})") from exc
    if path.suffix == ".toml":
        try:
            import tomllib
        except ImportError as exc:
            raise UsageError(f"{path}: TOML needs Python 3.11 or newer") from exc
        try:
            return tomllib.loads(text)
        except (tomllib.TOMLDecodeError, RecursionError, ValueError) as exc:
            raise UsageError(f"{path}: invalid TOML ({exc})") from exc
    try:
        try:
            return json.loads(text, parse_constant=_reject_json_constant)
        except json.JSONDecodeError:
            return json.loads(strip_jsonc(text), parse_constant=_reject_json_constant)
    except json.JSONDecodeError as exc:
        raise UsageError(f"{path}: invalid JSON ({exc.msg} at line {exc.lineno})") from exc
    except (RecursionError, ValueError) as exc:
        raise UsageError(f"{path}: invalid JSON ({exc})") from exc


def servers_of(data) -> tuple[list[tuple[str, str, object]], list[str]]:
    """(section, name, entry) for every recognised server map, plus the shapes that could not be read."""
    if not isinstance(data, dict):
        return [], ["the config is not an object"]
    entries: list[tuple[str, str, object]] = []
    problems: list[str] = []
    seen = False
    for key in SERVER_KEYS:
        if key not in data:
            continue
        if isinstance(data[key], dict):
            seen = True
            entries += [(key, str(name), entry) for name, entry in data[key].items()]
        else:
            problems.append(f"{key} is not an object of servers")
    mcp = data.get("mcp")
    if isinstance(mcp, dict) and "servers" in mcp:
        if isinstance(mcp["servers"], dict):
            seen = True
            entries += [("mcp.servers", str(name), entry) for name, entry in mcp["servers"].items()]
        else:
            problems.append("mcp.servers is not an object of servers")
    if not seen and not problems:
        problems.append("no recognised MCP server map (" + ", ".join(SERVER_KEYS) + ", mcp.servers)")
    return entries, problems


def discover(root: Path) -> tuple[list[Path], list[Path]]:
    hits: list[Path] = []
    skipped_symlinks: list[Path] = []
    stack: list[Path] = [root]
    while stack:
        d = stack.pop()
        try:
            entries = sorted(d.iterdir())
        except OSError as exc:
            raise UsageError(f"{d}: cannot scan directory ({exc})") from exc
        try:
            in_codex = d.name == ".codex" or d.resolve().name == ".codex"
        except (OSError, RuntimeError):
            in_codex = d.name == ".codex"
        subdirs: list[Path] = []
        for p in entries:
            is_config_name = p.name in CONFIG_NAMES or (p.name == "config.toml" and in_codex)
            if p.is_symlink():
                if is_config_name or p.name in CONFIG_DIRS:
                    skipped_symlinks.append(p)
                continue
            if p.is_dir():
                if p.name not in SKIP_DIRS:
                    subdirs.append(p)
            elif p.is_file() and is_config_name:
                hits.append(p)
        stack.extend(reversed(subdirs))
    return hits, skipped_symlinks


def md_cell(value: str) -> str:
    return str(value).replace("\r\n", " ").replace("\r", " ").replace("\n", " ").replace("|", "\\|")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Static pin check of MCP server configs; never runs a server.")
    ap.add_argument("paths", nargs="*", help="config files or directories (default: current directory)")
    ap.add_argument("--json", action="store_true", help="print findings as JSON")
    ap.add_argument("--strict", action="store_true", help="REVIEW results also fail")
    ap.add_argument("--allow-empty", action="store_true", help="exit 0 when no config is found")
    a = ap.parse_args(argv)
    try:
        files: list[Path] = []
        skipped_symlinks: list[Path] = []
        for raw in a.paths or ["."]:
            p = Path(raw)
            if p.is_dir():
                found, syms = discover(p)
                files.extend(found)
                skipped_symlinks.extend(syms)
            elif p.is_file():
                files.append(p)
            else:
                raise UsageError(f"{raw}: no such file or directory")
        rows = []
        for s in skipped_symlinks:
            rows.append({"config": s.as_posix(), "server": "(config)",
                         **finding("REVIEW", "symlinked config",
                                   "symlinked config skipped during discovery: pass it explicitly or inspect its target")})
        for f in files:
            entries, problems = servers_of(load(f))
            for problem in problems:
                rows.append({"config": f.as_posix(), "server": "(config)",
                             **finding("REVIEW", problem, "unsupported config shape: review by hand")})
            names = [name for _, name, _ in entries]
            for section, name, entry in entries:
                label = f"{section}.{name}" if names.count(name) > 1 else name
                for item in classify_server(entry):
                    rows.append({"config": f.as_posix(), "server": label, **item})
    except UsageError as exc:
        print(f"mcp_pin_check: {exc}", file=sys.stderr)
        return 2
    if not files and not skipped_symlinks and not a.allow_empty:
        print("mcp_pin_check: no MCP config found; nothing checked (pass --allow-empty to accept)", file=sys.stderr)
        return 2
    if not rows and not a.allow_empty:
        print("mcp_pin_check: no server reference found; nothing checked (pass --allow-empty to accept)", file=sys.stderr)
        return 2
    failing = {"HIGH", "MEDIUM"} | ({"REVIEW"} if a.strict else set())
    code = 1 if any(r["result"] in failing for r in rows) else 0
    counts = {k: sum(r["result"] == k for r in rows) for k in ("HIGH", "MEDIUM", "REVIEW", "SAFE")}
    if a.json:
        print(json.dumps({"configs": [f.as_posix() for f in files], "counts": counts, "findings": rows}, indent=2))
        return code
    print("| Config | Server | Reference | Result | Why |\n|---|---|---|---|---|")
    for r in rows:
        print(f"| {md_cell(r['config'])} | {md_cell(r['server'])} | `{md_cell(r['reference'])}` | {r['result']} | {md_cell(r['why'])} |")
    print(f"\n{len(files)} config(s), {len(rows)} reference(s): " + ", ".join(f"{v} {k}" for k, v in counts.items()))
    print("No server was run. SAFE covers the direct selector only; this is not a full MCP security review.")
    return code


if __name__ == "__main__":
    sys.exit(main())
