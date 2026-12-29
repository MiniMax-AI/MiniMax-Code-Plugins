"""The pipeline: one command for the next book, and every book after it.

Eight stages, in order: ingest, catalogue, audit, policy, build, gate,
publish, handover.  Rules decide; models advise.  Every stage writes down
what it read, what it wrote and what it cost, and a stage is redone only
when the hash of its inputs, its code, its settings or its model changes.

The rules the run follows are these:

  * the gate is a gate.  A book that fails it is not shipped, and a book
    that used to pass and now fails stops the whole run: the code changed
    something it should not have.
  * a failed model call is missing data, not a verdict.  A tier whose
    sample is more than a tenth missing stays closed.
  * a tier whose bound straddles the bar is measured again, once, under a
    stricter bound; if it still straddles, it stays closed.
  * the judge is measured against held-out pairs planted in every batch,
    and a batch that misses a planted fault is void.
  * the cost is read from the ledger and from the provider, and the run
    stops at the higher of the two, before it overshoots.
  * what only the owner can settle is written down with the default that
    was applied and the one command that changes it.
"""
import hashlib
import json
import math
import os
import random
import subprocess
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.expanduser("~/.cache/book2corpus")

STAGES = ("ingest", "catalogue", "audit", "policy", "build", "gate",
          "publish", "handover")

# the tiers that may show a picture, and the bar they have to clear
DEFAULT_SETTINGS = {
    "corpus_root": "",
    "library": "~/Library/Mobile Documents/com~apple~CloudDocs/Textbooks",
    "tool_root": "~/Documents/book2corpus",
    "runs_root": "~/Documents/book2corpus/runs",
    "gitlab_repo": "",
    "github_repo": "",
    "picture_base": "",
    "bar": 0.90,
    "second_look_bar": 0.975,
    "second_look_max_factor": 2.0,
    "min_audit_pairs": 10,
    "integrity_limit": 0.15,
    "missing_sample_limit": 0.10,
    "judge": {"route": "gemini", "model": "gemini-3.8-flash",
              "fallback_model": "claude-sonnet-5-5",
              "workers": 4, "max_workers": 16, "attempts": 5,
              "backoff_base": 2.0, "backoff_cap": 60.0,
              "circuit_share": 0.30, "circuit_window": 50,
              "circuit_pause": 300, "circuit_trips": 3,
              "planted_share": 0.12, "sensitivity_floor": 0.85,
              "specificity_floor": 0.85},
    "money": {"cap_usd": 5.00, "stop_share": 0.90,
              "prices": {"gemini-3.8-flash": {"in": 0.00000030, "out": 0.00000250},
                         "claude-sonnet-5-5": {"in": 0.00000300, "out": 0.00001500}}},
    "heldout": {"path": "calibration/heldout.jsonl", "sha256": ""},
}


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def canonical(value):
    """The bytes a thing is hashed by: the same thing, the same bytes."""
    return json.dumps(value, sort_keys=True, ensure_ascii=False,
                      separators=(",", ":")).encode("utf-8")


def hash_of(value):
    return sha256_bytes(canonical(value))


def wilson(k, n, z=1.959964):
    """The Wilson 95% lower bound of a rate."""
    if n <= 0:
        return 0.0
    p = k / float(n)
    d = 1 + z * z / n
    centre = p + z * z / (2 * n)
    spread = z * ((p * (1 - p) / n + z * z / (4 * n * n)) ** 0.5)
    return max(0.0, (centre - spread) / d)


def rogan_gladen(observed, sensitivity, specificity):
    """The rate the matcher really has, given a judge with these errors.

    A judge that accepts a wrong picture eight times in a hundred makes
    a tier look eight points better than it is.  This is the correction:
    the true rate behind the rate the judge reported.  The sensitivity is
    the rate at which the judge rejects a wrong pair, the specificity the
    rate at which it accepts a right one.
    """
    if not sensitivity or not specificity:
        return observed
    false_accept = 1.0 - sensitivity
    denominator = specificity - false_accept
    if denominator <= 0:
        return 0.0
    return max(0.0, min(1.0, (observed - false_accept) / denominator))


def _merge(base, other):
    out = dict(base)
    for key, value in (other or {}).items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = _merge(out[key], value)
        else:
            out[key] = value
    return out


class Settings(object):
    """The settings of the run, read from a file and checked against it."""

    def __init__(self, path=None, overrides=None):
        # the settings of the run: the ones of the tool, unless the library
        # brings its own in the environment, so that one tool can build more
        # than one library
        self.path = (path or os.environ.get("B2C_SETTINGS")
                    or os.path.join(HERE, "..", "settings", "pipeline.json"))
        self.values = json.loads(json.dumps(DEFAULT_SETTINGS))
        self.sources = {}
        self.declared = {}
        if os.path.exists(self.path):
            with open(self.path, encoding="utf-8") as fh:
                self.declared = json.load(fh)
            self.values = _merge(self.values, self.declared)
            self.sources[os.path.abspath(self.path)] = sha256_file(self.path)
        for key, value in (overrides or {}).items():
            self.values = _merge(self.values, {key: value})
        self.heldout_path = os.path.expanduser(self.values["heldout"]["path"])
        if not os.path.isabs(self.heldout_path):
            self.heldout_path = os.path.join(HERE, "..", self.heldout_path)
        self.heldout_hash = self.values["heldout"].get("sha256") or ""
        self.heldout_actual = ""
        if os.path.exists(self.heldout_path):
            self.heldout_actual = sha256_file(self.heldout_path)

    @classmethod
    def for_stage(cls, root, stage, *, pilot=False):
        """Read the selected library's explicit limits before creating a client."""
        path = os.environ.get("B2C_SETTINGS") or os.path.join(root, "settings", "pipeline.json")
        settings = cls(path=path)
        if (settings.problem() or
                os.path.realpath(settings.path_for("corpus_root")) != os.path.realpath(root)):
            raise ValueError("the settings must name the selected library")

        def limit(section, key):
            # Defaults describe a new library. They cannot authorize spending.
            value = (settings.declared.get(section) or {}).get(key)
            if (isinstance(value, bool) or not isinstance(value, (int, float))
                    or not math.isfinite(value) or value <= 0):
                raise ValueError("a positive %s.%s is required" % (section, key))
            return value

        cap = min(limit("money", "cap_usd"), limit("index", stage + "_cap_usd"))
        if pilot:
            cap = min(cap, limit("index", "pilot_cap_usd"))
        return settings, cap, min(cap, limit("index", stage + "_preflight_usd"))

    def problem(self):
        """Why these settings cannot build a library, if they cannot.

        A library has its own settings, and the scaffold writes them.  A
        settings file that still carries the placeholders of the template has
        not been filled in, and a build that reads it would build nothing
        and say nothing.
        """
        root = str(self.values.get("corpus_root") or "").strip()
        if not root or root.startswith("{{"):
            return ("the settings do not name a library: corpus_root is %r. A"
                    " library has its own settings, and the scaffold writes"
                    " them." % root)
        return None

    def __getitem__(self, key):
        return self.values[key]

    def get(self, key, default=None):
        return self.values.get(key, default)

    def path_for(self, key):
        return os.path.expanduser(self.values[key])

    def hash(self):
        """The hash of the settings, so a change of settings is a change."""
        return hash_of(self.values)

    def check_heldout(self):
        """The held-out set is pinned: a change to it must be deliberate."""
        if (self.heldout_hash and self.heldout_actual and
                self.heldout_hash != self.heldout_actual):
            return ("the held-out set has changed and the pin has not: %s"
                    " does not match %s" % (self.heldout_actual[:12],
                                          self.heldout_hash[:12]))
        return None


class Ledger(object):
    """What the run has spent, and what the provider says it has spent."""

    def __init__(self, prices):
        self.prices = prices or {}
        self.calls = 0
        self.failed = 0
        self.retried = 0
        self.tokens_in = 0
        self.tokens_out = 0
        self.by_model = {}

    def add(self, model, tokens_in, tokens_out):
        self.calls += 1
        self.tokens_in += tokens_in or 0
        self.tokens_out += tokens_out or 0
        price = self.prices.get(model) or {}
        cost = ((tokens_in or 0) * (price.get("in") or 0) +
                (tokens_out or 0) * (price.get("out") or 0))
        cell = self.by_model.setdefault(model, {"calls": 0, "usd": 0.0,
                                                "in": 0, "out": 0})
        cell["calls"] += 1
        cell["usd"] = round(cell["usd"] + cost, 6)
        cell["in"] += tokens_in or 0
        cell["out"] += tokens_out or 0
        return cost

    def usd(self):
        return round(sum(cell["usd"] for cell in self.by_model.values()), 6)

    def summary(self):
        return {"calls": self.calls, "failed": self.failed,
                "retried": self.retried, "tokens_in": self.tokens_in,
                "tokens_out": self.tokens_out, "usd": self.usd(),
                "by_model": self.by_model}


class Manifest(object):
    """What every stage read, wrote and cost - an append-only ledger."""

    def __init__(self, path):
        self.path = path
        self.entries = []
        if os.path.exists(path):
            with open(path, encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        self.entries.append(json.loads(line))
                    except ValueError:
                        continue

    def last(self, stage, book):
        """The last successful run of this stage on this book."""
        found = None
        for entry in self.entries:
            if (entry.get("stage") == stage and entry.get("book") == book and
                    entry.get("status") == "ok"):
                found = entry
        return found

    def write(self, entry):
        self.entries.append(entry)
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        with open(self.path, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(entry, sort_keys=True, ensure_ascii=False) + "\n")


class Lock(object):
    """Two runs must not interleave."""

    def __init__(self, path):
        self.path = path
        self.held = False

    def __enter__(self):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        try:
            handle = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            raise RuntimeError("another run holds the lock: %s" % self.path)
        with os.fdopen(handle, "w") as fh:
            fh.write(json.dumps({"pid": os.getpid(), "at": time.time()}))
        self.held = True
        return self

    def __exit__(self, *args):
        if self.held and os.path.exists(self.path):
            os.remove(self.path)
        self.held = False


def write_atomic(path, data):
    """A file that is never half written."""
    directory = os.path.dirname(path) or "."
    os.makedirs(directory, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=directory)
    with os.fdopen(handle, "wb") as fh:
        fh.write(data if isinstance(data, bytes) else data.encode("utf-8"))
    os.replace(temporary, path)


class Hand(object):
    """The things only the owner can settle."""

    def __init__(self, run_dir):
        self.run_dir = run_dir
        self.items = []

    def add(self, kind, book, figure, evidence, applied, options, command):
        item = {"id": "H-%04d" % (len(self.items) + 1), "kind": kind,
                "book": book, "figure": figure, "evidence": evidence,
                "applied": applied, "options": options, "command": command,
                "advice": ""}
        self.items.append(item)
        return item

    def write(self, advice=""):
        os.makedirs(self.run_dir, exist_ok=True)
        with open(os.path.join(self.run_dir, "handover.jsonl"), "w",
                  encoding="utf-8") as fh:
            for item in self.items:
                fh.write(json.dumps(item, sort_keys=True, ensure_ascii=False) + "\n")
        lines = ["# What only you can settle", "",
                 "Each item says what was done by default, what the options are,",
                 "and the one command that applies each one.", ""]
        if not self.items:
            lines.append("Nothing: every limit of this run was patched, bounded or guarded.")
        for item in self.items:
            lines.append("## %s - %s" % (item["id"], item["kind"]))
            lines.append("")
            lines.append("- book: %s" % (item.get("book") or "the corpus"))
            if item.get("figure"):
                lines.append("- figure: %s" % item["figure"])
            lines.append("- done by default: %s" % item["applied"])
            lines.append("- evidence: %s" % item["evidence"])
            lines.append("- options: %s" % ", ".join(item["options"]))
            lines.append("- to apply: %s" % item["command"])
            if item.get("advice"):
                lines.append("- advice (not a decision): %s" % item["advice"])
            lines.append("")
        if advice:
            lines.append("## The advice of the model")
            lines.append("")
            lines.append(advice)
            lines.append("")
        write_atomic(os.path.join(self.run_dir, "handover.md"),
                     "\n".join(lines))


def classify_error(exc):
    """What kind of failure this was, and whether it is worth trying again."""
    status = getattr(exc, "code", None) or getattr(exc, "status", None)
    text = str(exc).lower()
    if getattr(exc, "retryable", False):
        # the model answered, but not in the shape asked for: the same
        # question asked again is often answered properly
        return "server"
    if status in (429, 529) or "rate limit" in text or "overloaded" in text:
        return "rate"
    if status is not None and 500 <= int(status) < 600:
        return "server"
    if status in (400, 401, 403, 404):
        return "fatal"
    if "timeout" in text or "timed out" in text:
        return "server"
    return "fatal"


def backoff_delay(attempt, base, cap):
    """A wait with jitter: two workers do not wake together."""
    wait = min(cap, base * (2 ** max(0, attempt - 1)))
    return wait * (0.5 + random.random() / 2.0)


class CircuitBreaker(object):
    """When the provider is saying no, stop saying no to it."""

    def __init__(self, settings):
        self.window = settings.get("circuit_window", 50)
        self.share = settings.get("circuit_share", 0.30)
        self.pause = settings.get("circuit_pause", 300)
        self.trips = settings.get("circuit_trips", 3)
        self.recent = []
        self.tripped = 0

    def record(self, ok):
        self.recent.append(ok)
        self.recent = self.recent[-self.window:]

    def tripped_now(self):
        if len(self.recent) < self.window:
            return False
        failures = self.recent.count(False)
        return failures / float(len(self.recent)) > self.share

    def trip(self):
        self.tripped += 1
        self.recent = []


def run_command(command, cwd=None, env=None, timeout=1800):
    """Run something and keep its output."""
    result = subprocess.run(command, cwd=cwd, env=env, capture_output=True,
                            text=True, timeout=timeout)
    return {"command": " ".join(command), "code": result.returncode,
            "out": result.stdout[-4000:], "err": result.stderr[-4000:]}


def git(*args, **kwargs):
    return run_command(["git"] + list(args), **kwargs)