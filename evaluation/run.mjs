import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';

const checkerPath = process.argv[2];
const { checkGrounding } = checkerPath
  ? await import(pathToFileURL(resolve(checkerPath)).href)
  : await import('../src/checker.mjs');
const cases = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
const labels = ['supported', 'unsupported', 'contradicted', 'uncertain'];
const matrix = Object.fromEntries(labels.map(label => [label, Object.fromEntries([...labels, 'missing'].map(p => [p, 0]))]));
let expectedClaims = 0, correct = 0, falseSupport = 0, eligible = 0, trueSupport = 0, actualSupport = 0, predictedSupport = 0, extraClaims = 0;
const failures = [];
const began = performance.now();
for (const item of cases) {
  const predicted = checkGrounding(item.reference, item.answer).claims.map(c => c.verdict);
  expectedClaims += item.expected.length;
  // Align by answer order; a missed split also counts as an error. Extra
  // claims are reported separately instead of silently inflating accuracy.
  extraClaims += Math.max(0, predicted.length - item.expected.length);
  for (const actual of predicted.slice(item.expected.length)) {
    eligible++;
    if (actual === 'supported') { falseSupport++; predictedSupport++; }
  }
  for (let i = 0; i < item.expected.length; i++) {
    const expected = item.expected[i], actual = predicted[i] ?? 'missing';
    matrix[expected][actual]++;
    if (expected === actual) correct++;
    if (expected === 'supported') actualSupport++;
    else { eligible++; if (actual === 'supported') falseSupport++; }
    if (actual === 'supported') { predictedSupport++; if (expected === 'supported') trueSupport++; }
  }
  if (JSON.stringify(predicted) !== JSON.stringify(item.expected)) failures.push({ id: item.id, category: item.category, expected: item.expected, predicted });
}
const ratio = (a, b) => b ? Number((a / b).toFixed(4)) : null;
console.log(JSON.stringify({
  cases: cases.length, expectedClaims, extraClaims, exactClaimAccuracy: ratio(correct, expectedClaims + extraClaims),
  exactCaseAccuracy: ratio(cases.length - failures.length, cases.length),
  supportedPrecision: ratio(trueSupport, predictedSupport), supportedRecall: ratio(trueSupport, actualSupport),
  supportedFalsePositiveRate: ratio(falseSupport, eligible), falseSupportCount: falseSupport,
  confusionMatrix: matrix, mismatches: failures, elapsedMs: Number((performance.now() - began).toFixed(2)),
}, null, 2));
