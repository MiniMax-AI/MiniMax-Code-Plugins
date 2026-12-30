// 插件自带的 git 服务：把插件目录和远端仓库对齐。
//
// 为什么单独一个服务：usage-server.mjs 承诺的是「只读账本」，这个服务会写文件、连远端，
// 混在一起会让那个承诺变成假的。宿主把本文件拉起成一个 Node 进程（见 git.mcp.json），
// 扩展层自己跑不了命令，这是插件唯一的通道。
//
// 这个工具会出现在模型的工具清单里（MCode 没有 includeTools/excludeTools 开关），
// 模型调它走的是同一套权限判定：用户点同意才会真的执行。

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url));

// 这个进程没有终端可以交互：凭据缺失时必须立刻失败，不能等着弹窗。
const GIT_ENV = {
  ...process.env,
  GIT_TERMINAL_PROMPT: '0',
  GIT_ASKPASS: 'echo',
  SSH_ASKPASS: 'echo',
  GIT_SSH_COMMAND: 'ssh -oBatchMode=yes',
};

// 宿主给一次点击 10 秒（reference.md 的 Limits 表：Own time of one hook, press or
// observe call 10 s，EXTENSION_HOOK_EXPIRED）。同步必须在那个窗口里把话说完，
// 否则按钮会被宿主判超时，用户只看到一句「操作未完成，请重试」，看不到出了什么事。
// 所以这里给整趟同步定一个硬预算：到点就把网络那几步砍掉，如实报告「网络慢」。
// 本地提交排在最前，就算网络不通，代码也已经存下来了。
const SYNC_BUDGET_MS = 7500;
// 本地 git 命令很快，两秒足够；真超时就是仓库本身有问题。
const LOCAL_STEP_MS = 2000;
// 剩下的时间不够开一趟网络往返时，直接不试。
const MIN_NETWORK_MS = 1200;

// 跑一条 git 命令。失败时把 stderr 带回来（分类报错要用）。
// 用 spawnSync 而不是 execFileSync：后者成功时不返回 stderr，
// 而「Everything up-to-date」那句话正是写在 stderr 里的。
function git(args, timeoutMs = 30000) {
  const result = spawnSync('git', args, {
    cwd: PLUGIN_DIR,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
    env: GIT_ENV,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const timedOut = result.error?.code === 'ETIMEDOUT';
  return {
    ok: result.status === 0,
    status: result.status ?? 1,
    out: String(result.stdout ?? '').trim(),
    err: String(result.stderr ?? '').trim(),
    timedOut,
  };
}

// 配置文件里写的远端地址（如果有）。只放地址，不放凭据。
function expectedRemote() {
  const file = join(PLUGIN_DIR, 'git-sync.json');
  if (!existsSync(file)) return '';
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    return String(data?.repoUrl ?? '').trim();
  } catch {
    return '';
  }
}

// 凭据类的报错长这样，认出来好给一句人话。
function isAuthProblem(text) {
  return /authentication|could not read username|permission denied|access denied|terminal prompts disabled|publickey/i.test(
    text,
  );
}

// 同步：提交本地改动 → 取回远端 → 推上去。
// 每一步都记下来，缺什么、错在哪，都写进报告里返回。
function sync() {
  const at = Date.now();
  const started = at;
  // 剩下的预算。宿主只给 10 秒，这趟同步必须在那之前收工。
  const left = () => SYNC_BUDGET_MS - (Date.now() - started);
  const steps = [];
  const problems = [];
  const done = { init: false, commit: false, pull: false, push: false };
  // 本地命令也吃总预算：仓库大、磁盘慢的时候，一条条叠加也会撞掉宿主那 10 秒。
  const local = () => Math.max(300, Math.min(LOCAL_STEP_MS, left()));

  // 一、本地仓库：没有就建一个。
  if (!existsSync(join(PLUGIN_DIR, '.git'))) {
    const init = git(['init', '-b', 'main'], local());
    if (!init.ok) {
      problems.push({ code: 'init-failed', text: '建仓库失败', detail: init.err });
      return finish(at, steps, problems, done);
    }
    done.init = true;
    steps.push('建了本地仓库');
  }

  // 二、身份：提交要用。缺了就只提交不了，不影响拉取。
  const name = git(['config', 'user.name'], local());
  const email = git(['config', 'user.email'], local());
  const hasIdentity = name.ok && name.out !== '' && email.ok && email.out !== '';

  // 三、远端地址：配置里写了地址就逐字比对，防止推错库。
  const remote = git(['remote', 'get-url', 'origin'], local());
  const remoteUrl = remote.ok ? remote.out : '';
  const want = expectedRemote();
  if (want && remoteUrl && want !== remoteUrl) {
    problems.push({
      code: 'remote-mismatch',
      text: `远端地址对不上：配置里写的是 ${want}，实际连的是 ${remoteUrl}`,
      detail: '为防推错库，这次没有动远端',
      fix: `git remote set-url origin ${want}`,
    });
    return finish(at, steps, problems, done);
  }

  // 四、当前分支。
  const branch = git(['symbolic-ref', '--short', 'HEAD'], local());
  const branchName = branch.ok && branch.out ? branch.out : 'main';

  // 五、本地改动：先提交成一个快照，再跟远端对齐。
  const status = git(['status', '--porcelain'], local());
  const changed = status.ok ? status.out.split('\n').filter((line) => line.trim() !== '') : [];
  if (changed.length > 0) {
    if (!hasIdentity) {
      problems.push({
        code: 'no-identity',
        text: '没配 git 身份，本地改动没法提交',
        detail: 'git 需要 user.name 和 user.email 才知道这次改动是谁做的',
        fix: 'git config --global user.name "你的名字" && git config --global user.email "你的邮箱"',
      });
    } else {
      const add = git(['add', '-A'], local());
      if (!add.ok) {
        problems.push({ code: 'add-failed', text: '暂存改动失败', detail: add.err });
      } else {
        // 改动全在忽略名单里的时候，暂存区是空的，别去提交。
        const staged = git(['diff', '--cached', '--quiet'], local());
        if (staged.ok) {
          steps.push('改动都在忽略名单里，没有可提交的内容');
        } else {
          const commit = git(['commit', '-m', `同步：改了 ${changed.length} 个文件`], local());
          if (commit.ok) {
            done.commit = true;
            steps.push(`提交了 ${changed.length} 个文件的改动`);
          } else {
            problems.push({ code: 'commit-failed', text: '提交失败', detail: commit.err });
          }
        }
      }
    }
  }

  // 六、远端：没有远端就只有本地这一半。
  if (!remoteUrl) {
    problems.push({
      code: 'no-remote',
      text: '还没连远端仓库',
      detail: '本地提交已经在本机，但推不出去',
      fix: 'git remote add origin <你的仓库地址>',
    });
    return finish(at, steps, problems, done);
  }

  // 七、取回远端。预算不够就别开这一趟：白等一趟，宿主那边照样判超时。
  const remain = left();
  if (remain < MIN_NETWORK_MS) {
    problems.push({
      code: 'slow-network',
      text: '网络慢，这次没做完',
      detail: `只剩 ${Math.round(remain / 100) / 10} 秒预算，没再开这一趟`,
      fix: '等网络顺了再按一次同步',
    });
    return finish(at, steps, problems, done);
  }
  const fetch = git(['fetch', 'origin'], remain);
  if (!fetch.ok) {
    // 取不回来就先不提合并，直接试着推：网络一时不通，推过去也是白搭，
    // 但万一是凭据问题，推反而可能成。两种结果都写进报告里。
    problems.push({
      code: isAuthProblem(fetch.err) ? 'no-auth' : fetch.timedOut ? 'slow-network' : 'fetch-failed',
      text: isAuthProblem(fetch.err)
        ? '连不上远端：凭据没配好'
        : fetch.timedOut
          ? '连远端超时'
          : '取回远端失败',
      detail: fetch.timedOut
        ? `连 github.com 用了 ${Math.round(remain / 100) / 10} 秒还没通`
        : fetch.err,
      fix: isAuthProblem(fetch.err) ? 'gh auth login' : fetch.timedOut ? '等网络顺了再按一次同步' : '',
    });
  } else {
    // 八、远端有没有新提交。没有本机提交时（刚建仓库），直接快进。
    const hasHead = git(['rev-parse', '--verify', 'HEAD'], local()).ok;
    let behind = 0;
    if (hasHead) {
      const count = git(['rev-list', '--count', `HEAD..origin/${branchName}`], local());
      behind = count.ok ? Number(count.out || '0') : 0;
    }
    if (!hasHead || behind > 0) {
      const pull = git(['merge', '--ff-only', `origin/${branchName}`], local());
      if (pull.ok) {
        done.pull = true;
        steps.push(hasHead ? `取回远端的 ${behind} 个新提交` : '取回远端已有的提交');
      } else {
        // 两边都提交过：把本机的提交挪到远端最新那一条上。
        // 合不了就停下来说清楚，不硬来。
        const rebase = git(['pull', '--rebase', '--autostash', 'origin', branchName], left());
        if (rebase.ok) {
          done.pull = true;
          steps.push('把本机的提交挪到了远端最新那一条上');
        } else {
          problems.push({
            code: 'diverged',
            text: '两边都改过同一处，自动合不了',
            detail: rebase.err,
            fix: 'git rebase --abort  # 退回原样，或 git rebase --continue 接着做',
          });
          return finish(at, steps, problems, done);
        }
      }
    }
  }
  // 远端没有新提交的话，这一段什么都不做；下面推送时会给出「远端已经是最新」。

  // 九、推上去。同样先看预算。
  const remainPush = left();
  if (remainPush < MIN_NETWORK_MS) {
    // 前面已经报过网络慢的话，就不用再报一遍。
    if (!problems.some((problem) => problem.code === 'slow-network')) {
      problems.push({
        code: 'slow-network',
        text: '网络慢，这次没做完',
        detail: `只剩 ${Math.round(remainPush / 100) / 10} 秒预算，没再推`,
        fix: '等网络顺了再按一次同步',
      });
    }
    return finish(at, steps, problems, done);
  }
  const push = git(['push', 'origin', branchName], remainPush);
  const pushText = `${push.out}\n${push.err}`;
  if (/everything up-to-date/i.test(pushText)) {
    steps.push('远端已经是最新');
  } else if (push.ok) {
    done.push = true;
    steps.push(`推到 origin/${branchName}`);
  } else {
    problems.push({
      code: isAuthProblem(push.err) ? 'no-auth' : push.timedOut ? 'slow-network' : 'push-failed',
      text: isAuthProblem(push.err)
        ? '推不上去：凭据没配好'
        : push.timedOut
          ? '推送到一半超时'
          : '推送失败',
      detail: push.timedOut ? `推 github.com 用了 ${Math.round(remainPush / 100) / 10} 秒还没通` : push.err,
      fix: isAuthProblem(push.err) ? 'gh auth login' : push.timedOut ? '等网络顺了再按一次同步' : '',
    });
  }

  return finish(at, steps, problems, done);
}

// 收口：把做过的事、缺的东西、怎么补，凑成一份报告。
function finish(at, steps, problems, done) {
  const first = problems[0];
  const more = problems.length > 1 ? `（还有 ${problems.length - 1} 项要处理）` : '';
  let summary;
  if (steps.length > 0) {
    // 有进展的，先说进展，再提没做成的那一件。
    summary = steps.join('；');
    if (problems.length > 0) {
      summary += `；${first.text}${first.fix ? `：${first.fix}` : ''}`;
    }
    summary += '。';
  } else if (problems.length === 0) {
    summary = '已经是最新，没有要动的地方。';
  } else {
    summary = `${first.text}${first.fix ? `：${first.fix}` : ''}${more}。`;
  }
  return { ok: problems.length === 0, at, ms: Date.now() - at, summary, steps, problems, done };
}

const TOOLS = [
  {
    name: 'sync',
    description:
      '把插件目录和远端 git 仓库对齐：提交本地改动、取回远端新提交、推上去。会写文件并连远端。',
    inputSchema: { type: 'object', properties: {} },
  },
];

function answer(method, params) {
  if (method === 'initialize') {
    return {
      protocolVersion: params?.protocolVersion ?? '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'git', version: '0.1.0' },
    };
  }
  if (method === 'tools/list') return { tools: TOOLS };
  if (method === 'tools/call' && params?.name === 'sync') {
    try {
      const payload = sync();
      return { content: [{ type: 'text', text: JSON.stringify(payload) }] };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: 'text', text: message }], isError: true };
    }
  }
  if (method === 'tools/call') {
    return { content: [{ type: 'text', text: `Unknown tool ${params?.name}` }], isError: true };
  }
  return undefined;
}

let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let index;
  while ((index = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, index).trim();
    buffer = buffer.slice(index + 1);
    if (!line) continue;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.id === undefined) continue; // 通知类消息不回复
    const result = answer(message.method, message.params);
    const reply =
      result === undefined
        ? { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: `Unknown method ${message.method}` } }
        : { jsonrpc: '2.0', id: message.id, result };
    process.stdout.write(`${JSON.stringify(reply)}\n`);
  }
});
