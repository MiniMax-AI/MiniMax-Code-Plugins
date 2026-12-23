// 纯文本小工具：不依赖 node:sqlite，Hook 与存储层共用。

// 截断到 max 个字符以内（省略号算在内）：结果长度不超过 max，调用方按预算累加时不会超。
export function clip(text, max) {
  const s = String(text ?? '');
  if (s.length <= max) return s;
  if (max <= 0) return '';
  let cut = s.slice(0, max - 1);
  const last = cut.charCodeAt(cut.length - 1);
  // 不把代理对劈成两半，否则输出里会留下半个字符。
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return cut + '…';
}

// 取末尾一段（最新的一部分），开头省略处加一行标记；结果长度不超过 max。
// 检查点正文按时间正序存放，按开头截断只会留下最旧的消息，所以注入时取末尾。
export function tailClip(text, max, marker = '…（更早的内容已省略）') {
  const raw = String(text ?? '');
  if (raw.length <= max) return raw;
  // 末尾的换行先去掉：正文以换行结尾、最后一行又超预算时，保留片段里唯一的换行就是结尾，
  // 「丢掉开头半行」会把整段正文都丢掉，只剩一行标记。
  const s = raw.replace(/\n+$/, '');
  const prefix = marker + '\n';
  // 预算连标记都放不下时只返回末尾片段、不加标记：调用方最小预算是 1200，走不到这里。
  if (max <= prefix.length) return s.slice(s.length - Math.max(max, 0));
  let kept = s.slice(s.length - (max - prefix.length));
  // 不从一行的中间开始：开头那半行丢掉。前面没被截掉时不能丢第一行。
  if (kept.length < s.length) {
    const nl = kept.indexOf('\n');
    if (nl >= 0) kept = kept.slice(nl + 1);
  }
  return prefix + kept;
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 检索片段：以命中位置为中心截取，命中词一定出现在片段里；截不到命中时退回开头。
// 长笔记的命中词常在几百个字符之后，只截开头会得到一段和检索词无关的文字。
// 两侧都加省略号时结果比 max 多 2 个字符，调用方按 max + 2 预算。
export function snippetAround(text, needle, max) {
  const s = String(text ?? '');
  const q = String(needle ?? '');
  if (!q || s.length <= max) return clip(s, max);
  let at = -1;
  try {
    const hit = new RegExp(escapeRegExp(q), 'i').exec(s);
    if (hit) at = hit.index;
  } catch {
    at = -1;
  }
  if (at < 0) return clip(s, max);
  let start = Math.max(0, at - Math.floor(max / 3));
  const first = s.charCodeAt(start);
  // 不从代理对的后半开始。
  if (start > 0 && first >= 0xdc00 && first <= 0xdfff) start += 1;
  let out = s.slice(start, start + max);
  const last = out.charCodeAt(out.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) out = out.slice(0, -1);
  return (start > 0 ? '…' : '') + out + (start + out.length < s.length ? '…' : '');
}
