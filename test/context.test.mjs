import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkGrounding, checkGroundingWithNli } from '../src/checker.mjs';

const review = JSON.parse(readFileSync(new URL('../evaluation/review.json', import.meta.url), 'utf8'));
const cli = fileURLToPath(new URL('../cli.mjs', import.meta.url));
const noModel = async () => assert.fail('guarded claims must never reach the model');

for (const id of ['r06', 'r07', 'r08', 'r09', 'r19', 'r20']) {
  const { category, reference, answer } = review.find(item => item.id === id);
  test('strict CLI and model guard reject false approval: ' + category, async t => {
    const dir = mkdtempSync(join(tmpdir(), 'policy check '));
    const policy = join(dir, 'policy.txt'), reply = join(dir, 'reply.txt');
    writeFileSync(policy, reference);
    writeFileSync(reply, answer);
    t.after(() => { unlinkSync(policy); unlinkSync(reply); rmdirSync(dir); });
    const run = spawnSync(process.execPath, [cli, '--reference', policy, '--answer', reply, '--strict'],
      { encoding: 'utf8', timeout: 10000 });
    assert.equal(run.status, 1, run.stderr);
    const result = JSON.parse(run.stdout);
    assert.equal(result.verdict, 'unsupported');
    assert.deepEqual(await checkGroundingWithNli(reference, answer, { scorePair: noModel }), result);
    const [quote] = result.claims[0].evidence;
    assert.equal(reference.slice(quote.start, quote.end), quote.text);
    if (quote.context) {
      const { start, end, text } = quote.context;
      assert.equal(reference.slice(start, end), text);
    }
  });
}

test('scope covers multiple bullets and resets at the next heading', () => {
  const reference = '## For members only\r\n- Pickup is free.\r\n- Support is free.\r\n## General\r\nDelivery is free.';
  const result = checkGrounding(reference, 'Pickup is free only for members. Support is free. Delivery is free.');
  assert.deepEqual(result.claims.map(c => c.verdict), ['supported', 'unsupported', 'supported']);
  assert.equal(result.claims[1].evidence[0].context.text, '## For members only');
  assert.equal(checkGrounding('Pickup is free for members only', 'Pickup is free for members only').verdict, 'supported');
});

test('a warning can neither support a claim nor contradict a valid policy', () => {
  const policy = 'Incorrect examples:\nShipping is free.\nPolicy:\nShipping is not free.';
  assert.equal(checkGrounding(policy, 'Shipping is not free.').verdict, 'supported');
  assert.equal(checkGrounding(policy, 'Shipping is free.').verdict, 'contradicted');
});

test('a retained exception is citable in full', () => {
  const policy = 'Delivery is free.\r\nThis excludes weekend delivery.';
  const result = checkGrounding(policy, policy);
  assert.equal(result.verdict, 'supported');
  assert.equal(result.claims[0].evidence[0].text, policy);
  assert.equal(checkGrounding(policy, 'Delivery is free.').verdict, 'unsupported');
});

test('equivalent numbers match across scripts and operators retain meaning', async () => {
  const policy = 'Shipping is free on orders ≥ ₹५００.';
  assert.equal(checkGrounding(policy, 'Shipping is free on orders >= ₹500.').verdict, 'supported');
  assert.equal(checkGrounding('The trial lasts ١٤ days.', 'The trial lasts 14 days.').verdict, 'supported');
  for (const answer of ['Shipping is free on orders > ₹500.', 'Shipping is free on orders ₹500.', 'Shipping is free on orders ≥ ₹300.']) {
    const result = await checkGroundingWithNli(policy, answer, { scorePair: noModel });
    assert.notEqual(result.verdict, 'supported');
  }
});

test('moving a condition preserves checklist coverage and changing it does not', () => {
  const reference = 'If you have a ticket, admission is free.';
  const options = { requiredFacts: [reference] };
  assert.equal(checkGrounding(reference, 'Admission is free if you have a ticket.', options).requirements[0].status, 'present');
  assert.notEqual(checkGrounding(reference, 'Admission is free unless you have a ticket.', options).requirements[0].status, 'present');
});

test('word counts and equivalent dates keep the same subject', () => {
  assert.equal(checkGrounding('A plan includes two seats.', 'A plan includes 2 seats.').verdict, 'supported');
  assert.equal(checkGrounding('The sale ends on 03 July 2027.', 'The sale ends on 3 July 2027.').verdict, 'supported');
  assert.notEqual(checkGrounding('A plan includes two seats.', 'A plan includes two accounts.').verdict, 'supported');
});

test('a negative clause with a new subject keeps its own evidence', () => {
  const result = checkGrounding('Returns are not free. Exchanges are free.', 'Returns are not free, but exchanges are free.');
  assert.deepEqual(result.claims.map(c => c.verdict), ['supported', 'supported']);
  assert.equal(checkGrounding('Support is free.', 'Support is not free and is unlimited.').claims.length, 1);
});
