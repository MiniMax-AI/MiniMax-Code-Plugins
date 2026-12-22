# open-3d-skills (MIT)

Source: `github.com/Moh4696/open-3d-skills` at `abb53d2322de84e18c644c4fb43bbddd2cb6ca7e` (2026-11-30), folder `skills/frame-capture`. The repository root carries the licence below; the demo assets are generated in code and none are taken.

| pawstack file | Adapted | Not taken |
|---|---|---|
| `skills/media-qa/scripts/web_capture.py` | The virtual clock (page clocks, rAF queue, CSS animations and `<video>` seeked to virtual time), scroll keys with eased segments, pointer drift, the ready and settle pre-roll, the H.264 encoder settings, and the side-by-side or stacked comparison, merged into one CLI. pawstack added exit codes, `verify`, the capture manifest, `new Date()` on the virtual clock, videos resuming from their own position, failed clips kept apart from the last good one, and failures for static captures, page errors, unseekable videos, stalled seeks, identical before/after pairs and mixed rates. | `serve.py` (skill scripts never import networking modules; any Range-capable dev server does the job), Pillow labels and rounded panels (ffmpeg `drawtext` instead), the cached-Chromium search, the Lenis switch |
| `skills/media-qa/references/virtual-clock-capture.md` | Run steps, choreography, making a page recordable, browsers and fair-comparison rules, rewritten for pawstack | Delivery advice for social platforms; the other eight skills of the repository |

```
MIT License

Copyright (c) 2026 exploraX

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
