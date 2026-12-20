# Local validation

Checked on 20 December 2026 using Windows, Node.js v24.19.0 and npm 11.0.0.

| Check | Observed result |
| --- | --- |
| `npm test` | 31 passed, 0 failed, 0 skipped |
| `npm run test:coverage` | 31 passed; 100% line/function coverage, 96.15% branch coverage across application files |
| `node cli.mjs --demo` | Supported, unsupported and partially supported results, respectively |
| Mixed fixture via file arguments and `--strict` | Valid JSON; 1 supported, 1 unsupported, 1 uncertain; exit code 1 |
| Missing/empty files and invalid arguments | Clear stderr error, empty stdout, exit code 2 |
| Demo invoked from a different working directory | Bundled examples loaded successfully |
| Paths containing spaces | Files loaded successfully |
| Evidence offsets | Tests reconstructed every cited passage from its original reference |
| Numbered-list markers with no claims; questions | Empty claim lists rejected; questions do not establish support or contradiction |

These tests validate the implemented behavior and selected regression cases.
Coverage measures executed code, not semantic accuracy on arbitrary policies.
The examples are small authored fixtures, not an independent accuracy benchmark.

The repository also includes a GitHub Actions matrix for Node 22/24 on Linux
and Windows. Its results are recorded separately in the repository's Actions tab.
