/**
 * The extension state: everything the band and the pane draw from, and
 * everything a run leaves behind.
 *
 * `status` carries the run state machine:
 * - `idle` — nothing running, nothing to show.
 * - `running` — the model call is in flight; the band shows a spinner.
 * - `success` — `enhanced` holds the rewritten prompt.
 * - `stale` — the rewrite succeeded, but the draft changed while the model
 *   was working, so the result is based on the previous text.
 * - `error` — the run failed; `reason` holds the host reason code.
 * @module prompt-enhance/state
 */

import { defineState } from '@minimax/mcode-plugin-extension'

export const state = defineState({
  /** The run state machine; see the module note. */
  status: { default: 'idle' },
  /** The draft the rewrite was made from. */
  original: { default: '' },
  /** The rewritten prompt. */
  enhanced: { default: '' },
  /** The `provider/model` the call went to. */
  model: { default: '' },
  /** How long the model call took, in milliseconds. */
  durationMs: { default: 0 },
  /** The host reason code of a failed run, empty otherwise. */
  reason: { default: '' },
  /** The text the undo button writes back; empty when there is nothing to undo. */
  undo: { default: '' },
})

declare module '@minimax/mcode-plugin-extension' {
  interface ExtensionStateRegistry {
    readonly spec: typeof state.spec
  }
}
