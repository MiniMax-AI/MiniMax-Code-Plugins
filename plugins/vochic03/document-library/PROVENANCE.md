# The provenance of this package

The pipeline in `pipeline/` is not written here. It is the pipeline of the tool
repository `vochic03/book2corpus`, taken at one commit and carried with its hash.

| what | where |
|---|---|
| the source | https://gitlab.com/vochic03/book2corpus |
| the commit | `d4e7b9da27d0bd3e64c4ab78fee03f7b0ca6152c` (master) |
| the files and their hashes | `pipeline/file-manifest.json` |
| what is carried | the pipeline: the scripts, the library, the settings template, the tools, the example, and the tests that cover them. The one-command runner is `pipeline/scripts/rebuild_all.sh`, and `pipeline/tools/scaffold_library.py` writes it into a library as `build.sh`. |
| what is not carried | the audits of one corpus: the calibration, the gold set, the admission replays, the scores, the shipping helper |

The copy taken on 29 November 2026 carries the completion pass that reads the rows
the manifest carries, the third counted state of a book the judge does not name, and
the run record that publishes the money of the answers the library carries.

The copy taken on 30 November 2026 carries the route: the judge is asked through a
door that the settings name, the models that door may carry are written down, and
a model it does not carry is refused before the first call. The antigravity route
is the same model behind another door, so the answers a library already paid for
still answer their questions.

The copy taken on 2 December 2026 carries the two repairs of the evidence and the
one of the reader. A name the scan will not have is shown on the line it stands
on, so that no book entry is left with nothing to read. A plural is filed under
its singular, and the admission that writes the terms of a book writes the
canonical the rules give, so the rule reaches the library and not only the tool
it came from. And the blind reader reads the answer and not the refusal: the
envelope the door answers in is opened, a refusal stops the read at once, and
the batches already read are kept. Each of the three carries its own test, and
the tests travel with the copy.

## Why the audits are not here

The audits are the work of one corpus. The corpus of forty-two textbooks has its
own calibration figures, its own gold set, its own measured scores and its own
way of being published, and a second library must build its own or claim
nothing. The mechanism travels; the values stay with the corpus they were
measured on.

## The drift

The copy here is a copy, and a copy can go stale. Three things keep it honest:

- `pipeline/file-manifest.json` names every file and its hash, so a change in
  the package is visible;
- the source commit is in this file and in the manifest;
- the tests of the carried core travel with it, and they pass here:

```bash
cd <plugin>/pipeline && python3 -m unittest discover -s tests -t .
```

To take a newer upstream: copy the pipeline scripts and the library out of the
tool repository at the new commit, copy the tests that cover them, run the
suite, and write the new commit and the new hashes into
`pipeline/file-manifest.json` and into this file.

And check that the copy is the copy:

```bash
python3 <plugin>/pipeline/tools/verify_vendored.py
```

It reads the manifest and the package, and it names every file that changed, is
missing, or is here and not in the manifest.

## The proofs

| what | how |
|---|---|
| the carried tests pass | `cd pipeline && python3 -m unittest discover -s tests -t .` |
| a library that is not books builds, from this package alone | `bash examples/build-example.sh` |
| the gate stops when the README drifts | change a number in the marked section and run the gate |
| a lost document stops the build | remove a document folder and build |
| the money cap stops a run before the first call | set the cap to zero and run the judge |
| the corpus still rebuilds with this copy of the core | `bash <plugin>/pipeline/scripts/rebuild_all.sh --corpus-root <corpus>` |

The example is three short notes about coffee, and it ships with its terms, so it
builds with no model and no key. The stages that ask a model are the terms and
the links, and the cap stops them before they start when the cap is not set.