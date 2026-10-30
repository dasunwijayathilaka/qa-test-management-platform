# Test Results - QA Test Management Platform

## Run 2026-10-12 (final verification)

- Command: `npm test` (vitest run; serial, single worker)
- Environment: Node 24.21.0, PostgreSQL 16.15, vitest 5.0.3, supertest 7.3.1
- Test database: `qa01_testmgmt_test` (schema recreated + migrations applied by global setup)
- Executed at: 2026-10-12 07:57 UTC

### Outcome

| Metric | Value |
| --- | --- |
| Test files | 7 (7 passed, 0 failed) |
| Automated tests | 68 passed, 0 failed, 0 not run |
| Duration | ~11s |

Per-file results:

| File | Result |
| --- | --- |
| auth.test.ts | 11 passed, 0 failed |
| cases.test.ts | 12 passed, 0 failed |
| dashboard.test.ts | 5 passed, 0 failed |
| defects.test.ts | 8 passed, 0 failed |
| executions.test.ts | 9 passed, 0 failed |
| projects.test.ts | 11 passed, 0 failed |
| security.test.ts | 12 passed, 0 failed |
| **Total** | **68 passed, 0 failed** |

## Build & type checks (same session)

| Check | Command | Result |
| --- | --- | --- |
| Server + client typecheck | `npm run typecheck` | Passed (exit 0) |
| Production build | `npm run build` | Passed (exit 0): server compiled to dist/, client bundle 325.97 kB (gzip 96.23 kB) |
| Dependency audit | `npm audit` | 0 vulnerabilities (all + production-only) |

## Runtime verification (production mode, real HTTP + real browser)

| Check | Method | Result |
| --- | --- | --- |
| Server serves SPA | curl / | 200 text/html with app title |
| Static assets | curl /assets/*.js | 200 text/javascript |
| SPA fallback | curl /login | 200 index.html |
| Login via API | curl POST /api/auth/login | 201 + session cookie |
| Dashboard via API | curl GET /api/dashboard | 200 with correct seeded metrics |
| Create test case via API | curl POST /api/projects/:id/cases | 201 with persisted row |
| Unauthorized access | curl GET /api/projects (no cookie) | 401 |
| Logout revokes session | curl POST /logout then GET /me | 200 then 401 |
| UI login journey | Playwright: fill /login form, submit | Landed on dashboard ("login through UI succeeded") |
| Page rendering | Playwright screenshots of /, /projects, /defects, /users | Rendered with data; zero console errors, zero page errors, zero failed requests (see docs/screenshots/) |

## Notes

- Earlier runs in the same session found 3 product defects and 2 test-harness
  defects; all were fixed and are documented in `bug-reports.md`. The final
  run above is green.
- A test case is only "Passed" when this file records an executed run; the
  suite itself was executed at the time stated in this document.
