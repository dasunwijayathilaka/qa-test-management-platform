# API Documentation

Base URL: `/api`. All responses are JSON.

Envelope:
- Success: `{ "data": <payload>, "meta"?: { page, pageSize, total, totalPages } }`
- Error: `{ "error": { "code": "bad_request|unauthorized|forbidden|not_found|conflict|rate_limited|payload_too_large|internal_error", "message": string, "details"?: [{path,message}] } }`

Conventions:
- Mutating requests (POST/PATCH/PUT/DELETE) must send `X-Requested-With: XMLHttpRequest`
  and, from a browser, an `Origin` matching the request host (CSRF defence).
- Session cookie `qa_session` (httpOnly, SameSite=Lax) is set by `/auth/login`.
- Ids are UUIDs; invalid UUIDs return 400.

## Auth & users

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | /api/auth/login | none | body `{email,password}` -> 201 + cookie; 401 on bad credentials; rate-limited (10/15min per IP+email) |
| POST | /api/auth/login missing header | none | 403 (CSRF rule) |
| POST | /api/auth/logout | cookie | idempotent; revokes session |
| GET | /api/auth/me | session | current user or 401 |
| GET | /api/auth/users | session | list id/email/displayName/role/isActive |
| POST | /api/auth/users | admin | create user (409 on duplicate email) |
| PATCH | /api/auth/users/:id | admin | update name/role/active/password; deactivation revokes sessions; cannot deactivate/demote self |

## Projects

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | /api/projects | session | `?query&page&pageSize` + counts |
| POST | /api/projects | admin, qa_lead | `{projectKey,name,description}`; key format validated; 409 duplicate |
| GET | /api/projects/:id | session | detail + counts |
| PATCH | /api/projects/:id | admin, qa_lead | name/description (key immutable) |
| DELETE | /api/projects/:id | admin | 409 while cases/defects exist (details include counts) |
| GET/POST | /api/projects/:id/modules | session / admin+lead | unique per project (case-insensitive) |
| DELETE | /api/projects/:id/modules/:itemId | admin, qa_lead | linked cases get `module_id = NULL` |
| GET/POST | /api/projects/:id/categories | session / admin+lead | same rules |
| DELETE | /api/projects/:id/categories/:itemId | admin, qa_lead | same rules |

## Test cases

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | /api/projects/:projectId/cases | session | filters: `query,moduleId,categoryId,priority,caseType,status(pass|fail|blocked|not_run|unexecuted),archived,sort,dir,page,pageSize` |
| POST | /api/projects/:projectId/cases | session | creates with defaults; taxonomy must belong to the project |
| GET | /api/cases/:id | session | full detail |
| PATCH | /api/cases/:id | session | partial update; archived cases cannot be edited (409) |
| POST | /api/cases/:id/archive | admin, qa_lead | idempotent-ish: 409 if already archived |
| POST | /api/cases/:id/unarchive | admin, qa_lead | returns `archived_at: null` |
| DELETE | /api/cases/:id | admin, qa_lead | 409 when execution history exists (archive instead) |

## Executions

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | /api/cases/:id/executions | session | `{status,notes?,build?,durationMs?}`; atomic insert; 409 for archived cases |
| GET | /api/cases/:id/executions | session | paginated history, newest first, includes link counts |
| GET | /api/executions/:id | session | detail + linked defects |
| POST | /api/executions/:id/defects | session | `{defectId}`; only status=fail; same project; 409 duplicate |
| DELETE | /api/executions/:id/defects/:defectId | admin, qa_lead | removes link |

Executions are immutable: no PATCH/DELETE routes exist (history protection).

## Defects

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | /api/projects/:projectId/defects | session | filters: `query,status,severity,assignedTo,page,pageSize` |
| POST | /api/projects/:projectId/defects | session | per-project key allocated transactionally (concurrency-safe) |
| GET | /api/defects/:id | session | detail + linked executions |
| PATCH | /api/defects/:id | admin, qa_lead | status transitions validated (`open->in_progress|resolved|rejected`, `in_progress->resolved|open`, `resolved->closed|open`, `closed->open`, `rejected->open`); invalid -> 409 with allowed list; `resolved_at` maintained |
| DELETE | /api/defects/:id | admin, qa_lead | 409 while linked to executions (unlink first) |

## Dashboard

`GET /api/dashboard?projectId=<uuid>?` (session) -> totals, rates (coverage,
passRate, failureRate rounded to 4 decimals), byModule, defectsByStatus,
defectsBySeverity, executionsByDay (14 days), recentExecutions.
`projectId` omitted = aggregate across all projects.

Example (truncated):

```json
{ "data": {
  "totals": { "testCases": 11, "executedCases": 8, "passedCases": 4,
              "failedCases": 3, "blockedCases": 1, "notRunCases": 3,
              "openDefects": 3, "criticalOpenDefects": 1 },
  "rates": { "coverage": 0.7273, "passRate": 0.5, "failureRate": 0.375 }
} }
```

curl example:

```bash
curl -s -c cookies.txt -X POST http://localhost:3001/api/auth/login \
  -H 'Content-Type: application/json' -H 'X-Requested-With: XMLHttpRequest' \
  -d '{"email":"admin@qaportal.local","password":"<from your .env>"}'
curl -s -b cookies.txt http://localhost:3001/api/dashboard
```
