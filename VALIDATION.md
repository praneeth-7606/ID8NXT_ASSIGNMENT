# Local validation

Checked on 21 December 2026 using Windows, Node.js v24.19.0 and npm.

| Check | Observed result |
| --- | --- |
| `npm test` / `npm run test:coverage` | 57 passed, 0 failed, 0 skipped |
| Application code coverage with model off | 95.33% lines, 93.82% branches, 95.24% functions (real model loader excluded from normal execution) |
| `npm run evaluate` original cases | 27/34 exact claim verdicts; 10/12 supported claims found; 0 false supported claims |
| `npm run evaluate` review cases | 22/22 exact claim verdicts, 20/20 exact scenarios, 0 false supported claims |
| Strict CLI regression | All six formerly false approvals return exit 1 and preserve original evidence spans |
| Model guards | Mock scorer never invoked for the six formerly false approvals |
| `npm run benchmark` | 400 passages, 32 answers; 205.51 ms rebuilding per answer vs 15.78 ms index creation + 13.64 ms checking with reuse; identical results |

The two authored development suites are deliberately small. The review cases
guided the fixes and are not a held-out quality benchmark. Original mismatches
include ambiguous bounds, multi-sentence inference, unrecognized paraphrases
and different units. Code coverage measures execution, not grounding quality.
Timings are one synthetic run and depend on hardware and term distribution.

The GitHub Actions suite runs the core on Windows and Linux with Node.js 22
and 24, with a separate Linux job downloading the pinned model and running
real local NLI smoke inference and both evaluation sets. See the Actions tab
for current execution status. Local tests did not download model weights.
