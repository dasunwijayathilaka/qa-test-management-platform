# Test Plan - QA Test Management Platform

## Objective

Verify that the application's core workflows, business rules, security controls
and data-integrity guarantees behave correctly against a real PostgreSQL
database, and that the metrics shown to users are accurate.

## Scope

In scope (automated):
- Authentication: login/logout/session/expiry/deactivation, rate limiting
- Authorization: role matrix (admin / qa_lead / tester) on every protected route
- CRUD: projects, modules, categories, test cases, defects, users
- Workflow: execution recording, defect lifecycle transitions, linking/unlinking
- Integrity: no orphan links, fail-only links, same-project links, delete rules,
  DB trigger and CHECK backstops, concurrency (defect key allocation)
- Validation: enums, lengths, UUIDs, pagination bounds, malformed JSON, oversize
  bodies, mass assignment, SQL-injection style input
- Metrics: exact dashboard numbers for a controlled fixture
- Security: headers, CORS allowlist, CSRF rules, error shape, no secret leakage

Out of scope / manual or blocked:
- Full journey E2E in CI (Playwright covers UI login + page render; see
  Known Issues for the environment constraint)
- Load and stress testing

## Test approach

- Framework: Vitest (serial execution, single worker) + Supertest against the
  app's `createApp()` instance.
- Database: dedicated `qa01_testmgmt_test` schema, dropped and recreated, then
  migrated before each full run (global setup). Synthetic data only.
- Every request goes through the real Express stack (validation, security
  middleware, error handler), not isolated units.
- Test isolation: unique emails/projects per test; metrics tests scope all
  assertions to a freshly created project.

## Entry / exit criteria

Entry: migrations apply cleanly; `npm run typecheck` passes.
Exit: all automated tests pass; no open blocking defects; security checklist in
`security.md` reviewed.

## Test environment

- Node.js 24.21.0, npm 11.19.0
- PostgreSQL 16.15 (user-space cluster, 127.0.0.1:55432)
- vitest 5.0.3, supertest 7.3.1
- Verification date: 2026-10-12

## Risk-based focus areas

1. Relationship integrity between executions and defects (business-critical)
2. Dashboard metric correctness (drives QA decisions)
3. Authorization boundaries (data confidentiality)
4. Session handling and CSRF (account safety)
