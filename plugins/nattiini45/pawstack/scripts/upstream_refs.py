#!/usr/bin/env python3
"""Read-only access to pinned upstream skill guidance that pawstack routes to but never bundles.

Zero external dependencies (Python 3.10+ stdlib only).

  upstream_refs.py status                    which families are present and verified; links not fetched
  upstream_refs.py fetch <family>|all        explicit opt-in: fetch the pinned commit as data (all: bridges only)
  upstream_refs.py path <family> <file>      verified absolute path of one guidance file
  upstream_refs.py list <family> [subdir]    guidance files under the family root

Checkouts live under --dir, `PAWSTACK_UPSTREAM_DIR`, or ~/.cache/pawstack/upstream, one per
<family>/<rev>. Every read re-verifies the commit, the pinned tree id of the family root, and a
clean family root and licence files (no edits, untracked files, hiding index flags or symlinks),
and fails closed otherwise. `fetch` repairs only a slot it created: the new checkout is fetched
first and the old one is kept beside it as <rev>.replaced-*; nothing is deleted, and any other
directory in a slot is refused. A family marked `"kind": "link"` is a pinned pointer that no skill
routes to: `fetch all` skips it and `status` lists it unfetched without failing. Only Markdown is served: launchers, scripts and
binaries in a checkout are never returned or run. Fetching disables git hooks, submodules and
LFS filters, and checks out only the family root. Nothing here updates itself: changing a pin is
a reviewed edit to PINS.
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path, PurePosixPath, PureWindowsPath

PINS: dict[str, dict[str, str]] = {
    "engineering": {
        "url": "https://github.com/mattpocock/skills",
        "rev": "5863806dd4e15c63174bee4e7515a4256792ecfa",
        "root": "skills",
        "tree": "76953a7e724d1df247c12f465319563bb022f2fe",
        "licence": "MIT",
    },
    "modern-web-guidance": {
        "url": "https://github.com/GoogleChrome/modern-web-guidance",
        "rev": "4dd968349e54ca45a05dd5c818fb035c9054b022",
        "root": "skills/modern-web-guidance",
        "tree": "2bafd62db079eae1a4b6c34d0af4f9c3490266a2",
        "licence": "Apache-2.0",
    },
    "ui-sdk": {
        "url": "https://github.com/vercel-labs/ui",
        "rev": "c53df2f45c7502bebf0f52619dfe75007a309eb6",
        "root": "packages/core/skills/ui-sdk",
        "tree": "63bf0a21953be8a2a6f73f2cce4e0867ed9516c2",
        "licence": "Apache-2.0",
    },
    "impeccable": {
        "url": "https://github.com/pbakaus/impeccable",
        "rev": "924bbd194d02e5e15a227e75b5901fb0d7a4ecad",
        "root": ".agents/skills/impeccable",
        "tree": "8eee1de185fd67ec6611ba5a04ac99a869e0a5d7",
        "licence": "Apache-2.0",
    },
    "security-audit": {
        "url": "https://github.com/cloudflare/security-audit-skill",
        "rev": "ff8913ca900023b4b50b7d0db54fb9c321d7d29f",
        "root": "skills/security-audit",
        "tree": "bf3bd9717224b862e74f370be9d34b163c6e3d67",
        "licence": "MIT",
    },
    "godot-skill": {
        "url": "https://github.com/haxqer/godot-skill",
        "rev": "037c03e9858ae748bf66c010aeb9942dbe9b93d6",
        "root": "skill/godot",
        "tree": "52cd11b6ad6ac2c532659edb5eea03609d34f44e",
        "licence": "MIT",
        "kind": "link",
    },
    "godot-agent-gda": {
        "url": "https://github.com/aigengame/godot-agent",
        "rev": "ae208aebd47b23cfe94debde67329dde799c9b25",
        "root": "skills/gda",
        "tree": "fea1639e3b3e913595bccb7791b7a0c711d9b061",
        "licence": "MIT",
        "kind": "link",
    },
    "gdharness": {
        "url": "https://github.com/Aureliolo/gdharness",
        "rev": "fe660acc980cc760f92814d092066ce48a3cda4a",
        "root": "docs",
        "tree": "8bbb163dc840e86c66567d9a5af0a50e11188634",
        "licence": "MIT",
        "kind": "link",
    },
    "godot-mcp-bridge": {
        "url": "https://github.com/TomasLucasUTN/godot-mcp-bridge",
        "rev": "dcaed680bc3bb696fd423ad7a1ddadc94d4e019c",
        "root": "docs",
        "tree": "96acf2628627184652d2e4d2aa5de764105d9a45",
        "licence": "MIT",
        "kind": "link",
    },
    "godot-mcp-native-gdmcp": {
        "url": "https://github.com/yurineko73/Godot-MCP-Native",
        "rev": "ea776cf5b7dfbe67604236b16232d50e93b05e63",
        "root": "skills/gdmcp",
        "tree": "56eb00e6011fdb6dfefaba3fbaa45a18590c234d",
        "licence": "MIT",
        "kind": "link",
    },
    "rider-skills": {
        "url": "https://github.com/JetBrains/rider-skills",
        "rev": "3d333c9730a800630b3afd61145458f017d9d953",
        "root": "skills",
        "tree": "cb54d683ba31fa7aa79b9cbc65b7c94c5d760ab8",
        "licence": "Apache-2.0",
        "kind": "link",
    },
    "cinetic": {
        "url": "https://github.com/Leonxlnx/cinetic",
        "rev": "3f7836b6b7b49f09c4b9768d8930b1ca8004164b",
        "root": "skills",
        "tree": "91b1400af90a0ac2be5d66cebcd8d315d49a8700",
        "licence": "MIT",
        "kind": "link",
    },
    "scenario-blender-expert": {
        "url": "https://github.com/scenario-labs/skills",
        "rev": "208936255772598e9e64f83a5f6873ea882c474f",
        "root": "skills/dcc/blender/scenario-blender-expert",
        "tree": "f758f20037db36e0400a5d4f3adab0d44526106c",
        "licence": "MIT",
        "kind": "link",
    },
    "img2threejs": {
        "url": "https://github.com/img2threejs/img2threejs",
        "rev": "959fb8ee7efb1d6a3fa29c670866517c60c0814f",
        "root": "docs",
        "tree": "30b83b1e03ff137605ede5518cf0f3d3c3d2c0e1",
        "licence": "Apache-2.0",
        "kind": "link",
    },
    "gltf-transform": {
        "url": "https://github.com/donmccurdy/glTF-Transform",
        "rev": "c5cfdeb0d57162b4d920104d2e8c203331f2810b",
        "root": "packages/docs/src/lib/pages",
        "tree": "4431582092eacb6e4914f0616846814d98013160",
        "licence": "MIT",
        "kind": "link",
    },
    "stylized-components": {
        "url": "https://github.com/cortiz2894/stylized-components",
        "rev": "1cece0a296b29299d1380c34feb5c158b2f04500",
        "root": "src/components",
        "tree": "29d39da15fa8380e66ca40035287e1cfd1a82813",
        "licence": "MIT",
        "kind": "link",
    },
    "handcast-abilities": {
        "url": "https://github.com/achrefelouafi/HandCastAbilityThreeJS",
        "rev": "3431252f7ad88059681d4b9b6484cb7483f7d0d6",
        "root": "src",
        "tree": "0523e8440356ef120aec1ce94b280e6d26b82a3b",
        "licence": "MIT",
        "kind": "link",
    },
    "ashfox": {
        "url": "https://github.com/sigee-min/ashfox",
        "rev": "53bc999e02b92f004700b7802d358ec6119a4037",
        "root": "docs/skills/ashfox",
        "tree": "f72ee6846240accae1c68bebcca05a51bd03d8a5",
        "licence": "MIT",
        "kind": "link",
    },
    "modly-cli": {
        "url": "https://github.com/lightningpixel/modly",
        "rev": "2adc5fce1be39d7b06dac5e606df5d43ea8334eb",
        "root": "tools/modly-cli",
        "tree": "af4ebaf52fbf3c2b9182f847b0699bcb66476f11",
        "licence": "MIT",
        "kind": "link",
    },
    "reference-asset-compiler": {
        "url": "https://github.com/raydeStar/reference-asset-compiler",
        "rev": "53cc8e338dc0b16211b914674d5f72aed7c45fdb",
        "root": "skills/reference-asset-compiler",
        "tree": "aa0406e445603896a12051c8fbb8867eacaffb43",
        "licence": "MIT",
        "kind": "link",
    },
    "meshy-modeling-spec": {
        "url": "https://github.com/meshy-dev/meshy-dcc-core",
        "rev": "85dd20edcfc07102afed167c168e08011ea32ca6",
        "root": "python/meshy_dcc_core/skills/modeling-spec",
        "tree": "6604fa85cad7bcf7158a551d4b926bcebc2cf678",
        "licence": "MIT",
        "kind": "link",
    },
    "anydoc": {
        "url": "https://github.com/firecrawl/anydoc",
        "rev": "6feb6c2aedd69b97fa8af112ffeb187dcf79986e",
        "root": "skills/convert-documents-to-markdown",
        "tree": "8559245000abebb500dfad53ef82fa383448b719",
        "licence": "MIT",
        "kind": "link",
    },
    "botmaker": {
        "url": "https://github.com/techjanitor/botmaker",
        "rev": "93eb3b6d3976b115a372598fa5c02c4f6ab63ed2",
        "root": "skills/autonomous-ai-agents/botmaker",
        "tree": "c1ec95802c5908728c50be0752643a6b324db77d",
        "licence": "MIT",
        "kind": "link",
    },
    "hermes-gameforge": {
        "url": "https://github.com/DECRUX9812/hermes-plugin-gameforge",
        "rev": "ee4a07a7fdf26139ae53ad23156b8b275e99743b",
        "root": "skills",
        "tree": "d089e0c86202f114e4d6d56fc204ca7b5e3fdce4",
        "licence": "MIT",
        "kind": "link",
    },
    "unreal-engine-skills": {
        "url": "https://github.com/EpicGames/unreal-engine-skills-for-claude-code-plugin",
        "rev": "0e27bde2b55c5d3f6948532f4296aaa3654d8f4b",
        "root": "skills",
        "tree": "9fb7d807e5dc97bf30f0e54dbb57901fc2957022",
        "licence": "MIT",
        "kind": "link",
    },
    "notfair-plugin": {
        "url": "https://github.com/nowork-studio/notfair-plugin",
        "rev": "9a489f5120dc3f69cde9d2b2c9e5ce9ed1dc4190",
        "root": "skills",
        "tree": "4241e96ca79f6eb2ce610912c16bf2c1e71e7c33",
        "licence": "MIT",
        "kind": "link",
    },
}
READABLE_SUFFIXES = (".md",)
DEFAULT_DIR = "~/.cache/pawstack/upstream"
OWNER_MARK = "pawstack-upstream-refs"
_GIT_SAFE = ["-c", "core.hooksPath=/dev/null", "-c", "protocol.file.allow=always", "-c", "submodule.recurse=false"]
_GIT_ENV = {"GIT_TERMINAL_PROMPT": "0", "GIT_LFS_SKIP_SMUDGE": "1", "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_CONFIG_GLOBAL": os.devnull, "GIT_ATTR_NOSYSTEM": "1"}


class Unavailable(Exception):
    """The family cannot be served; callers fall back and label it."""


def _family_dir_symlink(base: Path, family: str) -> str | None:
    """A symlinked family directory is refused by every command, not only by status."""
    family_dir = base / family
    if family_dir.is_symlink():
        return f"{family}: family directory {family_dir} is a symlink; refused"
    return None


def _link_slot_state(family_dir: Path, rev: str) -> str:
    """For status: "unfetched" when the slot simply does not exist, "present" when an entry is there to verify, else why not."""
    for path in (family_dir, family_dir / rev):
        if os.path.islink(path):
            return f"cache path {path.name} is a symlink; refused"
        try:
            os.lstat(path)
        except FileNotFoundError:
            return "unfetched"
        except OSError as exc:
            return f"cache path cannot be inspected ({exc.strerror or exc})"
    return "present"


def _git(args: list[str], cwd: Path) -> subprocess.CompletedProcess[str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_") and k != "XDG_CONFIG_HOME"}
    env["HOME"] = os.devnull
    try:
        return subprocess.run(["git", *_GIT_SAFE, *args], cwd=cwd, capture_output=True, text=True,
                              env={**env, **_GIT_ENV})
    except OSError as exc:
        raise Unavailable(f"git is not available ({exc})") from exc


def _check_rel(rel: str, what: str) -> None:
    for flavour in (PurePosixPath(rel), PureWindowsPath(rel)):
        if flavour.anchor or flavour.drive or ".." in flavour.parts:
            raise Unavailable(f"{what}: {rel!r} is not a relative path inside the family root; refused")


def _inside(root: Path, target: Path, rel: str, what: str) -> Path:
    if not target.resolve().is_relative_to(root.resolve()):
        raise Unavailable(f"{what}: {rel!r} is not a relative path inside the family root; refused")
    return target


def _no_symlinks(start: Path, rel: str, what: str) -> Path:
    cur = start
    for part in Path(rel).parts:
        cur = cur / part
        if cur.is_symlink():
            raise Unavailable(f"{what}: {rel} passes through a symlink; refused")
    return cur


def base_dir(arg: str | None) -> Path:
    return Path(arg or os.environ.get("PAWSTACK_UPSTREAM_DIR") or DEFAULT_DIR).expanduser()


def _pin(family: str) -> dict[str, str]:
    if family not in PINS:
        raise Unavailable(f"unknown family {family!r}; known: {', '.join(sorted(PINS))}")
    return PINS[family]


def verified_root(family: str, base: Path) -> Path:
    pin = _pin(family)
    refused = _family_dir_symlink(base, family)
    if refused:
        raise Unavailable(refused)
    checkout = base / family / pin["rev"]
    hint = f"run: upstream_refs.py fetch {family}"
    repair = f"rerun: upstream_refs.py fetch {family}"
    if checkout.is_symlink() or not (checkout / ".git").is_dir():
        raise Unavailable(f"{family}: no checkout at {checkout} ({hint})")
    head = _git(["rev-parse", "HEAD"], checkout)
    if head.returncode != 0 or head.stdout.strip() != pin["rev"]:
        raise Unavailable(f"{family}: checkout is not at pinned commit {pin['rev']}; refused ({repair})")
    tree = _git(["rev-parse", f"HEAD:{pin['root']}"], checkout)
    kind = _git(["cat-file", "-t", f"HEAD:{pin['root']}"], checkout)
    if tree.returncode != 0 or tree.stdout.strip() != pin["tree"] or kind.stdout.strip() != "tree":
        raise Unavailable(f"{family}: {pin['root']} does not match pinned tree {pin['tree']}; refused")
    root = _no_symlinks(checkout, pin["root"], family)
    scope = ["--", pin["root"], "LICENSE*", "NOTICE*"]
    flags = _git(["ls-files", "-v", *scope], checkout)
    if flags.returncode != 0 or any(line[:1].islower() or line[:1] == "S" for line in flags.stdout.splitlines()):
        raise Unavailable(f"{family}: checkout hides changes with index flags; refused ({repair})")
    dirty = _git(["status", "--porcelain", "--ignored", "--untracked-files=all", *scope], checkout)
    if dirty.returncode != 0 or dirty.stdout.strip():
        raise Unavailable(f"{family}: checkout has local changes under {pin['root']} or its licence files; refused ({repair})")
    if not root.is_dir():
        raise Unavailable(f"{family}: {pin['root']} is not checked out; refused")
    return root


def guidance_path(family: str, rel: str, base: Path) -> Path:
    if not rel:
        raise Unavailable(f"{family}: {rel!r} is not a relative path inside the family root; refused")
    _check_rel(rel, family)
    root = verified_root(family, base)
    target = root / rel
    if not target.name.endswith(READABLE_SUFFIXES):
        raise Unavailable(f"{family}: {rel} is not Markdown guidance; launchers, scripts and binaries are never served")
    _no_symlinks(root, rel, family)
    if not target.is_file():
        raise Unavailable(f"{family}: {rel} is not in the pinned tree")
    return _inside(root, target, rel, family).resolve()


def list_guidance(family: str, sub: str, base: Path) -> list[str]:
    if sub:
        _check_rel(sub, family)
    root = verified_root(family, base)
    start = _inside(root, _no_symlinks(root, sub, family), sub, family) if sub else root
    if not start.is_dir():
        raise Unavailable(f"{family}: {sub!r} is not a directory in the pinned tree")
    return sorted(p.relative_to(root).as_posix() for p in start.rglob("*")
                  if p.is_file() and not p.is_symlink() and p.name.endswith(READABLE_SUFFIXES))


def fetch(family: str, base: Path) -> Path:
    pin = _pin(family)
    refused = _family_dir_symlink(base, family)
    if refused:
        raise Unavailable(refused)
    dest = base / family / pin["rev"]
    stale = None
    if dest.exists() or dest.is_symlink():
        try:
            return verified_root(family, base)
        except Unavailable as exc:
            if dest.is_symlink() or not (dest / ".git" / OWNER_MARK).is_file():
                raise Unavailable(f"{family}: {dest} was not created by upstream_refs.py fetch; "
                                  f"it is left untouched, move it aside to refetch") from exc
            stale = exc
    try:
        (base / family).mkdir(parents=True, exist_ok=True)
        tmp = Path(tempfile.mkdtemp(prefix=f".tmp-{pin['rev']}-", dir=base / family))
    except OSError as exc:
        raise Unavailable(f"{family}: cannot create cache directory under {base} ({exc})") from exc
    try:
        for step in (["init", "-q"],
                     ["sparse-checkout", "set", "--no-cone", f"/{pin['root']}/", "/LICENSE*", "/NOTICE*"],
                     ["fetch", "-q", "--depth", "1", "--no-tags", "--filter=blob:none", pin["url"], pin["rev"]],
                     ["checkout", "-q", "--detach", pin["rev"]]):
            res = _git(step, tmp)
            if res.returncode != 0:
                last = (res.stderr.strip().splitlines() or [""])[-1]
                raise Unavailable(f"{family}: git {step[0]} failed (offline or unavailable?): {last}")
        (tmp / ".git" / OWNER_MARK).write_text(f"{family} {pin['rev']}\n", encoding="utf-8")
        try:
            if stale is not None:
                kept = dest.with_name(f"{dest.name}.replaced-{int(time.time())}-{os.getpid()}")
                os.replace(dest, kept)
                print(f"{family}: kept the unverified checkout at {kept} ({stale})", file=sys.stderr)
            os.replace(tmp, dest)
        except OSError as exc:
            raise Unavailable(f"{family}: could not place checkout at {dest} ({exc})") from exc
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    try:
        return verified_root(family, base)
    except Unavailable:
        shutil.rmtree(dest, ignore_errors=True)
        raise


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dir", default=None, help=f"checkout base (default: $PAWSTACK_UPSTREAM_DIR or {DEFAULT_DIR})")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("status")
    f = sub.add_parser("fetch"); f.add_argument("family")
    p = sub.add_parser("path"); p.add_argument("family"); p.add_argument("file")
    ls = sub.add_parser("list"); ls.add_argument("family"); ls.add_argument("subdir", nargs="?", default="")
    a = ap.parse_args(argv)
    base = base_dir(a.dir)
    try:
        if a.cmd == "status":
            bad = 0
            for fam, pin in PINS.items():
                if pin.get("kind") == "link":
                    state = _link_slot_state(base / fam, pin["rev"])
                    if state == "unfetched":
                        print(f"{fam}: link, not fetched {pin['url']}@{pin['rev']} ({pin['licence']})")
                        continue
                    if state != "present":
                        bad += 1
                        print(f"{fam}: UNAVAILABLE - {state}")
                        continue
                try:
                    verified_root(fam, base)
                    print(f"{fam}: verified {pin['url']}@{pin['rev']} ({pin['licence']})")
                except Unavailable as exc:
                    bad += 1
                    print(f"{fam}: UNAVAILABLE - {exc}")
            return 1 if bad else 0
        if a.cmd == "fetch":
            for fam in (sorted(f for f, p in PINS.items() if p.get("kind") != "link") if a.family == "all" else [a.family]):
                root = fetch(fam, base)
                notices = sorted(p.name for p in (base / fam / PINS[fam]["rev"]).glob("*") if p.name.startswith(("LICENSE", "NOTICE")))
                print(f"{fam}: verified {PINS[fam]['url']}@{PINS[fam]['rev']} at {root} ({PINS[fam]['licence']}; read {', '.join(notices) or 'the upstream licence'} in the checkout)")
            return 0
        if a.cmd == "path":
            print(guidance_path(a.family, a.file, base))
            return 0
        print("\n".join(list_guidance(a.family, a.subdir, base)))
        return 0
    except Unavailable as exc:
        print(f"UNAVAILABLE: {exc}. Use the skill's fallback and label it unverified.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
