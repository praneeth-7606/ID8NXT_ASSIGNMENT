#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { checkGrounding } from './src/checker.mjs';

const help = `Grounded or not - check an answer against a reference document

Usage:
  node cli.mjs --demo
  node cli.mjs --reference policy.txt --answer answer.txt [--strict]
  node cli.mjs --help

Outputs JSON with a verdict, reason and reference evidence for each claim.
No arguments runs the three bundled examples. Files must contain UTF-8 text.

Exit codes: 0 = completed; 1 = --strict found an unverified claim;
            2 = invalid arguments, unreadable file or invalid text.
`;

try {
  const { values } = parseArgs({
    options: {
      reference: { type: 'string' },
      answer: { type: 'string' },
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
      const base = new URL('./examples/', import.meta.url);
      const cases = JSON.parse(readFileSync(new URL('cases.json', base), 'utf8'));
      const reference = readFileSync(new URL('reference.txt', base), 'utf8');
      output = cases.map(example => ({
        name: example.name,
        ...checkGrounding(reference, readFileSync(new URL(example.answerFile, base), 'utf8')),
      }));
    } else {
      if (!values.reference || !values.answer) throw new Error('Both --reference and --answer are required.');
      output = checkGrounding(readFileSync(values.reference, 'utf8'), readFileSync(values.answer, 'utf8'));
    }
    console.log(JSON.stringify(output, null, 2));
    const results = Array.isArray(output) ? output : [output];
    if (values.strict && results.some(result => result.verdict !== 'supported')) process.exitCode = 1;
  }
} catch (error) {
  console.error(`Error: ${error.message}\nRun node cli.mjs --help for usage.`);
  process.exitCode = 2;
}
