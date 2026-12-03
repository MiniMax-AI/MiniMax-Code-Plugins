const COMMON_STOP_WORDS = new Set([
  // JS / TS
  'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do',
  'switch', 'case', 'break', 'continue', 'default', 'try', 'catch', 'finally', 'throw',
  'new', 'this', 'super', 'class', 'extends', 'implements', 'interface', 'type', 'enum',
  'import', 'export', 'from', 'as', 'async', 'await', 'yield', 'typeof', 'instanceof',
  'in', 'of', 'void', 'delete', 'true', 'false', 'null', 'undefined', 'NaN', 'Infinity',
  'public', 'private', 'protected', 'readonly', 'static', 'abstract', 'override', 'declare',
  'namespace', 'module', 'keyof', 'infer', 'satisfies', 'is', 'asserts',
  'string', 'number', 'boolean', 'object', 'symbol', 'bigint', 'any', 'unknown', 'never',
  'Promise', 'Array', 'Map', 'Set', 'Record', 'Partial', 'Required', 'Readonly', 'Omit', 'Pick',
  'Error', 'Object', 'String', 'Number', 'Boolean', 'Math', 'JSON', 'Date', 'RegExp', 'Buffer',
  'console', 'process', 'window', 'document', 'globalThis', 'setTimeout', 'clearTimeout',
  // Python
  'def', 'lambda', 'pass', 'None', 'True', 'False', 'and', 'or', 'not', 'elif', 'with',
  'global', 'nonlocal', 'assert', 'del', 'raise', 'except', 'self', 'cls', 'print', 'len',
  'range', 'dict', 'list', 'tuple', 'set', 'str', 'int', 'float', 'bool', 'bytes', 'Optional',
  'Union', 'Any', 'List', 'Dict', 'Tuple', 'Callable', 'Sequence', 'Iterable', 'TypeVar',
  // Go / Rust / Java / C++
  'func', 'package', 'defer', 'go', 'chan', 'select', 'map', 'struct', 'fallthrough',
  'fn', 'pub', 'mut', 'impl', 'trait', 'where', 'crate', 'use', 'mod', 'match', ' ref',
  'let', ' loop', 'move', 'unsafe', 'extern', 'dyn', 'Self', 'Option', 'Result', 'Some', 'Ok', 'Err',
  'Vec', 'Box', 'Arc', 'Rc', 'String', 'usize', 'isize', 'u8', 'u16', 'u32', 'u64', 'i32', 'i64', 'f32', 'f64',
  'final', 'synchronized', 'volatile', 'transient', 'throws', 'package', 'include', 'template',
  'typename', 'constexpr', 'virtual', 'inline', 'nullptr', 'std', 'auto', 'using',
]);

const GENERIC_METHOD_NOISE = new Set([
  'get', 'set', 'has', 'add', 'clear', 'keys', 'values', 'entries', 'forEach', 'map',
  'filter', 'reduce', 'find', 'some', 'every', 'includes', 'indexOf', 'slice', 'splice',
  'push', 'pop', 'shift', 'unshift', 'join', 'split', 'replace', 'trim', 'match', 'test',
  'toString', 'valueOf', 'toLowerCase', 'toUpperCase', 'startsWith', 'endsWith',
  'resolve', 'reject', 'then', 'catch', 'finally', 'parse', 'stringify', 'log', 'warn', 'error',
  'info', 'debug', 'init', '__init__', 'main', 'run', 'start', 'stop', 'close', 'open', 'read', 'write',
]);

/**
 * Strip comments and string literal payloads while preserving exact byte offsets and newlines.
 * Inside JS/TS template literals (`...${expr}...`), static text is blanked while `${expr}` is preserved!
 */
export function sanitizeCode(source, lang) {
  const n = source.length;
  const chars = new Array(n);
  const hashLineComment = lang === 'python' || lang === 'ruby' || lang === 'php';
  const cStyleComment = lang !== 'python' && lang !== 'ruby';
  const pyTriple = lang === 'python';
  const jsTemplate = lang === 'typescript' || lang === 'javascript';
  const goBacktick = lang === 'go';

  let i = 0;
  const templateBraceStack = [];

  const blankRange = (start, end) => {
    for (let k = start; k < end; k += 1) {
      chars[k] = source[k] === '\n' ? '\n' : ' ';
    }
  };

  while (i < n) {
    const ch = source[i];
    const next = source[i + 1];

    // Resume template literal after closing `}` of `${...}`
    if (jsTemplate && templateBraceStack.length > 0) {
      const top = templateBraceStack[templateBraceStack.length - 1];
      if (ch === '{') {
        top.depth += 1;
        chars[i] = ch;
        i += 1;
        continue;
      }
      if (ch === '}') {
        if (top.depth === 0) {
          templateBraceStack.pop();
          chars[i] = ' ';
          i += 1;
          // Continue scanning static tail of template literal
          i = scanJsTemplateTail(source, chars, i, templateBraceStack);
          continue;
        }
        top.depth -= 1;
        chars[i] = ch;
        i += 1;
        continue;
      }
    }

    // Line comments: //
    if (cStyleComment && ch === '/' && next === '/') {
      const start = i;
      i += 2;
      while (i < n && source[i] !== '\n') i += 1;
      blankRange(start, i);
      continue;
    }

    // Block comments: /* ... */
    if (cStyleComment && ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i += 1;
      i = Math.min(n, i + 2);
      blankRange(start, i);
      continue;
    }

    // Hash line comments: # ... (Python / Ruby / PHP)
    if (hashLineComment && ch === '#') {
      const start = i;
      i += 1;
      while (i < n && source[i] !== '\n') i += 1;
      blankRange(start, i);
      continue;
    }

    // Python triple-quoted strings: """...""" or '''...'''
    if (
      pyTriple &&
      (ch === '"' || ch === "'") &&
      source[i + 1] === ch &&
      source[i + 2] === ch
    ) {
      const quote = ch;
      const start = i;
      i += 3;
      while (
        i < n &&
        !(source[i] === quote && source[i + 1] === quote && source[i + 2] === quote)
      ) {
        if (source[i] === '\\') i += 2;
        else i += 1;
      }
      i = Math.min(n, i + 3);
      blankRange(start, i);
      continue;
    }

    // JS/TS template literals: `...${expr}...`
    if (jsTemplate && ch === '`') {
      chars[i] = ' ';
      i = scanJsTemplateTail(source, chars, i + 1, templateBraceStack);
      continue;
    }

    // Go raw string literals: `...`
    if (goBacktick && ch === '`') {
      const start = i;
      i += 1;
      while (i < n && source[i] !== '`') i += 1;
      i = Math.min(n, i + 1);
      blankRange(start, i);
      continue;
    }

    // Standard single or double quoted string literals
    // Note: in Rust, `'a` is a lifetime! Only treat `'...'` as char literal if closed within 6 chars on same line
    if (ch === '"' || (ch === "'" && lang !== 'rust')) {
      const quote = ch;
      chars[i] = quote;
      i += 1;
      const start = i;
      while (i < n && source[i] !== quote && source[i] !== '\n') {
        if (source[i] === '\\') i += 2;
        else i += 1;
      }
      blankRange(start, i);
      if (i < n && source[i] === quote) {
        chars[i] = quote;
        i += 1;
      }
      continue;
    }

    chars[i] = ch;
    i += 1;
  }

  return chars.join('');
}

function scanJsTemplateTail(source, chars, startIdx, templateBraceStack) {
  const n = source.length;
  let i = startIdx;
  while (i < n) {
    const ch = source[i];
    if (ch === '\\') {
      chars[i] = ' ';
      if (i + 1 < n) chars[i + 1] = source[i + 1] === '\n' ? '\n' : ' ';
      i += 2;
      continue;
    }
    if (ch === '`') {
      chars[i] = ' ';
      return i + 1;
    }
    if (ch === '$' && source[i + 1] === '{') {
      chars[i] = ' ';
      chars[i + 1] = ' ';
      templateBraceStack.push({ depth: 0 });
      return i + 2;
    }
    chars[i] = ch === '\n' ? '\n' : ' ';
    i += 1;
  }
  return i;
}

function collapseSignature(lines, startIdx, maxContinuation = 5, maxLen = 140, cleanLines = null) {
  let acc = '';
  for (let idx = startIdx; idx < Math.min(lines.length, startIdx + maxContinuation); idx += 1) {
    // Strip trailing inline comments via cleanLines length/structure or safe comment strip
    let rawPart = lines[idx];
    if (cleanLines && cleanLines[idx]) {
      // Trim trailing whitespace-blanked comment region from raw line
      const trimmedCleanLen = cleanLines[idx].trimEnd().length;
      if (trimmedCleanLen > 0 && trimmedCleanLen < rawPart.length) {
        rawPart = rawPart.slice(0, trimmedCleanLen);
      }
    }
    const part = rawPart.trim();
    if (!part) break;
    acc = acc ? `${acc} ${part}` : part;
    // Stop once signature opens body or terminates statement
    if (/[{;]\s*$/u.test(part) || /:\s*$/u.test(part)) break;
  }
  acc = acc
    .replace(/\s+/gu, ' ')
    .replace(/\s*\{\s*$/u, '')
    .replace(/\s*;\s*$/u, '')
    .trim();
  if (acc.length > maxLen) {
    return `${acc.slice(0, maxLen - 3).trimEnd()}...`;
  }
  return acc;
}

function countBracesOnLine(cleanLine) {
  let opens = 0;
  let closes = 0;
  for (let i = 0; i < cleanLine.length; i += 1) {
    const c = cleanLine[i];
    if (c === '{') opens += 1;
    else if (c === '}') closes += 1;
  }
  return { opens, closes, delta: opens - closes };
}

/**
 * Parse a single source file into symbols (defs), imports, exports, and identifier references.
 */
export function parseSourceFile(source, lang, relPath = '') {
  const normalized = source.replace(/\r\n/gu, '\n');
  const clean = sanitizeCode(normalized, lang);
  const rawLines = normalized.split('\n');
  const cleanLines = clean.split('\n');

  const imports = extractImports(normalized, clean, lang);
  const symbols = lang === 'python'
    ? extractPythonSymbols(rawLines, cleanLines)
    : extractBraceLangSymbols(rawLines, cleanLines, lang);

  const { fileRefs, symbolCalls } = extractReferences(cleanLines, symbols);

  // Attach top outgoing identifier references to each symbol for call-graph edges
  for (let idx = 0; idx < symbols.length; idx += 1) {
    const calls = symbolCalls.get(idx);
    if (calls && calls.size > 0) {
      symbols[idx].calls = [...calls.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 24)
        .map(([ident]) => ident);
    } else {
      symbols[idx].calls = [];
    }
  }

  return {
    lang,
    lineCount: rawLines.length,
    imports,
    symbols,
    refs: fileRefs,
  };
}

// ─── Import Extraction Across Languages ─────────────────────────────────────

function extractImports(raw, clean, lang) {
  const results = [];
  const seen = new Set();
  const addImport = (specifier, symbols = [], kind = 'import') => {
    const spec = specifier.trim();
    if (!spec) return;
    const key = `${kind}:${spec}:${symbols.join(',')}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ specifier: spec, symbols, kind });
  };

  if (lang === 'typescript' || lang === 'javascript') {
    // Static ESM imports & re-exports (supports multiline `{ \n a, \n b \n }`)
    const esmRe = /\b(import|export)\s+(?:type\s+)?(?:([\s\S]{1,420}?)\s+from\s+)?['"]([^'"\n]+)['"]/gu;
    let m;
    while ((m = esmRe.exec(raw)) !== null) {
      const kw = m[1];
      const clause = (m[2] ?? '').trim();
      const spec = m[3];
      const importedNames = [];
      const braceMatch = clause.match(/\{([^}]+)\}/u);
      if (braceMatch) {
        for (const tok of braceMatch[1].split(',')) {
          const cleaned = tok.replace(/\btype\s+/u, '').trim();
          if (!cleaned) continue;
          const parts = cleaned.split(/\s+as\s+/u);
          importedNames.push(parts[0].trim());
        }
      }
      const defaultMatch = clause.replace(/\{[^}]*\}/u, '').replace(/,/gu, '').trim();
      if (defaultMatch && !defaultMatch.startsWith('*') && /^[A-Za-z_$][\w$]*$/u.test(defaultMatch)) {
        importedNames.push(defaultMatch);
      }
      addImport(spec, importedNames, kw === 'export' ? 'reexport' : 'import');
    }
    // CommonJS require('...') and dynamic import('...')
    const dynRe = /\b(?:require|import)\s*\(\s*['"]([^'"\n]+)['"]\s*\)/gu;
    while ((m = dynRe.exec(raw)) !== null) {
      addImport(m[1], [], 'dynamic');
    }
  } else if (lang === 'python') {
    // Strip comments/docstrings line-wise but keep real module strings? Python imports don't use quotes!
    // So `clean` has exact bare `from a.b import c, d` and `import x.y` without comment/docstring false positives!
    const fromParensRe = /^\s*from\s+(\.*[A-Za-z0-9_.]*)\s+import\s*\(([^)]*)\)/gmu;
    let m;
    while ((m = fromParensRe.exec(clean)) !== null) {
      const mod = m[1];
      const syms = m[2]
        .split(',')
        .map((s) => s.trim().split(/\s+as\s+/u)[0].trim())
        .filter((s) => /^[A-Za-z_]\w*$/u.test(s));
      addImport(mod, syms, 'from');
    }
    const fromLineRe = /^\s*from\s+(\.*[A-Za-z0-9_.]*)\s+import\s+([^\n(]+)/gmu;
    while ((m = fromLineRe.exec(clean)) !== null) {
      const mod = m[1];
      const syms = m[2]
        .split(',')
        .map((s) => s.trim().split(/\s+as\s+/u)[0].trim())
        .filter((s) => /^[A-Za-z_]\w*$/u.test(s));
      addImport(mod, syms, 'from');
    }
    const impLineRe = /^\s*import\s+([A-Za-z0-9_.,\s]+)$/gmu;
    while ((m = impLineRe.exec(clean)) !== null) {
      for (const part of m[1].split(',')) {
        const mod = part.trim().split(/\s+as\s+/u)[0].trim();
        if (/^[A-Za-z_][A-Za-z0-9_.]*$/u.test(mod)) {
          addImport(mod, [], 'import');
        }
      }
    }
  } else if (lang === 'go') {
    const blockRe = /\bimport\s*\(([\s\S]*?)\)/gu;
    let m;
    while ((m = blockRe.exec(raw)) !== null) {
      const strRe = /"([^"\n]+)"/gu;
      let sm;
      while ((sm = strRe.exec(m[1])) !== null) addImport(sm[1], [], 'import');
    }
    const singleRe = /^\s*import\s+(?:[A-Za-z0-9_.]+\s+)?"([^"\n]+)"/gmu;
    while ((m = singleRe.exec(raw)) !== null) addImport(m[1], [], 'import');
  } else if (lang === 'rust') {
    const useRe = /^\s*(?:pub\s+)?use\s+([^;]+);/gmu;
    let m;
    while ((m = useRe.exec(clean)) !== null) {
      addImport(m[1].replace(/\s+/gu, ''), [], 'use');
    }
    const modRe = /^\s*(?:pub\s+)?mod\s+([A-Za-z_]\w*)\s*;/gmu;
    while ((m = modRe.exec(clean)) !== null) {
      addImport(`mod::${m[1]}`, [m[1]], 'mod');
    }
  } else if (lang === 'c' || lang === 'cpp') {
    const incRe = /^\s*#\s*include\s*[<"]([^>"]+)[>"]/gmu;
    let m;
    while ((m = incRe.exec(raw)) !== null) addImport(m[1], [], 'include');
  } else if (lang === 'java' || lang === 'kotlin' || lang === 'csharp') {
    const impRe = /^\s*(?:import|using)\s+(?:static\s+)?([A-Za-z0-9_.*]+)\s*;?/gmu;
    let m;
    while ((m = impRe.exec(clean)) !== null) addImport(m[1], [], 'import');
  }

  return results;
}

// ─── Python Indentation-Aware AST Extractor ─────────────────────────────────

function extractPythonSymbols(rawLines, cleanLines) {
  const symbols = [];
  const scopeStack = []; // { name, kind, indent, symIndex }
  let pendingDecorators = [];

  for (let i = 0; i < cleanLines.length; i += 1) {
    const cleanLine = cleanLines[i];
    const trimmed = cleanLine.trim();
    if (!trimmed) continue;

    const indent = cleanLine.match(/^(\s*)/u)[1].replace(/\t/gu, '    ').length;

    // Close any Python scopes whose indentation is >= current non-empty line
    while (scopeStack.length > 0 && indent <= scopeStack[scopeStack.length - 1].indent) {
      const closed = scopeStack.pop();
      symbols[closed.symIndex].lineEnd = i; // previous 1-indexed line
    }

    // Decorator tracking
    const decMatch = rawLines[i].match(/^\s*@([A-Za-z_][A-Za-z0-9_.]*)/u);
    if (decMatch) {
      pendingDecorators.push(decMatch[1]);
      continue;
    }

    // Class definition
    const classMatch = cleanLine.match(/^\s*class\s+([A-Za-z_]\w*)\s*(?:\(([^)]*)\))?\s*:/u);
    if (classMatch) {
      const name = classMatch[1];
      const parent = findEnclosingClass(scopeStack);
      const sig = collapseSignature(rawLines, i, 4, 130, cleanLines).replace(/:\s*$/u, '');
      const symIndex = symbols.length;
      symbols.push({
        name,
        kind: 'class',
        signature: pendingDecorators.length > 0 ? `@${pendingDecorators[0]} ${sig}` : sig,
        lineStart: i + 1,
        lineEnd: rawLines.length,
        parent,
        exported: !name.startsWith('_'),
      });
      scopeStack.push({ name, kind: 'class', indent, symIndex });
      pendingDecorators = [];
      continue;
    }

    // Function or method definition
    const defMatch = cleanLine.match(/^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/u);
    if (defMatch) {
      const name = defMatch[1];
      const enclosingClass = findEnclosingClass(scopeStack);
      const enclosingFn = scopeStack.find((s) => s.kind === 'function' || s.kind === 'method');
      // Skip deeply nested closure helpers unless top-level or direct class method
      if (!enclosingFn) {
        const kind = enclosingClass ? 'method' : 'function';
        const sig = collapseSignature(rawLines, i, 6, 135, cleanLines).replace(/:\s*$/u, '');
        const symIndex = symbols.length;
        symbols.push({
          name,
          kind,
          signature: sig,
          lineStart: i + 1,
          lineEnd: rawLines.length,
          parent: enclosingClass,
          exported: !name.startsWith('_') || name === '__init__' || name === '__call__',
        });
        scopeStack.push({ name, kind, indent, symIndex });
      }
      pendingDecorators = [];
      continue;
    }

    pendingDecorators = [];

    // Top-level exported constants / TypeAliases
    if (indent === 0) {
      const constMatch = cleanLine.match(/^([A-Z][A-Z0-9_]{2,})\s*(?::\s*[^=]+)?=/u);
      if (constMatch) {
        symbols.push({
          name: constMatch[1],
          kind: 'constant',
          signature: rawLines[i].trim().slice(0, 100),
          lineStart: i + 1,
          lineEnd: i + 1,
          parent: null,
          exported: true,
        });
      }
    }
  }

  return symbols;
}

function findEnclosingClass(scopeStack) {
  for (let i = scopeStack.length - 1; i >= 0; i -= 1) {
    if (scopeStack[i].kind === 'class' || scopeStack[i].kind === 'struct' || scopeStack[i].kind === 'interface' || scopeStack[i].kind === 'impl') {
      return scopeStack[i].name;
    }
  }
  return null;
}

// ─── Brace-Scoped Languages AST Extractor (TS/JS, Go, Rust, Java, C++) ──────

const JS_CONTROL_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'with', 'function', 'return', 'typeof', 'delete', 'await', 'import', 'super',
]);

function countParensDelta(line) {
  let d = 0;
  for (const ch of line) {
    if (ch === '(') d += 1;
    else if (ch === ')') d -= 1;
  }
  return d;
}

function extractBraceLangSymbols(rawLines, cleanLines, lang) {
  const symbols = [];
  const scopeStack = []; // { name, kind, closeDepth, symIndex }
  let braceDepth = 0;
  let pendingScope = null; // When `{` appears on the next line after class/fn header

  for (let i = 0; i < cleanLines.length; i += 1) {
    const cleanLine = cleanLines[i];
    const trimmed = cleanLine.trim();
    const { opens, closes, delta } = countBracesOnLine(cleanLine);
    const depthAtLineStart = braceDepth;

    // A multi-line signature can contain balanced braces before the body, e.g. a default
    // `options: Opts = {},` — only an unmatched `{` (or one after the parameter list closes) starts the body.
    if (pendingScope) pendingScope.paren += countParensDelta(cleanLine);
    if (pendingScope && opens > 0 && opens === closes && pendingScope.paren <= 0 && /\}\s*;?\s*$/u.test(trimmed)) {
      // `): void {}` — signature and empty body close on the same line
      symbols[pendingScope.symIndex].lineEnd = i + 1;
      pendingScope = null;
    }
    // Attach pending scope if `{` opens on this line
    if (pendingScope && opens > closes) {
      scopeStack.push({
        name: pendingScope.name,
        kind: pendingScope.kind,
        closeDepth: depthAtLineStart,
        symIndex: pendingScope.symIndex,
      });
      pendingScope = null;
    } else if (pendingScope && trimmed && !trimmed.startsWith('//') && trimmed.endsWith(';')) {
      symbols[pendingScope.symIndex].lineEnd = i + 1;
      pendingScope = null;
    }

    if (trimmed) {
      const enclosingContainer = findEnclosingClass(scopeStack);
      const isTopOrContainerLevel =
        depthAtLineStart === 0 ||
        (scopeStack.length === 1 && ['class', 'interface', 'impl', 'namespace', 'struct', 'trait'].includes(scopeStack[0].kind));

      if (isTopOrContainerLevel) {
        const extracted = matchBraceLanguageDeclaration(
          rawLines,
          cleanLine,
          i,
          lang,
          depthAtLineStart,
          enclosingContainer,
        );
        if (extracted) {
          const symIndex = symbols.length;
          symbols.push({
            ...extracted,
            lineStart: i + 1,
            lineEnd: i + 1,
          });
          if (opens > closes) {
            scopeStack.push({
              name: extracted.scopeName ?? extracted.name,
              kind: extracted.kind,
              closeDepth: depthAtLineStart,
              symIndex,
            });
          } else if (opens === 0 && !trimmed.endsWith(';')) {
            pendingScope = {
              name: extracted.scopeName ?? extracted.name,
              kind: extracted.kind,
              symIndex,
              paren: countParensDelta(cleanLine),
            };
          }
        }
      }
    }

    braceDepth = Math.max(0, braceDepth + delta);

    // Pop completed brace scopes
    while (scopeStack.length > 0 && braceDepth <= scopeStack[scopeStack.length - 1].closeDepth) {
      const closed = scopeStack.pop();
      symbols[closed.symIndex].lineEnd = i + 1;
    }
  }

  // Close any unclosed scopes cleanly at EOF
  while (scopeStack.length > 0) {
    const closed = scopeStack.pop();
    symbols[closed.symIndex].lineEnd = rawLines.length;
  }

  // Filter pure `impl` container wrappers from leaf display if methods inside were captured,
  // unless the impl block itself is a trait implementation worth showing
  return symbols.filter((s) => !(s.kind === 'impl' && !s.isTraitImpl));
}

function matchBraceLanguageDeclaration(rawLines, cleanLine, idx, lang, depth, enclosingContainer) {
  if (lang === 'typescript' || lang === 'javascript') {
    const exported = /^\s*export\b/u.test(cleanLine);

    // class / interface / enum / namespace
    const containerMatch = cleanLine.match(
      /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(class|interface|enum|namespace)\s+([A-Za-z_$][\w$]*)/u,
    );
    if (containerMatch) {
      return {
        name: containerMatch[2],
        kind: containerMatch[1],
        signature: collapseSignature(rawLines, idx, 3, 130),
        parent: enclosingContainer,
        exported: exported || depth === 0,
      };
    }

    // type alias
    const typeMatch = cleanLine.match(
      /^\s*(?:export\s+)?(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*=/u,
    );
    if (typeMatch) {
      return {
        name: typeMatch[1],
        kind: 'type',
        signature: collapseSignature(rawLines, idx, 2, 120),
        parent: enclosingContainer,
        exported,
      };
    }

    // Standard function declaration
    const fnMatch = cleanLine.match(
      /^\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*[<(]/u,
    );
    if (fnMatch) {
      return {
        name: fnMatch[1],
        kind: 'function',
        signature: collapseSignature(rawLines, idx, 5, 135),
        parent: enclosingContainer,
        exported,
      };
    }

    // Arrow function or function expression assigned to const/let: `export const foo = async (...) =>`
    if (depth === 0) {
      const arrowMatch = cleanLine.match(
        /^\s*(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=>/u,
      );
      if (arrowMatch) {
        return {
          name: arrowMatch[1],
          kind: 'function',
          signature: collapseSignature(rawLines, idx, 3, 135).replace(/\s*=>.*$/u, ' => ...'),
          parent: null,
          exported,
        };
      }
      // Multi-line arrow or wrapped HOC/memo/defineTool (`export const FooDef = {` or `export const X = memo((...) =>`)
      const exportedConstObj = cleanLine.match(
        /^\s*export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::\s*[^=]+)?=/u,
      );
      if (exportedConstObj) {
        return {
          name: exportedConstObj[1],
          kind: 'constant',
          signature: collapseSignature(rawLines, idx, 2, 120),
          parent: null,
          exported: true,
        };
      }
    }

    // Class / Interface methods
    if (enclosingContainer && depth > 0) {
      const methodMatch = cleanLine.match(
        /^\s*(?:(?:public|private|protected|static|readonly|abstract|override|async|get|set)\s+)*(#?[A-Za-z_$][\w$]*)\s*\??\s*(?:<[^>]{1,80}>)?\s*\(/u,
      );
      if (methodMatch && !JS_CONTROL_KEYWORDS.has(methodMatch[1])) {
        const name = methodMatch[1];
        const isPrivate = name.startsWith('#') || /^\s*private\b/u.test(cleanLine);
        return {
          name,
          kind: 'method',
          signature: collapseSignature(rawLines, idx, 4, 130),
          parent: enclosingContainer,
          exported: !isPrivate,
        };
      }
    }
    return null;
  }

  if (lang === 'go') {
    const typeMatch = cleanLine.match(/^\s*type\s+([A-Za-z_]\w*)\s+(struct|interface)\b/u);
    if (typeMatch) {
      return {
        name: typeMatch[1],
        kind: typeMatch[2],
        signature: collapseSignature(rawLines, idx, 2, 120),
        parent: null,
        exported: /^[A-Z]/u.test(typeMatch[1]),
      };
    }
    const methodMatch = cleanLine.match(/^\s*func\s*\(\s*(?:\w+\s+)?\*?([A-Za-z_]\w*)(?:\[[^\]]+\])?\s*\)\s*([A-Za-z_]\w*)\s*[([[]/u);
    if (methodMatch) {
      return {
        name: methodMatch[2],
        kind: 'method',
        signature: collapseSignature(rawLines, idx, 4, 135),
        parent: methodMatch[1],
        exported: /^[A-Z]/u.test(methodMatch[2]),
      };
    }
    const fnMatch = cleanLine.match(/^\s*func\s+([A-Za-z_]\w*)\s*[([[]/u);
    if (fnMatch) {
      return {
        name: fnMatch[1],
        kind: 'function',
        signature: collapseSignature(rawLines, idx, 4, 135),
        parent: null,
        exported: /^[A-Z]/u.test(fnMatch[1]) || fnMatch[1] === 'main',
      };
    }
    return null;
  }

  if (lang === 'rust') {
    const pub = /^\s*pub\b/u.test(cleanLine);
    const typeMatch = cleanLine.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait|mod)\s+([A-Za-z_]\w*)/u);
    if (typeMatch) {
      // External `pub mod weights;` is already captured as a module import edge, not an inline container
      if (typeMatch[1] === 'mod' && cleanLine.trim().endsWith(';')) {
        return null;
      }
      return {
        name: typeMatch[2],
        kind: typeMatch[1],
        signature: collapseSignature(rawLines, idx, 3, 125),
        parent: enclosingContainer,
        exported: pub,
      };
    }
    const implMatch = cleanLine.match(
      /^\s*(?:unsafe\s+)?impl(?:\s*<[^>]*>)?\s+(?:([A-Za-z_][\w:]*)\s+for\s+)?([A-Za-z_]\w*)/u,
    );
    if (implMatch) {
      const traitName = implMatch[1] ?? null;
      const targetType = implMatch[2];
      return {
        name: traitName ? `impl ${traitName} for ${targetType}` : targetType,
        scopeName: targetType,
        kind: 'impl',
        isTraitImpl: Boolean(traitName),
        signature: collapseSignature(rawLines, idx, 2, 125),
        parent: null,
        exported: true,
      };
    }
    const fnMatch = cleanLine.match(
      /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)\s*[<(]/u,
    );
    if (fnMatch) {
      return {
        name: fnMatch[1],
        kind: enclosingContainer ? 'method' : 'function',
        signature: collapseSignature(rawLines, idx, 4, 135),
        parent: enclosingContainer,
        exported: pub || Boolean(enclosingContainer),
      };
    }
    return null;
  }

  // Java / Kotlin / C / C++ / C# / Swift / PHP
  const clsMatch = cleanLine.match(
    /^\s*(?:(?:public|private|protected|internal|open|abstract|final|sealed|data|static|export)\s+)*(class|interface|struct|enum|record|namespace|protocol|actor)\s+([A-Za-z_]\w*)/u,
  );
  if (clsMatch) {
    return {
      name: clsMatch[2],
      kind: clsMatch[1],
      signature: collapseSignature(rawLines, idx, 3, 130),
      parent: enclosingContainer,
      exported: !/^\s*private\b/u.test(cleanLine),
    };
  }
  const cFnMatch = cleanLine.match(
    /^\s*(?:(?:public|private|protected|static|virtual|inline|constexpr|async|override|fun|func|function)\s+)*(?:[A-Za-z_][\w:<>,*\s&]{0,48}\s+)?([A-Za-z_]\w*)\s*\([^;]*$/u,
  );
  if (cFnMatch && !JS_CONTROL_KEYWORDS.has(cFnMatch[1])) {
    return {
      name: cFnMatch[1],
      kind: enclosingContainer ? 'method' : 'function',
      signature: collapseSignature(rawLines, idx, 4, 130),
      parent: enclosingContainer,
      exported: !/^\s*private\b/u.test(cleanLine),
    };
  }
  return null;
}

// ─── Reference & Symbol-Level Call Extraction ───────────────────────────────

function extractReferences(cleanLines, symbols) {
  const fileRefs = Object.create(null);
  const symbolCalls = new Map();

  // Build line -> innermost symbol index lookup
  const lineToSym = new Int32Array(cleanLines.length).fill(-1);
  for (let idx = 0; idx < symbols.length; idx += 1) {
    const s = symbols[idx];
    const start = Math.max(0, s.lineStart - 1);
    const end = Math.min(cleanLines.length - 1, s.lineEnd - 1);
    for (let ln = start; ln <= end; ln += 1) {
      // Innermost (later, narrower) symbol wins over enclosing class
      lineToSym[ln] = idx;
    }
  }

  const identRe = /[A-Za-z_$][A-Za-z0-9_$]{2,}/gu;
  for (let ln = 0; ln < cleanLines.length; ln += 1) {
    const line = cleanLines[ln];
    const ownerSymIdx = lineToSym[ln];
    let m;
    identRe.lastIndex = 0;
    while ((m = identRe.exec(line)) !== null) {
      const tok = m[0];
      if (COMMON_STOP_WORDS.has(tok)) continue;
      fileRefs[tok] = (fileRefs[tok] ?? 0) + 1;

      if (ownerSymIdx >= 0) {
        const owner = symbols[ownerSymIdx];
        if (tok !== owner.name && !GENERIC_METHOD_NOISE.has(tok)) {
          let map = symbolCalls.get(ownerSymIdx);
          if (!map) {
            map = new Map();
            symbolCalls.set(ownerSymIdx, map);
          }
          map.set(tok, (map.get(tok) ?? 0) + 1);
        }
      }
    }
  }

  return { fileRefs, symbolCalls };
}

export function isNoisySymbolName(name) {
  return name.length < 3 || COMMON_STOP_WORDS.has(name) || GENERIC_METHOD_NOISE.has(name);
}
