#!/usr/bin/env python3
'''scripts/build_inventory.py - the inventory of the corpus.

What the corpus holds, what it refuses, what it cannot say, and where every
number comes from.  The inventory is generated from the artefacts themselves,
so it cannot drift from them: every count is read out of the files it
describes, and the identities that must hold are checked and written down with
the result.  An identity that does not hold is written down as a gap, with the
numbers on both sides and what the difference is.

The bases matter.  A name, a book entry, a group and a form are four different
counts, and the corpus has more than one number for the same word.  Every
number here says which one it is.

    python3 scripts/build_inventory.py --corpus-root <corpus>
'''
import argparse
import collections
import glob
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

# the identities the corpus must hold, and that no README may excuse.  The
# gate does not trust the inventory to say which ones these are: it reads
# this list.
REQUIRED_IDENTITIES = (
    "the books grouped, the books unplaced and the books unanswered are the books of every form",
    "every form of the corpus has exactly one row in the manifest",
    "the forms of the corpus are the names the books share",
    "the concepts are the groups of the last answer to every form",
    "the answers of the manifest are the answers of the ledger",
    "the question the corpus asks is the question the rule registers",
    "the books of the corpus are the books of the terms and of the terms manifest",
    "the evidence of the corpus is the evidence of the run",
)

# the artefacts each identity needs.  An identity whose stage has not run yet
# has nothing to say: it says so, and it does not fail the build.  A library
# that has only been indexed is not a broken library, and a reader has to be
# able to see which parts of it are not there yet.
STAGES_THE_IDENTITY_NEEDS = {
    "the distinct names proposed are the names of the books added up":
        ["index/admission/replay.json"],
    "every distinct name was admitted, refused or quarantined":
        ["index/admission/replay.json"],
    "the names in more than one book are the forms and the held back":
        ["index/links/forms.jsonl", "index/links/held-back.jsonl"],
    "the gold set adds up": ["index/admission/replay.json"],
    "the concepts are the groups of two or more": ["index/concepts.jsonl"],
    "the books grouped, the books unplaced and the books unanswered are the books of every form":
        ["index/manifest/link.jsonl"],
    "every form of the corpus has exactly one row in the manifest":
        ["index/manifest/link.jsonl"],
    "the forms of the corpus are the names the books share":
        ["index/links/forms.jsonl"],
    "the concepts are the groups of the last answer to every form":
        ["index/links/form-judgments.jsonl"],
    "the answers of the manifest are the answers of the ledger":
        ["index/manifest/link.jsonl", "index/links/form-judgments.jsonl"],
    "the books of the corpus are the books of the terms and of the terms manifest":
        ["index/manifest/terms.jsonl"],
    "the evidence of the corpus is the evidence of the run":
        ["index/manifest/link-run.json"],
}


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


def main(argv=None):
    ap = argparse.ArgumentParser(prog='build_inventory.py')
    ap.add_argument('--corpus-root', required=True)
    ap.add_argument('--out', default='')
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    out_path = args.out or os.path.join(corpus, 'index', 'manifest',
                                         'inventory.json')

    books = []
    for name in sorted(os.listdir(corpus)):
        path = os.path.join(corpus, name)
        if not os.path.isdir(path) or name.startswith('.'):
            continue
        machine = os.path.exists(os.path.join(path, 'paragraphs.jsonl'))
        notes = os.path.isdir(os.path.join(path, 'chapters'))
        if not (machine or notes):
            continue
        books.append(name)

    terms = []
    for path in sorted(glob.glob(os.path.join(corpus, 'index', 'terms',
                                         '*.jsonl'))):
        terms.extend(read_jsonl(path))
    occurrences = 0
    for path in sorted(glob.glob(os.path.join(corpus, 'index', 'occurrences',
                                         '*.jsonl'))):
        occurrences += len(read_jsonl(path))
    forms = read_jsonl(os.path.join(corpus, 'index', 'links', 'forms.jsonl'))
    held = read_jsonl(os.path.join(corpus, 'index', 'links',
                                   'held-back.jsonl'))
    concepts = read_jsonl(os.path.join(corpus, 'index', 'concepts.jsonl'))
    manifest_rows = read_jsonl(os.path.join(corpus, 'index', 'manifest',
                                         'link.jsonl'))
    rejected = read_jsonl(os.path.join(corpus, 'index',
                                       'terms_rejected.jsonl'))
    replay = read_json(os.path.join(corpus, 'index', 'admission',
                                    'replay.json'), {}) or {}
    run = read_json(os.path.join(corpus, 'index', 'manifest',
                                 'link-run.json'), {}) or {}
    figure_read = read_json(os.path.join(corpus, 'index', 'manifest',
                                         'figure-read.json'), {}) or {}
    # the settings of the library are its own, and the environment names
    # them; without that, the ones of the tool are read
    try:
        from book2corpus.pipeline import Settings as _Settings
        settings = _Settings().values
    except Exception:
        settings = read_json(os.path.join(HERE, 'settings', 'pipeline.json'), {}) or {}
    index_settings = settings.get('index') or {}

    names = collections.Counter(row.get('canonical') for row in terms)
    books_per_name = collections.defaultdict(set)
    for row in terms:
        books_per_name[row.get('canonical')].add(row.get('term_id', '').split(':')[0])
    shared_names = [name for name, books in books_per_name.items() if len(books) > 1]
    form_names = set(form.get('canonical') for form in forms)
    held_names = set()
    for row in held:
        if isinstance(row, dict):
            held_names.add(row.get('canonical'))
        else:
            held_names.add(row)
    reasons = collections.Counter(row.get('reason') for row in rejected)
    groups = sum(1 for concept in concepts if concept.get('size', 0) > 1)
    members = set()
    for concept in concepts:
        for member in concept.get('members') or []:
            members.add(member)

    identities = []

    def identity(name, left, right, note='', base_left='', base_right='',
                 waivable=True):
        identities.append({'name': name, 'left': left, 'right': right,
                           'holds': left == right, 'note': note,
                           'base_left': base_left, 'base_right': base_right,
                           'waivable': waivable})

    identity('the term entries and the occurrence entries are the same set',
             len(terms), occurrences,
             'a book entry is a term in a book, counted the same way in both',
             'book entries', 'book entries')
    identity('the distinct names proposed are the names of the books added up',
             replay.get('unique_names'),
             sum((row.get('names') or 0)
                 for row in (replay.get('per_book') or {}).values()),
             'a name is proposed once per book, and the distinct names are counted once',
             'distinct names', 'the sum of the names of the books')
    tiers = replay.get('tiers') or {}
    identity('every distinct name was admitted, refused or quarantined',
             replay.get('unique_names'), sum(tiers.values()),
             'the admission tiers cover every distinct name',
             'distinct names', 'distinct names')
    identity('the names in more than one book are the forms and the held back',
             len(shared_names), len(form_names) + len(held_names),
             'a name in two books is a form, unless it is a name and not a sense',
             'distinct names in more than one book',
             'the forms plus the held back')
    exceptions = read_jsonl(os.path.join(corpus, 'index', 'gold',
                                         'exceptions.jsonl'))
    identity('the gold set adds up',
             replay.get('gold_terms'),
             (replay.get('gold_admitted_by_the_new_rules') or 0)
             + (replay.get('gold_held_for_a_person') or 0)
             + (replay.get('gold_rejected_by_the_new_rules') or 0)
             + len(exceptions),
             'the gold set is the books own terms, ruled on by the same rules, with the exceptions a person reviewed',
             'gold terms', 'gold terms')
    identity('the concepts are the groups of two or more',
             len(concepts), groups,
             'a concept is a group of two or more books',
             'concepts', 'groups of two or more')
    # the sources.  A name in two or more books is a form of the corpus,
    # unless it is a name and not a sense, and the books of that form are the
    # books that carry the name.  The terms are written by the stage that
    # reads the books, so a check anchored here cannot be fooled by a later
    # stage that drops a row: the corpus lost 2,955 forms once, and every
    # check that was built on the manifest held.
    books_of_name = collections.defaultdict(set)
    for row in terms:
        books_of_name[row.get('canonical')].add(row.get('term_id', '').split(':')[0])
    expected_forms = set(name for name, books in books_of_name.items()
                         if len(books) > 1) - held_names
    books_of_every_form = sum(len(books_of_name.get(name, set()))
                               for name in expected_forms)
    attestations = {}
    for form in forms:
        books_of_form = set()
        for item in form.get("books") or []:
            books_of_form.add(item.get("book"))
        attestations[form.get("canonical")] = books_of_form
    # the books of every form, one form at a time: the books the judge
    # grouped and the books it left unplaced are exactly the books that
    # carry the name.  The forms are compared one by one and not added up,
    # because one form losing a book and another gaining one would cancel
    # in a total.
    forms_exact = 0
    forms_short = 0
    forms_over = 0
    books_double = 0
    forms_with_a_double = 0
    books_grouped = 0
    books_unplaced = 0
    forms_checked = 0
    books_unanswered = 0
    for row in manifest_rows:
        canonical = row.get("unit")
        books_of_form = books_of_name.get(canonical)
        if books_of_form is None or canonical not in expected_forms:
            continue
        forms_checked += 1
        placed = set(row.get("books") or [])
        unplaced = set(row.get("unplaced") or [])
        # a book the judge did not name even after the form was asked again
        # is not unplaced: it is a third state, and it is counted here
        unanswered = set(row.get("unanswered") or [])
        both = placed | unplaced | unanswered
        books_grouped += len(placed)
        books_unplaced += len(unplaced)
        books_unanswered += len(unanswered)
        double = ((placed & unplaced) | (placed & unanswered)
                  | (unplaced & unanswered))
        if both == books_of_form and not double:
            forms_exact += 1
        elif len(both) < len(books_of_form):
            forms_short += 1
        else:
            forms_over += 1
        if double:
            forms_with_a_double += 1
            books_double += len(double)
    identity("the books grouped, the books unplaced and the books unanswered are the books of every form",
             forms_exact, len(expected_forms),
             "for every form the books the judge grouped, the books it left unplaced and the books it did not name even when it was asked again are exactly the books that carry the name, form by form",
             "the forms whose books add up", "the forms of the corpus",
             waivable=False)
    seventh = identities[-1]
    seventh["forms_checked"] = forms_checked
    seventh["forms_in_the_corpus"] = len(expected_forms)
    seventh["books_grouped_and_unplaced"] = books_grouped + books_unplaced
    seventh["books_unanswered"] = books_unanswered
    seventh["books_of_every_form"] = books_of_every_form
    seventh["forms_with_a_book_missing"] = forms_short
    seventh["forms_with_a_book_extra"] = forms_over
    seventh["books_in_two_groups"] = books_double
    seventh["forms_with_a_double_book"] = forms_with_a_double
    if forms_short or forms_over or books_double:
        seventh["holds"] = False
        seventh["note"] = (seventh["note"]
                           + "; a form is short or over, or a book is both grouped and unplaced")
    # the forms of the corpus against the rows of the manifest.  The names are
    # compared and not the counts: one form can have two rows, and a duplicate
    # can hide a form that is missing.
    manifest_unit_list = [row.get("unit") for row in manifest_rows]
    manifest_units = set(manifest_unit_list)
    duplicate_units = sorted(unit for unit, number
                             in collections.Counter(manifest_unit_list).items()
                             if number > 1)
    forms_with_a_row = len(expected_forms & manifest_units)
    missing_forms = sorted(expected_forms - manifest_units)
    rows_with_no_form = sorted(manifest_units - expected_forms)
    identity("every form of the corpus has exactly one row in the manifest",
             forms_with_a_row, len(expected_forms),
             "the forms of the corpus and the rows of the manifest are the same names, one row each",
             "the forms of the corpus the manifest carries", "the forms of the corpus",
             waivable=False)
    coverage = identities[-1]
    coverage["forms_missing_from_the_manifest"] = len(missing_forms)
    coverage["rows_with_no_form"] = len(rows_with_no_form)
    coverage["duplicate_rows"] = len(duplicate_units)
    coverage["manifest_rows"] = len(manifest_rows)
    coverage["manifest_units"] = len(manifest_units)
    coverage["missing_forms"] = missing_forms[:50]
    coverage["rows_named"] = rows_with_no_form[:50]
    coverage["duplicate_units"] = duplicate_units[:50]
    if missing_forms or rows_with_no_form or duplicate_units:
        coverage["holds"] = False
        coverage["note"] = (coverage["note"]
                            + "; a form is missing, a row has no form, or a row is there twice")
    # the forms of the corpus against the books that carry the name.  The
    # attestations are checked against the terms, so a form that is lost in
    # the attestations shows here and not only in the manifest.
    forms_matching = 0
    forms_mismatching = []
    for name in sorted(expected_forms):
        have = attestations.get(name)
        if have is not None and have == books_of_name.get(name, set()):
            forms_matching += 1
        else:
            forms_mismatching.append(name)
    identity("the forms of the corpus are the names the books share",
             forms_matching, len(expected_forms),
             "every name the books share, and not held back, is a form of the corpus with the books that carry the name",
             "the forms that match the books", "the names the books share",
             waivable=False)
    anchors = identities[-1]
    anchors["forms_in_the_attestations"] = len(attestations)
    anchors["forms_that_do_not_match"] = len(forms_mismatching)
    anchors["names_named"] = forms_mismatching[:50]
    if forms_mismatching:
        anchors["holds"] = False
        anchors["note"] = (anchors["note"]
                            + "; a name the books share is not a form of the corpus, or its books differ")
    # the concepts against the ledger.  The concepts are the groups of the
    # last answer to every form, and the ledger is where they are read from,
    # so a concept that is lost shows here.
    ledger_rows = read_jsonl(os.path.join(corpus, 'index', 'links',
                                          'form-judgments.jsonl'))
    judge_model = (run.get('judge') or {}).get('model') or ''
    last_answer = {}
    for row in ledger_rows:
        if judge_model and row.get('model') and row.get('model') != judge_model:
            continue
        canonical = row.get('canonical')
        if canonical is None:
            continue
        last_answer[canonical] = row
    expected_groups = set()
    for canonical, row in last_answer.items():
        for group in row.get('groups') or []:
            group_members = frozenset("%s|%s" % (book, canonical)
                                   for book in group)
            if len(group_members) >= 2:
                expected_groups.add(group_members)
    actual_groups = [frozenset(concept.get('members') or [])
                     for concept in concepts]
    actual_set = set(actual_groups)
    # the groups are sets of members, and a set of sets has no order of
    # its own, so they are sorted by what they hold
    groups_not_expected = sorted(expected_groups - actual_set,
                                 key=lambda group: sorted(group))
    concepts_not_expected = sorted(actual_set - expected_groups,
                                   key=lambda group: sorted(group))
    duplicated_concepts = [group for group, number
                           in collections.Counter(actual_groups).items()
                           if number > 1]
    small_concepts = [group for group in actual_set if len(group) < 2]
    identity("the concepts are the groups of the last answer to every form",
             len(expected_groups), len(actual_groups),
             "the concepts of the corpus are the groups of the last answer to every form, and the ledger is where they are read from",
             "the groups of the last answers", "the concepts",
             waivable=False)
    concepts_identity = identities[-1]
    concepts_identity["groups_not_in_the_concepts"] = len(groups_not_expected)
    concepts_identity["concepts_not_in_the_groups"] = len(concepts_not_expected)
    concepts_identity["duplicate_concepts"] = len(duplicated_concepts)
    concepts_identity["concepts_with_fewer_than_two_members"] = len(small_concepts)
    if groups_not_expected or concepts_not_expected or duplicated_concepts or small_concepts:
        concepts_identity["holds"] = False
        concepts_identity["note"] = (concepts_identity["note"]
                                     + "; a concept is lost, or there is one that is not a group")
    # the answers of the manifest against the answers of the ledger.  The
    # manifest names the answer it carries by its hash, so a row the ledger
    # loses, or a row the ledger holds twice, is named here.
    ledger_by_key = collections.defaultdict(list)
    for row in ledger_rows:
        ledger_by_key[row.get("key")].append(row)
    answers_pinned = 0
    answers_missing = []
    answers_twice = []
    answers_not_the_last = []
    for row in manifest_rows:
        key = row.get("key")
        hits = [item for item in (ledger_by_key.get(key) or [])
                if item.get("canonical") == row.get("unit")]
        if len(hits) != 1:
            if not hits:
                answers_missing.append(row.get("unit"))
            else:
                answers_twice.append(row.get("unit"))
            continue
        # and it is the last answer the ledger holds for that form: a row
        # the ledger lost would leave an earlier answer as the last one
        last = last_answer.get(row.get("unit"))
        if last is None or last.get("key") != key:
            answers_not_the_last.append(row.get("unit"))
            continue
        answers_pinned += 1
    # and the ledger holds no answer for a form the manifest does not carry:
    # an answer that points at nothing is a lost form
    carried = set(row.get("unit") for row in manifest_rows)
    answers_for_nothing = sorted(set(row.get("canonical") for row in ledger_rows
                                    if row.get("model") == (run.get("judge") or {}).get("model")
                                    and row.get("canonical") not in carried))
    identity("the answers of the manifest are the answers of the ledger",
             answers_pinned, len(manifest_rows),
             "every answer the manifest carries is an answer of the ledger, is there once, and is the last answer the ledger holds for that form",
             "the answers of the manifest the ledger holds", "the answers of the manifest",
             waivable=False)
    answers_identity = identities[-1]
    answers_identity["answers_not_in_the_ledger"] = len(answers_missing)
    answers_identity["answers_in_the_ledger_twice"] = len(answers_twice)
    answers_identity["answers_that_are_not_the_last"] = len(answers_not_the_last)
    answers_identity["forms_named"] = (answers_missing + answers_twice
                                         + answers_not_the_last)[:50]
    answers_identity["answers_for_a_form_the_manifest_does_not_carry"] = len(answers_for_nothing)
    answers_identity["forms_not_carried"] = answers_for_nothing[:50]
    if answers_missing or answers_twice or answers_not_the_last or answers_for_nothing:
        answers_identity["holds"] = False
        answers_identity["note"] = (answers_identity["note"]
                                    + "; an answer of the manifest is not in the ledger, is there twice, or is not the last one")
    # the question the corpus asks against the question the rule registers.
    # The rule is a prompt template in the code and a hash in the settings,
    # and a corpus that is judged under a question the settings do not name is
    # a corpus whose links belong to another rule.
    import hashlib as _hashlib
    import importlib.util as _util
    _judge_path = os.path.join(HERE, "scripts", "judge_forms.py")
    templates = []
    try:
        _spec = _util.spec_from_file_location("judge_forms_for_hash", _judge_path)
        _module = _util.module_from_spec(_spec)
        _spec.loader.exec_module(_module)
        templates = [("the prompt", _module.FORM_PROMPT),
                     ("the escalation prompt", _module.ESCALATE_PROMPT)]
    except Exception:
        templates = []
    rule = index_settings.get("link_rule") or {}
    registered = [("the prompt", rule.get("prompt_hash")),
                  ("the escalation prompt", rule.get("escalate_prompt_hash"))]
    question_matches = 0
    question_changed = []
    for (name, template), (_label, wanted) in zip(templates, registered):
        got = _hashlib.sha256(template.encode("utf-8")).hexdigest()
        if wanted and got == wanted:
            question_matches += 1
        else:
            question_changed.append(name)
    identity("the question the corpus asks is the question the rule registers",
             question_matches, len(templates),
             "the prompt the judge is given is the prompt the rule registers by its hash, so a corpus judged under another question is named",
             "the questions that match the registration", "the questions the rule names",
             waivable=False)
    question_identity = identities[-1]
    question_identity["questions_changed"] = question_changed
    if question_changed:
        question_identity["holds"] = False
        question_identity["note"] = (question_identity["note"]
                                      + "; the question the corpus asks is not the question the rule registers")
    # the books of the corpus against the books of the terms.  The books are
    # the folders the corpus is made of, and the terms are what the stage
    # that reads those books wrote, so a book that is lost between the two
    # shows here.
    term_books = set()
    for path in glob.glob(os.path.join(corpus, 'index', 'terms', '*.jsonl')):
        term_books.add(os.path.basename(path)[:-len('.jsonl')])
    # and the books the terms manifest names: the manifest of the stage that
    # read the books is a third account of them, and a book that is lost
    # from the folders and from the terms is still in it
    manifest_books = set()
    for row in read_jsonl(os.path.join(corpus, 'index', 'manifest',
                                       'terms.jsonl')):
        unit = str(row.get('unit') or '')
        if unit:
            manifest_books.add(unit.split('/')[0])
    identity("the books of the corpus are the books of the terms and of the terms manifest",
             len(manifest_books), len(books),
             "every book of the corpus has its terms, every set of terms has a book of the corpus, and the terms manifest names the same books",
             "the books of the terms manifest", "the books of the corpus",
             waivable=False)
    books_identity = identities[-1]
    books_identity["books_without_terms"] = sorted(set(books) - term_books)
    books_identity["terms_without_a_book"] = sorted(term_books - set(books))
    books_identity["books_not_in_the_terms_manifest"] = sorted(set(books) - manifest_books)
    books_identity["books_in_the_manifest_without_a_book"] = sorted(manifest_books - set(books))
    books_identity["books_with_terms"] = len(term_books)
    if (books_identity["books_without_terms"] or books_identity["terms_without_a_book"]
            or books_identity["books_not_in_the_terms_manifest"]
            or books_identity["books_in_the_manifest_without_a_book"]):
        books_identity["holds"] = False
        books_identity["note"] = (books_identity["note"]
                                   + "; a book of the corpus has no terms, the terms have no book, or the terms manifest names another book")
    # the evidence of the run: the cache of the answers, the ledger and the
    # forms.  The run record names them by their hash, and the run record is
    # written by the stage that judged and not by the build, so a cache that
    # is swapped after the run is named here.
    evidence = run.get("evidence") or {}
    evidence_matching = 0
    evidence_changed = []
    for name, path in (("cache", "index/links/form-answers.jsonl"),
                       ("ledger", "index/links/form-judgments.jsonl"),
                       ("forms", "index/links/forms.jsonl")):
        wanted = (evidence.get(name) or {}).get("sha256")
        if not wanted:
            continue
        if sha256_of(os.path.join(corpus, path)) == wanted:
            evidence_matching += 1
        else:
            evidence_changed.append(path)
    identity("the evidence of the corpus is the evidence of the run",
             evidence_matching, 3,
             "the cache of the answers, the ledger and the forms are the ones the run was made on, named by their hash in the run record",
             "the evidence that matches the run", "the files the run names",
             waivable=False)
    evidence_identity = identities[-1]
    evidence_identity["files_changed"] = evidence_changed
    if evidence_changed or evidence_matching < 3:
        evidence_identity["holds"] = False
        evidence_identity["note"] = (evidence_identity["note"]
                                     + "; the evidence of the corpus is not the evidence of the run")
    # the stages that have not run yet: an identity that needs one of them
    # has nothing to say, and says so, and does not fail the build
    not_built = []
    for item in identities:
        needed = STAGES_THE_IDENTITY_NEEDS.get(item["name"])
        missing = []
        if needed:
            missing = [path for path in needed
                       if not os.path.exists(os.path.join(corpus, path))]
        if missing:
            item["state"] = "not_built"
            item["left"] = None
            item["right"] = None
            item["note"] = (item["note"] + "; the stage that answers this has not"
                            " run yet: " + ", ".join(missing))
            not_built.append(item["name"])
        else:
            item["state"] = "holds" if item["holds"] else "gap"
    # the identities that no README may excuse.  A form the manifest does not
    # carry, or a form whose books do not add up, is a broken corpus and not
    # a gap a reader can be told about.
    broken = [item for item in identities
              if item["name"] in REQUIRED_IDENTITIES and item["state"] == "gap"]
    gaps = []
    for item in identities:
        if item["state"] == "gap":
            gaps.append({'name': item['name'], 'left': item['left'],
                         'right': item['right'],
                         'difference': (item['left'] or 0) - (item['right'] or 0),
                         'note': item['note']})

    per_book = []
    for name in books:
        book_terms = len(read_jsonl(os.path.join(corpus, 'index', 'terms',
                                                  '%s.jsonl' % name)))
        book_forms = len([form for form in forms
                          if any(item.get('book') == name
                                 for item in form.get('books') or [])])
        book_members = len([member for member in members
                            if member.startswith(name + '|')])
        figures = read_json(os.path.join(corpus, name, 'figures.json'), {}) or {}
        paragraphs = len(read_jsonl(os.path.join(corpus, name,
                                              'paragraphs.jsonl')))
        per_book.append({'book': name,
                         'kind': 'machine corpus' if paragraphs else 'notes',
                         'terms': book_terms,
                         'forms': book_forms,
                         'concept_entries': book_members,
                         'figure_blocks': len(figures.get('figure_map') or []),
                         'paragraphs': paragraphs})

    # the evidence: how much of it is cut off, at the narrow window the
    # judge reads first and at the wide one it asks for when the narrow
    # one shows no sense.  A passage sitting exactly at the wide cap is
    # evidence the builder could not keep whole.
    narrow = 0
    wide_at_cap = 0
    evidence_books = 0
    for form in forms:
        for book in form.get('books') or []:
            evidence_books += 1
            passage = book.get('use') or ''
            if len(passage) >= 300:
                narrow += 1
            wider = book.get('wide') or ''
            if wider and len(wider) >= 2400:
                wide_at_cap += 1
    evidence = {'books': evidence_books,
                'at_the_narrow_cap': narrow,
                'share_at_the_narrow_cap': round(narrow / float(evidence_books), 4) if evidence_books else 0.0,
                'at_the_wide_cap': wide_at_cap,
                'share_at_the_wide_cap': round(wide_at_cap / float(evidence_books), 4) if evidence_books else 0.0}

    rule = index_settings.get('link_rule') or {}
    inventory = {
        'what': 'the inventory of the corpus: what it holds, what it refuses, and where every number comes from',
        'generated': '2026-11-28',
        'bases': 'a name, a book entry, a group and a form are four different counts, and every number here says which one it is',
        'books': per_book,
        'totals': {'books': len(books),
                   'book_entries': len(terms),
                   'distinct_names': len(names),
                   'names_in_more_than_one_book': len(shared_names),
                   'forms': len(forms),
                   'held_back': len(held),
                   'concepts': len(concepts),
                   'concept_entries': len(members),
                   'refused_entries': len(rejected),
                   'figure_blocks': sum(row['figure_blocks'] for row in per_book),
                   'paragraphs': sum(row['paragraphs'] for row in per_book)},
        'identities': identities,
        'not_built': not_built,
        'evidence': evidence,
        'gaps': gaps,
        'rule': {'registered': rule.get('registered'),
                 'outcomes': rule.get('outcomes'),
                 'evidence_window': rule.get('evidence_window'),
                 'prompt_hash': rule.get('prompt_hash'),
                 'why': rule.get('why'),
                 'read': index_settings.get('link_read') or {}},
        'runs': [{'what': 'the run that judged every form',
                  'model': (run.get('judge') or {}).get('model'),
                  'date': (run.get('dates') or {}).get('run'),
                  'cost': (run.get('money') or {}).get('links_total'),
                  'question_fingerprint': (run.get('judge') or {}).get('question_fingerprint'),
                  'forms_answered': (run.get('completion') or {}).get('forms_answered'),
                  'forms_unanswered': (run.get('completion') or {}).get('forms_unanswered')},
                 {'what': 'the read of the ninety demotions',
                  'demotions': (figure_read.get('result') or {}).get('demotions'),
                  'confirmed': (figure_read.get('result') or {}).get('confirmed'),
                  'controls': (figure_read.get('result') or {}).get('controls'),
                  'outcome': (figure_read.get('result') or {}).get('outcome')}],
        'refusals_by_reason': dict(reasons),
        'gold_exceptions': exceptions,
        'admission_by_book': replay.get('per_book') or {},
        'admission_totals': {'names_proposed': replay.get('names_replayed'),
                             'distinct_names': replay.get('unique_names'),
                             'admitted': (tiers or {}).get('admit'),
                             'refused': (tiers or {}).get('reject'),
                             'quarantined': (tiers or {}).get('quarantine'),
                             'gold_terms': replay.get('gold_terms'),
                             'gold_admitted': replay.get('gold_admitted_by_the_new_rules'),
                             'gold_held': replay.get('gold_held_for_a_person'),
                             'gold_refused': replay.get('gold_rejected_by_the_new_rules')},
        'input_hashes': {'index/manifest/link.jsonl': sha256_of(os.path.join(corpus, 'index', 'manifest', 'link.jsonl')),
                         'index/concepts.jsonl': sha256_of(os.path.join(corpus, 'index', 'concepts.jsonl')),
                         'index/links/forms.jsonl': sha256_of(os.path.join(corpus, 'index', 'links', 'forms.jsonl')),
                         'index/admission/replay.json': sha256_of(os.path.join(corpus, 'index', 'admission', 'replay.json'))},
        'lineage': {'computed_from_the_lineage': [
                     'the books and what each of them holds',
                     'the counts of terms, entries, forms, concepts and refusals',
                     'the identities that must sum, and the gaps that do not',
                     'the rule, the window and the hash of the prompt',
                     'the runs: the model, the date, the cost and the question fingerprint'],
                    'needs_a_label': [
                     'how good the links are: a rate needs a judge and a reader that agree, and the readers do not',
                     'whether the concept count is above or below the number of shared senses: that needs the senses themselves',
                     'whether a picture is the figure the text names: that needs a reader of the pictures',
                     'whether the demotions are right: the read did not confirm them']},
        'never_claims': ['a judge error rate or accuracy',
                          'that the concept count is a bound on the shared senses',
                          'that anything in the corpus is verified',
                          'that no placement is waiting for a person, because the placements are right',
                          'that one judge is better than another by more than the readers differ']}

    with open(out_path, 'w', encoding='utf-8') as fh:
        json.dump(inventory, fh, indent=1, ensure_ascii=False, sort_keys=True)
        fh.write(chr(10))
    print('the inventory is written to', out_path)
    print('the books:', len(books), '| the book entries:', len(terms),
          '| the forms:', len(forms), '| the concepts:', len(concepts))
    for item in identities:
        state = item.get('state') or ('holds' if item['holds'] else 'gap')
        if state == 'not_built':
            shown = 'not built yet'
        elif state == 'holds':
            shown = 'holds'
        else:
            shown = 'GAP %s vs %s' % (item['left'], item['right'])
        print('  %-54s %s' % (item['name'][:54], shown))
    if gaps:
        print('the gaps:', len(gaps), '- the inventory names them and the README must too')
    if broken:
        # the inventory that was written is the failing one, so the corpus
        # never keeps the old inventory that passed
        print('FAILED: the corpus does not hold the identity it must hold,')
        print('        and a README that names the gap does not excuse it')
        for item in broken:
            print('  ', item['name'])
            print('    the two sides:', item['left'], 'against', item['right'])
            for name in item.get('missing_forms') or []:
                print('    the form the manifest does not carry:', name)
            if len(item.get('missing_forms') or []) < item.get('forms_missing_from_the_manifest', 0):
                print('    and %d more'
                      % (item['forms_missing_from_the_manifest']
                         - len(item['missing_forms'])))
            for name in item.get('rows_named') or []:
                print('    the row the corpus has no form for:', name)
            for name in item.get('forms_named') or []:
                print('    the answer of the manifest is not the ledger own:', name)
            for name in item.get('forms_not_carried') or []:
                print('    the ledger answers a form the manifest does not carry:', name)
            for name in item.get('books_without_terms') or []:
                print('    the book of the corpus without its terms:', name)
            for name in item.get('books_not_in_the_terms_manifest') or []:
                print('    the book of the corpus that the terms manifest does not name:', name)
            for name in item.get('books_in_the_manifest_without_a_book') or []:
                print('    the book the terms manifest names and the corpus does not hold:', name)
            for name in item.get('terms_without_a_book') or []:
                print('    the terms with no book of the corpus:', name)
            for name in item.get('duplicate_units') or []:
                print('    the row that is there twice:', name)
            for name in item.get('names_named') or []:
                print('    the name the books share that is not a form:', name)
            if item.get('concepts_not_in_the_groups'):
                print('    the concepts that are not a group of any answer:',
                      item['concepts_not_in_the_groups'])
            if item.get('groups_not_in_the_concepts'):
                print('    the groups of the answers that are not a concept:',
                      item['groups_not_in_the_concepts'])
            if item.get('duplicate_concepts'):
                print('    the concepts that are there twice:',
                      item['duplicate_concepts'])
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())

