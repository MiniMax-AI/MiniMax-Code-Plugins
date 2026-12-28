import { expect, findAll, mount, press, test } from '@minimax/mcode-plugin-extension/testing';
import { register } from './register';
import { lineChartSvg } from './chart';
import { getTheme } from './themes';
import type { Snap } from './types';

function testSnap(): Snap {
  return {
    now: 1798451600000,
    settings: { theme: 'nord', retentionDays: 30, intervalSec: 300, revealTimeoutSec: 15 },
    collector: { online: true, lastHeartbeat: 1798451590000, lastTick: 1798451400000, intervalSec: 300 },
    servers: [
      {
        id: 1,
        alias: '测试机',
        enabled: true,
        thresholds: { cpu: 85, mem: 85, io: 85 },
        mask: { host: '********', port: '**', username: '****', password: '*********' },
        hasPassword: true,
        status: 'ok',
        stale: false,
        alert: { cpu: false, mem: false, io: false },
        latest: {
          ts: 1798451590000, ok: true, cpu: 12.3, mem: 45.6, swap: 0, io: 3.2, readKbps: 10, writeKbps: 20,
          disks: { sda: 33.5, sdb: 81.2 }, error: null,
        },
        points: [
          { ts: 1798451290000, cpu: 10, mem: 44, io: 2, ok: true, disks: { sda: 33, sdb: 81 } },
          { ts: 1798451590000, cpu: 12.3, mem: 45.6, io: 3.2, ok: true, disks: { sda: 33.5, sdb: 81.2 } },
        ],
      },
    ],
  };
}

const json = (obj: unknown) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

test('pane renders masked fields, reveals on eye click, hides again', async () => {
  const calls: { server: string; tool: string; args: unknown }[] = [];
  const site = await mount({
    register,
    site: 'pane',
    id: 'monitor',
    mcp: async (server, tool, args) => {
      calls.push({ server, tool, args });
      if (tool === 'snapshot') return json(testSnap());
      if (tool === 'reveal_field') return json({ value: '10.0.0.5' });
      return json({ ok: true });
    },
  });

  const before = JSON.stringify(site.tree());
  expect(before).toContain('测试机');
  expect(before).toContain('********');
  expect(before).not.toContain('10.0.0.5');
  expect(before).toContain('CPU 12.3%');
  expect(before).toContain('磁盘 sda 33.5%');
  expect(before).toContain('磁盘 sdb 81.2%');
  expect(before).toContain('磁盘 sdc --');
  expect(before).toContain('MiniMax插件Linux 服务器性能监控');
  expect(before).toContain('"minWidth":280');
  expect(before).toContain('"maxWidth":560');
  expect(before).toContain('"grow":true');
  expect(before).toContain('"wrap":true');
  expect(site.diagnostics).toEqual([]);

  await press(site, { key: '1-host-eye' });
  const revealed = JSON.stringify(site.tree());
  expect(revealed).toContain('10.0.0.5');
  expect(calls.some((c) => c.tool === 'reveal_field' && c.args && (c.args as { field: string }).field === 'host')).toBe(true);

  await press(site, { key: '1-host-eye' });
  expect(JSON.stringify(site.tree())).not.toContain('10.0.0.5');
});

test('add server form validates and saves', async () => {
  const saved: unknown[] = [];
  const site = await mount({
    register,
    site: 'pane',
    id: 'monitor',
    mcp: async (_server, tool, args) => {
      if (tool === 'snapshot') return json(testSnap());
      if (tool === 'save_server') {
        saved.push(args);
        return json({ id: 2, created: true });
      }
      return json({ ok: true });
    },
  });

  await press(site, { key: 'add-server' });
  expect(JSON.stringify(site.tree())).toContain('新增服务器');

  // Saving with an empty alias reports a validation error and does not call save_server.
  await press(site, { key: 'f-save' });
  expect(saved.length).toBe(0);
  expect(JSON.stringify(site.tree())).toContain('请填写别名');

  await press(site, { key: 'f-alias' }, '生产-API');
  await press(site, { key: 'f-host' }, '192.168.1.10');
  await press(site, { key: 'f-user' }, 'root');
  await press(site, { key: 'f-pass' }, 'p@ss');
  await press(site, { key: 'f-save' });

  expect(saved.length).toBe(1);
  const payload = saved[0] as Record<string, unknown>;
  expect(payload.alias).toBe('生产-API');
  expect(payload.host).toBe('192.168.1.10');
  expect(payload.port).toBe(22);
  expect(payload.username).toBe('root');
  expect(payload.password).toBe('p@ss');
  expect(payload.enabled).toBe(true);
});

test('three card levels: 1 compact, 2 cpu+mem charts, 3 full', async () => {
  const site = await mount({
    register,
    site: 'pane',
    id: 'monitor',
    mcp: async (_server, tool) => (tool === 'snapshot' ? json(testSnap()) : json({ ok: true })),
  });
  // Level 3 by default: everything.
  expect(findAll(site, { type: 'Svg' }).length).toBe(3);
  const full = JSON.stringify(site.tree());
  expect(full).toContain('********');
  expect(full).toContain('编辑');
  expect(full).toContain('磁盘 sda 33.5%');

  // Level 2: alias + status tag + CPU and memory charts only.
  await press(site, { key: 'level-2' });
  expect(findAll(site, { type: 'Svg' }).length).toBe(2);
  const lvl2 = JSON.stringify(site.tree());
  expect(lvl2).toContain('测试机');
  expect(lvl2).toContain('CPU 使用率');
  expect(lvl2).toContain('内存使用率');
  expect(lvl2).not.toContain('IO 使用率');
  expect(lvl2).not.toContain('********');
  expect(lvl2).not.toContain('编辑');
  expect(lvl2).not.toContain('磁盘 sda');

  // Level 1: one row with alias and the three current values.
  await press(site, { key: 'level-1' });
  expect(findAll(site, { type: 'Svg' }).length).toBe(0);
  const lvl1 = JSON.stringify(site.tree());
  expect(lvl1).toContain('测试机');
  expect(lvl1).toContain('CPU 12.3%');
  expect(lvl1).toContain('内存 45.6%');
  expect(lvl1).toContain('IO 3.2%');
  expect(lvl1).not.toContain('********');
  expect(lvl1).not.toContain('编辑');

  // Back to level 3.
  await press(site, { key: 'level-3' });
  expect(findAll(site, { type: 'Svg' }).length).toBe(3);
  expect(JSON.stringify(site.tree())).toContain('********');
});

test('collect button starts 10 s continuous sampling and pause stops it', async () => {
  const sampleCalls: unknown[] = [];
  const site = await mount({
    register,
    site: 'pane',
    id: 'monitor',
    mcp: async (_server, tool, args) => {
      if (tool === 'snapshot') return json(testSnap());
      if (tool === 'sample_now') {
        sampleCalls.push(args);
        return json({ results: [{ id: 1, alias: '测试机', ok: true }] });
      }
      return json({ ok: true });
    },
  });
  expect(sampleCalls.length).toBe(0);

  await press(site, { key: '1-sample' });
  expect(sampleCalls.length).toBe(1);
  expect(sampleCalls[0]).toEqual({ ids: [1] });
  expect(JSON.stringify(site.tree())).toContain('暂停');

  await site.advance(10000);
  expect(sampleCalls.length).toBe(2);
  expect(sampleCalls[1]).toEqual({ ids: [1] });

  await press(site, { key: '1-pause' });
  expect(JSON.stringify(site.tree())).toContain('采集');
  const afterPause = sampleCalls.length;
  await site.advance(30000);
  expect(sampleCalls.length).toBe(afterPause);
});

test('chart auto-scales Y axis for low-usage hosts and breaks on failed samples', () => {
  const theme = getTheme('stratosphere-blue');
  const svg = lineChartSvg(
    [
      { ts: 1000, cpu: 0.5, mem: 23, io: 0, ok: true },
      { ts: 11000, cpu: null, mem: null, io: null, ok: false },
      { ts: 21000, cpu: 2.5, mem: 23.4, io: 0.2, ok: true },
    ],
    'cpu',
    theme.cpu,
    theme,
    'CPU 使用率',
    85,
  );
  // 2.5 * 1.25 = 3.125 -> yMax 5, so tick labels show 5% and 2.5%.
  expect(svg).toContain('>5%<');
  expect(svg).toContain('>2.5%<');
  // Two single-point segments (split by the failed sample) become two dots, no polyline.
  expect(svg).not.toContain('<polyline');
  expect(svg.match(/<circle/g)?.length).toBe(3); // 2 segment dots + last-point marker

  const normal = lineChartSvg(
    [
      { ts: 1000, cpu: 40, mem: 50, io: 10, ok: true },
      { ts: 2000, cpu: 60, mem: 55, io: 20, ok: true },
    ],
    'cpu',
    theme.cpu,
    theme,
    'CPU 使用率',
    85,
  );
  expect(normal).toContain('>100%<');
  expect(normal).toContain('<polyline');
});

test('empty state and collector offline offer add / start buttons', async () => {
  const offline: Snap = { ...testSnap(), collector: { online: false, lastHeartbeat: null, lastTick: null, intervalSec: 300 }, servers: [] };
  const site = await mount({
    register,
    site: 'pane',
    id: 'monitor',
    mcp: async (_server, tool) => (tool === 'snapshot' ? json(offline) : json({ ok: true })),
  });
  const tree = JSON.stringify(site.tree());
  expect(tree).toContain('采集器离线');
  expect(tree).toContain('新增第一台服务器');
  expect(tree).toContain('start-collector');
});
