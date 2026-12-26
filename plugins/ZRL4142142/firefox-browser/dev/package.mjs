// 按《插件开发与上架指南》的包体规则自检，然后打出可直接上传的插件 ZIP。
// 运行：node dev/package.mjs
// 会在打包前重新生成 dist/mcode-firefox-<version>.xpi，并一并放进插件 ZIP。

import { readFile, readdir, lstat, writeFile, mkdir, realpath } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildXpi } from '../server/lib/xpi.mjs';
import { createZip } from '../server/lib/zip.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SKIP_DIRS = new Set(['node_modules', '.git', 'tests', 'dev', 'dist']);
const SKIP_FILES = new Set(['.DS_Store']);
const LIMITS = {
  zipBytes: 64 * 1024 * 1024,
  entries: 2048,
  files: 1024,
  fileBytes: 16 * 1024 * 1024,
  totalBytes: 64 * 1024 * 1024,
  pathBytes: 512,
  segmentBytes: 128,
  depth: 16,
};

const failures = [];
const check = (name, ok, extra = '') => {
  if (!ok) failures.push(name + (extra ? ' — ' + extra : ''));
  console.log((ok ? 'PASS' : 'FAIL') + '  ' + name + (extra ? '  — ' + extra : ''));
};

const built = buildXpi({ log: (line) => console.log('... ' + line) });

async function walk(dir, rel = '', out = []) {
  for (const name of await readdir(dir)) {
    const childRel = rel ? rel + '/' + name : name;
    const full = join(dir, name);
    const info = await lstat(full);
    if (info.isSymbolicLink()) {
      out.push({ rel: childRel, full, link: true });
      continue;
    }
    if (name === 'dist' && !rel) {
      // 只把离线扩展包放进插件 ZIP，不把旧的插件 ZIP 打进自身
      for (const distName of (await readdir(full)).sort()) {
        if (!distName.endsWith('.xpi')) continue;
        const distFull = join(full, distName);
        const distInfo = await lstat(distFull);
        if (distInfo.isFile()) {
          out.push({ rel: 'dist/' + distName, full: distFull, link: false, mode: distInfo.mode, size: distInfo.size });
        }
      }
      continue;
    }
    if (info.isDirectory()) {
      if (SKIP_DIRS.has(name)) continue;
      await walk(full, childRel, out);
      continue;
    }
    if (SKIP_FILES.has(name)) continue;
    out.push({ rel: childRel, full, link: false, mode: info.mode, size: info.size });
  }
  return out;
}

function findDuplicateKeys(text) {
  const dups = [];
  let i = 0;
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i += 1; };
  const readString = () => {
    if (text[i] !== '"') return '';
    i += 1;
    let out = '';
    while (i < text.length) {
      const ch = text[i++];
      if (ch === '\\') { out += text[i++]; continue; }
      if (ch === '"') break;
      out += ch;
    }
    return out;
  };
  let readValue;
  const readObject = () => {
    i += 1;
    const keys = new Set();
    ws();
    if (text[i] === '}') { i += 1; return; }
    for (;;) {
      ws();
      const key = readString();
      if (keys.has(key)) dups.push(key);
      keys.add(key);
      ws();
      if (text[i] === ':') i += 1;
      readValue();
      ws();
      if (text[i] === ',') { i += 1; continue; }
      if (text[i] === '}') { i += 1; return; }
      return;
    }
  };
  const readArray = () => {
    i += 1;
    ws();
    if (text[i] === ']') { i += 1; return; }
    for (;;) {
      readValue();
      ws();
      if (text[i] === ',') { i += 1; continue; }
      if (text[i] === ']') { i += 1; return; }
      return;
    }
  };
  readValue = () => {
    ws();
    if (text[i] === '{') return readObject();
    if (text[i] === '[') return readArray();
    if (text[i] === '"') { readString(); return; }
    while (i < text.length && !/[\s,}\]]/.test(text[i])) i += 1;
  };
  readValue();
  return dups;
}

function checkJson(text, label) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    check(label + ' 是合法 JSON', false, String(error.message));
    return null;
  }
  check(label + ' 是合法 JSON 且顶层是 object', Boolean(parsed) && typeof parsed === 'object' && !Array.isArray(parsed));
  const dup = findDuplicateKeys(text);
  check(label + ' 没有重复 key', dup.length === 0, dup.join(',') || 'ok');
  return parsed;
}

const files = await walk(ROOT);
const regular = files.filter((f) => !f.link);

check('包内没有符号链接', files.every((f) => !f.link), files.filter((f) => f.link).map((f) => f.rel).join(',') || 'ok');
check('普通文件数量 ≤ 1024', regular.length <= LIMITS.files, String(regular.length));
check('没有带可执行位的文件', regular.every((f) => (f.mode & 0o111) === 0), regular.filter((f) => (f.mode & 0o111) !== 0).map((f) => f.rel).join(',') || 'ok');

const totalBytes = regular.reduce((sum, f) => sum + f.size, 0);
check('普通文件总大小 ≤ 64 MiB', totalBytes <= LIMITS.totalBytes, (totalBytes / 1024).toFixed(1) + ' KB');
check('单文件大小 ≤ 16 MiB', regular.every((f) => f.size <= LIMITS.fileBytes), regular.filter((f) => f.size > LIMITS.fileBytes).map((f) => f.rel).join(',') || 'ok');

const relPaths = regular.map((f) => f.rel);
const badName = relPaths.filter((p) => !/^[\x21-\x7e]+$/.test(p) || p.split('/').some((seg) => !/^[A-Za-z0-9._-]+$/.test(seg)));
check('路径只含 ASCII 字母数字点下划线连字符', badName.length === 0, badName.join(',') || 'ok');
check('路径深度 ≤ 16 段', relPaths.every((p) => p.split('/').length <= LIMITS.depth));
check('完整路径 ≤ 512 bytes', relPaths.every((p) => Buffer.byteLength(p) <= LIMITS.pathBytes));
check('单个路径段 ≤ 128 bytes', relPaths.every((p) => p.split('/').every((seg) => Buffer.byteLength(seg) <= LIMITS.segmentBytes)));
check('路径大小写不冲突', new Set(relPaths.map((p) => p.toLowerCase())).size === relPaths.length);
check('ZIP 根目录直接含 .minimax-plugin/plugin.json', relPaths.includes('.minimax-plugin/plugin.json'));

const binaryExt = /\.(exe|dll|so|dylib|node|wasm|class|jar|bin)$/i;
check('没有平台专属二进制', !relPaths.some((p) => binaryExt.test(p)), relPaths.filter((p) => binaryExt.test(p)).join(',') || 'ok');
const allowedExt = /\.(js|mjs|css|html|json|md|svg|png|xpi)$/i;
check('所有文件类型都是源码/文档/图标/扩展包', relPaths.every((p) => allowedExt.test(p) || p === 'LICENSE'), relPaths.filter((p) => !allowedExt.test(p) && p !== 'LICENSE').join(',') || 'ok');

const manifestText = await readFile(join(ROOT, '.minimax-plugin', 'plugin.json'), 'utf8');
check('文本文件不带 UTF-8 BOM', !manifestText.startsWith('\uFEFF'));
const manifest = checkJson(manifestText, '.minimax-plugin/plugin.json');
if (manifest) {
  check('name 是小写机器名且 ≤ 80 字符', /^[a-z][a-z0-9._-]{0,79}$/.test(manifest.name ?? ''), manifest.name);
  check('version 是 SemVer', /^\d+\.\d+\.\d+$/.test(manifest.version ?? ''), manifest.version);
  check('displayName 非空且 ≤ 1024 bytes', Boolean(manifest.displayName?.trim()) && Buffer.byteLength(manifest.displayName ?? '') <= 1024);
  check('description 非空且 ≤ 1024 bytes', Boolean(manifest.description?.trim()) && Buffer.byteLength(manifest.description ?? '') <= 1024);
  check('author 非空且 ≤ 1024 bytes', Boolean(manifest.author?.trim()) && Buffer.byteLength(manifest.author ?? '') <= 1024);
  check('icon 是包内相对路径且扩展名合法', /^[A-Za-z0-9._\-/]+\.(png|jpg|jpeg|webp)$/.test(manifest.icon ?? '') && relPaths.includes(manifest.icon), manifest.icon);
  check('没有 darkIcon 字段', !('darkIcon' in manifest));
  check('exampleQueries 0-3 条且非空', Array.isArray(manifest.exampleQueries) && manifest.exampleQueries.length <= 3 && manifest.exampleQueries.every((q) => q.trim()));
  check('至少一种能力', (manifest.mcpServers?.length ?? 0) + (manifest.skills?.length ?? 0) + (manifest.apps?.length ?? 0) > 0);
  check('manifest 引用的文件都在包内', [...(manifest.mcpServers ?? []), ...(manifest.skills ?? []), ...(manifest.apps ?? [])].every((f) => relPaths.includes(f)));
  check('没有 deliveryTargets / installationPolicy / listed 字段', !['deliveryTargets', 'installationPolicy', 'listed'].some((k) => k in manifest));
  check('没有多套一层目录', !relPaths.some((p) => p.startsWith(String(manifest.name) + '/')));
}

const pkgText = await readFile(join(ROOT, 'package.json'), 'utf8');
const pkg = checkJson(pkgText, 'package.json');
if (pkg) {
  const lifecycle = ['preinstall', 'install', 'postinstall', 'prepare', 'prepack', 'postpack', 'prepublish', 'postpublish'];
  const scripts = pkg.scripts ?? {};
  check('package.json 没有安装生命周期脚本', !lifecycle.some((k) => k in scripts), lifecycle.filter((k) => k in scripts).join(',') || 'ok');
}

const textExt = /\.(json|mjs|js|md|yml|yaml|css|html|svg|txt)$/i;
const bomFiles = [];
const badUtf8 = [];
for (const f of regular.filter((x) => textExt.test(x.rel))) {
  const buf = await readFile(f.full);
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) bomFiles.push(f.rel);
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    badUtf8.push(f.rel);
  }
}
check('文本文件不带 UTF-8 BOM', bomFiles.length === 0, bomFiles.join(',') || 'ok');
check('文本文件是合法 UTF-8', badUtf8.length === 0, badUtf8.join(',') || 'ok');

for (const f of regular.filter((x) => x.rel.endsWith('.json'))) {
  checkJson(await readFile(f.full, 'utf8'), f.rel);
}

for (const f of regular.filter((x) => x.rel.endsWith('SKILL.md'))) {
  const text = await readFile(f.full, 'utf8');
  check(f.rel + ' 有 frontmatter 与 name/description', /^---\n[\s\S]*?name:[\s\S]*?description:[\s\S]*?---/.test(text));
}

const secret = /(api[_-]?key|access[_-]?token|client[_-]?secret|password)\s*[:=]\s*['"][^'"]{8,}['"]/i;
const secretHits = [];
for (const f of regular.filter((x) => textExt.test(x.rel))) {
  const text = await readFile(f.full, 'utf8');
  if (secret.test(text)) secretHits.push(f.rel);
}
check('包里没有硬编码凭据', secretHits.length === 0, secretHits.join(',') || 'ok');

const entries = [];
for (const rel of relPaths.slice().sort()) {
  entries.push({ name: rel, data: await readFile(join(ROOT, rel)) });
}
const zip = createZip(entries, { date: new Date('2026-01-01T00:00:00Z') });
check('ZIP 大小 ≤ 64 MiB', zip.length <= LIMITS.zipBytes, (zip.length / 1024).toFixed(1) + ' KB');
check('ZIP entries ≤ 2048', entries.length + 1 <= LIMITS.entries, String(entries.length + 1));

await mkdir(DIST, { recursive: true });
const version = manifest?.version ?? '0.0.0';
const slug = String(manifest?.name ?? 'plugin').replace(/[^a-z0-9._-]/g, '-');
const out = join(DIST, slug + '-' + version + '.zip');
await writeFile(out, zip);

console.log('\n=== 包内 ' + entries.length + ' 个文件，解包 ' + (totalBytes / 1024).toFixed(1) + ' KB（XPI ' + (built.bytes / 1024).toFixed(1) + ' KB） ===');
console.log('ZIP: ' + out + '（' + (zip.length / 1024).toFixed(1) + ' KB）');
console.log(failures.length ? '\n未通过 ' + failures.length + ' 项：\n- ' + failures.join('\n- ') : '\n全部通过，可以提交');
process.exit(failures.length ? 1 : 0);
