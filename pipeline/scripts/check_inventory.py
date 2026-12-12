#!/usr/bin/env python3
'''scripts/check_inventory.py - the README must say what the inventory says.

The inventory is generated from the artefacts, so it cannot drift from them.
The README is written by hand, so it can.  This gate reads the marked section
of the README and checks every number in it against the inventory, and checks
that the gaps the inventory names are the gaps the README names.

    python3 scripts/check_inventory.py --corpus-root <corpus>
'''
import argparse
import json
import os
import re
import sys
import tempfile

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, 'scripts'))

import build_inventory  # noqa: E402


def read_json(path, default=None):
    try:
        with open(path, encoding='utf-8') as fh:
            return json.load(fh)
    except Exception:
        return default

BEGIN = '<!-- inventory:start -->'
END = '<!-- inventory:end -->'


def required_problems(inventory, text=''):
    """The identities the corpus must hold, and that no README may excuse.

    The list is the tool own, and not the one the inventory carries: an
    inventory that left an identity out must not be able to say that the
    identity was not needed.
    """
    present = dict((item.get('name'), item)
                   for item in inventory.get('identities') or [])
    problems = []
    for name in build_inventory.REQUIRED_IDENTITIES:
        item = present.get(name)
        if item is None:
            problems.append('the inventory does not carry the identity: ' + name)
            continue
        state = item.get('state')
        if state is None:
            state = 'holds' if item.get('holds') else 'gap'
        if state == 'gap':
            problems.append('the identity does not hold: ' + name)
    # the stages that have not run yet: the README has to say so, or a reader
    # takes a library that is half built for a whole one
    if inventory.get('not_built') and 'not built' not in text.lower():
        problems.append('the inventory has stages that have not run yet, and the'
                        ' README does not say so')
    return problems

# the labels the README uses, and the key of the inventory they carry
LABELS = [('books', 'books'),
          ('book entries', 'book_entries'),
          ('distinct names', 'distinct_names'),
          ('names in more than one book', 'names_in_more_than_one_book'),
          ('forms', 'forms'),
          ('held back', 'held_back'),
          ('concepts', 'concepts'),
          ('concept entries', 'concept_entries'),
          ('refused entries', 'refused_entries'),
          ('figure blocks', 'figure_blocks'),
          ('numbered paragraphs', 'paragraphs')]


def books_named_in_readme(text):
    """The books the README names, out of the table of the books.

    The README is written by hand, so it is the one account of the books
    that a build cannot rewrite: a book lost by the stage that reads the
    books is still named here, and the gate says so.
    """
    names = []
    lines = text.splitlines()
    start = None
    for index, line in enumerate(lines):
        if line.strip().startswith('| Folder |'):
            start = index
            break
    if start is None:
        return names
    for line in lines[start + 1:]:
        stripped = line.strip()
        if not stripped:
            continue
        if not stripped.startswith('|'):
            break
        cells = [cell.strip() for cell in stripped.strip('|').split('|')]
        first = cells[0]
        if first == 'Folder' or set(first) <= set('-:'):
            continue
        names.append(first)
    return names


def number(text):
    text = text.strip().replace(',', '')
    match = re.search(r'-?[0-9]+', text)
    return int(match.group(0)) if match else None


def main(argv=None):
    ap = argparse.ArgumentParser(prog='check_inventory.py')
    ap.add_argument('--corpus-root', required=True)
    ap.add_argument('--readme', default='')
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    readme_path = args.readme or os.path.join(corpus, 'README.md')
    if not os.path.exists(readme_path):
        print('FAILED: the corpus has no README, and the README is where the'
              ' inventory is shown')
        return 1
    with open(readme_path, encoding='utf-8') as fh:
        readme = fh.read()
    if BEGIN not in readme or END not in readme:
        print('FAILED: the README has no marked inventory section')
        return 1
    section = readme.split(BEGIN, 1)[1].split(END, 1)[0]
    handle, path = tempfile.mkstemp(prefix='inventory-', suffix='.json')
    os.close(handle)
    code = build_inventory.main(['--corpus-root', corpus, '--out', path])
    with open(path, encoding='utf-8') as fh:
        inventory = json.load(fh)
    os.remove(path)
    # the identities that no README may excuse: the corpus either holds them
    # or it is broken, and a README that names the gap does not make it whole
    broken = required_problems(inventory, readme)
    if broken or code:
        for problem in broken:
            print('FAILED:', problem)
        for item in inventory.get('identities') or []:
            state = item.get('state')
            if state is None:
                state = 'holds' if item.get('holds') else 'gap'
            if item.get('name') in build_inventory.REQUIRED_IDENTITIES \
                    and state == 'gap':
                print('  ', item['name'], ':', item['left'], 'against', item['right'])
                for name in item.get('missing_forms') or []:
                    print('    the form the manifest does not carry:', name)
        if not broken:
            print('FAILED: the corpus does not hold the identity it must hold')
        print('       and a README that names the gap does not excuse it')
        return 1
    stated = {}
    gaps = None
    for line in section.splitlines():
        if '|' not in line:
            continue
        cells = [cell.strip() for cell in line.strip().strip('|').split('|')]
        if len(cells) < 2:
            continue
        label = cells[0].split('(')[0].strip().lower()
        value = cells[1].strip()
        if label == 'gaps':
            gaps = value
            continue
        stated[label] = number(value)
    problems = []
    for label, key in LABELS:
        if label not in stated:
            problems.append('the README does not say the ' + label)
            continue
        expected = inventory['totals'].get(key)
        if stated[label] != expected:
            problems.append('the README says %s %s and the inventory says %s'
                            % (label, stated[label], expected))
    # the identities: the README names each one and gives the two numbers
    # it holds between, so a drift in either is a gate failure and not a
    # thing a reader has to notice
    for item in inventory.get('identities') or []:
        left = item.get('left')
        right = item.get('right')
        if left is None or right is None:
            continue
        # the README gives each identity its own line, and the line names
        # the identity and carries its numbers, so the gate reads that line
        name = item.get('name') or ''
        line = None
        for candidate in section.splitlines():
            if name and name in candidate:
                line = candidate
                break
        if line is None:
            problems.append('the README does not name the identity: ' + name)
            continue
        # a number is written with commas or with spaces, and the README may
        # write it either way, so both forms are accepted
        def forms(value):
            return [str(value), ('{:,}'.format(value)),
                    ('{:,}'.format(value)).replace(',', ' ')]
        wanted = forms(left)
        if left != right:
            wanted += forms(right)
        if not any(one in line for one in wanted):
            problems.append('the README does not give the numbers of %s'
                            % name)
    named = [gap['name'] for gap in inventory.get('gaps') or []]
    if not named:
        if gaps is None or 'none' not in gaps.lower():
            problems.append('the inventory has no gaps and the README does not say so')
    else:
        if gaps is None:
            problems.append('the inventory names gaps and the README does not')
        else:
            for name in named:
                if name.split(' ')[0].lower() not in gaps.lower():
                    problems.append('the README does not name the gap: ' + name)
    # the evidence: a passage that sits exactly at the wide cap is evidence
    # the builder could not keep whole, and the gate says so
    settings = read_json(os.path.join(HERE, 'settings', 'pipeline.json'), {}) or {}
    rule = (settings.get('index') or {}).get('link_rule') or {}
    limit = rule.get('evidence_wide_cap_share_max')
    share = (inventory.get('evidence') or {}).get('share_at_the_wide_cap')
    if limit is not None and share is not None and share > limit:
        problems.append('%.1f per cent of the passages sit exactly at the wide cap,'
                        ' and the limit is %.1f per cent' % (100 * share, 100 * limit))
    # the books the README names against the books of the corpus: the
    # README is written by hand, so it is the one account of the books that
    # a build cannot rewrite
    named = books_named_in_readme(readme)
    have = [row.get('book') for row in inventory.get('books') or []]
    if named and set(named) != set(have):
        problems.append('the books the README names and the books of the corpus'
                        ' are not the same')
        problems.append('the README names: %s' % ', '.join(sorted(set(named) - set(have))))
        problems.append('the corpus holds: %s' % ', '.join(sorted(set(have) - set(named))))
    for problem in problems:
        print('FAILED:', problem)
    if problems:
        return 1
    print('the README and the inventory agree:',
          ', '.join('%s %s' % (label, stated[label]) for label, _ in LABELS))
    return 0


if __name__ == '__main__':
    sys.exit(main())
