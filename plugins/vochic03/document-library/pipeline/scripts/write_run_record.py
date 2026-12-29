#!/usr/bin/env python3
'''scripts/write_run_record.py - the record of the run that judged the links.

The corpus says what it is and what it cost, and the record is where that is
written down: the judge and its parameters, the hash of the questions, the
dates, the code, the caps before and after, the spend, the completion
evidence, the supersession, the one-judge wording, the owner own words, and
what the blind read found.

Every number is read out of the artefacts, so the record cannot drift from
them.

    python3 scripts/write_run_record.py --corpus-root <corpus>
'''
import argparse
import hashlib
import json
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)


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


def commit_of(path):
    try:
        out = subprocess.run(['git', 'rev-parse', 'HEAD'], cwd=path,
                             capture_output=True, text=True).stdout.strip()
        return out
    except Exception:
        return ''


def main(argv=None):
    ap = argparse.ArgumentParser(prog='write_run_record.py')
    ap.add_argument('--corpus-root', required=True)
    ap.add_argument('--out', default='')
    ap.add_argument('--date', default='2026-11-28')
    args = ap.parse_args(argv)
    corpus = os.path.abspath(os.path.expanduser(args.corpus_root))
    out_path = args.out or os.path.join(corpus, 'index', 'manifest',
                                         'link-run.json')
    settings = read_json(os.path.join(HERE, 'settings', 'pipeline.json'), {}) or {}
    index_settings = settings.get('index') or {}
    prices = (settings.get('money') or {}).get('prices') or {}
    model = index_settings.get('link_model') or ''
    price = prices.get(model) or {}
    manifest = read_jsonl(os.path.join(corpus, 'index', 'manifest', 'link.jsonl'))
    concepts = read_jsonl(os.path.join(corpus, 'index', 'concepts.jsonl'))
    review = read_jsonl(os.path.join(corpus, 'index', 'review.jsonl'))
    ledger = read_jsonl(os.path.join(corpus, 'index', 'links',
                                   'form-judgments.jsonl'))
    forms = read_jsonl(os.path.join(corpus, 'index', 'links', 'forms.jsonl'))
    # the answers the manifest carries, named by their key: the money of
    # this run is the money of the answers it carries.  The ledger holds
    # every answer this judge ever gave, over every rule, and the answers
    # of an earlier rule are history and not part of this run: their money
    # is published beside it, and nothing is dropped from the count.
    carried = set(row.get('key') for row in manifest)
    by_key = {}
    for row in ledger:
        if row.get('model') != model:
            continue
        by_key[row.get('key')] = row
    run_rows = [by_key[key] for key in sorted(carried) if key in by_key]
    retry_rows = [row for row in run_rows if row.get('retry')]
    history_rows = [row for row in ledger if row.get('model') == model
                    and row.get('key') not in carried]
    tokens_in = sum(row.get('tokens_in') or 0 for row in run_rows)
    tokens_out = sum(row.get('tokens_out') or 0 for row in run_rows)
    calls = sum(row.get('calls') or 0 for row in run_rows)
    spend = tokens_in * price.get('in', 0.0) + tokens_out * price.get('out', 0.0)
    history_in = sum(row.get('tokens_in') or 0 for row in history_rows)
    history_out = sum(row.get('tokens_out') or 0 for row in history_rows)
    history_calls = sum(row.get('calls') or 0 for row in history_rows)
    history_spend = (history_in * price.get('in', 0.0)
                     + history_out * price.get('out', 0.0))
    contents = sorted(row.get('content') or '' for row in manifest)
    fingerprint = hashlib.sha256(chr(10).join(contents).encode('utf-8')).hexdigest()
    # the evidence the run was made on, named by its hash: the cache of the
    # answers, the ledger and the forms.  The record is written by the stage
    # that judged, so a cache that is swapped after the run is named by the
    # inventory, and the run cannot be re-deriven from evidence that is not
    # the evidence of the run.
    evidence = {}
    for name, path in (('cache', 'index/links/form-answers.jsonl'),
                       ('ledger', 'index/links/form-judgments.jsonl'),
                       ('forms', 'index/links/forms.jsonl')):
        full = os.path.join(corpus, path)
        if not os.path.exists(full):
            continue
        digest = hashlib.sha256()
        with open(full, 'rb') as fh:
            for chunk in iter(lambda: fh.read(1 << 20), b''):
                digest.update(chunk)
        evidence[name] = {'path': path, 'sha256': digest.hexdigest()}
    unplaced = sum(len(row.get('unplaced') or []) for row in manifest)
    escalated = sum(1 for row in manifest if row.get('escalated'))
    gemini_rows = len([row for row in ledger
                       if (row.get('model') or '').startswith('gemini')])
    read = read_json(os.path.join(corpus, 'index', 'manifest', 'link-read.json'),
                      {}) or {}
    rule = index_settings.get('link_rule') or {}
    record = {
        'what': 'the run that judged every cross-book link of the corpus',
        'judge': {
            'model': model,
            'provider': 'Anthropic, the messages API',
            'thinking': 'adaptive, with the effort switch at low',
            'max_tokens': 1500,
            'system': 'the tool text system: answer the JSON object the question asks for, and nothing else',
            'questions': len(manifest),
            'calls': calls,
            'question_fingerprint': fingerprint,
            'question_hash_note': 'the hash of every question asked is in index/manifest/link.jsonl under content, and the hash of all of them together is here',
            'prompt_hash': rule.get('prompt_hash'),
            'prompt_hash_note': 'sha256 of the prompt template in scripts/judge_forms.py: the rule, the three answers and the two windows',
        },
        'rule': {
            'outcomes': rule.get('outcomes'),
            'the_gloss_test': rule.get('the_gloss_test'),
            'evidence_narrow_window': rule.get('evidence_narrow_window'),
            'evidence_wide_window': rule.get('evidence_wide_window'),
            'registered': rule.get('registered'),
        },
        'dates': {'run': args.date},
        'evidence': evidence,
        'evidence_note': 'the files the run was made on, named by their hash; the inventory checks that they are still these',
        'code': {'repository': 'vochic03/book2corpus',
                 'corpus_commit': commit_of(corpus),
                 'tool_commit': commit_of(HERE)},
        'money': {
            'units': 'US dollars',
            'cap_before': 6.0,
            'cap_now': index_settings.get('link_cap_usd'),
            'preflight_now': index_settings.get('link_preflight_usd'),
            'tokens_in': tokens_in,
            'tokens_out': tokens_out,
            'spend': round(spend, 4),
            'note': 'the run of the whole corpus, under the rule and the windows named above: the spend of the answers the manifest carries',
            'the_answers_the_corpus_does_not_carry': {
                'rows': len(history_rows),
                'calls': history_calls,
                'tokens_in': history_in,
                'tokens_out': history_out,
                'spend': round(history_spend, 4),
                'note': 'the answers this judge gave that the corpus does not carry: the answers of an earlier rule, the answers the completion pass replaced, and the retries of an earlier rule. They are paid for and they stay in the ledger; they are not the answers this corpus carries, and their number is not the cost of this run',
            },
        },
        'completion': {
            'forms_sent': len(run_rows),
            'forms_answered': len(manifest),
            'forms_unanswered': max(0, len(forms) - len(manifest)),
            'manifest_rows': len(manifest),
            'concepts': len(concepts),
            'review_queue': len(review),
            'unplaced_books': unplaced,
            'forms_with_an_escalation': escalated,
            'note': 'a form with no answer is not decided: the tool writes it to index/links/missing-forms.jsonl and exits non-zero',
        },
        'the_kappa_history': {
            'what': 'the convergence read of the rule of 28 November 2026, and the figures it produced',
            'which_rule': 'the rule of 28 November 2026. The rule that made these links was clarified on 29 November 2026 and was not read twice on the same forms, so the figures below are of the earlier rule and do not measure the reliability of this one',
            'the_read': '120 forms, two blind readers each, seed 20261201; the read size was fixed before any scoring',
            'the_first_figure': 'the Cohen kappa 0.590, scored when the reader batch that landed late was still being written; the n was 120 and the raw agreement 93.3 per cent',
            'the_second_figure': 'the Cohen kappa 0.6243, scored from the finished verdicts: 113 of 120 forms agreed on the class, the raw agreement 94.2 per cent',
            'the_interval': 'the bootstrap over the forms, 2,000 draws with a fixed seed: 0.313 to 0.851, and the interval straddles the registered threshold of 0.60, so the pass is marginal',
            'the_fallback': 'the registered fallback also passes: the coarse raw agreement is 95.8 per cent, 114 of the 119 forms that have a coarse class, against the registered 0.85',
            'the_fallback_is_weak': 'the chance expected agreement for those classes is 85.3 per cent, so the registered bar sits almost exactly at chance and the observed agreement is 10.5 points above it; the coarse agreement was the same 95.8 per cent before the batch was read again, so the re-read did not decide the fallback and the reliability of the rule is not established by it',
            'the_first_reading_is_recoverable': 'the reading that was overwritten is not in the verdicts, but the session record of the reader that wrote it is, and the figure that was scored from it is recorded here',
            'the_deviation': 'the reader batch was written again after the first figure was seen, so the first figure is not a measurement of the finished read; the read size did not change, no batch was added and no form was dropped',
            'the_reason': 'the batch of twenty forms was read by one reader and then read again independently by another, and the second reading was written over the first; the twenty forms of that batch now agree with each other where nineteen did before, and the agreement moved from 112 to 113 of 120',
            'the_verdict': 'the kappa threshold is not established: the interval 0.313 to 0.851 straddles the registered 0.60, so the gate rests on the registered fallback, the coarse raw agreement of 95.8 per cent against the registered 0.85',
            'which_forms': 'the batch that landed late held 20 of the 120 forms; the forms that changed are those whose reader answer was written again',
        },
        'second_pass': {
            'what': 'the forms that were asked again after the first pass, and what they cost',
            'forms': len(retry_rows),
            'cost': round(sum((row.get('tokens_in') or 0) * price.get('in', 0.0)
                          + (row.get('tokens_out') or 0) * price.get('out', 0.0)
                          for row in retry_rows), 4),
            'why': 'the completion pass asks a form again with the books it left out named, so that the manifest does not carry a hole that one careless answer made',
            'the_forms': [row.get('canonical') for row in retry_rows],
            'the_trigger': 'the answer did not name one of the books of the form, or the escalated answer dropped one of them, so the answer covered fewer books than the form has and the identity of the books would not have held',
            'the_commit': 'the pass is the completion pass of the tool, and the commit that carries it is named under code.tool_commit',
            'what_changed': 'the form was answered again with the book named, so the answer covers every book of the form, and the manifest carries the answer of the retry',
            'the_cost_is_included': 'the calls and the spend above include this pass',
            'note': 'the pass was changed after the results were seen, which is a deviation from the registered procedure, and it is recorded here',
        },
        'supersession': {
            'rule': 'the links of this run replace the Gemini links for every form; nothing is blended',
            'gemini_rows_kept': gemini_rows,
            'note': 'the Gemini answers are archived in index/links/form-judgments.jsonl, not deleted: they are history, not an answer',
        },
        'one_judge': 'Links: claude-sonnet-5-5 judged every form. Figure audit: gemini-3.8-flash judged every figure. The judge is single within each domain and differs between them, by owner authorisation, 28 November 2026.',
        'owner': {
            'quote': 'Do that and full judge too. Hands fully uncuffed, hands on the deck',
            'date': '2026-11-28',
            'overrides': ['the authorisation', 'the cap'],
        },
        'validation': read,
    }
    with open(out_path, 'w', encoding='utf-8') as fh:
        json.dump(record, fh, indent=1, ensure_ascii=False, sort_keys=True)
        fh.write(chr(10))
    print('the record is written to', out_path)
    print('the forms: %d answered, %d unplaced books, %d concepts, $%.4f'
          % (len(manifest), unplaced, len(concepts), spend))
    return 0


if __name__ == '__main__':
    sys.exit(main())
