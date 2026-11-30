#!/usr/bin/env python3
'''scripts/build_database.py - the corpus as a database.

The corpus is a repository of text files, and it is also a database.  This
builds the database from the repository: the books and what each of them
holds, the terms and where they are used, the concepts and the books in
them, the figures, the runs and the inventory, with a full-text index over
the terms, the concepts and the passages.

It is DERIVED.  The repository is the source of truth and the database is
rebuilt from it, so the database is stamped with what it was built from:
the commit, the rule that produced the links, and the hashes of the files
it read.

    python3 scripts/build_database.py --corpus-root <corpus>
    python3 scripts/build_database.py --corpus-root <corpus> --query amygdala
'''
import argparse
import hashlib
import json
import os
import sqlite3
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

DATABASE = 'index/corpus.db'

SCHEMA = '''
DROP TABLE IF EXISTS books;
DROP TABLE IF EXISTS concept_members;
DROP TABLE IF EXISTS figures;
DROP TABLE IF EXISTS runs;
DROP TABLE IF EXISTS inventory;
DROP TABLE IF EXISTS terms;
DROP TABLE IF EXISTS concepts;
DROP TABLE IF EXISTS passages;
DROP TABLE IF EXISTS meta;
CREATE TABLE books (
    name TEXT PRIMARY KEY, kind TEXT, terms INTEGER, forms INTEGER,
    concept_entries INTEGER, figure_blocks INTEGER, paragraphs INTEGER);
CREATE TABLE concept_members (
    concept_id TEXT, book TEXT, canonical TEXT);
CREATE INDEX concept_members_book ON concept_members (book, canonical);
CREATE TABLE figures (
    book TEXT, figure_id TEXT, caption TEXT, description TEXT, tier TEXT,
    picture TEXT);
CREATE TABLE runs (id TEXT, what TEXT, detail TEXT);
CREATE TABLE inventory (key TEXT PRIMARY KEY, value TEXT);
CREATE VIRTUAL TABLE terms USING fts5(
    book UNINDEXED, canonical UNINDEXED, label, scope, chapter,
    tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE concepts USING fts5(
    concept_id UNINDEXED, label, books,
    tokenize='unicode61 remove_diacritics 2');
CREATE VIRTUAL TABLE passages USING fts5(
    book UNINDEXED, canonical UNINDEXED, passage,
    tokenize='unicode61 remove_diacritics 2');
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);
'''


def read_jsonl(path):
    rows = []
    if not os.path.exists(path):
        return rows
    with open(path, encoding='utf-8') as fh:
        for line in fh:
            line = line.strip()
            if line:
                try:
                    rows.append(json.loads(line))
                except ValueError:
                    continue
    return rows


def read_json(path, default=None):
    try:
        with open(path, encoding='utf-8') as fh:
            return json.load(fh)
    except Exception:
        return default


def sha256_of(path):
    digest = hashlib.sha256()
    try:
        with open(path, 'rb') as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b''):
                digest.update(chunk)
    except OSError:
        return ''
    return digest.hexdigest()


def commit_of(corpus):
    try:
        out = subprocess.run(['git', 'rev-parse', 'HEAD'], cwd=corpus,
                             capture_output=True, text=True).stdout.strip()
        return out
    except Exception:
        return ''


def build(corpus, path):
    """The database, built from the repository."""
    directory = os.path.dirname(path)
    if directory:
        os.makedirs(directory, exist_ok=True)
    if os.path.exists(path):
        os.remove(path)
    con = sqlite3.connect(path)
    con.executescript(SCHEMA)
    terms = 0
    for name in sorted(os.listdir(os.path.join(corpus, 'index', 'occurrences'))):
        if not name.endswith('.jsonl'):
            continue
        book = name[:-len('.jsonl')]
        for row in read_jsonl(os.path.join(corpus, 'index', 'occurrences', name)):
            con.execute('INSERT INTO terms VALUES (?,?,?,?,?)',
                        (book, row.get('canonical') or '', row.get('label') or '',
                         row.get('scope') or '', row.get('chapter') or ''))
            terms += 1
    passages = 0
    for form in read_jsonl(os.path.join(corpus, 'index', 'links',
                                     'forms.jsonl')):
        canonical = form.get('canonical') or ''
        for book in form.get('books') or []:
            for text in (book.get('use') or '', book.get('wide') or ''):
                if not text:
                    continue
                con.execute('INSERT INTO passages VALUES (?,?,?)',
                            (book.get('book') or '', canonical, text))
                passages += 1
    concepts = 0
    for row in read_jsonl(os.path.join(corpus, 'index', 'concepts.jsonl')):
        members = row.get('members') or []
        books = []
        label = ''
        for member in members:
            book, _sep, canonical = member.partition('|')
            books.append('%s: %s' % (book, canonical))
            con.execute('INSERT INTO concept_members VALUES (?,?,?)',
                        (row.get('concept_id') or '', book, canonical))
        con.execute('INSERT INTO concepts VALUES (?,?,?)',
                    (row.get('concept_id') or '', label, '; '.join(books)))
        concepts += 1
    for book in sorted(os.listdir(corpus)):
        path = os.path.join(corpus, book)
        if not os.path.isdir(path) or book.startswith('.'):
            continue
        if not (os.path.isdir(os.path.join(path, 'chapters'))
                or os.path.exists(os.path.join(path, 'paragraphs.jsonl'))):
            continue
        terms_here = len(read_jsonl(os.path.join(corpus, 'index', 'terms',
                                                 '%s.jsonl' % book)))
        forms_here = len([row for row in read_jsonl(os.path.join(corpus, 'index',
                                                         'links', 'forms.jsonl'))
                          if any(item.get('book') == book
                                 for item in row.get('books') or [])])
        figures = read_json(os.path.join(path, 'figures.json'), {}) or {}
        paragraphs = len(read_jsonl(os.path.join(path, 'paragraphs.jsonl')))
        con.execute('INSERT INTO books VALUES (?,?,?,?,?,?,?)',
                    (book, 'machine corpus' if paragraphs else 'notes',
                     terms_here, forms_here, 0, len(figures.get('figure_map') or []),
                     paragraphs))
        for entry in figures.get('figure_map') or []:
            image = entry.get('image')
            if isinstance(image, dict):
                image = image.get('id') or ''
            con.execute('INSERT INTO figures VALUES (?,?,?,?,?,?)',
                        (book, entry.get('id') or '',
                         (entry.get('caption') or '')[:300],
                         (entry.get('description') or '')[:1200],
                         entry.get('tier') or '',
                         str(image or '')))
    inventory = read_json(os.path.join(corpus, 'index', 'manifest',
                                      'inventory.json'), {}) or {}
    for key, value in (inventory.get('totals') or {}).items():
        con.execute('INSERT INTO inventory VALUES (?,?)', (key, str(value)))
    run = read_json(os.path.join(corpus, 'index', 'manifest', 'link-run.json'),
                    {}) or {}
    judge = run.get('judge') or {}
    con.execute('INSERT INTO runs VALUES (?,?,?)',
                ('links', 'the run that judged every form',
                 json.dumps({'model': judge.get('model'),
                             'date': (run.get('dates') or {}).get('run'),
                             'cost': (run.get('money') or {}).get('links_total'),
                             'question_fingerprint': judge.get('question_fingerprint'),
                             'forms_answered': (run.get('completion') or {}).get('forms_answered')},
                            ensure_ascii=False)))
    settings = read_json(os.path.join(HERE, 'settings', 'pipeline.json'), {}) or {}
    rule = (settings.get('index') or {}).get('link_rule') or {}
    con.execute('INSERT INTO meta VALUES (?,?)', ('commit', commit_of(corpus)))
    con.execute('INSERT INTO meta VALUES (?,?)', ('rule_prompt_hash',
                 str(rule.get('prompt_hash') or '')))
    con.execute('INSERT INTO meta VALUES (?,?)', ('terms', str(terms)))
    con.execute('INSERT INTO meta VALUES (?,?)', ('concepts', str(concepts)))
    con.execute('INSERT INTO meta VALUES (?,?)', ('passages', str(passages)))
    for name, key in (('index/manifest/link.jsonl', 'link'),
                      ('index/concepts.jsonl', 'concepts'),
                      ('index/links/forms.jsonl', 'forms')):
        con.execute('INSERT INTO meta VALUES (?,?)',
                    ('hash:' + key, sha256_of(os.path.join(corpus, name))))
    con.commit()
    con.close()
    return terms, concepts, passages


def search(path, query, limit=25):
    """What the corpus holds for a word."""
    if not os.path.exists(path):
        return None
    con = sqlite3.connect(path)
    hits = []
    try:
        for row in con.execute(
                'SELECT book, label, chapter FROM terms WHERE terms MATCH ? '
                'ORDER BY rank LIMIT ?', (query, limit)):
            hits.append(('term',) + row)
        for row in con.execute(
                'SELECT concept_id, label, books FROM concepts '
                'WHERE concepts MATCH ? ORDER BY rank LIMIT ?', (query, limit)):
            hits.append(('concept',) + row)
        for row in con.execute(
                'SELECT book, canonical, passage FROM passages '
                'WHERE passages MATCH ? ORDER BY rank LIMIT ?', (query, limit)):
            hits.append(('passage',) + row)
    except sqlite3.OperationalError as exc:
        print('the query is not one FTS5 understands: %s' % exc)
    con.close()
    return hits


def main(argv=None):
    ap = argparse.ArgumentParser(prog='build_database.py')
    ap.add_argument('--corpus-root', required=True)
    ap.add_argument('--query', default='')
    ap.add_argument('--path', default='')
    args = ap.parse_args(argv)
    path = args.path or os.path.join(args.corpus_root, DATABASE)
    if args.query:
        hits = search(path, args.query)
        for row in hits or []:
            print(' | '.join(str(part)[:160] for part in row))
        return 0
    terms, concepts, passages = build(args.corpus_root, path)
    print('the database is written to', path)
    print('terms: %d | concepts: %d | passages: %d' % (terms, concepts, passages))
    return 0


if __name__ == '__main__':
    sys.exit(main())
