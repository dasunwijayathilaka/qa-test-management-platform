# Bug Reports & Retests

Defects found **during QA of this application** (not hypothetical). All are
fixed and retested; retest evidence is in `test-results.md`.

---

## BUG-01 (fixed) - Seed script generated wrong execution timestamps

- **Severity:** Medium (demo data integrity; would distort time-based metrics)
- **Detected by:** Data verification query after seeding (min/max executed_at)
- **Steps:** `npm run seed`; inspect `executions.executed_at`.
- **Expected:** runs spread across the last 10 days.
- **Actual:** runs dated hundreds/thousands of days in the past.
- **Root cause:** SQL used `$6` (duration_ms) as the "days ago" parameter
  (parameter index mistake after a string replace hack).
- **Fix:** explicit parameters: `now() - ($8::int * interval '1 day')` with the
  correct argument order (`server/db/seed.ts`).
- **Retest:** re-seeded; `min(executed_at)=2026-10-02, max=2026-10-11`
  (within 10 days); dashboard 14-day chart shows the seeded bars.

---

## BUG-02 (fixed) - Production server returned 404 for the SPA (wrong dist path)

- **Severity:** High (application unreachable in production mode)
- **Detected by:** Runtime verification of `npm start` (curl `/` -> 404).
- **Steps:** `npm run build && npm start`; `curl http://127.0.0.1:3001/`.
- **Expected:** 200 `text/html`.
- **Actual:** 404 JSON (`Route not found`).
- **Root cause:** static dir resolved as `__dirname/../client/dist`, which is
  correct when running from `server/` (tsx) but resolves to `dist/client/dist`
  from the compiled `dist/server/` location.
- **Fix:** candidate path resolution - the first existing `client/dist` with an
  `index.html` is used (`server/app.ts`).
- **Retest:** `/`, `/login` (fallback) and `/assets/*.js` all return 200 with
  correct content types in production mode.

---

## BUG-03 (fixed) - Unarchive response omitted `archived_at`

- **Severity:** Low (API inconsistency)
- **Detected by:** automated test CASE-09 (first failing run).
- **Steps:** `POST /api/cases/:id/unarchive`.
- **Expected:** `{data:{id, archived_at:null}}` like the archive endpoint.
- **Actual:** `{data:{id}}` (`archived_at: undefined`).
- **Root cause:** `RETURNING id` only.
- **Fix:** `RETURNING id, archived_at`.
- **Retest:** CASE-09 passes.

---

## BUG-04 (fixed) - Dashboard severity assertion mismatch revealed unclear fixture

- **Severity:** Informational (test-design defect, not product defect)
- **Detected by:** dashboard metrics test.
- **Details:** the fixture's third defect defaulted to severity `major`,
  so `major` counted 2. The product behaved correctly; the expectation was
  wrong. Fixed by giving the defect an explicit `minor` severity and asserting
  all three buckets.

---

## BUG-05 (fixed, test harness) - supertest v7 usage in helpers

- **Severity:** Low (test harness)
- **Details:** supertest v7's `request(app)` returns a method builder; the
  helper assumed a Test object and crashed (`r.set is not a function`),
  causing 53 spurious failures in the first run.
- **Fix:** helper wraps `builder[method](path)` and applies headers per request.
