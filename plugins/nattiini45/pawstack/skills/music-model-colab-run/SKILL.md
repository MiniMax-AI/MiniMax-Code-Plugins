---
name: music-model-colab-run
description: Load to generate songs with an open music model on Colab. Pick model and GPU tier, pin weights, seed, log time and cost, one provenance file per song.
---
<!-- AUTO-GENERATED from skills/music-model-colab-run/SKILL.md — do not edit directly -->
# Music model run on Colab

Every generated song must be reproducible and licensable: weights, revision, seed, GPU, time, cost, licence. Beside this file: `scripts/provenance.py` (standard library only). Run it from this skill's folder with absolute paths.

## Models (licences read 2026-12-20; re-read the model card before anything ships)

| Model | Code | Weights | GPU memory |
|---|---|---|---|
| ACE Music V1 Flash (github.com/ACE-Music/ACE-Music-V1-Flash) | Apache-2.0 | ACE Music v1 Flash Community License (LICENSE on huggingface.co/ACE-Music/ACE-Music-V1-Flash) | from 8 GB (README) |
| ACE-Step 1.5 (github.com/ACE-Music/ACE-Step-1.5) | MIT | MIT (huggingface.co/ACE-Music/Ace-Step1.5) | under 4 GB base; XL needs 12 GB or more with offload |
| YuE2 (github.com/multimodal-art-projection/YuE) | Apache-2.0 | CC BY-NC 4.0 plus a creator permission (README, MODEL_LICENSE) | reference setup: 24 GB with BF16, so not a free T4 as shipped |

## Steps
1. **Licence first**: write the intended use (personal, non-commercial, commercial, research). For commercial use, read the weights licence and record `model.weights_commercial_use` (`permitted`, `permitted-with-conditions` or `not-permitted`). Commercial use of non-commercial weights needs the licence's own extra permission (YuE2's README lets individual creators monetise outputs; companies need a licence), read by the owner and recorded as `model.commercial_use_basis`. Unclear terms: stop and ask.
2. **Pick the tier**: free T4 (16 GB, no BF16) or a paid GPU through pay-as-you-go compute units or Pro. Quote the expected compute units and get a yes before a paid runtime (`paid-spend`, ops-and-platform pack).
3. **Pin everything**: the weights revision as a commit sha from the model page (never `main`), the code commit, the package versions, an integer seed and every sampling parameter.
4. **Run**: record `nvidia-smi` output, the start time with zone, and the wall time of the generation itself. Save the lossless output (WAV or FLAC) and the model's plan or parameter file; download both before the runtime ends.
5. **Provenance**: `python3 scripts/provenance.py init /abs/song/provenance.json`, fill every placeholder (`hash` prints the sha256 of the outputs and the prompt file), then `python3 scripts/provenance.py check /abs/song/provenance.json`. It fails on an unpinned revision, a missing seed, licence or URL, a changed output file, or commercial use without that classification or of non-commercial weights. Exit 0 valid, 1 failed, 2 usage error.
6. **Measure**: loudness, true peak and clipping on the lossless file (`media-qa`, verify-and-qa pack); master separately and keep the raw output.
7. **Compare models or tiers** on the same prompts and seeds only; `check` over all manifests prints one table (GPU, tier, seconds, cost, seed, licence).

## Rules
- No song leaves the run without a passing manifest beside it.
- The owner reviews generated audio losslessly before release.
- Keys and tokens stay in Colab secrets, never in notebooks or manifests (`secret-handling`, meta-and-specialized pack).

**Reply:** songs made, model and pinned revision, GPU, tier, time and compute used per song, seeds, weights licence and intended use, `check` table, files written.
