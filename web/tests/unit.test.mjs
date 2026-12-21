// Unit regression tests for website staff authorization, fail-closed
// certification, and FantasyEdge league error-state classification.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const WEB_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function loadTs(relPath) {
  const src = fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, { exports: mod.exports, module: mod, process });
  return mod.exports;
}

const { isStaffViewer } = loadTs('lib/staff.ts');
const { classifyStatus } = loadTs('lib/certification.ts');
const { classifyLeaguesState } = loadTs('lib/fantasy-state.ts');

// 1. Staff authorization: must fail closed on absent, empty, or whitespace EDGE_HEALTH_STAFF_EMAILS
assert.equal(isStaffViewer('elite@example.com', { EDGE_READ_API_KEY: 'dummy-key' }), false);
assert.equal(isStaffViewer('elite@example.com', { EDGE_READ_API_KEY: 'dummy-key', EDGE_HEALTH_STAFF_EMAILS: '' }), false);
assert.equal(isStaffViewer('elite@example.com', { EDGE_READ_API_KEY: 'dummy-key', EDGE_HEALTH_STAFF_EMAILS: '   ,  ' }), false);
assert.equal(isStaffViewer('elite@example.com', { EDGE_READ_API_KEY: 'dummy-key', EDGE_HEALTH_STAFF_EMAILS: 'staff@example.com' }), false);
assert.equal(isStaffViewer('staff@example.com', { EDGE_HEALTH_STAFF_EMAILS: 'staff@example.com' }), false);
assert.equal(isStaffViewer('STAFF@example.com', { EDGE_READ_API_KEY: 'dummy-key', EDGE_HEALTH_STAFF_EMAILS: 'staff@example.com, ops@example.com' }), true);

// 2. Certification: Codex exact reproduction + malformed, conflicting, equal, late, holds, server status
const codexObserved = [null, 'invalid', '2026-01-01T12:05:00Z', '2026-01-01T11:58:00Z'].map(t =>
  classifyStatus({
    outcome: 'win',
    eligibility: 'live_verified',
    scheduled_start_utc: '2026-01-01T12:00:00Z',
    received_at: t,
    predicted_at: '2026-01-01T11:59:00Z',
    settled_at: '2026-01-01T15:00:00Z',
  }),
);
assert.deepEqual(codexObserved, ['pending', 'pending', 'pending', 'verified']);

// Equal to start -> pending
assert.equal(classifyStatus({
  outcome: 'win', eligibility: 'live_verified',
  scheduled_start_utc: '2026-01-01T12:00:00Z', received_at: '2026-01-01T12:00:00Z',
}), 'pending');

// Conflicting received_at vs recorded_at -> pending
assert.equal(classifyStatus({
  outcome: 'win', eligibility: 'live_verified',
  scheduled_start_utc: '2026-01-01T12:00:00Z',
  received_at: '2026-01-01T11:50:00Z', recorded_at: '2026-01-01T11:55:00Z',
}), 'pending');

// Malformed predicted_at or settled_at -> pending
assert.equal(classifyStatus({
  outcome: 'win', eligibility: 'live_verified',
  scheduled_start_utc: '2026-01-01T12:00:00Z',
  received_at: '2026-01-01T11:55:00Z', predicted_at: 'bad',
}), 'pending');
assert.equal(classifyStatus({
  outcome: 'win', eligibility: 'live_verified',
  scheduled_start_utc: '2026-01-01T12:00:00Z',
  received_at: '2026-01-01T11:55:00Z', settled_at: 'bad',
}), 'pending');

// Authoritative server status respected without upgrading uncertified row
assert.equal(classifyStatus({
  outcome: 'win', eligibility: 'live_verified',
  scheduled_start_utc: '2026-01-01T12:00:00Z',
  received_at: null, certification_status: 'verified',
}), 'pending');
assert.equal(classifyStatus({
  outcome: 'win', eligibility: 'live_verified',
  scheduled_start_utc: '2026-01-01T12:00:00Z',
  received_at: '2026-01-01T11:55:00Z', certification_status: 'experimental',
}), 'experimental');

// 3. FantasyEdge league error handling: distinguish 401/403/503/empty/loaded
assert.equal(classifyLeaguesState(null, null).kind, 'unauthenticated');
assert.equal(classifyLeaguesState('tok', { ok: false, status: 401, detail: 'Sign in' }).kind, 'unauthorized');
assert.equal(classifyLeaguesState('tok', { ok: false, status: 403, detail: 'Paused' }).kind, 'unauthorized');
assert.equal(classifyLeaguesState('tok', { ok: false, status: 503, detail: 'Down' }).kind, 'unavailable');
assert.equal(classifyLeaguesState('tok', { ok: false, status: 502, detail: 'Bad gateway' }).kind, 'unavailable');
assert.equal(classifyLeaguesState('tok', { ok: true, data: { leagues: [] } }).kind, 'empty');
assert.equal(classifyLeaguesState('tok', { ok: true, data: { leagues: [{ id: 1, name: 'L', platform: 'espn', season: 2026 }] } }).kind, 'loaded');

console.log('WEB_UNIT_TESTS_OK');
