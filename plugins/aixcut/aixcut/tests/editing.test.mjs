import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const skill = (name, file = 'SKILL.md') =>
  readFileSync(new URL('../skills/aixcut-' + name + '/' + file, import.meta.url), 'utf8');
const edit = skill('timeline-editing');

test('text fades use clip opacity instead of audio fades', () => {
  assert.match(edit, /text fades.*visual\.render\.opacity.*fade_in_ms/i);
});

test('keeping source audio never depends on finding a separate component', () => {
  assert.doesNotMatch(edit, /nothing to mute/);
  assert.match(edit, /sourceAudioEnabled/);
  assert.match(edit, /do not extract or duplicate/i);
});

test('new timelines batch retained ranges and preserve existing tracks', () => {
  assert.match(edit, /source_start_ms.*start_ms.*duration_ms/);
  assert.doesNotMatch(edit, /before final review or delivery, run/);
  assert.match(edit, /coarse.*boundary/i);
});

test('canvas requires explicit project and timeline IDs and review uses the published capture action', () => {
  const actions = skill('timeline-editing', 'references/actions.md');
  assert.match(actions, /action="canvas"\) \| — \| `project_id`, `timeline_id`/);
  assert.match(skill('verification'), /capture_timeline_frames/);
  assert.doesNotMatch(skill('timeline-editing', 'references/frontend-actions.md'), /\x60timeline\.capture_frame\x60/);
});
