import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = join(import.meta.dirname, "..");
const binding = { project_id: 'p', timeline_id: 't', revision: 4 };
const checkpoint = host => ({ schema_version: '1.0.0', plan_id: 'plan_1', host, project_id: 'p', timeline_id: 't', phase: 'execute', last_confirmed_revision: 4, completed_steps: ['trim'], pending_mutations: [], job_ids: [], next_step: 'verify' });
const run = (command, input, directory) => {
  assert.ok(existsSync(join(root, 'scripts/workflow-host.mjs')), 'packaged workflow host entry must exist');
  const result = spawnSync(process.execPath, ['scripts/workflow-host.mjs', command, ...(directory ? ['--directory', directory] : [])], { cwd: root, input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};
test('MiniMax can persist a checkpoint and resume it in a fresh process without replaying completed work', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'aixcut-workflow-'));
  try {
    const host = "minimax";
    assert.equal(run('save', { checkpoint: checkpoint(host) }, dir).persisted, true);
    const resumed = run('resume', { plan_id: 'plan_1', current: binding }, dir);
    assert.equal(resumed.ok, true);
    assert.deepEqual(resumed.checkpoint.completed_steps, ['trim']);
    assert.equal(run('resume', { plan_id: 'plan_1', current: { ...binding, revision: 5 } }, dir).next_step, 'reinspect_project');
    const unknown = checkpoint(host);
    unknown.pending_mutations = [{ schema_version: '1.0.0', project_id: 'p', timeline_id: 't', status: 'unknown', mutation_id: 'original-mutation', next_action: { kind: 'wait' } }];
    run('save', { checkpoint: unknown }, dir);
    assert.equal(run('resume', { plan_id: 'plan_1', current: binding }, dir).next_step, 'confirm_original_receipt');
    assert.ok(!(await readFile(join(dir, 'plan_1.json'), 'utf8')).includes('token'));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('missing host storage is an explicit recoverable summary, never a persistence claim', () => {
  assert.equal(run('save', { checkpoint: checkpoint('minimax') }).persisted, false);
});
test('host validates a plan and creates a redacted checkpoint with original job identities', () => {
  const plan = {schema_version:'1.0.0',plan_id:'plan_1',project_id:'p',timeline_id:'t',base_revision:4,intent:'generation',mode:'local_edit',scope:{source_refs:[],target_refs:[],preserve:[],delete_refs:[],optional_enhancements:[],authorized_actions:['aixcut_generate.submit']},budget:{max_calls:10,max_retries:1,max_wait_ms:60000},acceptance:[{layer:'structure',check:'read back'}]};
  assert.equal(run('validate-plan', {plan}).ok, true);
  assert.equal(run('validate-plan', {plan:{...plan,base_revision:-1}}).ok, false);
  const created = run('create', {plan,host:'minimax',phase:'execute',lastConfirmedRevision:4,completedSteps:['trim'],jobIds:['original-job'],pendingMutations:[{status:'pending',job_id:'original-job',project_id:'p',timeline_id:'t',next_action:{kind:'poll'},token:'never-save'}]});
  assert.deepEqual(created.checkpoint.job_ids, ['original-job']);
  assert.equal(created.checkpoint.pending_mutations[0].job_id, 'original-job');
  assert.ok(!JSON.stringify(created).includes('never-save'));
});
test('host rejects absent current binding and unsafe storage identities', () => {
  for (const [command, body] of [['gate', {}], ['resume', { plan_id: 'plan_1' }], ['save', { checkpoint: { ...checkpoint('minimax'), plan_id: '../escape' } }]]) {
    const result = spawnSync(process.execPath, ['scripts/workflow-host.mjs', command], { cwd: root, input: JSON.stringify(body), encoding: 'utf8' });
    assert.notEqual(result.status, 0, `${command} must reject invalid input`);
  }
});
test('delivery gate binds current revision and refuses quality without audiovisual evidence', () => {
  const evidence = { schema_version: '1.0.0', evidence_id: 'e', ...binding, layers: {
    structure: { status: 'pass', checks: ['review'], observations: [{ artifact_ref: 'review.json', ...binding }] },
    semantic: { status: 'unjudgeable', checks: [], reason: 'no transcript' },
    visual: { status: 'unjudgeable', checks: [], frames: [], reason: 'no composed frames' },
    audio: { status: 'unjudgeable', checks: [], listened: false, reason: 'no listening' },
  }, hard_failures: [], next_action: { kind: 'reinspect' } };
  assert.equal(run('gate', { evidence, current: binding, deliverable: 'export' }).ok, true);
  assert.equal(run('gate', { evidence, current: binding, deliverable: 'quality' }).ok, false);
  assert.equal(run('gate', { evidence, current: { ...binding, revision: 5 }, deliverable: 'export' }).ok, false);
});
