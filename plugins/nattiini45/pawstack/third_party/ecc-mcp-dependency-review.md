# ECC mcp-dependency-review (MIT)

Source: `github.com/affaan-m/ECC` at `58749dcbb288910eafe63fe521fe4180beb05596` (2026-12-20), folder `skills/mcp-dependency-review` (marked `origin: ECC`), read as data on 2026-12-21 from a depth-1 checkout with git hooks off; nothing upstream was run.

| pawstack file | Adapted | Not taken |
|---|---|---|
| `skills/mcp-dependency-review/SKILL.md`, `skills/mcp-dependency-review/scripts/mcp_pin_check.py` | The static classification rules (SAFE, MEDIUM, HIGH, REVIEW for npm-style runners, Docker and Python launchers), never running a configured server, pinning only a reviewed version, the report boundaries; restated and implemented as a stdlib checker | Its text, examples and anti-pattern section, every other ECC skill, hook, rule and installer, and the external drift-check project it links |

```
MIT License

Copyright (c) 2026 Affaan Mustafa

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
