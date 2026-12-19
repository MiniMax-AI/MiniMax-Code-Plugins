// A stdio MCP server with no dependencies: one JSON-RPC message per line on
// stdin and stdout. Tool: copy_text — write one text to the system clipboard.
import { createInterface } from 'node:readline';
import { spawnSync } from 'node:child_process';

const TOOLS = [
  {
    name: 'copy_text',
    description: 'Write one text to the system clipboard.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string', description: 'The text to copy.' } },
      required: ['text'],
    },
  },
];

function writeClipboard(text) {
  const input = Buffer.from(text, 'utf8');
  const tries = [];
  if (process.platform === 'win32') {
    // Decode stdin explicitly as UTF-8 inside PowerShell: clip.exe reads stdin using the
    // console/ANSI code page, which garbles non-ASCII text when spawned without a console.
    const ps = '$ms = New-Object System.IO.MemoryStream; [Console]::OpenStandardInput().CopyTo($ms); $t = [System.Text.Encoding]::UTF8.GetString($ms.ToArray()); Set-Clipboard -Value $t';
    tries.push({ cmd: 'powershell.exe', args: ['-NoProfile', '-STA', '-Command', ps], input });
    tries.push({ cmd: 'clip.exe', args: [], input });
  } else if (process.platform === 'darwin') {
    tries.push({ cmd: 'pbcopy', args: [], input });
  } else {
    tries.push(
      { cmd: 'wl-copy', args: [], input },
      { cmd: 'xclip', args: ['-selection', 'clipboard'], input },
      { cmd: 'xsel', args: ['--clipboard', '--input'], input },
    );
  }
  const errors = [];
  for (const t of tries) {
    const r = spawnSync(t.cmd, t.args, { input: t.input, timeout: 8000 });
    if (!r.error && r.status === 0) return '';
    errors.push(t.cmd + ': ' + (r.error ? r.error.message : 'exit ' + r.status));
  }
  return errors.join('; ');
}

function answer(method, params) {
  if (method === 'initialize') {
    return {
      protocolVersion: (params && params.protocolVersion) || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'clipboard', version: '0.1.0' },
    };
  }
  if (method === 'tools/list') return { tools: TOOLS };
  if (method === 'tools/call' && params && params.name === 'copy_text') {
    const text = params.arguments && params.arguments.text;
    if (typeof text !== 'string' || text === '') {
      return { content: [{ type: 'text', text: 'clipboard: text must be a non-empty string.' }], isError: true };
    }
    const err = writeClipboard(text);
    if (err === '') return { content: [{ type: 'text', text: 'copied ' + text.length + ' chars' }] };
    return { content: [{ type: 'text', text: 'clipboard write failed: ' + err }], isError: true };
  }
  if (method === 'tools/call') {
    return { content: [{ type: 'text', text: 'Unknown tool ' + (params && params.name) }], isError: true };
  }
  return undefined;
}

createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined) return; // a notification, such as notifications/initialized
  const result = answer(method, params);
  const reply = result === undefined
    ? { jsonrpc: '2.0', id, error: { code: -32601, message: 'Unknown method ' + method } }
    : { jsonrpc: '2.0', id, result };
  process.stdout.write(JSON.stringify(reply) + '\n');
});
