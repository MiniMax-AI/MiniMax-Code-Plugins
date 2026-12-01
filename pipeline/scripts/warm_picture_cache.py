#!/usr/bin/env python3
"""Fill the cache of the library's picture digests.

The build key carries the digest of every picture a book uses, so that a
picture that changed changes the reader.  Reading a picture that the cloud
has not kept costs a third of a second however small it is, so the first
build after a fresh machine pays for it.  This pays it once, in parallel,
and every build after it is quick.

    python3 scripts/warm_picture_cache.py --library <library>
"""
import argparse
import hashlib
import json
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

CACHE = os.path.expanduser("~/.cache/book2corpus")


def sha256_file(path):
    digest = hashlib.sha256()
    try:
        with open(path, "rb") as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b""):
                digest.update(chunk)
    except OSError:
        return None
    return digest.hexdigest()


def main(argv=None):
    ap = argparse.ArgumentParser(prog="warm_picture_cache.py")
    ap.add_argument("--library", required=True)
    ap.add_argument("--jobs", type=int, default=0)
    args = ap.parse_args(argv)
    started = time.time()
    names = set()
    index = os.path.join(args.library, "agent-index.jsonl")
    if os.path.exists(index):
        with open(index, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except Exception:
                    continue
                name = row.get("file")
                if name:
                    names.add(name)
    os.makedirs(CACHE, exist_ok=True)
    cache_file = os.path.join(CACHE, "picture-stat.json")
    cache = {}
    if os.path.exists(cache_file):
        try:
            with open(cache_file, encoding="utf-8") as fh:
                cache = json.load(fh)
        except Exception:
            cache = {}
    paths = []
    for name in sorted(names):
        path = os.path.join(args.library, name)
        try:
            info = os.stat(path)
        except OSError:
            continue
        key = os.path.abspath(path)
        entry = cache.get(key)
        if entry and entry[0] == info.st_size and entry[1] == info.st_mtime_ns:
            continue
        paths.append((key, info.st_size, info.st_mtime_ns, path))
    print("%d pictures, %d to read" % (len(names), len(paths)))
    if paths:
        workers = args.jobs or max(1, min(16, (os.cpu_count() or 4) * 2))
        done = [0]
        def digest(item):
            value = sha256_file(item[3])
            done[0] += 1
            if done[0] % 500 == 0:
                print("  %d of %d" % (done[0], len(paths)), flush=True)
            return item, value
        with ThreadPoolExecutor(max_workers=workers) as pool:
            for item, value in pool.map(digest, paths):
                if value:
                    cache[item[0]] = [item[1], item[2], value]
        with open(cache_file, "w", encoding="utf-8") as fh:
            json.dump(cache, fh, indent=1, sort_keys=True)
    print("the cache holds %d digests; %.1f s"
          % (len(cache), time.time() - started))
    return 0


if __name__ == "__main__":
    sys.exit(main())