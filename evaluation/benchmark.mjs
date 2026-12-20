import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { checkGrounding, prepareReference } from '../src/checker.mjs';

// A repeatable synthetic workload: 400 policy assertions, 32 queries for
// distinct product IDs, half exact and half incorrect fixed prices.
const size = 400;
const reference = Array.from({ length: size }, (_, i) => `Plan ${i + 1000} costs $${i + 20}.`).join('\n');
const answers = Array.from({ length: 32 }, (_, i) => `Plan ${i * 11 + 1000} costs $${i * 11 + 20 + i % 2}.`);
const measure = operation => { const start = performance.now(); const results = answers.map(operation); return { ms: performance.now() - start, results }; };
const indexStart = performance.now();
const prepared = prepareReference(reference);
const indexMs = performance.now() - indexStart;
prepared.check(answers[0]); // warm-up
checkGrounding(reference, answers[0]);
const cold = measure(answer => checkGrounding(reference, answer));
const warm = measure(answer => prepared.check(answer));
assert.deepEqual(warm.results, cold.results);
assert.ok(warm.results.every((result, i) => result.verdict === (i % 2 ? 'contradicted' : 'supported')));
console.log(JSON.stringify({ passages: size, answers: answers.length, referenceIndexMs: Number(indexMs.toFixed(2)), rebuildPerAnswerMs: Number(cold.ms.toFixed(2)), reusedIndexMs: Number(warm.ms.toFixed(2)), resultsIdentical: true, note: 'Synthetic workload; timings vary by machine.' }, null, 2));
