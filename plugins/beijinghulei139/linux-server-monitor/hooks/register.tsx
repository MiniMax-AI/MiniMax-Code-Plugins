import type { Register } from '@minimax/mcode-plugin-extension';
import { Box, Button, Input, Select, Spinner, Svg, Tag, Text } from '@minimax/mcode-plugin-extension/ui';
import { getTheme, THEMES, THEME_OPTIONS, themeAnchors } from './themes';
import { lineChartSvg } from './chart';
import type { ServerCard, ServerForm, Snap } from './types';

export { state } from './state';

type McpReply = { content?: { type?: string; text?: string }[]; isError?: boolean };
type SecretField = 'host' | 'port' | 'username' | 'password';

function parseReply(reply: unknown): Record<string, unknown> {
  const r = (reply ?? {}) as McpReply;
  const text = r.content?.find((c) => c.type === 'text')?.text ?? '{}';
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error('返回数据无法解析');
  }
  if (r.isError) throw new Error(typeof data.error === 'string' ? data.error : '调用失败');
  return data;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

function fmtClock(ts: number | null | undefined): string {
  if (!ts) return '--';
  const d = new Date(ts);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function fmtPct(v: number | null | undefined): string {
  return v === null || v === undefined ? '--' : `${v.toFixed(1)}%`;
}

function fmtKb(v: number | null | undefined): string {
  if (v === null || v === undefined) return '--';
  return v >= 1024 ? `${(v / 1024).toFixed(1)} MB/s` : `${v.toFixed(0)} KB/s`;
}

function statusLabel(s: ServerCard['status']): string {
  switch (s) {
    case 'ok': return '运行正常';
    case 'alert': return '超过阈值';
    case 'error': return '采集失败';
    case 'stale': return '数据过期';
    case 'pending': return '等待首次采样';
    case 'disabled': return '已停用';
    default: return '未知';
  }
}

function statusTone(s: ServerCard['status']): 'success' | 'warning' | 'danger' | 'secondary' {
  switch (s) {
    case 'ok': return 'success';
    case 'alert': return 'warning';
    case 'error': return 'danger';
    case 'stale': return 'warning';
    default: return 'secondary';
  }
}

const EMPTY_FORM: ServerForm = {
  id: null,
  alias: '',
  host: '',
  port: '',
  username: '',
  password: '',
  enabled: true,
  cpuThreshold: '85',
  memThreshold: '85',
  ioThreshold: '85',
};

const SECRET_FIELDS: readonly (readonly [string, SecretField])[] = [
  ['IP', 'host'],
  ['端口', 'port'],
  ['账号', 'username'],
  ['密码', 'password'],
];

function errText(err: unknown): string {
  return String((err as Error)?.message ?? err);
}

function formPayload(f: ServerForm): Record<string, unknown> {
  const isEdit = f.id !== null;
  const payload: Record<string, unknown> = {
    alias: f.alias.trim(),
    enabled: f.enabled,
    cpuThreshold: Number(f.cpuThreshold) || 85,
    memThreshold: Number(f.memThreshold) || 85,
    ioThreshold: Number(f.ioThreshold) || 85,
  };
  if (isEdit) payload.id = f.id;
  if (f.host.trim() !== '') payload.host = f.host.trim();
  if (f.port.trim() !== '') payload.port = Number(f.port.trim());
  else if (!isEdit) payload.port = 22;
  if (f.username.trim() !== '') payload.username = f.username.trim();
  if (f.password !== '') payload.password = f.password;
  return payload;
}

/** Returns an error message for invalid form input, or '' when it may be submitted. */
function formProblem(f: ServerForm): string {
  if (!f.alias.trim()) return '请填写别名';
  if (f.id === null) {
    if (!f.host.trim()) return '请填写 IP 或主机名';
    if (!f.username.trim()) return '请填写账号';
    if (!f.password) return '请填写密码';
  }
  if (f.port.trim() !== '' && !/^\d{1,5}$/.test(f.port.trim())) return '端口应为 1–65535 的整数';
  return '';
}

export const register: Register = (on) => {
  // Palette last pushed to the host window theme (reset on every activation/reload).
  let appliedTheme = '';

  // ── Band above the message box: compact entry point ─────────────────────────
  on('ui.render', { site: 'above-prompt' }, (ctx) => {
    const snap = ctx.state.get('snap');
    const attention = snap ? snap.servers.filter((s) => s.status === 'alert' || s.status === 'error' || s.status === 'stale').length : 0;
    return Box({
      direction: 'row',
      gap: '2',
      align: 'center',
      wrap: true,
      children: [
        Text({ size: 'sm', weight: 'medium', children: '服务器性能监控' }),
        Tag({
          label: !snap ? '未加载' : attention > 0 ? `${attention} 台需关注` : '全部正常',
          tone: !snap ? 'secondary' : attention > 0 ? 'warning' : 'success',
        }),
        Button({
          key: 'open-monitor',
          label: '打开监控面板',
          icon: 'terminal',
          tone: 'accent',
          onPress: async () => {
            try {
              await ctx.ui.open({ id: 'monitor', title: 'MiniMax插件Linux 服务器性能监控', focus: true });
            } catch (err) {
              await ctx.ui.toast(errText(err), { tone: 'danger' });
            }
          },
        }),
      ],
    });
  });

  // ── Poll the shared SQLite snapshot every 10 s; servers in fast mode are sampled first ──
  on('session.start', async (ctx) => {
    const load = async () => {
      try {
        const fastIds = ctx.state.get('fastServers');
        if (fastIds.length > 0) {
          try {
            await ctx.mcp.call('linuxmonitor', 'sample_now', { ids: fastIds });
          } catch (err) {
            await ctx.state.set('error', `快速采集失败: ${errText(err)}`);
          }
        }
        const data = parseReply(await ctx.mcp.call('linuxmonitor', 'snapshot', {})) as unknown as Snap;
        const themeId = data.settings.theme;
        if (themeId !== appliedTheme) {
          // Keep host-drawn controls (buttons/inputs/selects) on the same palette as the pane.
          await ctx.theme.set({ colors: themeAnchors(getTheme(themeId)) });
          appliedTheme = themeId;
        }
        await ctx.state.set('snap', data);
        await ctx.state.set('error', '');
      } catch (err) {
        await ctx.state.set('error', errText(err));
      } finally {
        await ctx.state.set('loading', false);
      }
    };
    await load();
    ctx.clock.every(10000, () => load());
  });

  // ── The monitoring pane ─────────────────────────────────────────────────────
  on('ui.render', { site: 'pane', id: 'monitor' }, async (ctx, _event, next) => {
    const later = await next();

    const snap = ctx.state.get('snap');
    const revealed = ctx.state.get('revealed');
    const form = ctx.state.get('form');
    const busy = ctx.state.get('busy');
    const error = ctx.state.get('error');
    const testResult = ctx.state.get('testResult');
    const confirmDelete = ctx.state.get('confirmDelete');
    const formMsg = ctx.state.get('formMsg');
    const formMsgTone = ctx.state.get('formMsgTone');
    const loading = ctx.state.get('loading');
    const cardLevel = ctx.state.get('cardLevel');
    const fastServers = ctx.state.get('fastServers');
    const theme = getTheme(snap?.settings.theme);
    const cards: ServerCard[] = snap?.servers ?? [];
    const attentionCount = cards.filter((s) => s.status === 'alert' || s.status === 'error' || s.status === 'stale').length;
    const intervalMin = Math.max(1, Math.round((snap?.settings.intervalSec ?? 300) / 60));
    const collectorOnline = snap?.collector.online ?? false;

    return (
      <Box direction="column" gap="4" padding="4" radius="md" background={theme.bg}>
        <Box direction="column" gap="1">
          <Text size="lg" weight="semibold" tone={theme.text}>MiniMax插件Linux 服务器性能监控</Text>
          <Text size="sm" tone={theme.sub}>
            {`每 ${intervalMin} 分钟采集一次 · 每台显示最近 100 个点（约 ${((intervalMin * 100) / 60).toFixed(1)} 小时） · ${THEMES.length} 套护眼配色`}
          </Text>
        </Box>

        <Box direction="row" gap="2" align="center" wrap>
          <Button
            key="refresh"
            label="刷新"
            tone="accent"
            icon="refresh"
            onPress={async () => {
              try {
                const data = parseReply(await ctx.mcp.call('linuxmonitor', 'snapshot', {})) as unknown as Snap;
                await ctx.state.set('snap', data);
                await ctx.state.set('error', '');
              } catch (err) {
                await ctx.state.set('error', errText(err));
              }
            }}
          />
          <Button
            key="level-1"
            label={cardLevel === 1 ? '● 1级 精简' : '1级 精简'}
            icon="list"
            tone="accent"
            onPress={async () => {
              await ctx.state.set('cardLevel', 1);
            }}
          />
          <Button
            key="level-2"
            label={cardLevel === 2 ? '● 2级 曲线' : '2级 曲线'}
            icon="kanban"
            tone="accent"
            onPress={async () => {
              await ctx.state.set('cardLevel', 2);
            }}
          />
          <Button
            key="level-3"
            label={cardLevel === 3 ? '● 3级 完整' : '3级 完整'}
            icon="code"
            tone="accent"
            onPress={async () => {
              await ctx.state.set('cardLevel', 3);
            }}
          />
          <Button
            key="add-server"
            label="新增服务器"
            tone="accent"
            icon="plus"
            onPress={async () => {
              await ctx.state.set('form', { ...EMPTY_FORM });
              await ctx.state.set('formMsg', '');
              await ctx.state.set('formMsgTone', 'secondary');
              await ctx.state.set('testResult', null);
            }}
          />
          <Select
            key="theme-select"
            label="配色主题"
            value={theme.id}
            options={THEME_OPTIONS}
            onSelect={async (value) => {
              try {
                parseReply(await ctx.mcp.call('linuxmonitor', 'set_settings', { theme: value }));
                const data = parseReply(await ctx.mcp.call('linuxmonitor', 'snapshot', {})) as unknown as Snap;
                await ctx.theme.set({ colors: themeAnchors(getTheme(data.settings.theme)) });
                appliedTheme = data.settings.theme;
                await ctx.state.set('snap', data);
              } catch (err) {
                await ctx.ui.toast(`切换主题失败: ${errText(err)}`, { tone: 'danger' });
              }
            }}
          />
        </Box>

        {snap && (
          <Box direction="row" gap="2" align="center" wrap>
            <Tag label={collectorOnline ? '采集器在线（7×24）' : '采集器离线'} tone={collectorOnline ? 'success' : 'danger'} />
            <Text size="xs" tone={theme.sub}>
              {snap.collector.lastHeartbeat
                ? `最近心跳 ${fmtClock(snap.collector.lastHeartbeat)} · 上轮采集 ${fmtClock(snap.collector.lastTick)}`
                : '尚未收到心跳'}
            </Text>
            {!collectorOnline && (
              <Button
                key="start-collector"
                label="启动采集器"
                tone="accent"
                icon="play"
                disabled={busy === 'start-collector'}
                onPress={async () => {
                  await ctx.state.set('busy', 'start-collector');
                  try {
                    const data = parseReply(await ctx.mcp.call('linuxmonitor', 'start_collector', {}));
                    await ctx.ui.toast(String(data.message ?? '已请求启动采集器'), { tone: data.started ? 'success' : 'secondary' });
                  } catch (err) {
                    await ctx.ui.toast(`启动失败: ${errText(err)}`, { tone: 'danger' });
                  } finally {
                    await ctx.state.set('busy', '');
                  }
                  ctx.clock.after(3000, async () => {
                    try {
                      const data = parseReply(await ctx.mcp.call('linuxmonitor', 'snapshot', {})) as unknown as Snap;
                      await ctx.state.set('snap', data);
                    } catch {
                      // the 10 s poll retries on its own
                    }
                  });
                }}
              />
            )}
            {attentionCount > 0 && <Tag label={`${attentionCount} 台需关注`} tone="warning" />}
            {fastServers.length > 0 && <Tag label={`${fastServers.length} 台每 10 秒采集中`} tone="accent" />}
          </Box>
        )}

        {form && (
          <Box direction="column" gap="2" border radius="md" padding="4" background={theme.panel}>
            <Text size="sm" weight="medium" tone={theme.text}>
              {form.id !== null ? '编辑服务器（留空的字段保持不变）' : '新增服务器'}
            </Text>
            <Input
              key="f-alias"
              label="别名"
              value={form.alias}
              placeholder="例如 生产-API-01"
              onInput={(v) => { void ctx.state.update('form', (f) => (f ? { ...f, alias: v } : f)); }}
            />
            <Input
              key="f-host"
              label="IP / 主机名"
              value={form.host}
              placeholder={form.id !== null ? '留空保持不变' : '例如 192.168.1.10'}
              onInput={(v) => { void ctx.state.update('form', (f) => (f ? { ...f, host: v } : f)); }}
            />
            <Input
              key="f-port"
              label="端口"
              value={form.port}
              placeholder={form.id !== null ? '留空保持不变' : '22'}
              onInput={(v) => { void ctx.state.update('form', (f) => (f ? { ...f, port: v } : f)); }}
            />
            <Input
              key="f-user"
              label="账号"
              value={form.username}
              placeholder={form.id !== null ? '留空保持不变' : 'root'}
              onInput={(v) => { void ctx.state.update('form', (f) => (f ? { ...f, username: v } : f)); }}
            />
            <Input
              key="f-pass"
              label="密码"
              value={form.password}
              placeholder={form.id !== null ? '留空保持不变' : 'SSH 登录密码'}
              onInput={(v) => { void ctx.state.update('form', (f) => (f ? { ...f, password: v } : f)); }}
            />
            <Box direction="row" gap="2" wrap>
              <Input
                key="f-cpu"
                label="CPU 阈值 %"
                value={form.cpuThreshold}
                placeholder="85"
                onInput={(v) => { void ctx.state.update('form', (f) => (f ? { ...f, cpuThreshold: v } : f)); }}
              />
              <Input
                key="f-mem"
                label="内存阈值 %"
                value={form.memThreshold}
                placeholder="85"
                onInput={(v) => { void ctx.state.update('form', (f) => (f ? { ...f, memThreshold: v } : f)); }}
              />
              <Input
                key="f-io"
                label="IO 阈值 %"
                value={form.ioThreshold}
                placeholder="85"
                onInput={(v) => { void ctx.state.update('form', (f) => (f ? { ...f, ioThreshold: v } : f)); }}
              />
            </Box>
            <Box direction="row" gap="2" align="center" wrap>
              <Button
                key="f-save"
                label={form.id !== null ? '保存修改' : '保存'}
                tone="accent"
                disabled={busy === 'save'}
                onPress={async () => {
                  const f = ctx.state.get('form');
                  if (!f) return;
                  const problem = formProblem(f);
                  if (problem) {
                    await ctx.state.set('formMsg', problem);
                    await ctx.state.set('formMsgTone', 'danger');
                    return;
                  }
                  const isEdit = f.id !== null;
                  await ctx.state.set('busy', 'save');
                  try {
                    parseReply(await ctx.mcp.call('linuxmonitor', 'save_server', formPayload(f)));
                    await ctx.ui.toast(isEdit ? '已保存修改' : '服务器已添加', { tone: 'success' });
                    await ctx.state.set('form', null);
                    await ctx.state.set('formMsg', '');
                    await ctx.state.set('formMsgTone', 'secondary');
                    await ctx.state.set('testResult', null);
                    const data = parseReply(await ctx.mcp.call('linuxmonitor', 'snapshot', {})) as unknown as Snap;
                    await ctx.state.set('snap', data);
                  } catch (err) {
                    await ctx.state.set('formMsg', errText(err));
                    await ctx.state.set('formMsgTone', 'danger');
                  } finally {
                    await ctx.state.set('busy', '');
                  }
                }}
              />
              <Button
                key="f-test"
                label="测试连接"
                tone="accent"
                icon="check"
                disabled={busy === 'test'}
                onPress={async () => {
                  const f = ctx.state.get('form');
                  if (!f) return;
                  const isEdit = f.id !== null;
                  if (!isEdit && (!f.host.trim() || !f.username.trim() || !f.password)) {
                    await ctx.state.set('formMsg', '请先填写 IP、账号和密码再测试');
                    await ctx.state.set('formMsgTone', 'danger');
                    return;
                  }
                  const payload: Record<string, unknown> = {};
                  if (isEdit) payload.id = f.id;
                  if (f.host.trim() !== '') payload.host = f.host.trim();
                  if (f.port.trim() !== '' && /^\d{1,5}$/.test(f.port.trim())) payload.port = Number(f.port.trim());
                  if (f.username.trim() !== '') payload.username = f.username.trim();
                  if (f.password !== '') payload.password = f.password;
                  await ctx.state.set('busy', 'test');
                  try {
                    const data = parseReply(await ctx.mcp.call('linuxmonitor', 'test_connection', payload));
                    await ctx.state.set('testResult', {
                      id: String(f.id ?? 'new'),
                      ok: !!data.ok,
                      message: String(data.message ?? ''),
                      detail: typeof data.detail === 'string' ? data.detail : '',
                      latencyMs: typeof data.latencyMs === 'number' ? data.latencyMs : undefined,
                    });
                  } catch (err) {
                    await ctx.state.set('testResult', { id: String(f.id ?? 'new'), ok: false, message: errText(err) });
                  } finally {
                    await ctx.state.set('busy', '');
                  }
                }}
              />
              <Button
                key="f-cancel"
                label="取消"
                tone="accent"
                icon="close"
                onPress={async () => {
                  await ctx.state.set('form', null);
                  await ctx.state.set('formMsg', '');
                  await ctx.state.set('formMsgTone', 'secondary');
                  await ctx.state.set('testResult', null);
                }}
              />
            </Box>
            {formMsg !== '' && (
              <Box direction="row" gap="2" align="center" wrap>
                <Tag
                  label={formMsgTone === 'danger' ? '失败' : formMsgTone === 'success' ? '成功' : '提示'}
                  tone={formMsgTone === 'danger' ? 'danger' : formMsgTone === 'success' ? 'success' : 'secondary'}
                />
                <Text size="sm" tone={theme.text}>{formMsg}</Text>
              </Box>
            )}
            {testResult && (
              <Box direction="row" gap="2" align="center" wrap>
                <Tag label={testResult.ok ? '连接成功' : '连接失败'} tone={testResult.ok ? 'success' : 'danger'} />
                <Text size="sm" tone={theme.text}>
                  {testResult.message}
                  {testResult.detail ? `（${testResult.detail}）` : ''}
                  {typeof testResult.latencyMs === 'number' ? ` · ${testResult.latencyMs} ms` : ''}
                </Text>
              </Box>
            )}
          </Box>
        )}

        {!snap && loading && <Spinner label="正在读取监控数据…" />}

        {!snap && !loading && error !== '' && (
          <Box direction="column" gap="2" border radius="md" padding="4" background={theme.panel}>
            <Box direction="row" gap="2" align="center">
              <Tag label="读取失败" tone="danger" />
              <Text size="sm" tone={theme.text}>{error}</Text>
            </Box>
            <Box direction="row" gap="2">
              <Button
                key="retry"
                label="重试"
                tone="accent"
                icon="refresh"
                onPress={async () => {
                  await ctx.state.set('loading', true);
                  try {
                    const data = parseReply(await ctx.mcp.call('linuxmonitor', 'snapshot', {})) as unknown as Snap;
                    await ctx.state.set('snap', data);
                    await ctx.state.set('error', '');
                  } catch (err) {
                    await ctx.state.set('error', errText(err));
                  } finally {
                    await ctx.state.set('loading', false);
                  }
                }}
              />
            </Box>
          </Box>
        )}

        {snap && error !== '' && (
          <Box direction="row" gap="2" align="center" wrap>
            <Tag label="刷新失败" tone="danger" />
            <Text size="sm" tone={theme.text}>{error}</Text>
            <Button
              key="retry-inline"
              label="重试"
              tone="accent"
              icon="refresh"
              onPress={async () => {
                try {
                  const data = parseReply(await ctx.mcp.call('linuxmonitor', 'snapshot', {})) as unknown as Snap;
                  await ctx.state.set('snap', data);
                  await ctx.state.set('error', '');
                } catch (err) {
                  await ctx.state.set('error', errText(err));
                }
              }}
            />
          </Box>
        )}

        {snap && cards.length === 0 && form === null && (
          <Box direction="column" gap="2" border radius="md" padding="4" background={theme.panel}>
            <Text size="sm" tone={theme.sub}>
              还没有配置任何服务器。添加一台 Linux 服务器的 SSH 信息后，采集器会按固定间隔记录 CPU、内存、IO。
            </Text>
            <Box direction="row" gap="2">
              <Button
                key="add-empty"
                label="新增第一台服务器"
                tone="accent"
                icon="plus"
                onPress={async () => {
                  await ctx.state.set('form', { ...EMPTY_FORM });
                  await ctx.state.set('formMsg', '');
                  await ctx.state.set('formMsgTone', 'secondary');
                  await ctx.state.set('testResult', null);
                }}
              />
            </Box>
          </Box>
        )}

        {cards.length > 0 && (
        <Box direction="row" gap="3" wrap align="start">
        {cards.map((s) => {
          const l = s.latest;
          const diskMap: Record<string, number> = l && l.ok && l.disks ? l.disks : {};
          const knownDisks = Object.keys(diskMap);
          const hasBaseDisk = ['sda', 'sdb', 'sdc'].some((n) => knownDisks.includes(n));
          // Always list sda/sdb/sdc when they exist (or before any data), otherwise the disks the host actually has (e.g. vda/nvme0n1).
          const diskNames = knownDisks.length === 0 || hasBaseDisk ? Array.from(new Set(['sda', 'sdb', 'sdc', ...knownDisks])) : knownDisks;
          return (
            <Box key={s.id} direction="column" gap="2" border radius="md" padding="3" background={theme.panel} grow shrink minWidth={280} maxWidth={560}>
              {cardLevel === 3 ? (
              <Box direction="row" justify="between" align="center" gap="2" wrap>
                <Box direction="row" gap="2" align="center" wrap>
                  <Text size="base" weight="medium" tone={theme.text}>{s.alias}</Text>
                  <Tag label={statusLabel(s.status)} tone={statusTone(s.status)} />
                  {s.alert.cpu && <Tag label="CPU 超阈值" tone="warning" />}
                  {s.alert.mem && <Tag label="内存超阈值" tone="warning" />}
                  {s.alert.io && <Tag label="IO 超阈值" tone="warning" />}
                </Box>
                <Box direction="row" gap="1" align="center" wrap>
                  {fastServers.includes(s.id) ? (
                    <Button
                      key={`${s.id}-pause`}
                      label="暂停"
                      tone="accent"
                      icon="stop"
                      onPress={async () => {
                        const cur = ctx.state.get('fastServers');
                        await ctx.state.set('fastServers', cur.filter((x) => x !== s.id));
                        await ctx.ui.toast(`「${s.alias}」已暂停采集`, { tone: 'secondary' });
                      }}
                    />
                  ) : (
                    <Button
                      key={`${s.id}-sample`}
                      label="采集"
                      tone="accent"
                      icon="play"
                      disabled={busy === `sample:${s.id}`}
                      onPress={async () => {
                        const cur = ctx.state.get('fastServers');
                        if (!cur.includes(s.id)) await ctx.state.set('fastServers', [...cur, s.id]);
                        await ctx.state.set('busy', `sample:${s.id}`);
                        try {
                          const data = parseReply(await ctx.mcp.call('linuxmonitor', 'sample_now', { ids: [s.id] }));
                          const results = (data.results as { ok?: boolean; error?: string; alias?: string }[]) ?? [];
                          const r = results[0];
                          if (r?.ok) await ctx.ui.toast(`「${r.alias ?? s.alias}」已开始每 10 秒采集`, { tone: 'success' });
                          else await ctx.ui.toast(`采集失败: ${r?.error ?? '未知错误'}（每 10 秒重试，点暂停停止）`, { tone: 'danger' });
                        } catch (err) {
                          await ctx.ui.toast(`采集失败: ${errText(err)}（每 10 秒重试，点暂停停止）`, { tone: 'danger' });
                        } finally {
                          await ctx.state.set('busy', '');
                        }
                        try {
                          const data = parseReply(await ctx.mcp.call('linuxmonitor', 'snapshot', {})) as unknown as Snap;
                          await ctx.state.set('snap', data);
                        } catch {
                          // keep the previous snapshot
                        }
                      }}
                    />
                  )}
                  <Button
                    key={`${s.id}-edit`}
                    label="编辑"
                    tone="accent"
                    icon="edit"
                    onPress={async () => {
                      await ctx.state.set('form', {
                        id: s.id,
                        alias: s.alias,
                        host: '',
                        port: '',
                        username: '',
                        password: '',
                        enabled: s.enabled,
                        cpuThreshold: String(s.thresholds.cpu),
                        memThreshold: String(s.thresholds.mem),
                        ioThreshold: String(s.thresholds.io),
                      });
                      await ctx.state.set('formMsg', '为保护隐私，IP、端口、账号、密码不回填；留空表示保持不变。');
                      await ctx.state.set('formMsgTone', 'secondary');
                      await ctx.state.set('testResult', null);
                    }}
                  />
                  {confirmDelete === s.id ? (
                    <Button
                      key={`${s.id}-delete-confirm`}
                      label="确认删除？"
                      tone="accent"
                      disabled={busy === `delete:${s.id}`}
                      onPress={async () => {
                        await ctx.state.set('busy', `delete:${s.id}`);
                        try {
                          parseReply(await ctx.mcp.call('linuxmonitor', 'delete_server', { id: s.id }));
                          await ctx.ui.toast('已删除该服务器及历史数据', { tone: 'success' });
                          await ctx.state.set('confirmDelete', 0);
                          await ctx.state.set('fastServers', ctx.state.get('fastServers').filter((x) => x !== s.id));
                          const data = parseReply(await ctx.mcp.call('linuxmonitor', 'snapshot', {})) as unknown as Snap;
                          await ctx.state.set('snap', data);
                        } catch (err) {
                          await ctx.ui.toast(`删除失败: ${errText(err)}`, { tone: 'danger' });
                        } finally {
                          await ctx.state.set('busy', '');
                        }
                      }}
                    />
                  ) : (
                    <Button
                      key={`${s.id}-delete`}
                      label="删除"
                      tone="accent"
                      icon="trash"
                      onPress={async () => {
                        await ctx.state.set('confirmDelete', s.id);
                      }}
                    />
                  )}
                </Box>
              </Box>
              ) : cardLevel === 1 ? (
                <Box direction="row" justify="between" align="center" gap="2" wrap>
                  <Text size="base" weight="medium" tone={theme.text}>{s.alias}</Text>
                  <Box direction="row" gap="2" wrap>
                    <Text size="sm" mono tabular tone={theme.cpu}>{`CPU ${fmtPct(l?.cpu)}`}</Text>
                    <Text size="sm" mono tabular tone={theme.mem}>{`内存 ${fmtPct(l?.mem)}`}</Text>
                    <Text size="sm" mono tabular tone={theme.io}>{`IO ${fmtPct(l?.io)}`}</Text>
                  </Box>
                </Box>
              ) : (
                <Box direction="row" gap="2" align="center" wrap>
                  <Text size="base" weight="medium" tone={theme.text}>{s.alias}</Text>
                  <Tag label={statusLabel(s.status)} tone={statusTone(s.status)} />
                </Box>
              )}

              {cardLevel >= 2 && (
              <>
              {cardLevel === 3 && (
              <>
              <Box direction="column" gap="1">
                {SECRET_FIELDS.map(([label, field]) => {
                  const key = `${s.id}:${field}`;
                  const shown = Object.prototype.hasOwnProperty.call(revealed, key);
                  const masked = s.mask[field];
                  const text = shown ? revealed[key] : masked || '（空）';
                  return (
                    <Box key={`${s.id}-${field}`} direction="row" align="center" justify="between" gap="2">
                      <Box direction="row" gap="2" align="center">
                        <Text size="sm" tone={theme.sub}>{label}</Text>
                        <Text size="sm" mono tone={shown ? theme.accent : theme.text}>{text}</Text>
                      </Box>
                      <Button
                        key={`${s.id}-${field}-eye`}
                        label={shown ? '🙈' : '👁'}
                        tone="accent"
                        onPress={async () => {
                          const cur = ctx.state.get('revealed');
                          if (Object.prototype.hasOwnProperty.call(cur, key)) {
                            const copy = { ...cur };
                            delete copy[key];
                            await ctx.state.set('revealed', copy);
                            return;
                          }
                          try {
                            const data = parseReply(await ctx.mcp.call('linuxmonitor', 'reveal_field', { id: s.id, field }));
                            const value = String(data.value ?? '');
                            const latest = ctx.state.get('revealed');
                            await ctx.state.set('revealed', { ...latest, [key]: value });
                            const timeoutMs = Math.max(3, snap?.settings.revealTimeoutSec ?? 15) * 1000;
                            ctx.clock.after(timeoutMs, async () => {
                              const m = ctx.state.get('revealed');
                              if (Object.prototype.hasOwnProperty.call(m, key)) {
                                const copy = { ...m };
                                delete copy[key];
                                await ctx.state.set('revealed', copy);
                              }
                            });
                          } catch (err) {
                            await ctx.ui.toast(`读取失败: ${errText(err)}`, { tone: 'danger' });
                          }
                        }}
                      />
                    </Box>
                  );
                })}
              </Box>

              <Box direction="row" gap="3" wrap>
                <Text size="base" mono tabular weight="medium" tone={theme.cpu}>{`CPU ${fmtPct(l?.cpu)}`}</Text>
                <Text size="base" mono tabular weight="medium" tone={theme.mem}>{`内存 ${fmtPct(l?.mem)}`}</Text>
                <Text size="base" mono tabular weight="medium" tone={theme.io}>{`IO ${fmtPct(l?.io)}`}</Text>
              </Box>

              <Box direction="row" gap="3" wrap>
                {diskNames.map((name) => {
                  const raw = diskMap[name];
                  const has = typeof raw === 'number' && Number.isFinite(raw);
                  const tone = !has ? theme.sub : raw >= 95 ? theme.danger : raw >= 85 ? theme.warn : theme.text;
                  return (
                    <Text key={`${s.id}-disk-${name}`} size="sm" mono tabular tone={tone}>
                      {`磁盘 ${name} ${has ? `${raw.toFixed(1)}%` : '--'}`}
                    </Text>
                  );
                })}
              </Box>

              <Text size="xs" tone={theme.sub}>
                {`阈值 CPU ${s.thresholds.cpu}% / 内存 ${s.thresholds.mem}% / IO ${s.thresholds.io}%`}
                {l && l.ok ? ` · 磁盘读 ${fmtKb(l.readKbps)} · 写 ${fmtKb(l.writeKbps)} · Swap ${fmtPct(l.swap)}` : ''}
              </Text>
              </>
              )}

              <Svg
                key={`${s.id}-chart-cpu`}
                width="100%"
                height={96}
                source={lineChartSvg(s.points, 'cpu', theme.cpu, theme, 'CPU 使用率', s.thresholds.cpu)}
              />
              <Svg
                key={`${s.id}-chart-mem`}
                width="100%"
                height={96}
                source={lineChartSvg(s.points, 'mem', theme.mem, theme, '内存使用率', s.thresholds.mem)}
              />
              {cardLevel === 3 && (
              <>
              <Svg
                key={`${s.id}-chart-io`}
                width="100%"
                height={96}
                source={lineChartSvg(s.points, 'io', theme.io, theme, 'IO 使用率', s.thresholds.io)}
              />

              <Text size="xs" tone={theme.sub}>
                {l
                  ? l.ok
                    ? `采样于 ${fmtClock(l.ts)} · 已有 ${s.points.length} 个记录点`
                    : `采样失败 ${fmtClock(l.ts)}：${l.error ?? '未知错误'}`
                  : '等待首次采样'}
              </Text>
              </>
              )}
              </>
              )}
            </Box>
          );
        })}
        </Box>
        )}

        {later}
      </Box>
    );
  });
};
