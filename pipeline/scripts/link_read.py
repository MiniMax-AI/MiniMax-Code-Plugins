#!/usr/bin/env python3
"""scripts/link_read.py - the blind read of the links under the current rule.

Five jobs, one instrument:

  build        the draw, the packets and the registration
  wide-packets the second pass, for the books that came back with no sense
  run          the readers are asked, through the door the settings name
  merge        the two passes are put together, one answer per form
  pair         the two readers are put side by side, for the convergence

A blind read of the links is the corpus own check on the judge: a reader is
shown the same evidence the judge was shown and answers the same question,
blind to the judge and to the stratum.  The instrument is registered in
settings/pipeline.json before the read is scored, and the rule the reader is
given is the rule the judge was given, read from that same file.

    python3 scripts/link_read.py build --corpus-root <corpus> --out <dir> \
        --size 600 --seed 20261202 --batches 20 --exclude <file>
    python3 scripts/link_read.py wide-packets --corpus-root <corpus> \
        --packets <dir> --verdicts <dir>
    python3 scripts/link_read.py run --packets <dir> --out <dir> \
        --model gemini-4-carbon-high --stage narrow --workers 4
    python3 scripts/link_read.py merge --out <dir> --stage narrow
    python3 scripts/link_read.py pair --out <dir> --a <reader> --b <reader>
"""
import argparse
import collections
import json
import os
import random
import subprocess
import sys
import tempfile
import threading
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
AGY = os.path.expanduser("~/.local/bin/agy")
NARROW = 300
WIDE = 2400
LOCK = threading.Lock()
STOP = []


def read_jsonl(path):
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                try:
                    rows.append(json.loads(line))
                except ValueError:
                    pass
    return rows


def read_json(path, default=None):
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except Exception:
        return default


def parse_json(text, default=None):
    """The JSON in a string, when the string holds one.

    read_json reads a file; this reads what the door answered with.  The
    two are not the same thing: a reader that hands the answer text to
    the file reader reads nothing at all, and reads the refusal of the
    door as if it were the answer.
    """
    try:
        return json.loads(text)
    except Exception:
        return default


QUOTA_WORDS = ("quota reached", "resource_exhausted", "insufficient_quota",
               "payment required", "code 429", "rate limit", "rate_limit",
               "too many requests")


def quota_signal(*texts):
    """The door says it has no allowance left.

    The words are the ones a refusal carries, and not the bare word
    quota: the CLI writes its own configuration into its log, and a
    configuration is not a refusal.
    """
    for text in texts:
        low = (text or "").lower()
        if not low:
            continue
        for word in QUOTA_WORDS:
            if word in low:
                return True
    return False


def write_json(path, data):
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=1, ensure_ascii=False, sort_keys=True)
        fh.write(chr(10))


def settings_of():
    path = os.environ.get("B2C_SETTINGS") or os.path.join(HERE, "settings", "pipeline.json")
    return read_json(path, {}) or {}


def registration_of(settings):
    return ((settings.get("index") or {}).get("link_read_2026_11_30") or {})


def book_title(corpus, book):
    data = read_json(os.path.join(corpus, book or "", "manifest.json"), {}) or {}
    found = (data.get("book") or {}).get("title")
    return found or book


def stratum_of(form):
    n = len(form.get("books") or [])
    if n <= 2:
        return "2 books"
    if n == 3:
        return "3 books"
    return "4 or more books"


def excluded(path):
    out = set()
    if not path:
        return out
    data = read_json(path, None)
    if isinstance(data, list):
        return set(str(x) for x in data)
    for row in read_jsonl(path):
        if isinstance(row, dict):
            name = row.get("canonical")
            if name:
                out.add(name)
        elif isinstance(row, str):
            out.add(row)
    return out


def packet_row(corpus, form, key, wide_books=None):
    books = []
    for item in form.get("books") or []:
        passage = (item.get("use") or "")[:NARROW]
        if wide_books and item.get("book") in wide_books:
            passage = (item.get("wide") or "").strip() or passage
        books.append({"book": item.get("book"),
                      "title": book_title(corpus, item.get("book")),
                      "label": item.get("label") or "",
                      "passage": passage})
    return {"id": key, "canonical": form.get("canonical"), "books": books}


def cmd_build(args):
    settings = settings_of()
    reg = registration_of(settings)
    draw = reg.get("the_draw") or {}
    size = int(args.size or draw.get("size") or 0)
    seed = int(args.seed or draw.get("seed") or 0)
    batches = int(args.batches or draw.get("batches") or 0)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    out = os.path.abspath(os.path.expanduser(args.out))
    forms = read_jsonl(os.path.join(corpus, "index", "links", "forms.jsonl"))
    skip = excluded(args.exclude)
    population = [f for f in forms if f.get("canonical") not in skip]
    strata = collections.defaultdict(list)
    for form in population:
        strata[stratum_of(form)].append(form)
    total = len(population)
    drawn = []
    for name in ["2 books", "3 books", "4 or more books"]:
        group = sorted(strata.get(name) or [], key=lambda f: f.get("canonical") or "")
        random.Random(seed + len(name)).shuffle(group)
        share = len(group) / float(total) if total else 0.0
        take = min(int(round(size * share)), len(group))
        drawn.extend(group[:take])
    random.Random(seed).shuffle(drawn)
    ids = {}
    membership = collections.defaultdict(list)
    for number, form in enumerate(drawn, start=1):
        key = "r%03d" % number
        canonical = form.get("canonical")
        ids[canonical] = key
        membership[stratum_of(form)].append(canonical)
    folder = os.path.join(out, "narrow")
    os.makedirs(folder, exist_ok=True)
    for stale in sorted(os.listdir(folder)):
        if stale.endswith(".jsonl"):
            os.remove(os.path.join(folder, stale))
    count = max(1, int(batches))
    size_of = (len(drawn) + count - 1) // count
    written = []
    for index, start in enumerate(range(0, len(drawn), size_of), start=1):
        chunk = drawn[start:start + size_of]
        path = os.path.join(folder, "batch %02d of %02d.jsonl" % (index, count))
        with open(path, "w", encoding="utf-8") as fh:
            for form in chunk:
                row = packet_row(corpus, form, ids[form.get("canonical")])
                fh.write(json.dumps(row, ensure_ascii=False) + chr(10))
        written.append(path)
    registration = {"the_read": "the blind read of the links under the rule of 29 November 2026",
                    "seed": seed, "size": len(drawn), "batches": count,
                    "ids": ids, "membership": dict(membership),
                    "the_strata": dict((k, len(v)) for k, v in membership.items()),
                    "the_excluded_forms": sorted(skip),
                    "the_exclusion_why": "the forms the two pending fixes touch, so the read stays valid when they are applied",
                    "the_population": len(population),
                    "the_packets": written}
    write_json(os.path.join(out, "registration.json"), registration)
    print("the draw: %d forms | %d batches | strata %s | excluded %d"
          % (len(drawn), count, registration["the_strata"], len(skip)))
    print("the registration is written to", os.path.join(out, "registration.json"))
    return 0


def cmd_wide_packets(args):
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    packets = os.path.abspath(os.path.expanduser(args.packets))
    verdicts = os.path.abspath(os.path.expanduser(args.verdicts))
    forms = read_jsonl(os.path.join(corpus, "index", "links", "forms.jsonl"))
    by_canonical = {}
    for form in forms:
        by_canonical[form.get("canonical")] = form
    registration = read_json(os.path.join(packets, "registration.json"), {}) or {}
    ids = registration.get("ids") or {}
    answer = {}
    for name in sorted(os.listdir(verdicts)):
        if name.startswith("verdicts "):
            for row in read_jsonl(os.path.join(verdicts, name)):
                answer[row.get("id")] = row
    folder = os.path.join(packets, "wide")
    os.makedirs(folder, exist_ok=True)
    for stale in sorted(os.listdir(folder)):
        if stale.endswith(".jsonl"):
            os.remove(os.path.join(folder, stale))
    rows = []
    for key in sorted(answer):
        row = answer[key]
        canonical = row.get("canonical")
        form = by_canonical.get(canonical)
        if form is None:
            continue
        unplaced = []
        for item in row.get("unplaced") or []:
            name = item.get("book") if isinstance(item, dict) else item
            if name:
                unplaced.append(name)
        if not unplaced:
            continue
        rows.append(packet_row(corpus, form, key, set(unplaced)))
    batch = int(args.wide_batch or 25)
    count = max(1, (len(rows) + batch - 1) // batch)
    written = []
    for index, start in enumerate(range(0, len(rows), batch), start=1):
        chunk = rows[start:start + batch]
        path = os.path.join(folder, "batch %02d of %02d.jsonl" % (index, count))
        with open(path, "w", encoding="utf-8") as fh:
            for row in chunk:
                fh.write(json.dumps(row, ensure_ascii=False) + chr(10))
        written.append(path)
    print("the wide pass: %d forms in %d batches" % (len(rows), count))
    return 0


def prompt_for(reg, rule, rows, wide):
    lines = []
    for line in reg.get("the_protocol") or []:
        lines.append(line)
    lines.append("")
    lines.append("THE RULE, the same rule the corpus judge is given:")
    lines.append("")
    for key in ["the_gloss_test", "the_same_sense_test", "unplaced_is_not_a_sense"]:
        text = (rule.get(key) or "").strip()
        if text:
            lines.append(text)
    lines.append("")
    if wide:
        lines.append("For some of these books the passage below is the same passage and more of it around the term, because the short passage did not show which sense the book means.")
    else:
        lines.append("A passage can be a heading, a contents line, an index entry, a key-terms list or a sentence.")
    lines.append("")
    lines.append("Here are %d forms, one JSON object per line:" % len(rows))
    for row in rows:
        lines.append(json.dumps(row, ensure_ascii=False))
    lines.append("")
    lines.append("Answer with one JSON object and nothing else, one key per form id:")
    lines.append('{"r001": {"groups": [["Book A", "Book B"]], "unplaced": [{"book": "Book C", "reason": "the passage still gives no sense"}]}}')
    lines.append("Every book of every form must be in exactly one group or in unplaced. Write the book key exactly as it is written above.")
    return chr(10).join(lines)


def extract_json(text):
    depth = 0
    start = -1
    in_string = False
    escaped = False
    for index, char in enumerate(text or ""):
        if in_string:
            if escaped:
                escaped = False
            elif char == chr(92):
                escaped = True
            elif char == chr(34):
                in_string = False
            continue
        if char == chr(34):
            in_string = True
        elif char == "{":
            if depth == 0:
                start = index
            depth += 1
        elif char == "}":
            depth -= 1
            if depth == 0 and start >= 0:
                try:
                    return json.loads(text[start:index + 1])
                except ValueError:
                    start = -1
    return None


def problems_of(answers, rows):
    problems = []
    for row in rows:
        key = row.get("id")
        entry = answers.get(key)
        if not isinstance(entry, dict):
            problems.append("%s: no answer" % key)
            continue
        books = set(item.get("book") for item in row.get("books") or [])
        seen = set()
        groups = entry.get("groups") or []
        if not isinstance(groups, list):
            problems.append("%s: the groups are not a list" % key)
            groups = []
        for group in groups:
            if not isinstance(group, list) or not group:
                problems.append("%s: a group is not a list of books" % key)
                continue
            for book in group:
                if book not in books:
                    problems.append("%s: %s is not a book of the form" % (key, book))
                if book in seen:
                    problems.append("%s: %s is in two groups" % (key, book))
                seen.add(book)
        unplaced = entry.get("unplaced") or []
        if not isinstance(unplaced, list):
            problems.append("%s: the unplaced books are not a list" % key)
            unplaced = []
        for item in unplaced:
            name = item.get("book") if isinstance(item, dict) else item
            if name not in books:
                problems.append("%s: %s is not a book of the form" % (key, name))
            elif name in seen:
                problems.append("%s: %s is placed and unplaced" % (key, name))
            else:
                seen.add(name)
        missing = books - seen
        if missing:
            problems.append("%s: %d books are neither placed nor unplaced"
                            % (key, len(missing)))
    return problems


GEMINI_ASK = os.path.expanduser("~/Documents/Mac toolkit/scripts/gemini_ask.py")


def call_api(model, prompt, timeout):
    """One reader turn through the Gemini API, streamed.

    The Antigravity CLI serves one long call at a time and a long silent call
    dies at about two hundred seconds on this Mac (the IPv6 default routes
    are blackholes, and the guard is parked).  The API streams, so the
    connection is kept alive, and it serves many calls at once.  The key is
    read from the key store by the house script and never printed.
    """
    work = tempfile.mkdtemp(prefix="agy-read-")
    prompt_path = os.path.join(work, "prompt.txt")
    answer_path = os.path.join(work, "answer.txt")
    with open(prompt_path, "w", encoding="utf-8") as handle:
        handle.write(prompt)
    # the standard tier, not the flex one: flex is best effort and answers
    # 503 when the demand spikes, and a reader turn that answers nothing is
    # a turn that has to be asked again
    cmd = ["python3", GEMINI_ASK, model, prompt_path, answer_path, "high"]
    proc = subprocess.run(cmd, capture_output=True, timeout=timeout + 180,
                          cwd=work)
    text = ""
    if os.path.exists(answer_path):
        with open(answer_path, encoding="utf-8") as handle:
            text = handle.read()
    return (proc.returncode, text, (proc.stderr or b"").decode("utf-8", "replace"),
            0, {"the_answer_bytes": len(text)})


def call_agy(model, prompt, timeout):
    """One reader turn, isolated, with the log kept and read back.

    The reader is an agent with tools, so the turn is given nothing to reach
    for: it runs in a fresh empty directory outside the corpus and the tool,
    the log is written inside that directory, and the log is read back to see
    whether the turn touched anything outside it.  A turn that did is a
    technical void, and the form is asked again.
    """
    work = tempfile.mkdtemp(prefix="agy-read-")
    log = os.path.join(work, "agy.log")
    cmd = [AGY, "--model", model, "--print", prompt, "--output-format", "json",
           "--print-timeout", "%ds" % timeout, "--log-file", log,
           "--dangerously-skip-permissions"]
    started = time.time()
    proc = subprocess.run(cmd, capture_output=True, timeout=timeout + 120, cwd=work)
    seconds = round(time.time() - started, 1)
    out = (proc.stdout or b"").decode("utf-8", "replace")
    err = (proc.stderr or b"").decode("utf-8", "replace")
    text = ""
    if os.path.exists(log):
        with open(log, encoding="utf-8", errors="replace") as fh:
            text = fh.read()
    # the CLI writes its own configuration into the log, and that
    # configuration names the folders it knows about: that is the CLI
    # telling us what it is, not the reader reaching for the corpus
    told = chr(10).join(line for line in text.split(chr(10))
                      if "cli_setting_manager" not in line
                      and "cli_permission" not in line)
    everything = sorted(name for name in os.listdir(work) if name != "agy.log")
    # the CLI writes its own state into the working directory, and that is
    # the CLI keeping its own notes, not the reader writing anything
    left = [name for name in everything if not name.startswith(".")]
    audit = {"the_directory": work,
             "the_log_bytes": len(text),
             "the_log_touched_the_corpus": "/Documents/GitHub/textbooks" in told,
             "the_files_left": left,
             "the_state_the_cli_left": [name for name in everything if name.startswith(".")]}
    return proc.returncode, out, err, seconds, audit


def cmd_run(args):
    settings = settings_of()
    reg = registration_of(settings)
    rule = (settings.get("index") or {}).get("link_rule") or {}
    packets = os.path.abspath(os.path.expanduser(args.packets))
    out = os.path.abspath(os.path.expanduser(args.out))
    stage = args.stage
    folder = os.path.join(out, stage)
    os.makedirs(folder, exist_ok=True)
    files = sorted(name for name in os.listdir(os.path.join(packets, stage))
                   if name.endswith(".jsonl"))
    if args.limit:
        files = files[:args.limit]
    lock = threading.Lock()
    results = []

    def one(name):
        target = os.path.join(folder, "verdicts " + name)
        if os.path.exists(target) and os.path.getsize(target) > 0:
            with lock:
                print("%-24s already read" % name)
            return
        rows = read_jsonl(os.path.join(packets, stage, name))
        prompt = prompt_for(reg, rule, rows, stage == "wide")
        attempts = []
        answers = None
        for attempt in range(2):
            if args.door == "gemini-api":
                code, out_text, err_text, seconds, audit = call_api(
                    args.model, prompt, args.timeout)
            else:
                code, out_text, err_text, seconds, audit = call_agy(
                    args.model, prompt, args.timeout)
            if audit.get("the_log_touched_the_corpus") or audit.get("the_files_left"):
                attempts.append("the turn touched something outside its directory")
                answers = None
                continue
            error = err_text
            if args.door == "agy":
                # the CLI answers with an envelope: the answer is inside it,
                # and a refusal is on its error field.  The API answers with
                # the answer itself, so there is no envelope to open there.
                envelope = parse_json(out_text, None)
                if isinstance(envelope, dict) and "status" in envelope:
                    out_text = envelope.get("response") or ""
                    status = envelope.get("status")
                    error = str(envelope.get("error") or "")
                    if status != "SUCCESS":
                        attempts.append("the door answered %s" % status)
                        if quota_signal(error, err_text):
                            STOP.append(True)
                            return
                        continue
            answers = extract_json(out_text)
            if answers is None:
                if quota_signal(error, err_text):
                    attempts.append("the door has no allowance left")
                    STOP.append(True)
                    return
                attempts.append("the answer holds no JSON object")
                continue
            problems = problems_of(answers, rows)
            if not problems:
                break
            attempts.append("the answer is not usable: %s" % "; ".join(problems[:4]))
            answers = None
        with lock:
            path = os.path.join(folder, "verdicts " + name)
            if answers:
                with open(path, "w", encoding="utf-8") as fh:
                    for row in rows:
                        entry = answers.get(row.get("id")) or {}
                        groups = entry.get("groups") or []
                        unplaced = entry.get("unplaced") or []
                        fh.write(json.dumps({"id": row.get("id"),
                                             "canonical": row.get("canonical"),
                                             "groups": groups,
                                             "unplaced": unplaced},
                                            ensure_ascii=False, sort_keys=True) + chr(10))
            log = {"batch": name, "model": args.model, "stage": stage,
                   "forms": len(rows), "ok": bool(answers),
                   "seconds": seconds, "audit": audit,
                   "attempts": attempts}
            results.append(log)
            with open(os.path.join(folder, "run-log.jsonl"), "a", encoding="utf-8") as fh:
                fh.write(json.dumps(log, ensure_ascii=False, sort_keys=True) + chr(10))
            print("%-24s %s %s" % (name, "ok" if answers else "VOID",
                                   "; ".join(attempts[:1])[:90]))

    threads = []
    for name in files:
        if STOP:
            # the door has no allowance left: the rest of the batches are
            # asked in the next pass, and not one call is spent on them
            break
        thread = threading.Thread(target=one, args=(name,))
        thread.start()
        threads.append(thread)
        if len(threads) >= args.workers:
            threads[0].join()
            threads.pop(0)
    for thread in threads:
        thread.join()
    good = len([r for r in results if r.get("ok")])
    print("batches: %d | usable: %d | voids: %d"
          % (len(results), good, len(results) - good))
    if STOP:
        print("the door has no allowance left; the batches already read are kept")
        return 2
    return 0 if good == len(results) else 1


def cmd_merge(args):
    out = os.path.abspath(os.path.expanduser(args.out))
    stage = args.stage
    narrow = os.path.join(out, stage)
    wide = os.path.join(out, "wide")
    answer = {}
    for folder in [narrow, wide]:
        if not os.path.isdir(folder):
            continue
        for name in sorted(os.listdir(folder)):
            if name.startswith("verdicts "):
                for row in read_jsonl(os.path.join(folder, name)):
                    answer[row.get("id")] = row
    final = os.path.join(out, "final")
    os.makedirs(final, exist_ok=True)
    path = os.path.join(final, "verdicts all.jsonl")
    with open(path, "w", encoding="utf-8") as fh:
        for key in sorted(answer):
            fh.write(json.dumps(answer[key], ensure_ascii=False, sort_keys=True) + chr(10))
    print("the merged verdicts: %d forms -> %s" % (len(answer), path))
    return 0


def cmd_pair(args):
    out = os.path.abspath(os.path.expanduser(args.out))
    folder = os.path.join(out, "pair")
    os.makedirs(folder, exist_ok=True)
    made = 0
    for letter, reader in [("A", args.a), ("B", args.b)]:
        source = os.path.join(out, reader, "final")
        if not os.path.isdir(source):
            source = os.path.join(out, reader, args.stage)
        for name in sorted(os.listdir(source)):
            if not name.startswith("verdicts "):
                continue
            link = os.path.join(folder, "verdicts %s %s" % (letter, name[len("verdicts "):]))
            if os.path.exists(link):
                os.remove(link)
            os.symlink(os.path.join(source, name), link)
            made += 1
    print("the pair folder holds %d files" % made)
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(prog="link_read.py")
    parser.add_argument("job", choices=("build", "wide-packets", "run", "merge", "pair"))
    parser.add_argument("--corpus-root", default="")
    parser.add_argument("--packets", default="")
    parser.add_argument("--out", default="")
    parser.add_argument("--verdicts", default="")
    parser.add_argument("--exclude", default="")
    parser.add_argument("--size", type=int, default=0)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--batches", type=int, default=0)
    parser.add_argument("--wide-batch", type=int, default=8)
    parser.add_argument("--model", default="")
    parser.add_argument("--stage", default="narrow")
    parser.add_argument("--door", default="agy",
                        choices=("agy", "gemini-api"),
                        help="which door the reader is asked through")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--timeout", type=int, default=600)
    parser.add_argument("--limit", type=int, default=0)
    parser.add_argument("--a", default="")
    parser.add_argument("--b", default="")
    args = parser.parse_args(argv)
    if args.job == "build":
        return cmd_build(args)
    if args.job == "wide-packets":
        return cmd_wide_packets(args)
    if args.job == "run":
        return cmd_run(args)
    if args.job == "merge":
        return cmd_merge(args)
    return cmd_pair(args)


if __name__ == "__main__":
    sys.exit(main())