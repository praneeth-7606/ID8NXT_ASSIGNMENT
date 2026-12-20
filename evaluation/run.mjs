import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkGrounding, checkGroundingWithNli } from '../src/checker.mjs';
import { loadLocalNli } from '../src/local-nli.mjs';

const { values } = parseArgs({ options: { nli: { type: 'boolean' } } });
const model = values.nli ? await loadLocalNli(fileURLToPath(new URL('../models/nli/', import.meta.url))) : null;
const check = model
  ? (reference, answer) => checkGroundingWithNli(reference, answer, { scorePair: model.scorePair })
  : checkGrounding;

async function evaluate(suite) {
  const cases = JSON.parse(readFileSync(new URL('./' + suite + '.json', import.meta.url), 'utf8'));
  const labels = ['supported', 'unsupported', 'contradicted', 'uncertain'];
  const matrix = Object.fromEntries(labels.map(label => [label, Object.fromEntries([...labels, 'missing'].map(p => [p, 0]))]));
  let expectedClaims = 0, correct = 0, falseSupport = 0, eligible = 0, trueSupport = 0, actualSupport = 0, predictedSupport = 0, extraClaims = 0;
  const failures = [];
  const began = performance.now();
  for (const item of cases) {
    const predicted = (await check(item.reference, item.answer)).claims.map(c => c.verdict);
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
  return {
    suite, mode: model ? 'nli' : 'rules', correct, exactCases: cases.length - failures.length,
    cases: cases.length, expectedClaims, extraClaims, exactClaimAccuracy: ratio(correct, expectedClaims + extraClaims),
    exactCaseAccuracy: ratio(cases.length - failures.length, cases.length),
    supportedPrecision: ratio(trueSupport, predictedSupport), supportedRecall: ratio(trueSupport, actualSupport),
    supportedFalsePositiveRate: ratio(falseSupport, eligible), falseSupportCount: falseSupport,
    confusionMatrix: matrix, mismatches: failures, elapsedMs: Number((performance.now() - began).toFixed(2)),
  };
}

try {
  for (const suite of ['cases', 'review']) {
    const report = await evaluate(suite);
    console.log(JSON.stringify(report, null, 2));
    // Prevent false approvals and regressions on either labelled set.
    if (report.falseSupportCount || report.extraClaims ||
        (suite === 'cases' ? report.correct < 27 : report.mismatches.length)) process.exitCode = 1;
  }
} finally {
  if (model) await model.dispose();
}
