import assert from 'node:assert/strict';
import test from 'node:test';

import { parseSourceFile, sanitizeCode } from '../server/parser.mjs';

test('sanitizeCode strips comments and strings while preserving template ${expr} and exact line numbers', () => {
  const src = [
    '// function fakeInLineComment() {}',
    '/* class FakeInBlockComment {',
    '   methodFake() {}',
    '} */',
    'const msg = `hello ${realCallInsideTemplate(alpha)} world`;',
    'export function realFunction(x: number): string {',
    '  return "function fakeInString() {}";',
    '}',
  ].join('\n');

  const clean = sanitizeCode(src, 'typescript');
  assert.equal(clean.split('\n').length, src.split('\n').length);
  assert.ok(!clean.includes('fakeInLineComment'));
  assert.ok(!clean.includes('FakeInBlockComment'));
  assert.ok(!clean.includes('fakeInString'));
  assert.ok(clean.includes('realCallInsideTemplate'));

  const parsed = parseSourceFile(src, 'typescript', 'src/sample.ts');
  assert.equal(parsed.symbols.length, 1);
  assert.equal(parsed.symbols[0].name, 'realFunction');
  assert.equal(parsed.symbols[0].lineStart, 6);
  assert.equal(parsed.symbols[0].lineEnd, 8);
  assert.ok(parsed.refs.realCallInsideTemplate >= 1);
});

test('TypeScript class hierarchy, multiline methods, arrow exports, and ESM imports', () => {
  const tsCode = `
import { type TurnConfig, SessionStore } from './session/store.js';
import * as metrics from '@/telemetry/metrics';

export interface RunnerResult {
  ok: boolean;
}

export class PiTurnRunner extends BaseRunner {
  constructor(
    private readonly store: SessionStore,
    private readonly cfg: TurnConfig,
  ) {
    super();
  }

  async executeTurn(turnId: string): Promise<RunnerResult> {
    const snap = this.store.captureSnapshot(turnId);
    metrics.recordTurn(snap);
    return { ok: true };
  }
}

export const createDefaultRunner = (store: SessionStore) => {
  return new PiTurnRunner(store, {});
};
`;

  const parsed = parseSourceFile(tsCode, 'typescript', 'src/runner.ts');
  const names = parsed.symbols.map((s) => (s.parent ? `${s.parent}.${s.name}` : s.name));
  assert.deepEqual(names, [
    'RunnerResult',
    'PiTurnRunner',
    'PiTurnRunner.constructor',
    'PiTurnRunner.executeTurn',
    'createDefaultRunner',
  ]);

  const execMethod = parsed.symbols.find((s) => s.name === 'executeTurn');
  assert.ok(execMethod.calls.includes('captureSnapshot'));
  assert.ok(execMethod.calls.includes('recordTurn'));

  assert.equal(parsed.imports.length, 2);
  assert.equal(parsed.imports[0].specifier, './session/store.js');
  assert.ok(parsed.imports[0].symbols.includes('SessionStore'));
});

test('Python indentation AST: decorators, multiline signatures, docstrings, and relative imports', () => {
  const pyCode = `
"""
class FakeDocstringClass:
    def fake_method(self): pass
"""
from ..core.reward import (
    compute_advantage,
    RewardConfig,
)
import torch

MAX_ROLLOUT_STEPS = 512

@dataclass
class RolloutWorker(BaseWorker):
    """Worker docstring with def ignored_fn(): pass"""

    def __init__(
        self,
        cfg: RewardConfig,
        device: str = "cuda",
    ) -> None:
        self.cfg = cfg

    async def run_episode(self, prompt: str) -> float:
        def inner_closure_ignored(x):
            return x + 1
        adv = compute_advantage(prompt, self.cfg)
        return adv

def build_worker(cfg: RewardConfig) -> RolloutWorker:
    return RolloutWorker(cfg)
`;

  const parsed = parseSourceFile(pyCode, 'python', 'trainer/worker.py');
  const qualified = parsed.symbols.map((s) => (s.parent ? `${s.parent}.${s.name}` : s.name));
  assert.deepEqual(qualified, [
    'MAX_ROLLOUT_STEPS',
    'RolloutWorker',
    'RolloutWorker.__init__',
    'RolloutWorker.run_episode',
    'build_worker',
  ]);
  const runEp = parsed.symbols.find((s) => s.name === 'run_episode');
  assert.ok(runEp.calls.includes('compute_advantage'));
  assert.equal(parsed.imports[0].specifier, '..core.reward');
  assert.deepEqual(parsed.imports[0].symbols, ['compute_advantage', 'RewardConfig']);
});

test('Go structs/receiver methods and Rust trait impls', () => {
  const goCode = `
package engine
import (
  "context"
  "github.com/acme/proj/internal/store"
)
type Scheduler struct {
  db *store.Client
}
func (s *Scheduler) Dispatch(ctx context.Context, jobID string) error {
  return s.db.SaveJob(jobID)
}
`;
  const goParsed = parseSourceFile(goCode, 'go', 'internal/engine/scheduler.go');
  assert.deepEqual(
    goParsed.symbols.map((s) => (s.parent ? `${s.parent}.${s.name}` : s.name)),
    ['Scheduler', 'Scheduler.Dispatch'],
  );

  const rsCode = `
use crate::graph::NodeId;
pub mod weights;

pub struct PageRanker {
    pub alpha: f64,
}

impl PageRanker {
    pub fn compute(&self, root: NodeId) -> Vec<f64> {
        vec![]
    }
}
`;
  const rsParsed = parseSourceFile(rsCode, 'rust', 'src/ranker.rs');
  assert.deepEqual(
    rsParsed.symbols.map((s) => (s.parent ? `${s.parent}.${s.name}` : s.name)),
    ['PageRanker', 'PageRanker.compute'],
  );
  assert.equal(rsParsed.imports.length, 2);
});

test('multi-line TS signature with a `= {}` default: the body, not the default, closes the symbol', () => {
  const src = [
    'export function str(',
    '  options: Annotations<string> & { readonly pattern?: string } = {},',
    '): Schema<string> {',
    '  return { type: "string", ...options };',
    '}',
    '',
    'export function noop(',
    '  a: number,',
    '): void {}',
    '',
    'export function after() {',
    '  return 1;',
    '}',
  ].join('\n');
  const { symbols } = parseSourceFile(src, 'typescript', 'b.ts');
  const span = (name) => {
    const s = symbols.find((x) => x.name === name);
    return s && [s.lineStart, s.lineEnd];
  };
  assert.deepEqual(span('str'), [1, 5]);
  assert.deepEqual(span('noop'), [7, 9]);
  assert.deepEqual(span('after'), [11, 13]);
});
