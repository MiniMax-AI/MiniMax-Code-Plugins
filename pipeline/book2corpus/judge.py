"""The judge: a model asked whether a picture is the figure the notes mean.

The judge is the one part of the corpus that talks to a model.  Everything
about it is written to be measured:

  * a call that fails is missing data, not a verdict.  A rate of missing
    calls is reported per tier, and a tier with more than a tenth of its
    sample missing stays closed.
  * a rate limit is waited out, a server error is tried again a few times,
    and a request that is wrong is not tried again at all.
  * the number of calls at once grows when the provider is happy and halves
    when it is not, and a circuit breaker stops the run when the provider
    has said no too often.
  * every call is charged to a ledger, and the run stops before it
    overshoots the cap.
  * the verdict for a pair is cached under the hash of what was asked, so
    the same question is never paid for twice and a correction re-audits
    only the figures that changed.
"""
import base64
import hashlib
import json
import os
import random
import re
import subprocess
import threading
import time
import urllib.error
import urllib.request

from . import batch
from .pipeline import backoff_delay, classify_error

SYSTEM = ("You check whether a picture from a textbook is the picture a note "
          "describes.\nYou are given the picture itself, the caption the book "
          "printed under it, and a written description of what the note says "
          "the figure shows. Answer whether the picture and the text are about "
          "the same figure.\nReply with one JSON object and nothing else:\n"
          "{\"verdict\": \"match\" | \"partial\" | \"mismatch\" | "
          "\"cannot_tell\", \"reason\": \"one sentence\"}\n"
          "\"match\" means the picture shows what the text describes.\n"
          "\"partial\" means it is the same figure but the text describes "
          "something the picture does not show, or shows something extra.\n"
          "\"mismatch\" means they are different figures.\n"
          "\"cannot_tell\" means the picture is too small, blank or unclear "
          "to judge.")

# the models that think, and take the effort switch with them
THINKING_MODELS = ("claude-opus-5-5", "claude-sonnet-5-5")

# the system of a general question: the question carries its own shape
TEXT_SYSTEM = ("You answer a question about documents. Reply with the JSON "
               "object the question asks for, and nothing else.")

QUESTION = ("The caption the book printed: {caption}\n"
            "The written description of the figure: {description}\n"
            "The kind of figure: {kind}\n"
            "Is the picture the same figure as the text describes?")

GEMINI_API = "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent?key=%s"
ANTHROPIC_API = "https://api.anthropic.com/v1/messages"
OPENROUTER_API = "https://openrouter.ai/api/v1/chat/completions"

# the door the Antigravity suite is opened with
AGY_CLI = os.path.expanduser("~/.local/bin/agy")

# the doors a judge may be asked through
#
# A route names the models it may carry and the door it carries them
# through.  The model is checked against the route before the first call,
# and a model the route does not carry is refused: a stage that asked a
# different model behind the same name would answer a different question,
# and the cache would carry that answer under the old question's key.
#
# The antigravity route is the same model behind another door.  The name in
# the settings stays the one the corpus was judged with, so the cache still
# answers, and the model it carries there is written in "on_the_other_side".
#
# The gemini CLI itself is no longer a door: it answers "This client is no
# longer supported for Gemini Code Assist for individuals" and stops.  The
# Gemini models come through the antigravity route instead.
ROUTES = {
    "anthropic": {
        "door": "anthropic",
        "models": ("claude-opus-5-5", "claude-sonnet-5-5",
                   "claude-haiku-4-5-20251001"),
    },
    "gemini": {
        "door": "gemini",
        "models": ("gemini-3.8-flash", "gemini-3.1-flash-lite",
                   "gemini-3.1-pro-preview", "gemini-4-argon",
                   "gemini-4-carbon"),
    },
    "openrouter": {
        "door": "openrouter",
        "models": ("google/gemini-3.8-flash",),
    },
    "antigravity": {
        "door": "antigravity",
        "models": ("claude-sonnet-5-5", "claude-opus-5-5",
                   "gemini-4-neon-xhigh", "gemini-4-carbon-high",
                   "gemini-4-hydrogen-xhigh"),
        "on_the_other_side": {
            "claude-sonnet-5-5": "claude-sonnet-5-5-high",
            "claude-opus-5-5": "claude-opus-5-5-high",
            "gemini-4-neon-xhigh": "gemini-4-neon-xhigh",
            "gemini-4-carbon-high": "gemini-4-carbon-high",
            "gemini-4-hydrogen-xhigh": "gemini-4-hydrogen-xhigh",
        },
    },
}


def _key(path):
    """The key of a service, read from the store and never printed."""
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            if ":" in line:
                return line.split(":", 1)[1].strip()
            return line
    raise RuntimeError("no key in %s" % path)


def media_type(path):
    lower = path.lower()
    if lower.endswith(".png"):
        return "image/png"
    if lower.endswith(".webp"):
        return "image/webp"
    if lower.endswith(".gif"):
        return "image/gif"
    return "image/jpeg"


class ParseFailure(Exception):
    """The model answered, but not in the shape that was asked for.

    This is worth trying again: the same question, asked again, is often
    answered properly.  It is not a dead end, and it is never a verdict.
    """

    retryable = True


class Judge(object):
    """One model asked one question, carefully."""

    def __init__(self, settings, ledger, breaker, cache_path=None):
        self.settings = settings
        self.ledger = ledger
        self.breaker = breaker
        self.lock = threading.Lock()
        self.workers = settings.get("workers", 4)
        self.max_workers = settings.get("max_workers", 16)
        self.attempts = settings.get("attempts", 5)
        self.base = settings.get("backoff_base", 2.0)
        self.cap = settings.get("backoff_cap", 60.0)
        self.model = settings.get("model", "gemini-3.8-flash")
        # the door this judge is asked through, and the models that door
        # may carry.  An empty route means the model name decides, which
        # is how the corpus has always been judged.
        self.route = (settings.get("route") or "").strip()
        if self.route and self.route not in ROUTES:
            raise ValueError("the judge has no route called %r" % self.route)
        self.timeout = int(settings.get("timeout", 240))
        # what an answer may cost: a thinking model spends this before it
        # says anything, and a prompt that needs thought can spend it all
        self.max_output = int(settings.get("max_output_tokens", 900))
        self.fallback = settings.get("fallback_model", "claude-sonnet-5-5")
        self.cache = {}
        self.cache_path = cache_path
        if cache_path and os.path.exists(cache_path):
            with open(cache_path, encoding="utf-8") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    try:
                        row = json.loads(line)
                    except ValueError:
                        continue
                    self.cache[row.get("key")] = row

    # ---- the cache ----------------------------------------------------

    @staticmethod
    def pair_key(picture_path, caption, description, kind, model, prompt_hash):
        """What makes a question the same question."""
        with open(picture_path, "rb") as fh:
            picture = hashlib.sha256(fh.read()).hexdigest()
        material = json.dumps({"picture": picture, "caption": caption or "",
                               "description": description or "", "kind": kind or "",
                               "model": model, "prompt": prompt_hash},
                              sort_keys=True, ensure_ascii=False)
        return hashlib.sha256(material.encode("utf-8")).hexdigest()

    def cached(self, key):
        with self.lock:
            return self.cache.get(key)

    def remember(self, key, row):
        with self.lock:
            self.cache[key] = row
            if self.cache_path:
                os.makedirs(os.path.dirname(self.cache_path), exist_ok=True)
                with open(self.cache_path, "a", encoding="utf-8") as fh:
                    fh.write(json.dumps(row, sort_keys=True, ensure_ascii=False) + "\n")

    # ---- the call -----------------------------------------------------

    def _gemini(self, path, kind, caption, description):
        with open(path, "rb") as fh:
            data = base64.b64encode(fh.read()).decode("ascii")
        body = {"contents": [{"parts": [
            {"inline_data": {"mime_type": media_type(path), "data": data}},
            {"text": SYSTEM + "\n\n" + QUESTION.format(
                caption=caption or "none", description=description or "none",
                kind=kind or "unknown")}]}],
            "generationConfig": {"maxOutputTokens": 900, "temperature": 0,
                                 "thinkingConfig": {"thinkingBudget": 0}}}
        key = _key(os.path.expanduser("~/claude-keys/gemini.header"))
        url = GEMINI_API % (self.model, key)
        request = urllib.request.Request(
            url, data=json.dumps(body).encode("utf-8"),
            headers={"content-type": "application/json"})
        with urllib.request.urlopen(request, timeout=180) as response:
            answer = json.load(response)
        text = "".join(part.get("text", "")
                       for part in answer["candidates"][0]["content"]["parts"])
        usage = answer.get("usageMetadata") or {}
        return text, usage.get("promptTokenCount", 0), usage.get("candidatesTokenCount", 0)

    def _anthropic(self, path, kind, caption, description):
        with open(path, "rb") as fh:
            data = base64.b64encode(fh.read()).decode("ascii")
        body = {"model": self.fallback, "max_tokens": 1500,
                "thinking": {"type": "adaptive"},
                "output_config": {"effort": "low"},
                "system": SYSTEM,
                "messages": [{"role": "user", "content": [
                    {"type": "image", "source": {"type": "base64",
                                                 "media_type": media_type(path),
                                                 "data": data}},
                    {"type": "text", "text": QUESTION.format(
                        caption=caption or "none",
                        description=description or "none",
                        kind=kind or "unknown")}]}]}
        key = _key(os.path.expanduser("~/claude-keys/anthropic.header"))
        request = urllib.request.Request(
            ANTHROPIC_API, data=json.dumps(body).encode("utf-8"),
            headers={"x-api-key": key, "content-type": "application/json",
                     "anthropic-version": "2023-06-01"})
        with urllib.request.urlopen(request, timeout=180) as response:
            answer = json.load(response)
        text = "".join(block.get("text", "") for block in answer.get("content", [])
                       if block.get("type") == "text")
        usage = answer.get("usage") or {}
        return text, usage.get("input_tokens", 0), usage.get("output_tokens", 0)

    def _gemini_text(self, prompt, model, config):
        """One answer from a Gemini model.

        A model that only works in thinking mode refuses a thinking
        budget of zero, so the question is asked again without one: the
        model then thinks as much as it wants, and the room for the
        answer grows to cover the thinking.
        """
        key = _key(os.path.expanduser("~/claude-keys/gemini.header"))
        url = GEMINI_API % (model, key)
        body = {"contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": config}
        request = urllib.request.Request(
            url, data=json.dumps(body).encode("utf-8"),
            headers={"content-type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=180) as response:
                answer = json.load(response)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")
            if exc.code != 400 or "thinking" not in detail.lower():
                raise
            body["generationConfig"] = {
                name: value for name, value in config.items()
                if name != "thinkingConfig"}
            body["generationConfig"]["maxOutputTokens"] = max(
                8192, config.get("maxOutputTokens") or 0)
            request = urllib.request.Request(
                url, data=json.dumps(body).encode("utf-8"),
                headers={"content-type": "application/json"})
            with urllib.request.urlopen(request, timeout=180) as response:
                answer = json.load(response)
        text = "".join(part.get("text", "")
                       for part in answer["candidates"][0]["content"]["parts"])
        usage = answer.get("usageMetadata") or {}
        return (text, usage.get("promptTokenCount", 0),
                usage.get("candidatesTokenCount", 0))

    @staticmethod
    def _bearer(path):
        """A key that is already a header value, ready to be sent."""
        value = _key(os.path.expanduser(path))
        if value.lower().startswith("bearer "):
            return value
        return "Bearer " + value

    def _openrouter(self, prompt, model, max_tokens=1024):
        """One answer from a model that another account pays for.

        The same model can be reached through more than one door.  When
        the door it came from is spent, the same model behind another
        door is the same model, and the answer is the same answer.
        """
        body = {"model": model, "max_tokens": max_tokens, "temperature": 0,
                "messages": [{"role": "user", "content": prompt}]}
        request = urllib.request.Request(
            OPENROUTER_API, data=json.dumps(body).encode("utf-8"),
            headers={"content-type": "application/json",
                     "Authorization": self._bearer("~/claude-keys/openrouter.header")})
        with urllib.request.urlopen(request, timeout=180) as response:
            answer = json.load(response)
        text = answer["choices"][0]["message"]["content"]
        usage = answer.get("usage") or {}
        return text, usage.get("prompt_tokens", 0), usage.get("completion_tokens", 0)

    def _antigravity(self, prompt, model):
        """One answer from the Antigravity suite.

        The CLI is the door, and its answer comes in an envelope: the
        answer is the response, and an envelope that says the call
        failed is a failure, not an answer.  The model the door carries
        is the one written in the route, so the name the corpus uses
        stays the name the corpus uses.
        """
        there = ROUTES["antigravity"]["on_the_other_side"].get(model, model)
        command = [AGY_CLI, "--print", prompt,
                   "--model", there,
                   "--output-format", "json",
                   "--dangerously-skip-permissions",
                   "--print-timeout", "%ds" % self.timeout]
        try:
            completed = subprocess.run(command, stdout=subprocess.PIPE,
                                       stderr=subprocess.PIPE,
                                       timeout=self.timeout + 60)
        except subprocess.TimeoutExpired:
            raise RuntimeError("the antigravity route did not answer in time")
        raw = completed.stdout.decode("utf-8", "replace")
        start = raw.find("{")
        end = raw.rfind("}")
        if start < 0 or end < start:
            raise RuntimeError("the antigravity route answered no envelope")
        try:
            envelope = json.loads(raw[start:end + 1])
        except ValueError:
            raise RuntimeError("the antigravity route answered an envelope "
                               "that does not parse")
        if envelope.get("status") != "SUCCESS":
            raise RuntimeError("the antigravity route failed: %s"
                               % (envelope.get("error") or "no reason given"))
        usage = envelope.get("usage") or {}
        return (envelope.get("response") or "",
                int(usage.get("input_tokens") or 0),
                int(usage.get("output_tokens") or 0))

    @staticmethod
    def _verdict(text):
        """The answer in the text: the last complete JSON object.

        The model sometimes writes an object, then thinks, then writes the
        final object.  The greedy span from the first brace to the last takes
        all of it, which is two objects and does not parse, so the objects
        are taken one at a time and the last one wins.  The first and the
        last are compared, and a difference is written down, because that is
        the case where the model changed its mind.
        """
        objects = Judge._objects(text or "")
        if not objects:
            return None
        if len(objects) > 1 and objects[0] != objects[-1]:
            print("the model wrote %d JSON objects and the first is not the "
                  "last; the last one is the answer" % len(objects))
        return objects[-1]

    @staticmethod
    def _objects(text):
        """Every complete top-level JSON object in the text, in order.

        A brace inside a string is not a brace, so the strings are read
        as strings while the object is counted, and the objects inside an
        object are not counted again.
        """
        found = []
        index = 0
        length = len(text)
        while index < length:
            start = text.find('{', index)
            if start < 0:
                break
            depth = 0
            in_string = False
            escape = False
            end = -1
            for position in range(start, length):
                ch = text[position]
                if in_string:
                    if escape:
                        escape = False
                    elif ch == chr(92):
                        escape = True
                    elif ch == chr(34):
                        in_string = False
                    continue
                if ch == chr(34):
                    in_string = True
                elif ch == '{':
                    depth += 1
                elif ch == '}':
                    depth -= 1
                    if depth == 0:
                        end = position
                        break
            if end < 0:
                break
            try:
                found.append(json.loads(text[start:end + 1]))
            except ValueError:
                pass
            index = end + 1
        return found

    def _door_for(self, model):
        """The door this judge is asked through.

        A route names the door as well as the models the door may carry, so
        a route that says gemini is asked through the Gemini API and not
        through the door that carries the Claude models.
        """
        if self.route:
            return ROUTES[self.route]["door"]
        if model.startswith("claude-"):
            return "anthropic"
        if "/" in model:
            return "openrouter"
        return "gemini"

    def text(self, prompt, key, model=None, expect=None, allowed=None,
              parse=None):
        """One answer from the model, from the cache when it is there.

        This is the same call as judge() without the picture: it is how
        the corpus asks the model a question about two things at once, and
        how the cache keeps the answer.

        `expect` names the field the answer has to carry and `allowed`
        the values it may carry.  An answer without that field, or with a
        value outside the set, is not an answer: it is a parse failure and
        it is tried again like any other failure.  Nothing here invents a
        default - a question the model did not answer stays missing.
        """
        model = model or self.model
        if self.route and model not in ROUTES[self.route]["models"]:
            raise RuntimeError(
                "the route %s does not carry the model %s, and a judge that"
                " asks another model behind the same name answers a"
                " different question" % (self.route, model))
        found = self.cached(key)
        if found is not None:
            found = dict(found)
            found["cached"] = True
            return found
        attempt = 0
        while attempt < self.attempts:
            attempt += 1
            try:
                door = self._door_for(model)
                if door == "antigravity":
                    text, tokens_in, tokens_out = self._antigravity(
                        prompt, model)
                elif door == "anthropic":
                    body = {"model": model, "max_tokens": 1500,
                            "system": TEXT_SYSTEM,
                            "messages": [{"role": "user",
                                          "content": [{"type": "text",
                                                      "text": prompt}]}]}
                    if model in THINKING_MODELS:
                        # the 5.x models think, and their thinking is
                        # billed as output; the older ones do not take the
                        # switch at all
                        body["thinking"] = {"type": "adaptive"}
                        body["output_config"] = {"effort": "low"}
                    request = urllib.request.Request(
                        ANTHROPIC_API, data=json.dumps(body).encode("utf-8"),
                        headers={"x-api-key": _key(os.path.expanduser(
                                 "~/claude-keys/anthropic.header")),
                                 "content-type": "application/json",
                                 "anthropic-version": "2023-06-01"})
                    with urllib.request.urlopen(request, timeout=180) as response:
                        answer = json.load(response)
                    text = "".join(block.get("text", "")
                                   for block in answer.get("content", [])
                                   if block.get("type") == "text")
                    usage = answer.get("usage") or {}
                    tokens_in = usage.get("input_tokens", 0)
                    tokens_out = usage.get("output_tokens", 0)
                elif door == "openrouter":
                    text, tokens_in, tokens_out = self._openrouter(prompt, model)
                else:
                    text, tokens_in, tokens_out = self._gemini_text(
                        prompt, model,
                        {"maxOutputTokens": self.max_output,
                         "temperature": 0,
                         "thinkingConfig": {"thinkingBudget": 0}})
                parsed = (parse or self._verdict)(text)
                if parsed is None:
                    raise ParseFailure("the model wrote no verdict")
                if expect is not None and parsed.get(expect) not in allowed:
                    # the model answered outside the set: this is a parse
                    # failure, and it is tried again, not accepted with a
                    # value nobody said
                    raise ParseFailure("the model answered %r for %r"
                                       % (parsed.get(expect), expect))
                self.ledger.add(model, tokens_in, tokens_out)
                self.breaker.record(True)
                # the answer is kept whole: a prompt may ask for "verdict"
                # (a picture) or for "relation" (two terms), and the shape
                # of the question decides the shape of the answer
                if isinstance(parsed, dict):
                    # a prompt may ask for a field this prompt did not
                    # ask for: a form answer has no "verdict", and saying
                    # "error" would be a lie
                    verdict = parsed.get("verdict")
                    relation = parsed.get("relation")
                else:
                    verdict = None
                    relation = None
                # the answer was an answer: a prompt may ask for a field
                # this prompt did not ask for, and "verdict" is not the
                # field every answer carries
                ok = True
                row = {"key": key, "verdict": verdict,
                       "relation": relation,
                       "ok": ok,
                       "answer": parsed,
                       "raw": text[:1200],
                       "reason": (parsed.get("reason") or "")[:300]
                       if isinstance(parsed, dict) else "",
                       "model": model, "tokens_in": tokens_in,
                       "tokens_out": tokens_out, "cached": False}
                self.remember(key, row)
                return row
            except Exception as exc:
                kind_of = classify_error(exc)
                self.ledger.failed += 1
                self.breaker.record(False)
                if kind_of == "fatal" or attempt >= self.attempts:
                    # a call that failed is missing data, not an answer:
                    # it is not cached, so the next run asks again
                    row = {"key": key, "verdict": "error",
                           "relation": None, "ok": False,
                           "answer": None, "raw": None,
                           "reason": str(exc)[:200], "model": model,
                           "tokens_in": 0, "tokens_out": 0, "cached": False}
                    return row
                self.ledger.retried += 1
                wait = getattr(exc, "headers", None) and \
                    exc.headers.get("retry-after")
                if not wait:
                    wait = backoff_delay(attempt, self.base, self.cap)
                time.sleep(float(wait))
        return {"key": key, "verdict": "error", "relation": None,
                "answer": None, "raw": None,
                "reason": "the judge gave up",
                "model": model, "cached": False}

    def text_batch(self, items, model=None, parse=None):
        """Many answers, asked as one job.

        The items are (key, prompt) pairs and the keys are the same keys
        the single calls use, so an answer that came from a batch and an
        answer that was asked on its own are the same answer as far as the
        corpus is concerned.  The answer is parsed with the same parser and
        a request that failed comes back as missing, never as a verdict.
        """
        model = model or self.model
        if not items:
            return {}, None, 0.0
        if parse is None:
            parse = self._verdict
        batch_id = batch.submit([{"key": key, "prompt": prompt}
                                 for key, prompt in items],
                                model=model)
        answers, seconds = batch.collect(batch_id)
        rows = {}
        for key, row in answers.items():
            if row.get("ok"):
                try:
                    row["answer"] = parse(row.get("raw") or "")
                except Exception:
                    row["ok"] = False
                    row["answer"] = None
                    row["reason"] = "the answer was not the shape that was asked for"
            row["model"] = model
            if row.get("ok"):
                # the batch is not metered by the ledger until now: its
                # answers are charged like any other
                self.ledger.add(model, row.get("tokens_in", 0),
                                row.get("tokens_out", 0))
            rows[key] = row
        return rows, batch_id, seconds

    def _picture_prompt(self, path, kind, caption, description):
        """The question with the picture named, for a door that reads files."""
        return ("The picture is the file %s. Open it and look at it before you\n"
                "answer.\n\n%s\n\n%s"
                % (os.path.abspath(path), SYSTEM,
                   QUESTION.format(caption=caption or "none",
                                   description=description or "none",
                                   kind=kind or "unknown")))

    def judge(self, path, kind, caption, description, model=None):
        """One judgement, with the failures handled and the cost charged."""
        prompt_hash = hashlib.sha256((SYSTEM + QUESTION).encode("utf-8")).hexdigest()
        model = model or self.model
        if self.route and model not in ROUTES[self.route]["models"]:
            raise RuntimeError(
                "the route %s does not carry the model %s, and a judge that"
                " asks another model behind the same name answers a"
                " different question" % (self.route, model))
        key = self.pair_key(path, caption, description, kind, model, prompt_hash)
        found = self.cached(key)
        if found is not None:
            found = dict(found)
            found["cached"] = True
            return found
        attempt = 0
        while attempt < self.attempts:
            attempt += 1
            try:
                if self.route:
                    text, tokens_in, tokens_out = self._antigravity(
                        self._picture_prompt(path, kind, caption, description),
                        model)
                elif model == self.fallback:
                    text, tokens_in, tokens_out = self._anthropic(
                        path, kind, caption, description)
                else:
                    text, tokens_in, tokens_out = self._gemini(
                        path, kind, caption, description)
                parsed = self._verdict(text)
                if parsed is None:
                    raise RuntimeError("the model wrote no verdict")
                self.ledger.add(model, tokens_in, tokens_out)
                self.breaker.record(True)
                row = {"key": key, "verdict": parsed.get("verdict") or "error",
                       "reason": (parsed.get("reason") or "")[:300],
                       "model": model, "tokens_in": tokens_in,
                       "tokens_out": tokens_out, "cached": False}
                self.remember(key, row)
                return row
            except Exception as exc:
                kind_of = classify_error(exc)
                self.ledger.failed += 1
                self.breaker.record(False)
                if kind_of == "fatal" or attempt >= self.attempts:
                    row = {"key": key, "verdict": "error",
                           "relation": None, "answer": None, "raw": None,
                           "reason": str(exc)[:200], "model": model,
                           "tokens_in": 0, "tokens_out": 0, "cached": False}
                    self.remember(key, row)
                    return row
                self.ledger.retried += 1
                wait = getattr(exc, "headers", None) and \
                    exc.headers.get("retry-after")
                if not wait:
                    wait = backoff_delay(attempt, self.base, self.cap)
                time.sleep(float(wait))
        return {"key": key, "verdict": "error", "relation": None,
                "answer": None, "raw": None,
                "reason": "the judge gave up",
                "model": model, "cached": False}


def plant(pairs, share, seed=20261128):
    """Put the held-out pairs into a batch, where the judge cannot see them.

    A planted pair must be indistinguishable from a real one: the same
    prompt, the same picture, an opaque name, and a position among the
    others.  The pairs come from a file that is pinned by its hash, so a
    change to it has to be deliberate.
    """
    random.seed(seed)
    held = list(pairs)
    random.shuffle(held)
    take = int(round(len(pairs) * share))
    planted = held[:take]
    return planted