#!/usr/bin/env python3
'''scripts/score_read.py - score a blind read of the links.

A read is the corpus's own check on the links: blind readers judge the same
forms the judge judged, and the two are compared.  The read is evidence, so it
is kept in the corpus - the verdicts and the score - and the score says what
kind of number it is: a disagreement with one reader, not a rate of error.

The statistics come from book2corpus.readscore, which is tested against a
reference.  The judge is compared with the readers at the level of the pair: a
false merge is a pair the judge put together and the reader separated, a
missed merge is a pair the reader kept together and the judge split.

    python3 scripts/score_read.py --corpus-root <corpus> --read-dir <dir>
'''
import argparse
import json
import os
import shutil
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)

from book2corpus import readscore  # noqa: E402


def read_jsonl(path):
    rows = []
    with open(path, encoding='utf-8') as fh:
        for line in fh:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def sides(folder, prefix):
    rows = {}
    for name in sorted(os.listdir(folder)):
        if name.startswith(prefix):
            for row in read_jsonl(os.path.join(folder, name)):
                rows[row.get('id')] = row
    return rows


def partition_of(row):
    groups = readscore.groups_of(row)
    place = {}
    for index, group in enumerate(groups):
        for book in group:
            place[book] = index
    return place


def compare(reader, judge):
    '''A false merge and a missed merge, over the pairs both sides placed.'''
    left = partition_of(reader)
    right = partition_of(judge)
    common = set(left) & set(right)
    false_pairs = 0
    missed_pairs = 0
    for i, a in enumerate(sorted(common)):
        for b in sorted(common)[i + 1:]:
            same_reader = left[a] == left[b]
            same_judge = right[a] == right[b]
            if same_judge and not same_reader:
                false_pairs += 1
            elif same_reader and not same_judge:
                missed_pairs += 1
    return false_pairs, missed_pairs, common


def _coarse(row):
    '''The class pooled into two: one sense, or more than one sense.

    A form the reader could not judge has no class, and is left out of the
    coarse score rather than counted for or against it.
    '''
    cls = readscore.class_of(row)
    if cls == 'merged':
        return 'one sense'
    if cls in ('split-into-two', 'split'):
        return 'more than one sense'
    return None


def _judge_class(judge):
    '''The class of the judge own answer, on the same scale.

    The books the judge left unplaced are not a sense and do not enter the
    class, and they are the books it could not place.
    '''
    groups = [group for group in (judge.get('groups') or []) if len(group) > 1]
    if len(groups) == 1:
        return 'merged'
    if len(groups) == 2:
        return 'split-into-two'
    if len(groups) > 2:
        return 'split'
    return 'unclear'


def main(argv=None):
    ap = argparse.ArgumentParser(prog='score_read.py')
    ap.add_argument('--corpus-root', required=True)
    ap.add_argument('--read-dir', required=True)
    ap.add_argument('--prefix-a', default='verdicts A')
    ap.add_argument('--prefix-b', default='verdicts B')
    ap.add_argument('--judge-model', default='claude-sonnet-5-5')
    ap.add_argument('--out', default='')
    ap.add_argument('--keep-verdicts', action='store_true')
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    folder = os.path.abspath(os.path.expanduser(args.read_dir))
    out_path = args.out or os.path.join(corpus, 'index', 'manifest',
                                         'link-read.json')
    a = sides(folder, args.prefix_a)
    b = sides(folder, args.prefix_b)
    both = sorted(set(a) & set(b))
    judged = {}
    for row in read_jsonl(os.path.join(corpus, 'index', 'links',
                                    'form-judgments.jsonl')):
        if row.get('model') == args.judge_model:
            judged[row.get('canonical')] = row
    pairs = []
    aris = []
    same = 0
    counted = 0
    nontrivial = 0
    unplaced_a = 0
    unplaced_b = 0
    unclear = 0
    false_merges = 0
    missed_merges = 0
    judged_forms = 0
    judge_classes = []
    for key in both:
        ra, rb = a[key], b[key]
        pairs.append((readscore.class_of(ra), readscore.class_of(rb)))
        unplaced_a += len(readscore.unplaced_of(ra))
        unplaced_b += len(readscore.unplaced_of(rb))
        if readscore.class_of(ra) == 'unclear' or readscore.class_of(rb) == 'unclear':
            unclear += 1
        left = partition_of(ra)
        right = partition_of(rb)
        common = set(left) & set(right)
        if len(common) < 2:
            continue
        counted += 1
        value = readscore.adjusted_rand({x: left[x] for x in common},
                                        {x: right[x] for x in common})
        if value is not None:
            aris.append(value)
        if len(set(left[x] for x in common)) > 1 and len(set(right[x] for x in common)) > 1:
            nontrivial += 1
        if all(left[x] == right[x] for x in common):
            same += 1
        canonical = ra.get('canonical')
        judge = judged.get(canonical)
        if judge is not None:
            judged_forms += 1
            false_pairs, missed_pairs, _common = compare(ra, judge)
            false_merges += false_pairs
            missed_merges += missed_pairs
            judge_classes.append((readscore.class_of(ra),
                                  _judge_class(judge)))
    kappa = readscore.cohen_kappa(pairs)
    kappa_low, kappa_high = readscore.kappa_interval(pairs)
    raw = sum(1 for x, y in pairs if x == y)
    coarse_pairs = []
    for key in both:
        ca = _coarse(a[key])
        cb = _coarse(b[key])
        if ca is not None and cb is not None:
            coarse_pairs.append((ca, cb))
    coarse_raw = sum(1 for x, y in coarse_pairs if x == y)
    coarse_kappa = readscore.cohen_kappa(coarse_pairs)
    score = {
        'what': 'the blind read of the links: two readers over the same forms, and the judge against them',
        'forms_read_twice': len(both),
        'class_agreement': raw,
        'class_agreement_share': round(raw / float(len(pairs)), 4) if pairs else 0.0,
        'cohen_kappa': round(kappa, 4) if kappa is not None else None,
        'cohen_kappa_interval': [kappa_low, kappa_high],
        'cohen_kappa_interval_note': 'the bootstrap over the forms, 2,000 draws with a fixed seed; at this size the interval is wide and the pass is marginal',
        'coarse_raw_agreement': coarse_raw,
        'coarse_raw_agreement_share': round(coarse_raw / float(len(coarse_pairs)), 4) if coarse_pairs else 0.0,
        'coarse_kappa': round(coarse_kappa, 4) if coarse_kappa is not None else None,
        'same_partition': same,
        'same_partition_share': round(same / float(counted), 4) if counted else 0.0,
        'adjusted_rand_mean': round(sum(aris) / len(aris), 4) if aris else None,
        'adjusted_rand_forms': len(aris),
        'forms_with_a_real_partition': nontrivial,
        'unplaced_books_reader_a': unplaced_a,
        'unplaced_books_reader_b': unplaced_b,
        'unclear_forms': unclear,
        'judge_forms_compared': judged_forms,
        'false_merges': false_merges,
        'missed_merges': missed_merges,
        'what_it_is': 'a disagreement with one blind reader, not a rate of error: the intervals carry sampling only, and the readers do not agree with each other either',
        'never_claims': ['the judge error rate or accuracy',
                         'that the concept count is a bound on the shared senses']}
    with open(out_path, 'w', encoding='utf-8') as fh:
        json.dump(score, fh, indent=1, ensure_ascii=False, sort_keys=True)
        fh.write(chr(10))
    if args.keep_verdicts:
        target = os.path.join(corpus, 'index', 'links', 'read-verdicts.jsonl')
        with open(target, 'w', encoding='utf-8') as fh:
            for key in both:
                fh.write(json.dumps(a[key], ensure_ascii=False, sort_keys=True) + chr(10))
                fh.write(json.dumps(b[key], ensure_ascii=False, sort_keys=True) + chr(10))
        print('the verdicts are written to', target)
    print('the score is written to', out_path)
    print('forms read twice: %d | class agreement: %.1f per cent | kappa: %s'
          % (len(both), 100.0 * raw / len(pairs) if pairs else 0.0,
             round(kappa, 3) if kappa is not None else None))
    print('the judge was compared on %d forms: %d false merges, %d missed merges'
          % (judged_forms, false_merges, missed_merges))
    return 0


if __name__ == '__main__':
    sys.exit(main())
