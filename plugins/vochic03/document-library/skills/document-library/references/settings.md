# The settings of a library

The settings of a library are in `<library>/settings/pipeline.json`, and the
build reads them from the environment variable `B2C_SETTINGS`, which
`<library>/build.sh` sets. One pipeline can build many libraries.

The template is `pipeline/settings/pipeline.json`. Every field is below.

## The roots

| field | what it is |
|---|---|
| `corpus_root` | the library itself |
| `tool_root` | the pipeline that builds it |
| `library` | the folder the documents came from, for the traces |
| `runs_root` | where the runs are kept |
| `github_repo`, `gitlab_repo` | where the library is published, if it is |

## The money

| field | what it is |
|---|---|
| `money.cap_usd` | the ceiling of the whole run. There is no unlimited default. |
| `money.stop_share` | the share of the cap at which the run stops early |
| `money.prices` | the price of a million input and output tokens per model. Check it against the provider before a run: a stale price is a wrong budget. |
| `index.terms_cap_usd` | the ceiling of the terms stage |
| `index.prose_cap_usd` | the ceiling of the second pass of the terms stage |
| `index.link_cap_usd` | the ceiling of the judging stage |
| `index.pilot_cap_usd` | the ceiling of the pilot |
| `index.reserve_usd` | what is kept back from the ceiling |

A stage that reaches its cap stops and says so. A library that has not set a
cap is stopped before the first call.

## The models

| field | what it is |
|---|---|
| `index.terms_model` | the model that proposes the names |
| `index.strong_model` | the model that reads the prose of the second pass |
| `index.prose_model` | the model that reads the prose of the second pass |
| `index.link_model` | the model that judges the links |
| `judge.route` | `anthropic`, `gemini` or `openrouter` |
| `judge.model`, `judge.fallback_model` | the model, and the one it falls back to |
| `judge.attempts`, `judge.backoff_*` | how a failed call is retried |
| `judge.circuit_*` | when a run pauses itself |
| `index.*_max_output_tokens` | the ceiling of one answer |

The key is read from the key store of the machine, `~/claude-keys/<provider>.header`,
and never from the settings.

## The rule the judge applies

`index.link_rule` is the registration of the rule:

| field | what it is |
|---|---|
| `registered`, `by` | when the rule was registered and by whom |
| `outcomes` | the answers the judge may give. The corpus has three: the same sense, a different sense, and no sense at all. |
| `the_gloss_test` | the test that decides whether a passage shows a sense |
| `unplaced_is_not_a_sense` | what an unplaced document is |
| `evidence_narrow_window` | the characters of the passage the judge reads first |
| `evidence_wide_window` | the characters it asks for when the narrow window shows no sense |
| `evidence_window` | the window the passages were cut with |
| `evidence_wide_cap_share_max` | the share of the passages that may sit at the wide cap; the gate fails above it |
| `prompt_hash` | the sha256 of the prompt template in `pipeline/scripts/judge_forms.py` |
| `why` | what the rule is for, and what was measured about it |

**Writing a rule for a new domain.** The question the judge answers is a
template in `pipeline/scripts/judge_forms.py`, and the terms in it are the
terms of the corpus. A library with a different kind of document may want a
different question: edit the template, run
`pipeline/tools/register_prompt.py --corpus-root <library>` to register the new
hash, and say in `why` what changed and why. The rule is the corpus's own: it
was registered by a ruling, and a rule that has not been measured says so.

**The windows.** The narrow window is what the judge reads first and the wide
one is what it asks for when the narrow one shows no sense. They are the
evidence the judge sees, and the read must see the same evidence, or the read
measures nothing.

**The term codes.** The codes that find the terms are in the settings of the
corpus under `index.law_books` and in the term files the terms stage writes.
A new domain usually needs its own codes: what counts as a name, what is a
heading, what is an index entry. The corpus's own codes are the corpus's.

## The gates

| field | what it is |
|---|---|
| `integrity_limit` | the share of the passages that may be broken |
| `min_audit_pairs` | the smallest number of pairs an audit may read |
| `missing_sample_limit` | the share of the missing that may be sampled |
| `second_look_bar`, `second_look_max_factor` | the bar of the second look |
| `heldout` | the held-out set the read is scored against, and its hash |

A library with no held-out set has no accuracy claim to make, and the read that
needs one has not been run.