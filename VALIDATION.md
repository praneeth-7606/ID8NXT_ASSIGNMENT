# Local validation

Checked on 20 December 2026 using Windows, Node.js v24.19.0 and npm 11.0.0.

| Check | Observed result |
| --- | --- |
| `npm test` / `npm run test:coverage` | 44 passed, 0 failed, 0 skipped |
| Application code coverage with model off | 95.11% lines, 92.75% branches, 95.95% functions (real model loader excluded from normal execution) |
| Core checker and claim splitter | 100% line coverage in each file |
| `npm start` | Supported, unsupported and partially supported examples |
| Mixed CLI answer with required facts and strict mode | 1 supported, 1 unsupported, 1 contradicted; missing receipt requirement; exit 1 |
| `npm run evaluate` | 27/34 exact claim verdicts; 10/12 supported claims found; 0 false supported claims |
| `npm run benchmark` | 400 passages, 32 answers; 273.8 ms rebuilding per answer vs 20.44 ms index creation + 12.68 ms checking with reuse; identical results |
| CLI error behavior | Invalid/missing input and absent local model path exit 2; paths with spaces work |
| Evidence spans | Tests reconstruct original cited passages, including reconstructed shared subjects |
| Optional NLI unit/integration path | Controlled scorer tests verify threshold, guard decisions, label mapping and citations. Real model requires optional setup. |

The development evaluation is intentionally small and authored for this task. It
compares the initial checker and upgraded checker on identical labels, but is
not a claim of production or held-out accuracy. Its 7 mismatches are printed by
the evaluation command, including ambiguous bounds, multi-sentence inference,
unrecognized paraphrases and different units. Coverage counts executed code and
is not a substitute for measuring grounding quality. Timings are one observed
synthetic run and depend on hardware and term distribution.

The repository's GitHub Actions suite runs the core on Windows and Linux with
Node.js 22 and 24, with a separate Linux job downloading a pinned model and
running real local NLI smoke inference. See the Actions tab for the latest
remote execution status; the local tests did not download model weights.
