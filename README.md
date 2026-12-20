# Grounded or not

A small checker for a support assistant's answer against a reference policy.
It returns a verdict, explanation and source evidence for each sentence or simple
independent clause. Runs locally with **Node.js 22 or newer**. No packages,
API keys, network requests or paid services are needed.

## Run in one command

After cloning this repository, run from its root:

```sh
npm start
```

This prints JSON for the three original cases: supported, unsupported and
in-between. No `npm install` step is needed.

Check your own UTF-8 text files:

```sh
node cli.mjs --reference examples/reference.txt --answer examples/mixed.txt
```

Run the tests:

```sh
npm test
```

Or use the function directly:

```js
import { checkGrounding } from './src/checker.mjs';

const result = checkGrounding(
  'Shipping is free. Refunds are not processed on weekends.',
  'Shipping is free. Refunds are processed on weekends.',
);
console.log(result);
```

## Example verdicts

All three cases use [the same fictional policy](examples/reference.txt).

| Case | Answer contains | Overall result |
| --- | --- | --- |
| [Supported](examples/supported.txt) | The 30-day unused-item return rule and receipt requirement | `supported` |
| [Unsupported](examples/unsupported.txt) | An invented lifetime warranty and loyalty benefit | `unsupported` |
| [In-between](examples/mixed.txt) | The correct return rule, an invented warranty and an incorrect shipping amount | `partially_supported` |

For example, the mixed answer produces these claim verdicts:

| Claim | Verdict | Evidence |
| --- | --- | --- |
| Customers can return unused items within 30 days of delivery. | `supported` | The complete return rule |
| Every purchase includes a lifetime warranty. | `unsupported` | None found |
| Standard shipping costs $3.50. | `uncertain` | Policy says $5.50; similarity alone cannot establish the claim |

The actual JSON also includes the exact source text and `start`/`end` offsets.
Offsets are JavaScript UTF-16 string indices: `reference.slice(start, end)`
reconstructs the cited passage. Claim offsets refer to the answer.

## What the labels mean

| Claim verdict | Meaning |
| --- | --- |
| `supported` | A complete normalized reference passage matches the claim. |
| `contradicted` | An otherwise identical statement has the opposite explicit negation. This detection is intentionally narrow. |
| `uncertain` | Related wording exists, but this baseline cannot establish the whole claim; also used when the reference directly conflicts with itself. |
| `unsupported` | No sufficiently related passage was found. This means ungrounded in this reference, not necessarily false in the world. |

Overall results are `supported` if every claim is supported,
`partially_supported` if some but not all are supported, the shared claim label
if all claims have that label, and `needs_review` for other mixtures.

By default, a completed check exits `0` even when an answer is ungrounded.
Use `--strict` to exit `1` unless every claim is supported. Input/usage errors
exit `2`, write a short message to stderr and leave stdout empty.
`node cli.mjs --help` lists the options.

## How it works and why

1. Split text at newlines, semicolons and sentence boundaries. Split simple
   coordinated clauses with an explicit subject and verb, retaining conditions
   together. This is a heuristic, not full grammatical claim extraction.
2. Normalize case, Unicode, whitespace and a small set of negative contractions.
   Preserve word order, quantities, modals, negation, units and conditions.
3. Accept complete normalized matches of assertions; questions do not establish
   support. Detect narrow direct negations. If both
   exist, report a reference conflict rather than choosing a convenient sentence.
4. Rank related passages using token-set Dice overlap. A score of at least 0.25
   retrieves up to two passages for review. This threshold is a transparent
   heuristic, not a calibrated probability, and **never grants support**.

This favors visible evidence and predictable behavior over broad paraphrase
coverage. It is a deterministic baseline for the take-home, not a general
hallucination detector. There is no accuracy claim based on these small examples.

## Tests and scope

Tests cover the three original fixtures plus changed amounts/deadlines/units,
dropped restrictions, added guarantees, modal changes, direct negation,
conflicting references, quantified negation, paraphrases, reversed roles,
off-topic answers, clause boundaries, Unicode evidence offsets and bad inputs.
CLI integration tests launch real subprocesses to check file loading, JSON,
strict exit codes, help, missing files and paths with spaces. GitHub Actions
runs the suite on Linux and Windows with Node 22 and 24.
See [the local validation record](VALIDATION.md) for observed results.

The optional omission detector is deliberately skipped: without the customer's
question or an explicit list of required facts, treating every reference sentence
as mandatory would produce misleading warnings. Narrow contradiction and
off-topic examples are covered in tests.

## Where it gets things wrong

- Valid paraphrases are often `uncertain` or even `unsupported`. For example,
  "Postage is complimentary" is not recognized as "Shipping is free."
- Sentence/clause splitting can miss compound claims. Pronouns, tables, headings
  and conditions spanning multiple sentences are not resolved. A matching quote
  inside an exception section could be misread without that broader context.
- Numeric changes are left `uncertain`, even when a person would call them wrong.
  Different bounds are not always contradictions ("within 3 days" can also satisfy
  "within 7 days"), so number mismatch alone is insufficient.
- Exact matching assumes the provided reference is authoritative. It checks
  grounding, not whether the reference itself is true or up to date.

**One thing I would change:** add an evidence-constrained entailment model for
paraphrases, keeping quoted evidence and an abstention option. Before trusting it,
I would evaluate it on a separate hand-labelled set of valid paraphrases, dropped
conditions, contradictions and genuinely unrelated claims, prioritizing the rate
of unsupported claims incorrectly marked supported.

## Codex use

Built with Codex from the supplied brief. Codex implemented the checker, examples,
tests and documentation, and ran the checks in the development environment.
The implementation keeps the core small and avoids an API dependency so a
reviewer can reproduce it immediately. No subscription codes, credentials,
customer data or employer code are included.

## Files

```text
cli.mjs                File-based CLI and bundled demo
src/checker.mjs        Claim splitting, matching and evidence
examples/              Fictional policy, three answers and expected verdicts
test/                  Function and CLI integration tests
.github/workflows/     Cross-platform automated checks
```
