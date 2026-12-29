#!/usr/bin/env python3
"""book2corpus/batch.py - the bulk route: one job, many questions.

Written 27 Nov 2026 by MCode, after the Message Batches API of Anthropic.

A corpus of forty books has thousands of independent questions to ask:
every chapter, every term, every pair of books that shares a term.  Asking
them one at a time means holding a thread pool, waiting out rate limits,
and watching a cap.  The Batches API takes the whole job at once: the
requests are submitted together, they are worked through asynchronously,
and the answers come back when they are all there.

Two things are true of it and both are worth knowing.  A batched request
costs half what the same request costs on its own.  And a batch lives for
a day: if it has not finished by then it is gone, so the work it carries
must be worth doing again.

The ledger does not care how the answer arrived.  The key of a judgment is
the hash of the question and the model, so an answer from a batch and an
answer asked on its own are the same answer as far as the corpus is
concerned, and a rerun that has the key does not ask again.
"""
import json
import os
import time
import urllib.error
import urllib.request

ANTHROPIC_API = "https://api.anthropic.com/v1/messages"
BATCHES_API = "https://api.anthropic.com/v1/messages/batches"
ANTHROPIC_VERSION = "2023-06-01"

# how long to wait between the polls, and how long to wait at all
POLL_SECONDS = 20
POLL_LIMIT = 6 * 60 * 60


def _key(path):
    """The key of a service, read from the store and never printed."""
    with open(os.path.expanduser(path), encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line:
                continue
            if ":" in line:
                return line.split(":", 1)[1].strip()
            return line
    raise RuntimeError("no key in %s" % path)


def _headers():
    return {"x-api-key": _key("~/claude-keys/anthropic.header"),
            "anthropic-version": ANTHROPIC_VERSION,
            "content-type": "application/json"}


def submit(requests, model="claude-sonnet-5-5", max_tokens=1500):
    """Submit the requests as one batch and return its id.

    A request is {"key": ..., "prompt": ...}: the key is the hash of the
    question and the model, and it is how the answer is filed.
    """
    body = {"requests": []}
    for item in requests:
        body["requests"].append({
            "custom_id": item["key"],
            "params": {
                "model": model,
                "max_tokens": max_tokens,
                "system": item.get("system") or "",
                "messages": [{"role": "user",
                              "content": [{"type": "text",
                                           "text": item["prompt"]}]}],
            },
        })
    request = urllib.request.Request(BATCHES_API,
                                     data=json.dumps(body).encode("utf-8"),
                                     headers=_headers())
    with urllib.request.urlopen(request, timeout=120) as response:
        answer = json.load(response)
    return answer.get("id")


def status(batch_id):
    """Where the batch has got to."""
    request = urllib.request.Request("%s/%s" % (BATCHES_API, batch_id),
                                     headers=_headers())
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def wait(batch_id, poll=POLL_SECONDS, limit=POLL_LIMIT):
    """Wait for the batch, and say how long it took."""
    started = time.time()
    while time.time() - started < limit:
        answer = status(batch_id)
        state = answer.get("processing_status")
        if state == "ended":
            return answer, time.time() - started
        time.sleep(poll)
    raise RuntimeError("the batch did not end in time: %s" % batch_id)


def collect(batch_id, poll=POLL_SECONDS, limit=POLL_LIMIT):
    """The answers of a finished batch, keyed by the key of the question.

    A request that failed is not an answer: it comes back as missing, and
    the ledger decides what to do with missing.
    """
    answer, seconds = wait(batch_id, poll, limit)
    if answer.get("processing_status") != "ended":
        raise RuntimeError("the batch is not finished: %s" % batch_id)
    url = answer.get("results_url")
    if not url:
        raise RuntimeError("the batch has no results: %s" % batch_id)
    request = urllib.request.Request(url, headers=_headers())
    with urllib.request.urlopen(request, timeout=300) as response:
        raw = response.read().decode("utf-8")
    # the results come back one object a line
    results = []
    for line in raw.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            results.append(json.loads(line))
        except ValueError:
            continue
    out = {}
    for row in results:
        key = row.get("custom_id")
        if not key:
            continue
        result = row.get("result") or {}
        if result.get("type") != "succeeded":
            out[key] = {"key": key, "verdict": "error", "ok": False,
                        "answer": None, "raw": None,
                        "reason": str(result.get("error") or
                                      "the batch did not answer")[:200],
                        "tokens_in": 0, "tokens_out": 0}
            continue
        message = result.get("message") or {}
        content = message.get("content") or []
        text = "".join(block.get("text", "") for block in content
                        if block.get("type") == "text")
        usage = message.get("usage") or {}
        out[key] = {"key": key, "verdict": None, "ok": True,
                    "answer": None, "raw": text[:1200],
                    "reason": "", "tokens_in": usage.get("input_tokens", 0),
                    "tokens_out": usage.get("output_tokens", 0)}
    return out, seconds
