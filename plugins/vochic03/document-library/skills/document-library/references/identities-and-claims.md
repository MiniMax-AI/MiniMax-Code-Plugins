# The identities, the gates, and what a library may say

## What an identity is

An identity is a statement about the library that must hold, written as two
numbers that must be equal. The inventory carries every identity, says which
stage answers it, and says whether it holds, is broken, or has nothing to say
yet.

The eight that stop the build are the ones that must hold:

1. **the books grouped, the books unplaced and the books unanswered are the
   books of every form** - form by form, so a form that loses a book and
   another that gains one cannot cancel out. A book the judge does not name
   even after the form was asked again with it named is neither grouped nor
   unplaced - unplaced is a book whose passage gives no sense - so it is
   counted as a third state, unanswered, and the identity counts it.
2. **every form of the corpus has exactly one row in the manifest** - the names
   compared both ways, and a row that is there twice is a failure.
3. **the forms of the corpus are the names the books share** - the forms against
   the terms of the books.
4. **the concepts are the groups of the last answer to every form** - the
   concepts against the ledger.
5. **the answers of the manifest are the answers of the ledger** - the answer
   the manifest carries is in the ledger, once, and is the last one for that
   form.
6. **the books of the corpus are the books of the terms and of the terms
   manifest** - three accounts of the same books.
7. **the question the corpus asks is the question the rule registers** - the
   prompt template in the code against the hash the settings register, so a
   library judged under a question the rule does not name shows here.
8. **the evidence of the corpus is the evidence of the run** - the cache, the
   ledger and the forms are the files the run was made on, named by their hash
   in the run record.

Every one of them is counted against a source and not against the manifest. A
check built on the manifest cannot see a row the manifest has lost: the corpus
lost 2,955 forms once, and every identity built on the manifest held.

## The three states

| state | what it means |
|---|---|
| `holds` | the two numbers are equal |
| `gap` | they are not, and the build stops |
| `not_built` | the stage that answers it has not run. The identity says so and the build does not stop. |

A library that has only been indexed is not a broken library. The inventory lists
the parts that are not there yet, and the README has to say so too.

## The gates

| gate | what it checks |
|---|---|
| `check_readers.py` | every reader agrees with the notes it was made from |
| `check_minimal.py` | a rebuild does not do more than it has to |
| `check_source_traces.py` | every passage traces back to a source, and no trace of the copy is left |
| `check_answers_reproduced.py` | every answer read again from the evidence is the answer the manifest carries |
| `check_inventory.py` | the README says what the inventory says, the identities hold, and the books of the README are the books of the library |

The same gates can be asked as a question, over the read-only query surface of the plugin:
`library_gates` runs the gate that is named and reports its verdict, and it never writes.

## What a library may say

The README of a library says what it holds, what it refuses, and what it cannot
say. The rules:

- **No accuracy claim without a measured read.** The read is a set of forms read
  again by somebody who did not see the judge. The figure is a disagreement
  with one reader, not an error rate.
- **No ground truth, no validation.** Nothing in the pipeline knows the truth.
- **The concept count is not a bound on the shared senses.** It is the number of
  groups the judge made. Saying it bounds the senses is a different claim, and
  nothing here measures it.
- **A stage that has not run is not a result.** A library whose links have not
  been judged says so.
- **The cost is stated.** What the run cost, what the cap was, and what was
  spent.
- **The provenance of the copy is not part of the artefact.** The library records
  the book, not the file it was read from: no download name, no file hash, no
  collection. `scrub_source_traces.py` keeps it that way.