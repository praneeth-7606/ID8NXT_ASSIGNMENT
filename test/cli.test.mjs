import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const reference = fileURLToPath(new URL('../examples/reference.txt', import.meta.url));
const supported = fileURLToPath(new URL('../examples/supported.txt', import.meta.url));
const mixed = fileURLToPath(new URL('../examples/mixed.txt', import.meta.url));
const required = fileURLToPath(new URL('../examples/required-facts.json', import.meta.url));
const run = (args = [], options = {}) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', timeout: 10_000, ...options });

test('one-command demo works outside the repository working directory', () => {
  const child = run(['--demo'], { cwd: tmpdir() });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  const output = JSON.parse(child.stdout);
  assert.deepEqual(output.map(item => item.verdict), ['supported', 'unsupported', 'partially_supported']);
  assert.equal(run().status, 0);
});

test('real files go through CLI parsing, loading and JSON output', () => {
  const child = run(['--reference', reference, '--answer', mixed]);
  assert.equal(child.status, 0, child.stderr);
  const result = JSON.parse(child.stdout);
  assert.equal(result.verdict, 'partially_supported');
  assert.equal(result.claims.length, 3);
  assert.equal(result.claims[0].evidence[0].text, 'Customers can return unused items within 30 days of delivery.');
});

test('strict mode succeeds only when every claim is supported', () => {
  assert.equal(run(['--reference', reference, '--answer', supported, '--strict']).status, 0);
  const failed = run(['--reference', reference, '--answer', mixed, '--strict']);
  assert.equal(failed.status, 1);
  assert.equal(JSON.parse(failed.stdout).verdict, 'partially_supported');
});

test('explicit missing required facts fail strict mode even if all answer claims are supported', () => {
  const complete = run(['--reference', reference, '--answer', supported, '--required-facts', required, '--strict']);
  assert.equal(complete.status, 0, complete.stderr);
  assert.deepEqual(JSON.parse(complete.stdout).requirements.map(r => r.status), ['present', 'present']);
  const directory = mkdtempSync(join(tmpdir(), 'grounding-required-'));
  try {
    const answer = join(directory, 'answer.txt');
    writeFileSync(answer, 'Customers can return unused items within 30 days of delivery.');
    const missing = run(['--reference', reference, '--answer', answer, '--required-facts', required, '--strict']);
    assert.equal(missing.status, 1);
    assert.equal(JSON.parse(missing.stdout).verdict, 'supported');
    assert.equal(JSON.parse(missing.stdout).requirements[1].status, 'missing');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('optional model mode fails with a readable message for a missing local directory', () => {
  const child = run(['--reference', reference, '--answer', supported, '--nli-model', join(tmpdir(), 'missing-nli-model-fixture-7621')]);
  assert.equal(child.status, 2);
  assert.equal(child.stdout, '');
  assert.match(child.stderr, /Error:/);
});

test('help exits successfully', () => {
  const child = run(['--help']);
  assert.equal(child.status, 0);
  assert.match(child.stdout, /Usage:/);
});

test('bad CLI arguments return exit 2 and a readable error', () => {
  for (const args of [
    ['--unknown'],
    ['--reference', reference],
    ['--answer', mixed],
    ['--reference'],
    ['--demo', '--reference', reference, '--answer', mixed],
    ['unexpected-positional-argument'],
  ]) {
    const child = run(args);
    assert.equal(child.status, 2, `args: ${args.join(' ')}; ${child.stderr}`);
    assert.match(child.stderr, /Error:/);
    assert.equal(child.stdout, '');
  }
});

test('missing files and empty files fail cleanly; paths with spaces work', () => {
  const directory = mkdtempSync(join(tmpdir(), 'grounding-check-'));
  try {
    const empty = join(directory, 'empty answer.txt');
    writeFileSync(empty, '   \n');
    const blank = run(['--reference', reference, '--answer', empty]);
    assert.equal(blank.status, 2);
    assert.match(blank.stderr, /answer must be a non-empty/);
    const missing = run(['--reference', reference, '--answer', join(directory, 'missing.txt')]);
    assert.equal(missing.status, 2);
    assert.match(missing.stderr, /ENOENT/);
    const answer = join(directory, 'valid answer.txt');
    writeFileSync(answer, 'A receipt is required for returns.');
    const valid = run(['--reference', reference, '--answer', answer]);
    assert.equal(valid.status, 0, valid.stderr);
    assert.equal(JSON.parse(valid.stdout).verdict, 'supported');
  } finally {
    // Only this test's freshly created temporary directory is removed.
    rmSync(directory, { recursive: true, force: true });
  }
});
