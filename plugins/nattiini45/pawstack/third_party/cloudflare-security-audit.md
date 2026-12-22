# cloudflare security-audit-skill (MIT)

Source: `github.com/cloudflare/security-audit-skill` at `ff8913ca900023b4b50b7d0db54fb9c321d7d29f` (2026-12-17), folder `skills/security-audit`, read as data on 2026-12-21 from a depth-1 checkout with git hooks off; nothing upstream was run. Routed, never bundled: `scripts/upstream_refs.py` family `security-audit` fetches the pinned checkout only on request and serves its Markdown.

| pawstack file | Adapted | Not taken |
|---|---|---|
| `skills/security-review/SKILL.md` | The four workflows (diff review, guidance, threat model file, full audit) as a router; the fallback diff review restates its finding contract (a lower-trust principal, a crossed boundary and a concrete result) and severity anchors in pawstack's words | The 39,847 B `SKILL.md` and its references (read on demand from the pinned checkout instead), every `.cjs` helper, the benchmark and container files |

```
MIT License

Copyright (c) 2025-2026 Cloudflare, Inc.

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
