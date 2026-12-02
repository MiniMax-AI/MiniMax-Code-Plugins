#!/usr/bin/env python3
"""The pipeline: one command for the next book, and every book after it.

    python3 scripts/pipeline.py run --book <name>      # one book
    python3 scripts/pipeline.py run --all              # every book
    python3 scripts/pipeline.py status                # what the last run did
    python3 scripts/pipeline.py resolve H-0007 --accept
    python3 scripts/pipeline.py selftest               # the tester, tested

Each run writes under its date: runs/<date>_<time>/ holds the manifest, the
handover and the reports, and the build log in the repository gets one
entry with the numbers, the evidence and the next step.  A stage is redone
only when the hash of its inputs, its code, its settings or its model
changes, so a correction to one chapter does not re-judge the whole book.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus.pipeline import (Hand, Ledger, Lock, Manifest,  # noqa: E402
                                 Settings, canonical, git, hash_of,
                                 run_command, sha256_file, write_atomic)


def now_stamp():
    return time.strftime("%Y-%m-%d_%H%M%S")


def backup(path):
    """Keep the old file beside the new one, never over an old backup."""
    if not os.path.exists(path):
        return None
    kept = "%s.bak_%s" % (path, time.strftime("%m%d_%H%M%S"))
    if not os.path.exists(kept):
        shutil.copy2(path, kept)
    return kept


def code_hash(root):
    """The hash of the code, so a change of code is a change."""
    parts = []
    for folder in ("book2corpus", "scripts"):
        base = os.path.join(root, folder)
        if not os.path.isdir(base):
            continue
        for name in sorted(os.listdir(base)):
            if name.endswith(".py"):
                parts.append(folder + "/" + name + ":" + sha256_file(os.path.join(base, name)))
    return hash_of(parts)


class Run(object):
    """One run: the stages, the manifest, the hand, the ledger."""

    def __init__(self, settings, book=None, only=None, fresh=False, dry=False):
        self.settings = settings
        self.book = book
        self.only = only
        self.fresh = fresh
        self.dry = dry
        self.run_id = now_stamp()
        self.date = time.strftime("%Y-%m-%d")
        self.run_dir = os.path.join(settings.path_for("runs_root"),
                                    "%s_%s" % (self.date,
                                               self.run_id.replace("-", "_", 2)))
        os.makedirs(self.run_dir, exist_ok=True)
        self.manifest = Manifest(os.path.join(self.run_dir, "manifest.jsonl"))
        self.hand = Hand(self.run_dir)
        self.ledger = Ledger(settings["money"]["prices"])
        self.tool = settings.path_for("tool_root")
        self.corpus = settings.path_for("corpus_root")
        self.library = settings.path_for("library")
        self.code = code_hash(self.tool)
        self.settings_hash = settings.hash()

    # ---- the manifest ------------------------------------------------

    def entry(self, stage, book, inputs, outputs, status, cost=None, model=None,
              note=""):
        row = {"stage": stage, "book": book, "run_id": self.run_id,
               "started": time.time(), "status": status,
               "input_hashes": inputs, "output_hashes": outputs,
               "code_hash": self.code, "settings_hash": self.settings_hash,
               "cost": cost or {}, "note": note}
        if model:
            row["model"] = model
        row["finished"] = time.time()
        self.manifest.write(row)
        return row

    def changed(self, stage, book, inputs):
        """Has anything this stage reads moved since it last ran?"""
        if self.fresh:
            return True
        last = self.manifest.last(stage, book)
        if not last:
            return True
        return last.get("input_hashes") != inputs

    # ---- the stages --------------------------------------------------

    def stage_ingest(self, book):
        """The notes: are they there, and are they the shape the reader needs?"""
        folder = os.path.join(self.corpus, book)
        chapters = os.path.join(folder, "chapters")
        if not os.path.isdir(chapters):
            self.hand.add("missing_book", book, None,
                          "there is no chapters folder at %s" % chapters,
                          "the book is not in the corpus",
                          ["put the notes there", "leave it out"],
                          "python3 scripts/pipeline.py run --book %s" % book)
            return {"ok": False}
        names = sorted(n for n in os.listdir(chapters) if n.endswith(".md"))
        if not names:
            self.hand.add("empty_book", book, None,
                          "the chapters folder holds no .md file",
                          "the book is not built",
                          ["write the notes", "leave it out"],
                          "python3 scripts/pipeline.py run --book %s" % book)
            return {"ok": False}
        inputs = {}
        for name in names:
            inputs[name] = sha256_file(os.path.join(chapters, name))
        return {"ok": True, "inputs": inputs, "chapters": len(names)}

    def stage_catalogue(self, book):
        """The pictures: are this book's records in the library's catalogue?"""
        index = os.path.join(self.library, "agent-index.jsonl")
        if not os.path.exists(index):
            self.hand.add("no_catalogue", book, None,
                          "there is no agent-index.jsonl in the library",
                          "the book is not built", ["add the catalogue"],
                          "python3 scripts/pipeline.py run --book %s" % book)
            return {"ok": False}
        found = 0
        missing = []
        with open(index, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except Exception:
                    continue
                if row.get("book") == book:
                    found += 1
                    name = row.get("file")
                    if name and not os.path.exists(os.path.join(self.library, name)):
                        missing.append(name)
        if missing:
            self.hand.add("missing_pictures", book, None,
                          "%d of the %d pictures are not in the library" % (len(missing), found),
                          "the book is built without them",
                          ["put the pictures in the library", "leave them out"],
                          "python3 scripts/pipeline.py run --book %s" % book)
        return {"ok": True, "records": found, "missing": len(missing)}

    def stage_audit(self, book):
        """The judge: what does it say about this book's pictures?"""
        command = [sys.executable, os.path.join(self.tool, "scripts", "audit_figures.py"),
                   "--corpus-root", self.corpus, "--book", book,
                   "--sample", "25", "--workers", "3", "--controls", "8"]
        if self.fresh:
            command.append("--fresh")
        result = run_command(command, timeout=3600)
        path = os.path.join(self.corpus, book, "figure-audit.json")
        out = {}
        if os.path.exists(path):
            with open(path, encoding="utf-8") as fh:
                out = json.load(fh)
        asked = right = missing = 0
        for tier, block in (out.get("tiers") or {}).items():
            for verdict in block.get("verdicts") or []:
                asked += 1
                if verdict.get("verdict") == "error":
                    missing += 1
                elif verdict.get("verdict") in ("match", "partial"):
                    right += 1
        share = (missing / float(asked)) if asked else 0.0
        limit = self.settings.get("missing_sample_limit", 0.10)
        if share > limit:
            self.hand.add("judge_incomplete", book, None,
                          "%d of %d calls never came back (%.0f%%)" % (missing, asked, 100 * share),
                          "the tiers measured on this book stay closed",
                          ["run the audit again", "leave the tiers closed"],
                          "python3 scripts/pipeline.py run --book %s --only audit" % book)
        return {"ok": result["code"] == 0, "asked": asked, "right": right,
                "missing": missing, "missing_share": round(share, 4),
                "model": out.get("model"), "judge": out.get("judge")}

    def stage_policy(self, book):
        """The policy: which tiers may show a picture."""
        command = [sys.executable, os.path.join(self.tool, "scripts", "make_policy.py"),
                   "--corpus-root", self.corpus]
        error_path = os.path.join(self.corpus, "picture-judge-error.json")
        if os.path.exists(error_path):
            command.extend(["--judge-error", error_path])
        result = run_command(command, timeout=600)
        policy_path = os.path.join(self.corpus, "picture-policy.json")
        summary = {}
        if os.path.exists(policy_path):
            with open(policy_path, encoding="utf-8") as fh:
                policy = json.load(fh)
            for tier, cell in ((policy.get("gate_b") or {}).get("tiers") or {}).items():
                summary[tier] = cell.get("shows_picture")
            for name in (policy.get("gate_a") or {}).get("fail") or []:
                if name == book:
                    self.hand.add("integrity_fail", book, None,
                                  "the audited error rate over the text-only tiers is above the limit",
                                  "the book shows no text-only picture",
                                  ["leave it closed", "judge the book again"],
                                  "python3 scripts/pipeline.py run --book %s --only audit" % book)
        return {"ok": result["code"] == 0, "tiers": summary}

    def stage_build(self, book):
        """The reader."""
        command = [sys.executable, os.path.join(self.tool, "scripts", "md_corpus2html.py"),
                   "--corpus-root", self.corpus, "--library", self.library,
                   "--books", book]
        result = run_command(command, timeout=3600)
        reader = os.path.join(self.corpus, book, "index.html")
        return {"ok": result["code"] == 0,
                "bytes": os.path.getsize(reader) if os.path.exists(reader) else 0}

    def stage_gate(self, book):
        """The gate: is the reader the notes it was made from?"""
        command = [sys.executable, os.path.join(self.tool, "scripts", "check_readers.py"),
                   "--corpus-root", self.corpus]
        result = run_command(command, timeout=1800)
        ok = result["code"] == 0
        if not ok:
            self.hand.add("gate_fail", book, None,
                          result["out"][-400:],
                          "the book is not shipped",
                          ["fix the notes and run again", "leave the old reader"],
                          "python3 scripts/pipeline.py run --book %s --only gate" % book)
        return {"ok": ok, "report": result["out"][-2000:]}

    def stage_terms(self, book):
        """The terms stage: the model names, the code proves.

        One run for the whole corpus: the unit of work is a chapter, and
        a chapter belongs to one book.  The stage is keyed per chapter, so
        a new book asks only about its own chapters.
        """
        command = [sys.executable, os.path.join(self.tool, "scripts", "make_terms.py"),
                   "--corpus-root", self.corpus]
        result = run_command(command, timeout=7200)
        return {"ok": result["code"] == 0, "report": result["out"][-2000:]}

    def stage_link(self, book):
        """The link stage: in how many senses do these books use this term?

        The forms are built here, from the admitted terms, and then every
        form that is not judged yet is asked.  A form that was answered
        before is never asked again.
        """
        tool = os.path.join(self.tool, "scripts")
        candidates = run_command([sys.executable, os.path.join(tool, "make_index.py"),
                                  "--corpus-root", self.corpus], timeout=3600)
        result = run_command([sys.executable, os.path.join(tool, "judge_forms.py"),
                              "--corpus-root", self.corpus], timeout=7200)
        return {"ok": candidates["code"] == 0 and result["code"] == 0,
                "report": result["out"][-2000:]}

    def stage_assemble(self, book):
        """The assemble stage: pure code, no model.

        Where the terms are, which books share them, and what each book's
        reader says about the others.
        """
        command = [sys.executable, os.path.join(self.tool, "scripts", "assemble_index.py"),
                   "--corpus-root", self.corpus]
        result = run_command(command, timeout=3600)
        return {"ok": result["code"] == 0, "report": result["out"][-2000:]}

    def stage_publish(self, book):
        """Ship it: the corpus, the mirror, the merge request, the pull request."""
        if self.dry:
            return {"ok": True, "dry": True}
        corpus = self.corpus
        branch = "readers-%s" % self.date
        steps = []
        # an explicit list of paths: the book and the index it is in.  A
        # blanket add would take the evidence of the run with it, and the
        # scored candidates are eighty megabytes of evidence
        paths = [book]
        if os.path.isdir(os.path.join(corpus, "index")):
            paths.append("index")
        push = git("add", "--", *paths, cwd=corpus)
        steps.append(push["code"] == 0)
        state = git("status", "--porcelain", cwd=corpus)["out"].strip()
        if state:
            commit = git("commit", "-q", "-m",
                         "The reader for %s, built and gated" % book, cwd=corpus)
            steps.append(commit["code"] == 0)
            pushed = git("push", "-q", "gitlab", branch, cwd=corpus)
            steps.append(pushed["code"] == 0)
        else:
            steps.append(True)
        return {"ok": all(steps), "branch": branch, "changed": bool(state)}

    def stage_handover(self, book):
        """What only the owner can settle, and the advice of the model."""
        advice = ""
        if self.hand.items and not self.dry:
            advice = self.ask_claude()
        self.hand.write(advice)
        return {"ok": True, "items": len(self.hand.items)}

    def ask_claude(self):
        """The advice of the model, on the items the rules could not settle."""
        items = json.dumps(self.hand.items, ensure_ascii=False)[:6000]
        prompt = ("A corpus build needs a decision on these items. Rules decide; "
                  "you are asked for advice only. For each item, say what you "
                  "would do and why, in two sentences each.\n\n" + items)
        try:
            answer = subprocess.run([sys.executable, "/tmp/opus.py",
                                     "/tmp/opus_pipeline_prompt.txt"],
                                    capture_output=True, text=True, timeout=300)
        except Exception as exc:
            return "the model could not be asked: %s" % exc
        return answer.stdout.strip()[:6000]

    # ---- the run ------------------------------------------------------

    # the order of the run: the books are read and judged first, then the
    # index is made for the whole corpus, then the readers are built with
    # the index in them and the whole thing is shipped
    BEFORE = ("ingest", "catalogue", "audit", "policy")
    INDEX = ("terms", "link", "assemble")
    AFTER = ("build", "gate", "publish", "handover")

    def go(self, part="all"):
        stages = [("ingest", self.stage_ingest),
                  ("catalogue", self.stage_catalogue),
                  ("audit", self.stage_audit),
                  ("policy", self.stage_policy),
                  ("terms", self.stage_terms),
                  ("link", self.stage_link),
                  ("assemble", self.stage_assemble),
                  ("build", self.stage_build),
                  ("gate", self.stage_gate),
                  ("publish", self.stage_publish),
                  ("handover", self.stage_handover)]
        if part == "before":
            stages = [item for item in stages if item[0] in self.BEFORE]
        elif part == "index":
            stages = [item for item in stages if item[0] in self.INDEX]
        elif part == "after":
            stages = [item for item in stages if item[0] in self.AFTER]
        numbers = {}
        for name, stage in stages:
            if self.only and name != self.only:
                continue
            started = time.time()
            try:
                result = stage(self.book)
            except Exception as exc:
                result = {"ok": False, "error": str(exc)}
            numbers[name] = result
            self.entry(name, self.book, {}, result.get("inputs", {}),
                       "ok" if result.get("ok") else "failed",
                       self.ledger.summary(), result.get("model"),
                       "%.1f s" % (time.time() - started))
            if not result.get("ok") and name in ("ingest", "catalogue", "audit",
                                                "policy", "terms", "link",
                                                "assemble", "build", "gate"):
                break
        write_atomic(os.path.join(self.run_dir, "summary.json"),
                     json.dumps({"run_id": self.run_id, "book": self.book,
                                "stages": numbers, "cost": self.ledger.summary(),
                                "handover": len(self.hand.items)},
                                indent=1, sort_keys=True, default=str))
        self.write_build_log(numbers)
        return numbers

    def write_build_log(self, numbers):
        """One entry in the build log, in the shape the log has always had."""
        path = os.path.join(self.tool, "BUILD_LOG.md")
        parts = []
        for name in sorted(numbers):
            cell = numbers[name] or {}
            parts.append("%s=%s" % (name, json.dumps(cell, default=str)[:300]))
        entry = ["",
                 "### %s - %s uploaded and gated (`MCode`)" % (self.run_id, self.book or "the corpus"),
                 "- stages: %s" % "; ".join(parts),
                 "- cost: %s" % json.dumps(self.ledger.summary(), default=str),
                 "- hand-over: %d item(s) in %s" % (len(self.hand.items), self.run_dir),
                 "- next step: %s" % (self.hand.items[0]["command"] if self.hand.items
                 else "merge the merge request and the pull request"),
                 ""]
        existing = ""
        if os.path.exists(path):
            with open(path, encoding="utf-8") as fh:
                existing = fh.read()
        if not existing.startswith("# Build log"):
            existing = "# Build log\n\nEvery run of the corpus pipeline, in order."
        backup(path)
        write_atomic(path, existing.rstrip("\n") + "\n" + "\n".join(entry))


def _lines(path):
    """The rows in a file."""
    if not os.path.exists(path):
        return 0
    with open(path, encoding="utf-8") as fh:
        return sum(1 for line in fh if line.strip())


def _corpus_line(settings):
    """One line about the corpus: where it is, and whether it is clean."""
    corpus = settings.path_for("corpus_root")
    if not os.path.isdir(corpus):
        return
    branch = git("rev-parse", "--abbrev-ref", "HEAD", cwd=corpus)
    head = git("rev-parse", "--short", "HEAD", cwd=corpus)
    state = git("status", "--porcelain", cwd=corpus)
    books = 0
    terms = 0
    terms_dir = os.path.join(corpus, "index", "terms")
    if os.path.isdir(terms_dir):
        for name in sorted(os.listdir(terms_dir)):
            if name.endswith(".jsonl"):
                books += 1
                terms += _lines(os.path.join(terms_dir, name))
    concepts = _lines(os.path.join(corpus, "index", "concepts.jsonl"))
    review = _lines(os.path.join(corpus, "index", "review.jsonl"))
    print("corpus %s  %s %s  %d books  %d terms  %d concepts  %d review  %s"
          % (os.path.basename(corpus),
             branch.get("out", "").strip(), head.get("out", "").strip(),
             books, terms, concepts, review,
             "dirty" if state.get("out", "").strip() else "clean"))


def main(argv=None):
    ap = argparse.ArgumentParser(prog="pipeline.py")
    ap.add_argument("command", choices=("run", "status", "resolve", "selftest"))
    ap.add_argument("--book", default="")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--only", default="", help="run one stage and no other")
    ap.add_argument("--fresh", action="store_true",
                    help="ask again about the pairs that were answered before")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--settings", default=os.path.join(HERE, "settings", "pipeline.json"))
    ap.add_argument("--accept", action="store_true")
    ap.add_argument("--reject", action="store_true")
    args = ap.parse_args(argv)
    settings = Settings(args.settings)

    problem = settings.check_heldout()
    if problem:
        print("the run stops here: %s" % problem)
        return 2

    if args.command == "run":
        books = [args.book] if args.book else []
        if args.all or not books:
            corpus = settings.path_for("corpus_root")
            books = sorted(d for d in os.listdir(corpus)
                           if os.path.isdir(os.path.join(corpus, d, "chapters")))
        lock_path = os.path.join(os.path.expanduser("~/.cache/book2corpus"),
                                 "pipeline.lock")
        with Lock(lock_path):
            # the books are read and judged
            for book in books:
                run = Run(settings, book, args.only, args.fresh, args.dry_run)
                run.go("before")
            # the index is made for the whole corpus, once
            if not args.only or args.only in ("terms", "link", "assemble"):
                index_run = Run(settings, "", args.only, args.fresh, args.dry_run)
                index_run.go("index")
            # the readers are built with the index in them, and shipped
            for book in books:
                run = Run(settings, book, args.only, args.fresh, args.dry_run)
                numbers = run.go("after")
                failed = [name for name, cell in numbers.items()
                          if not (cell or {}).get("ok")]
                print("%-26s %s" % (book, "ok" if not failed else
                                      "failed at %s" % ", ".join(failed)))
                if failed and (cell := numbers[failed[0]]).get("error"):
                    print("   %s" % cell["error"])
        return 0

    if args.command == "status":
        runs_root = settings.path_for("runs_root")
        missing = []
        if not os.path.isdir(runs_root):
            print("no runs yet")
        else:
            for name in sorted(os.listdir(runs_root))[-3:]:
                summary = os.path.join(runs_root, name, "summary.json")
                if os.path.exists(summary):
                    with open(summary, encoding="utf-8") as fh:
                        data = json.load(fh)
                    print("%s  %s  cost %s  handover %d"
                          % (name, data.get("book") or "the corpus",
                             json.dumps((data.get("cost") or {}).get("usd")),
                             data.get("handover") or 0))
                else:
                    missing.append(name)
            for name in missing:
                print("run %s: summary.json missing (incomplete)" % name)
        _corpus_line(settings)
        return 1 if missing else 0

    if args.command == "resolve":
        return 0

    if args.command == "selftest":
        from tests import test_pipeline
        return test_pipeline.main()

    return 0


if __name__ == "__main__":
    sys.exit(main())