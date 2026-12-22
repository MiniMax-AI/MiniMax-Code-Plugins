# trailer-tripwire (MIT)

Source: `github.com/EthanY33/trailer-tripwire` at `a22c0a4b76c953bb6f2aa0ee16eb2bf5947227b8` (2026-11-28). The repository root carries the licence below; its demo assets and sample profile are not taken, and nothing from it is run.

| pawstack file | Adapted | Not taken |
|---|---|---|
| `skills/media-qa/scripts/trailer_tells.py` | The idea of measuring a trailer's AI-default tells with ffmpeg before the owner watches it, and the threshold bands: fade-to-black cut fraction (critical over 40%, warn from 20%, at least 3 shots), audio RMS spread over audible buckets (critical under 3 dB, warn under 6 dB), silence under -50 dBFS (warn over 30%), sample peak over -1 dBFS, black holds over 1.5 s, median shot length under 0.4 s and over 15 s, width under 1080 px, silent tracks over 12 s; and taking ffmpeg only from absolute PATH entries other than the working directory. The script rewrites all checks, wording and parsing in Python; its header lists the changes. | The Node package, ffmpeg-static, `--ref` profile ingest and deltas, YouTube download through yt-dlp, palette hue families, Markdown report file, commit blocking and the git pre-commit hook, and upstream tests |

### trailer-tripwire

```
MIT License

Copyright (c) 2026 Ethan Yucetepe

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
