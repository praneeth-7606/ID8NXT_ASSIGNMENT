#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { checkGrounding, checkGroundingWithNli, prepareReference } from './src/checker.mjs';
import { loadLocalNli } from './src/local-nli.mjs';

const help = `Grounded or not - check an answer against a reference document

Usage:
  node cli.mjs --demo
  node cli.mjs --reference policy.txt --answer answer.txt [--required-facts facts.json] [--nli-model ./models/nli] [--strict]
  node cli.mjs --help

Outputs JSON with a verdict, method, reason and reference evidence for each claim.
No arguments runs the three bundled examples. Files must contain UTF-8 text.
--required-facts accepts a JSON array of explicit required facts.
--nli-model uses an optional, already-downloaded local NLI model (see README).

Exit codes: 0 = completed; 1 = --strict found an unverified claim;
            2 = invalid arguments, unreadable file, invalid text or model error.
`;

try {
  const { values } = parseArgs({
    options: {
      reference: { type: 'string' },
      answer: { type: 'string' },
      'required-facts': { type: 'string' },
      'nli-model': { type: 'string' },
      demo: { type: 'boolean', default: false },
      strict: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: false,
  });
  if (values.help) {
    console.log(help);
  } else {
    if (values.demo && (values.reference !== undefined || values.answer !== undefined)) {
      throw new Error('Use --demo or --reference/--answer, not both.');
    }
    let output;
    if (values.demo || (values.reference === undefined && values.answer === undefined)) {
      if (values['required-facts'] !== undefined || values['nli-model'] !== undefined) throw new Error('Required facts and NLI options need --reference and --answer.');
      const base = new URL('./examples/', import.meta.url);
      const cases = JSON.parse(readFileSync(new URL('cases.json', base), 'utf8'));
      const reference = prepareReference(readFileSync(new URL('reference.txt', base), 'utf8'));
      output = cases.map(example => ({
        name: example.name,
        ...reference.check(readFileSync(new URL(example.answerFile, base), 'utf8')),
      }));
    } else {
      if (!values.reference || !values.answer) throw new Error('Both --reference and --answer are required.');
      const reference = readFileSync(values.reference, 'utf8');
      const answer = readFileSync(values.answer, 'utf8');
      const requiredFacts = values['required-facts'] === undefined ? undefined : JSON.parse(readFileSync(values['required-facts'], 'utf8'));
      if (values['nli-model'] !== undefined) {
        const model = await loadLocalNli(values['nli-model']);
        try { output = await checkGroundingWithNli(reference, answer, { scorePair: model.scorePair, requiredFacts }); }
        finally { await model.dispose(); }
      } else output = checkGrounding(reference, answer, { requiredFacts });
    }
    console.log(JSON.stringify(output, null, 2));
    const results = Array.isArray(output) ? output : [output];
    if (values.strict && results.some(result => result.verdict !== 'supported' || result.requirements?.some(item => item.status !== 'present'))) process.exitCode = 1;
  }
} catch (error) {
  console.error(`Error: ${error.message}\nRun node cli.mjs --help for usage.`);
  process.exitCode = 2;
}
