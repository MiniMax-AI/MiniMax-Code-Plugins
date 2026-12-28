import { runRemote } from './ssh.mjs';

// One SSH round trip, POSIX sh + awk only (no top/vmstat/iostat/bc needed).
// CPU: /proc/stat delta over ~1s. IO: /proc/diskstats whole disks delta over the same
// window (io_ticks is in milliseconds). MEM: /proc/meminfo snapshot.
// DF: capacity usage per whole disk (sda/sdb/sdc/vda/nvme0n1...), taken as the highest
// usage among the mounted partitions of that disk; mounted via `df -P -k`.
export const SAMPLE_SCRIPT = [
  'export LC_ALL=C',
  'CPU1=$(awk \'/^cpu /{t=0; for(i=2;i<=9;i++) t+=$i; printf "%d %d", t, $5+$6}\' /proc/stat)',
  'IO1=$(awk \'$3 ~ /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme[0-9]+n[0-9]+|hd[a-z]+)$/ {t+=$13; r+=$6; w+=$10; n++} END {printf "%d %d %d %d", t+0, r+0, w+0, n+0}\' /proc/diskstats)',
  'sleep 1',
  'CPU2=$(awk \'/^cpu /{t=0; for(i=2;i<=9;i++) t+=$i; printf "%d %d", t, $5+$6}\' /proc/stat)',
  'IO2=$(awk \'$3 ~ /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme[0-9]+n[0-9]+|hd[a-z]+)$/ {t+=$13; r+=$6; w+=$10; n++} END {printf "%d %d %d %d", t+0, r+0, w+0, n+0}\' /proc/diskstats)',
  'MEM=$(awk \'/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} /^MemFree:/{f=$2} /^Buffers:/{b=$2} /^Cached:/{c=$2} /^SwapTotal:/{st=$2} /^SwapFree:/{sf=$2} END {printf "%d %d %d %d %d %d %d", t+0, a+0, f+0, b+0, c+0, st+0, sf+0}\' /proc/meminfo)',
  'DF=$(df -P -k 2>/dev/null | awk \'NR>1 {d=$1; sub(/^\\/dev\\//,"",d); if (d ~ /^nvme/) sub(/p[0-9]+$/,"",d); else sub(/[0-9]+$/,"",d); if (d ~ /^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|hd[a-z]+|nvme[0-9]+n[0-9]+)$/) {p=$5; sub(/%/,"",p); if (!(d in mx) || p+0 > mx[d]+0) mx[d]=p}} END {for (d in mx) printf "DF %s %s\\n", d, mx[d]}\')',
  'echo "CPU1 $CPU1"',
  'echo "CPU2 $CPU2"',
  'echo "IO1 $IO1"',
  'echo "IO2 $IO2"',
  'echo "MEM $MEM"',
  'printf "%s\\n" "$DF"',
].join('\n');

function round(v, digits = 1) {
  if (v === null || v === undefined || Number.isNaN(v)) return null;
  const p = 10 ** digits;
  return Math.round(v * p) / p;
}

export function parseSampleOutput(stdout) {
  const map = {};
  const diskUsage = {};
  for (const raw of String(stdout).split(/\r?\n/)) {
    const line = raw.trim();
    const df = /^DF\s+([a-z0-9]+)\s+(\d+(?:\.\d+)?)$/.exec(line);
    if (df) {
      diskUsage[df[1]] = Math.min(100, Math.max(0, Math.round(Number(df[2]) * 10) / 10));
      continue;
    }
    const m = /^([A-Z0-9]+)\s+(.*)$/.exec(line);
    if (m) map[m[1]] = m[2].trim().split(/\s+/).map(Number);
  }
  for (const k of ['CPU1', 'CPU2', 'IO1', 'IO2', 'MEM']) {
    if (!map[k] || map[k].some((n) => Number.isNaN(n))) {
      throw new Error(`采集输出格式异常（缺少 ${k}）`);
    }
  }
  const [t1, idle1] = map.CPU1;
  const [t2, idle2] = map.CPU2;
  const dt = t2 - t1;
  const didle = idle2 - idle1;
  const cpu = dt > 0 ? round(Math.min(100, Math.max(0, (1 - didle / dt) * 100))) : null;

  const [memTotal, memAvail, memFree, buffers, cached, swapTotal, swapFree] = map.MEM;
  const avail = memAvail > 0 ? memAvail : memFree + buffers + cached;
  const mem = memTotal > 0 ? round(Math.min(100, Math.max(0, (1 - avail / memTotal) * 100))) : null;
  const swap = swapTotal > 0 ? round(Math.min(100, Math.max(0, (1 - swapFree / swapTotal) * 100))) : 0;

  const [ticks1, rd1, wr1, n1] = map.IO1;
  const [ticks2, rd2, wr2, n2] = map.IO2;
  const diskCount = Math.max(n2, n1, 1);
  const dTicks = Math.max(0, ticks2 - ticks1);
  const io = round(Math.min(100, (dTicks / diskCount / 1000) * 100)); // io_ticks is ms, window = sleep 1s
  const readKbps = round(Math.max(0, (rd2 - rd1) * 512) / 1024);
  const writeKbps = round(Math.max(0, (wr2 - wr1) * 512) / 1024);

  return { cpu, mem, swap, io, readKbps, writeKbps, disks: diskUsage };
}

/** Collect one sample. Never throws: a failure becomes { ok:false, error }. */
export async function collectServer(server) {
  try {
    const res = await runRemote(server, SAMPLE_SCRIPT, { timeoutMs: 8000, readyTimeout: 5000 });
    if (res.code !== 0) {
      throw new Error(`远程命令退出码 ${res.code}：${(res.stderr || '').trim().slice(0, 120) || '无错误输出'}`);
    }
    const metrics = parseSampleOutput(res.stdout);
    return { ok: true, ...metrics, error: null };
  } catch (err) {
    const msg = String(err?.message || err);
    // ssh2 sometimes surfaces a connect error with a generic message
    return { ok: false, cpu: null, mem: null, swap: null, io: null, readKbps: null, writeKbps: null, disks: null, error: msg.slice(0, 200) };
  }
}

export async function testConnection(params) {
  const started = Date.now();
  try {
    const res = await runRemote(params, 'echo lsm-ok; uname -sr', { timeoutMs: 6000, readyTimeout: 5000 });
    if (res.code !== 0) throw new Error(`退出码 ${res.code}：${(res.stderr || '').trim().slice(0, 120)}`);
    const line = (res.stdout || '').split(/\r?\n/).find((l) => l.trim() && l.trim() !== 'lsm-ok') || '';
    return { ok: true, message: '连接成功', detail: line.trim(), latencyMs: Date.now() - started };
  } catch (err) {
    return { ok: false, message: String(err?.message || err), detail: '', latencyMs: Date.now() - started };
  }
}
