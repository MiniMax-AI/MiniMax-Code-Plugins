# Licence notice

Parts of this skill (marked "Adapted from audio-dsp-skills" in each file) are adapted from audio-dsp-skills, github.com/cwalo/audio-dsp-skills at commit f9adc736a3ccdcec386bb64256bd081f1bbc2c95, folder skills/audio-dsp, used under the MIT License below. `scripts/dsp_harness.py` is modified: explicit UTF-8 encodings on four `open()` calls; `null` and `blocksize` fail on channel-count, length and sample-rate mismatches; `--flat` fails on silent or incoherent output; `gen blocks` rejects `--max-block` below 1; further input checks are listed in the script's header.

```
MIT License

Copyright (c) 2026 cwalo

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
