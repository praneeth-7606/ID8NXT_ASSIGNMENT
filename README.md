# Grounded or not

An evidence-first checker for a customer-support assistant's answer against a
reference policy. It splits an answer into claims and reports which ones are
supported, unsupported, contradicted or uncertain. **Node.js 22+; the default
checker has zero dependencies and runs offline.**

## Browser demo

The static demo uses the same deterministic checker as the CLI in your browser.
No API key, backend, or model download is needed, and input stays on your device.
Build the website using `npm run build` (output in `dist/`). The optional local
NLI mode remains available through the CLI only. GitHub Pages and Vercel can
both publish this static build.

## Quick start

```sh
npm start
npm test
```

The first command runs the three original fictional examples. No installation
or API key is necessary. The second runs the function and CLI tests.

Check your own UTF-8 policy and answer files:

```sh
node cli.mjs --reference examples/reference.txt --answer examples/mixed.txt
```

| Example | Claim | Verdict |
| --- | --- | --- |
| [Supported](examples/supported.txt) | Customers can return unused items within 30 days of delivery. | `supported` |
| [Unsupported](examples/unsupported.txt) | Every purchase includes a lifetime warranty. | `unsupported` |
| [In-between](examples/mixed.txt) | Correct return rule, invented warranty and a $3.50 shipping fee | `partially_supported` |

The [reference policy](examples/reference.txt) specifies that standard shipping
costs $5.50. One claim from the mixed example returns:

```json
{
  "id": 3,
  "text": "Standard shipping costs $3.50.",
  "start": 107,
  "end": 137,
  "verdict": "contradicted",
  "method": "fixed_quantity",
  "reason": "The same fixed policy quantity is $5.5, not $3.5.",
  "evidence": [{
    "text": "Standard shipping costs $5.50.",
    "start": 97,
    "end": 127,
    "relation": "contradicts"
  }]
}
```

Offsets are UTF-16 string indices: `reference.slice(start, end)` exactly
reconstructs the cited text. Claim offsets refer to the answer. If a second
clause inherits a subject, `interpretedText` shows the reconstructed wording;
`text` and its offsets always remain an original substring.

## Design

```mermaid
flowchart TD
    A[Reference policy] --> B[Reusable passage index]
    C[AI answer] --> D[Atomic claim extraction]
    B --> E[Candidate retrieval]
    D --> E
    E --> F[Exact and controlled paraphrase rules]
    E --> G[Quantity, condition and negation rules]
    F --> H[Evidence and conflict resolution]
    G --> H
    H --> I[Claim verdicts]
    H -. Related but unresolved .-> J[Optional local NLI]
    J --> I
```

1. **Extract.** Split sentences, bullets, independent clauses and unambiguous
   shared subjects; retain condition/negation scope and original source spans.
   Keep recognized heading restrictions, wrapped conditions and adjacent
   exceptions with their claims. Exclude explicitly labelled incorrect examples.
2. **Retrieve.** Build exact/canonical maps and an inverted term index once per
   reference. Candidate ranking uses token-set Dice overlap, with narrow
   search-only aliases. Related evidence has a threshold of 0.25 and a display
   limit of two passages. All indexed candidates are considered by the rules so
   the display limit cannot hide direct conflicting evidence.
3. **Verify.** Support complete normalized matches and controlled paraphrases
   (e.g. postage is complimentary → shipping is free). Detect opposite negation,
   unequal fixed prices, durations, simple dates or counts with comparable scope,
   omitted or changed conditions, removed eligibility restrictions, stronger
   modal/quantifier claims and certain changed deadlines. Normalize Unicode decimal
   digits and preserve comparison operators. Generic word matches
   never prove grounding. Incompatible units and ambiguous bounds can abstain.
4. **Resolve.** Opposing evidence wins over mere overlap; support plus direct
   contradiction becomes `uncertain`. Each output states the method and cites
   the original text. The optional local model can refine unresolved related
   claims, but cannot override deterministic decisions or guarded differences.

| Label | Meaning |
| --- | --- |
| `supported` | Evidence establishes the claim under the implemented rules (or the optional model predicts entailment). |
| `unsupported` | No sufficient evidence, or an explicit missing scope or unsupported strengthening. |
| `contradicted` | Comparable fixed facts disagree, or a statement is directly negated (or the optional model predicts contradiction). |
| `uncertain` | Related evidence cannot settle the full claim, evidence conflicts, or the input is a question. |

The overall verdict is `supported` when all claims are supported,
`partially_supported` when some are supported, the shared label if every claim
has the same other label, or `needs_review` for the remaining combinations.
`--strict` exits 1 for any unverified claim or required fact; normal completed
checks exit 0. Usage/input/model errors exit 2 and write to stderr.

## Reuse and completeness

```js
import { prepareReference } from './src/checker.mjs';

const policy = prepareReference('Shipping is free. A receipt is required for returns.');
console.log(policy.check('Postage is complimentary.', {
  requiredFacts: ['Shipping is free.', 'A receipt is required for returns.'],
}));
```

This checks one policy repeatedly without rebuilding its index. `checkGrounding`
is the simpler two-argument function for a one-off check.

The optional explicit checklist flags missing facts:

```sh
node cli.mjs --reference examples/reference.txt --answer examples/mixed.txt --required-facts examples/required-facts.json --strict
```

It checks that each requested fact is established by the policy first, then by a
grounded answer claim. Statuses: `present`, `missing`, `contradicted`,
`unverified`, `unverified_requirement`. No question is supplied in the original
brief, so the checker does not assume every policy sentence must be mentioned.
Completeness is reported separately from claim-level grounding.

## Optional: local model verification

For more complex paraphrases, an opt-in natural language inference (NLI) adapter
pairs the retrieved passage (premise) with the answer claim (hypothesis). It
reads the three-class model's logits and label mapping, uses a conservative 0.95
softmax threshold, and abstains otherwise. Conditions and changed critical
tokens (numbers, units, negation, modality, etc.) are excluded from fallback.
The model does not receive unrelated claims and cannot generate citations.

Setup needs internet once; normal inference uses only local files. The core
commands above never require this runtime or download.

```sh
npm install --no-save --package-lock=false @huggingface/transformers@3.8.1
npm run setup:nli
npm run test:nli
npm run evaluate -- --nli
node cli.mjs --reference examples/reference.txt --answer examples/mixed.txt --nli-model models/nli
```

The setup fetches the pinned quantized [DeBERTa NLI model](https://huggingface.co/Xenova/nli-deberta-v3-xsmall/tree/2a4f614a701367a02d51389039afc998faeda637)
and tokenizer into gitignored `models/nli/` (roughly 100 MB). See the
[Transformers.js documentation](https://huggingface.co/docs/transformers.js/en/custom_usage)
for local model loading. The optional smoke test checks real premise/hypothesis
inference; unit tests verify the fallback and guards using a controlled scorer.
Model scores are not calibrated probabilities of truth.

## Evaluation and efficiency

```sh
npm run evaluate
npm run benchmark
```

The separate [hand-labelled evaluation](evaluation/cases.json) has 32 scenarios
and 34 expected claims. It was written before the hybrid upgrade, then run
against both versions. It is a small authored development challenge, not an
external or held-out accuracy benchmark.

| Metric | Initial exact-match checker | Hybrid checker (model off) |
| --- | ---: | ---: |
| Exact four-way claim verdict accuracy | 23.5% (8/34) | 79.4% (27/34) |
| Supported recall | 33.3% (4/12) | 83.3% (10/12) |
| Supported precision | 100% (4/4) | 100% (10/10) |
| False supported verdicts | 0 | 0 |

The evaluation command prints all mismatches and the confusion matrix, including
abstentions and missed splits. The benchmark compares rebuilding the reference
with reusing an index for 32 answers on 400 assertions and verifies identical
results. See [VALIDATION.md](VALIDATION.md) for observed timings and test results.

The second [review suite](evaluation/review.json) contains 20 further scenarios
and 22 expected claims. Before the context-aware changes, 8/20 scenarios matched
and six unsupported claims were incorrectly approved. After the changes all
20 scenarios matched, with zero false approvals. These are regression cases
used to guide the fixes. The original development set still scores 27/34.
Both evaluations run in CI, with the optional NLI evaluation in a separate job.

## Where it gets things wrong

- Controlled paraphrases are deliberately narrow. Multi-hop inference, pronoun
  resolution, tables, unrecognized headings and distant or nested exceptions remain
  unresolved. An apparently matching passage can still lose context.
- Numeric comparison is scoped to comparable fixed quantities, dates and simple counts.
  It avoids guessing unit conversions, interpreting every range as a fixed
  value, or turning a tighter SLA into a contradiction.
- Clause splitting and eligibility/condition recognition are heuristics in
  English; complex coordination, passive roles or policy exceptions can be
  ambiguous. Search-only aliases do not prove synonym equivalence.
- The optional model can still make confident errors and has limited retrieval
  context; it needs separate model evaluation before production use.

**One thing I would change next:** build a reviewer-labelled policy corpus with
adversarial paraphrases, cross-sentence exceptions and multi-document conflicts.
Evaluate the rule-only and optional NLI modes separately, especially false
supported claims, before calibrating the model threshold. This is preferable to
claiming production accuracy from a small authored sample.

## Codex use and repository contents

Built using Codex from the supplied brief. The initial conservative checker was
reviewed with additional difficult examples, then upgraded to address concrete
failures while retaining a dependency-free default. No credentials, subscription
codes, customer data, employer code or model weights are committed.

```text
cli.mjs            CLI and example runner
src/               Claim extraction, index, rules and optional local model
examples/          Fictional policy, three answer fixtures, required facts
test/              Core and subprocess integration tests
evaluation/        Labelled cases, metrics, benchmark and opt-in model smoke test
web/               Static browser demo
scripts/           Dependency-free static build
.github/workflows/ Automated cross-platform checks
```
