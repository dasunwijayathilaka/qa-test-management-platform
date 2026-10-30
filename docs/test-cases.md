# Test Cases - QA Test Management Platform

All listed cases are automated and executed by `npm test`.
Status legend: P = Passed, F = Failed, N/R = Not Run.
"Run" refers to the recorded execution in `docs/test-results.md`.

| ID | Objective | Preconditions | Steps / request | Expected | Status | File |
| --- | --- | --- | --- | --- | --- | --- |
| AUTH-01 | Valid login sets session cookie | Active user | POST /api/auth/login with correct credentials | 201, HttpOnly+SameSite=Lax cookie, no hash in body | P | auth.test.ts |
| AUTH-02 | Invalid password rejected generically | Active user | POST /api/auth/login wrong password | 401 "Invalid email or password" | P | auth.test.ts |
| AUTH-03 | Unknown account indistinguishable | none | POST /api/auth/login unknown email | 401 same message (no enumeration) | P | auth.test.ts |
| AUTH-04 | Login payload validated | none | email="not-an-email", password="" | 400 + field details | P | auth.test.ts |
| AUTH-05 | /me requires session | no cookie | GET /api/auth/me | 401 | P | auth.test.ts |
| AUTH-06 | Logout revokes session | logged in | POST /logout then GET /me | 200 then 401 | P | auth.test.ts |
| AUTH-07 | Expired session rejected | session expired in DB | GET /me | 401 | P | auth.test.ts |
| AUTH-08 | Deactivation revokes sessions | admin + victim session | PATCH /users/:id {isActive:false} | victim /me -> 401 | P | auth.test.ts |
| AUTH-09 | CSRF header required | valid user | POST /login without X-Requested-With | 403 | P | auth.test.ts |
| AUTH-10 | Cross-origin mutation blocked | logged in | POST /projects with Origin: evil | 403 | P | auth.test.ts |
| AUTH-11 | Login rate limiting | low-limit app instance | 4 bad logins | 429 rate_limited | P | auth.test.ts |
| PROJ-01 | Project CRUD happy path | qa_lead | create/read/patch/list | 201/200 with data | P | projects.test.ts |
| PROJ-02 | Invalid key format rejected | qa_lead | key "bad key!" | 400 with path details | P | projects.test.ts |
| PROJ-03 | Duplicate key conflict | qa_lead | same key twice | 409 | P | projects.test.ts |
| PROJ-04 | Tester cannot create projects | tester session | POST /projects | 403 | P | projects.test.ts |
| PROJ-05 | Unauthenticated listing blocked | none | GET /projects | 401 | P | projects.test.ts |
| PROJ-06 | Deletion blocked while data exists | project with a case | DELETE /projects/:id | 409 + counts; project intact | P | projects.test.ts |
| PROJ-07 | Empty project deletes + cascades | empty project + module | DELETE /projects/:id | 200; modules gone | P | projects.test.ts |
| PROJ-08 | Non-admin cannot delete | qa_lead | DELETE /projects/:id | 403 | P | projects.test.ts |
| PROJ-09 | Module delete detaches cases | case with module | DELETE module | 200; case module_id NULL | P | projects.test.ts |
| PROJ-10 | Cross-project taxonomy rejected | modules in 2 projects | PATCH case moduleId from other project | 409 | P | projects.test.ts |
| PROJ-11 | Unknown project 404 | none | GET /projects/<nil-uuid> | 404 | P | projects.test.ts |
| CASE-01 | Create with defaults | tester | POST case | defaults applied, archived_at null | P | cases.test.ts |
| CASE-02 | Short title rejected | tester | title "ab" | 400 | P | cases.test.ts |
| CASE-03 | Invalid priority enum rejected | tester | priority "urgent" | 400 | P | cases.test.ts |
| CASE-04 | Orphan project rejected | tester | POST case to missing project | 404 | P | cases.test.ts |
| CASE-05 | Mass assignment ignored | tester | extra fields project_id/archived_at | fields unchanged | P | cases.test.ts |
| CASE-06 | Filters + pagination | 3 seeded cases | priority/search/page requests | correct totals/pages | P | cases.test.ts |
| CASE-07 | pageSize bounds enforced | tester | pageSize=9999 | 400 | P | cases.test.ts |
| CASE-08 | SQL-injection style search safe | seeded case | query=' OR 1=1; DROP TABLE users; -- | 200, 0 results, table intact | P | cases.test.ts |
| CASE-09 | Archive hides, restore returns | qa_lead | archive/unarchive + list checks | archived list vs active list correct | P | cases.test.ts |
| CASE-10 | Tester cannot archive/delete | tester | archive/delete case | 403 | P | cases.test.ts |
| CASE-11 | Delete allowed without history | qa_lead | DELETE fresh case | 200 then 404 | P | cases.test.ts |
| CASE-12 | Archived case immutable | archived case | PATCH case | 409 | P | cases.test.ts |
| EXEC-01 | Execution history recorded | tester+case | two runs (fail, pass) | both kept, newest first, executor recorded | P | executions.test.ts |
| EXEC-02 | History immutable | one run | PATCH/DELETE /executions/:id | 404 (no route) | P | executions.test.ts |
| EXEC-03 | Execution input validated | tester+case | status "maybe", durationMs -5 | 400 | P | executions.test.ts |
| EXEC-04 | Archived case cannot run | archived case | POST execution | 409 | P | executions.test.ts |
| EXEC-05 | Fail-only defect linking | lead, defect, pass+fail runs | link to pass -> 409; link to fail -> 201; duplicate -> 409 | P | executions.test.ts |
| EXEC-06 | Cross-project linking blocked | defect in other project | POST link | 409 | P | executions.test.ts |
| EXEC-07 | DB trigger backstop | direct SQL | INSERT link for pass execution via SQL | raises DB error (P0001) | P | executions.test.ts |
| EXEC-08 | Unlink is lead-only | tester + lead | tester DELETE link -> 403; lead -> 200 | P | executions.test.ts |
| EXEC-09 | Case with history cannot be deleted | executed case | DELETE case | 409 | P | executions.test.ts |
| DEF-01 | Per-project sequential keys | qa_lead | create 2 defects; another project 1 | keys 1,2 and 1 | P | defects.test.ts |
| DEF-02 | Concurrent key uniqueness | qa_lead | 6 parallel creations | 6 distinct sequential keys | P | defects.test.ts |
| DEF-03 | Lifecycle transitions enforced | defect | open->in_progress->resolved->closed ok; closed->in_progress -> 409 with allowed list; reopen clears resolved_at | P | defects.test.ts |
| DEF-04 | Status/resolved_at CHECK | defect | SQL UPDATE status='resolved' without resolved_at | 23514 rejected | P | defects.test.ts |
| DEF-05 | Assignee validation | lead+inactive user | PATCH assignedTo unknown -> 409; inactive -> 409 | P | defects.test.ts |
| DEF-06 | Tester cannot update defects | tester | PATCH defect | 403 (reporting allowed) | P | defects.test.ts |
| DEF-07 | Linked defect not deletable | linked defect | DELETE -> 409 with linkCount; unlink then delete -> 200 | P | defects.test.ts |
| DEF-08 | Status/severity filters | seeded defects | query params | correct totals | P | defects.test.ts |
| DASH-01 | Exact metrics for fixture | 5 cases (pass/fail/blocked/none/regressed), 3 defects | GET /dashboard?projectId | totals/rates/byModule/severity/day all exact | P | dashboard.test.ts |
| DASH-02 | Empty project zero-safety | empty project | GET /dashboard?projectId | zeros, no NaN | P | dashboard.test.ts |
| DASH-03 | Aggregate mode | seeded data | GET /dashboard | all-project totals >= fixture | P | dashboard.test.ts |
| DASH-04 | Dashboard requires auth | none | GET /dashboard | 401 | P | dashboard.test.ts |
| DASH-05 | projectId validated | tester | projectId=not-a-uuid | 400 | P | dashboard.test.ts |
| SEC-01 | Security headers present | none | GET /api/health | CSP, no x-powered-by, referrer-policy | P | security.test.ts |
| SEC-02 | Unknown route JSON 404 | none | GET /api/<none> | 404 envelope, no stack | P | security.test.ts |
| SEC-03 | Malformed JSON handled | none | POST body '{"email": ' | 400, no internals leaked | P | security.test.ts |
| SEC-04 | Oversized payload rejected | none | 200KB body | 413 payload_too_large | P | security.test.ts |
| SEC-05 | CORS allowlist enforced | none | Origin evil -> no CORS header; app origin -> header+credentials | P | security.test.ts |
| SEC-06 | All namespaces require auth | none | GET protected routes | 401 each | P | security.test.ts |
| SEC-07 | Unauthenticated mutation blocked | none | POST /projects | 401 | P | security.test.ts |
| SEC-08 | IDOR on user admin blocked | tester | PATCH admin user role | 403 | P | security.test.ts |
| SEC-09 | UUID param validation | tester | /api/cases/not-a-uuid | 400 | P | security.test.ts |
| SEC-10 | No hash leakage in listings | admin | GET /users | no password_hash/scrypt strings | P | security.test.ts |
| SEC-11 | Role-gated project mutation | tester | PATCH project | 403 | P | security.test.ts |
| E2E-01 | UI login journey | running app, headless Chromium | open /login, fill credentials, submit | lands on dashboard | P | scripts/shoot.mjs run |
| E2E-02 | Pages render without console errors | authenticated browser | /, /projects, /defects, /users | screenshots captured; no console/page errors | P | scripts/shoot.mjs run |

Manual verification procedure (not automated): responsive behaviour at 375px
width and keyboard-only navigation - open the app, press Tab through the
dashboard; verify the sidebar collapses below 820px. See screenshots for
desktop rendering evidence.
