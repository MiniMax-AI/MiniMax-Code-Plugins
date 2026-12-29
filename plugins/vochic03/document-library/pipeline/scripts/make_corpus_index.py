#!/usr/bin/env python3
"""scripts/make_corpus_index.py - the corpus-wide view of the index.

Written 26 Nov 2026 by MCode, after the ruling of Claude Opus 5.5 on the
corpus-wide term index.

A reader cannot ask the corpus a question at read time, so the build
answers the question in advance and writes the answer into each reader.
This page is the other half: the whole corpus at once, the concepts that
cross the books, and a way into every one of them.

    python3 scripts/make_corpus_index.py --corpus-root <corpus>

What it writes:

    corpus-index.html    the corpus-wide view, standing on its own
"""
import argparse
import html
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import index_block  # noqa: E402

TEMPLATE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>The corpus index</title>
<style>
body{font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;
 margin:0;background:#fbfaf8;color:#1d1b18}
main{max-width:60em;margin:0 auto;padding:2em 1.2em 4em}
h1{font-size:1.7em;margin:0 0 .2em}
h2{font-size:1.15em;margin:2em 0 .6em;border-bottom:1px solid #ddd;padding-bottom:.3em}
p.lead{color:#555;margin:.2em 0 1.4em}
p.count{color:#666;font-size:.9em}
dl{margin:0}
dt{font-weight:600;margin-top:.9em}
dd{margin:.1em 0 0;color:#444;font-size:.94em}
dd a{color:#1a5fb4}
.bk{color:#777;font-size:.86em}
input{font:inherit;padding:.5em .7em;width:100%;max-width:28em;border:1px solid #ccc;
 border-radius:6px;background:#fff}
.hidden{display:none}
.termlink{color:#1a5fb4;text-decoration:none}
.termlink:hover{text-decoration:underline}
</style>
</head>
<body>
<main>
<h1>The corpus index</h1>
<p class="lead">Every term in the corpus, the books that use it, and the books that use
it in the same sense. A term named in one book and confirmed in another is a
shared concept: the same idea, in two books, in one sense.</p>
<p class="count">{{COUNT}}</p>
<input id="q" type="search" placeholder="Find a term or a book" autocomplete="off">
<p class="count" id="shown">{{N}} concepts shown; a shared sense the judge split is counted as two and two senses it merged are counted as one, and the blind read found more merges made than missed, so this count is neither an established upper nor an established lower bound</p>
<h2>The shared concepts</h2>
<dl id="list">
{{BODY}}
</dl>
</main>
<script>
(function(){
 var q=document.getElementById('q'),list=document.getElementById('list'),
     shown=document.getElementById('shown'),items=list.querySelectorAll('dt');
 var total=items.length;
 function run(){
  var text=(q.value||'').toLowerCase().trim(),n=0;
  items.forEach(function(dt){
   var dd=dt.nextElementSibling,hit=!text||dt.textContent.toLowerCase().indexOf(text)>=0
     ||(dd&&dd.textContent.toLowerCase().indexOf(text)>=0);
   dt.classList.toggle('hidden',!hit);
   if(dd)dd.classList.toggle('hidden',!hit);
   if(hit)n++;
  });
  shown.textContent=n+' concept'+(n===1?'':'s')+' shown';
 }
 q.addEventListener('input',run);
})();
</script>
</body>
</html>
"""


def read_jsonl(path):
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def book_title(corpus, book):
    """The book's own title."""
    manifest = os.path.join(corpus, book, "manifest.json")
    if os.path.exists(manifest):
        with open(manifest, encoding="utf-8") as fh:
            data = json.load(fh)
        found = (data.get("book") or {}).get("title")
        if found:
            return found
    return book


def main(argv=None):
    ap = argparse.ArgumentParser(prog="make_corpus_index.py")
    ap.add_argument("--corpus-root", required=True)
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args(argv)

    corpus = args.corpus_root
    index_root = os.path.join(corpus, "index")
    started = time.time()
    concepts = read_jsonl(os.path.join(index_root, "concepts.jsonl"))
    review = read_jsonl(os.path.join(index_root, "review.jsonl"))

    # where every term of every book is, so a concept can point at it
    places = {}
    terms_by_book = {}
    occurrences_dir = os.path.join(index_root, "occurrences")
    for name in sorted(os.listdir(occurrences_dir)) if os.path.isdir(occurrences_dir) else []:
        if not name.endswith(".jsonl"):
            continue
        path = os.path.join(occurrences_dir, name)
        book = name[:-len(".jsonl")]
        terms_by_book[book] = read_jsonl(path)
        for row in terms_by_book[book]:
            places["%s|%s" % (name, row["canonical"])] = row
    titles = {name: book_title(corpus, name) for name in terms_by_book}

    rows = []
    for concept in concepts:
        members = concept.get("members") or []
        if len(members) < 2:
            continue
        label = None
        places_out = []
        for member in members:
            found = places.get(member)
            book = member.split("|", 1)[0]
            if label is None and found:
                label = found["label"]
            anchors = (found or {}).get("anchors") or []
            places_out.append((book, titles.get(book, book),
                               anchors[0] if anchors else ""))
        rows.append({"label": label or members[0].split("|", 1)[1],
                     "id": concept["concept_id"],
                     "size": len(members), "places": places_out})
    rows.sort(key=lambda row: (-row["size"], row["label"]))

    body = []
    for row in rows:
        links = []
        for book, title, anchor in row["places"]:
            href = "%s/index.html" % book
            if anchor:
                href += "#%s" % anchor
            links.append('<a href="%s">%s</a>'
                         % (html.escape(href), html.escape(title)))
        body.append("<dt>%s</dt>" % html.escape(row["label"]))
        body.append('<dd>%s</dd>' % ", ".join(links))
    total_terms = sum(len(rows) for rows in terms_by_book.values())
    count = ("%d books &middot; %d terms &middot; %d shared concepts &middot; "
             "%d terms waiting for a person"
             % (len(terms_by_book), total_terms, len(rows), len(review)))
    page = TEMPLATE.replace("{{COUNT}}", count)
    page = page.replace("{{N}}", str(len(rows)))
    page = page.replace("{{BODY}}", "\n".join(body))
    if not args.dry_run:
        path = os.path.join(corpus, "corpus-index.html")
        with open(path, "w", encoding="utf-8") as fh:
            fh.write(page)
    print("corpus index: %d books, %d terms, %d concepts, %d review | %.1f s"
          % (len(terms_by_book), total_terms, len(rows), len(review),
             time.time() - started))
    return 0


if __name__ == "__main__":
    sys.exit(main())
