// Unit regression tests driven by the shared SSL acceptance fixture
// (web/tests/fixtures/ssl_acceptance_fixture.json) covering staff identity
// fail-closed gating, strict calendar + sub-ms certification parity, and
// FantasyEdge malformed vs empty league inventory classification.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const WEB_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const fixture = JSON.parse(
  fs.readFileSync(path.join(WEB_ROOT, 'tests/fixtures/ssl_acceptance_fixture.json'), 'utf8'),
);

function loadTs(relPath) {
  const src = fs.readFileSync(path.join(WEB_ROOT, relPath), 'utf8');
  const { outputText } = ts.transpileModule(src, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  vm.runInNewContext(outputText, { exports: mod.exports, module: mod, process, BigInt });
  return mod.exports;
}

const { isStaffViewer, TRUSTED_STAFF_IDENTITY_ENABLED } = loadTs('lib/staff.ts');
const { classifyStatus } = loadTs('lib/certification.ts');
const { classifyLeaguesState } = loadTs('lib/fantasy-state.ts');

// 1. Staff identity assurance: disabled under Security HOLD until trusted staff identity exists
assert.equal(TRUSTED_STAFF_IDENTITY_ENABLED, false);
for (const c of fixture.staff_identity_cases) {
  assert.equal(isStaffViewer(c.email, c.env), c.expected, `staff case failed: ${c.name}`);
  assert.equal(isStaffViewer({ email: c.email, staffVerified: false }, c.env), false, `unverified staff case failed: ${c.name}`);
}

// 2. Certification: every case in shared acceptance fixture (impossible dates, sub-ms conflict, etc.)
for (const c of fixture.certification_cases) {
  assert.equal(classifyStatus(c.row), c.expected, `certification case failed: ${c.name}`);
}
// Authoritative server status respected without upgrading uncertified row
assert.equal(classifyStatus({
  outcome: 'win', eligibility: 'live_verified',
  scheduled_start_utc: '2026-01-01T12:00:00Z',
  received_at: null, certification_status: 'verified',
}), 'pending');
assert.equal(classifyStatus({
  outcome: 'win', eligibility: 'live_verified',
  scheduled_start_utc: '2026-01-01T12:00:00Z',
  received_at: '2026-01-01T11:58:00Z', certification_status: 'experimental',
}), 'experimental');

// 3. FantasyEdge league error vs malformed vs genuine empty inventory
for (const c of fixture.fantasy_league_states) {
  const actual = classifyLeaguesState(c.token, c.res);
  assert.equal(actual.kind, c.expected_kind, `fantasy case failed: ${c.name}`);
}

console.log('WEB_UNIT_TESTS_OK');
