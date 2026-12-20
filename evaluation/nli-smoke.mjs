import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { loadLocalNli } from '../src/local-nli.mjs';
import { checkGroundingWithNli } from '../src/checker.mjs';

const model = await loadLocalNli(fileURLToPath(new URL('../models/nli/', import.meta.url)));
try {
  const entailment = await model.scorePair('The shop is closed.', 'The shop is closed.');
  const contradiction = await model.scorePair('The shop is closed.', 'The shop is open.');
  assert.equal(entailment?.label, 'entailment');
  assert.equal(contradiction?.label, 'contradiction');
  const checked = await checkGroundingWithNli('The delivery was delayed.', 'The delivery arrived late.', { scorePair: model.scorePair });
  assert.equal(checked.claims.length, 1);
  // A calibrated abstention is allowed; the model need not exceed 0.95.
  assert.ok(['supported', 'uncertain'].includes(checked.verdict));
  console.log(JSON.stringify({ entailment, contradiction, integratedCheck: checked }, null, 2));
} finally { await model.dispose(); }
