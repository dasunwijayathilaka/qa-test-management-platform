import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool';
import { validate } from '../../lib/validate';
import { requireAuth } from '../../middleware/auth';

const dashboardQuery = z.object({
  projectId: z.preprocess((v) => (v === '' || v === undefined ? undefined : v), z.string().uuid().optional())
});

const round = (value: number, digits = 4) => Number(value.toFixed(digits));

export const dashboardRouter = Router();

dashboardRouter.get('/dashboard', requireAuth, validate({ query: dashboardQuery }), async (req, res) => {
  const { projectId } = req.query as unknown as { projectId?: string };
  const p = projectId ?? null;

  const [counts, byModule, defectsByStatus, defectsBySeverity, byDay, recent, projects] = await Promise.all([
    query<{ total_cases: number; executed: number; passed: number; failed: number; blocked: number; critical_open: number }>(
      `WITH latest AS (
         SELECT DISTINCT ON (e.test_case_id) e.test_case_id, e.status
           FROM executions e
           JOIN test_cases tc ON tc.id = e.test_case_id AND tc.archived_at IS NULL
          WHERE ($1::uuid IS NULL OR e.project_id = $1)
          ORDER BY e.test_case_id, e.executed_at DESC, e.id DESC
       )
       SELECT (SELECT count(*)::int FROM test_cases tc
                WHERE tc.archived_at IS NULL AND ($1::uuid IS NULL OR tc.project_id = $1)) AS total_cases,
              count(*) FILTER (WHERE l.status <> 'not_run')::int AS executed,
              count(*) FILTER (WHERE l.status = 'pass')::int AS passed,
              count(*) FILTER (WHERE l.status = 'fail')::int AS failed,
              count(*) FILTER (WHERE l.status = 'blocked')::int AS blocked,
              (SELECT count(*)::int FROM defects d
                WHERE ($1::uuid IS NULL OR d.project_id = $1)
                  AND d.status IN ('open','in_progress') AND d.severity IN ('blocker','critical')) AS critical_open
         FROM latest l`,
      [p]
    ),
    query<{ module_name: string; total: number; executed: number; passed: number }>(
      `WITH latest AS (
         SELECT DISTINCT ON (e.test_case_id) e.test_case_id, e.status
           FROM executions e
           JOIN test_cases tc ON tc.id = e.test_case_id AND tc.archived_at IS NULL
          WHERE ($1::uuid IS NULL OR e.project_id = $1)
          ORDER BY e.test_case_id, e.executed_at DESC, e.id DESC
       )
       SELECT COALESCE(m.name, 'Unassigned') AS module_name,
              count(DISTINCT tc.id)::int AS total,
              count(DISTINCT tc.id) FILTER (WHERE l.status IS NOT NULL AND l.status <> 'not_run')::int AS executed,
              count(DISTINCT tc.id) FILTER (WHERE l.status = 'pass')::int AS passed
         FROM test_cases tc
         LEFT JOIN modules m ON m.id = tc.module_id
         LEFT JOIN latest l ON l.test_case_id = tc.id
        WHERE tc.archived_at IS NULL AND ($1::uuid IS NULL OR tc.project_id = $1)
        GROUP BY COALESCE(m.name, 'Unassigned')
        ORDER BY total DESC, module_name ASC`,
      [p]
    ),
    query<{ status: string; count: number }>(
      `SELECT status, count(*)::int AS count FROM defects
        WHERE ($1::uuid IS NULL OR project_id = $1) GROUP BY status`,
      [p]
    ),
    query<{ severity: string; count: number }>(
      `SELECT severity, count(*)::int AS count FROM defects
        WHERE ($1::uuid IS NULL OR project_id = $1) GROUP BY severity`,
      [p]
    ),
    query<{ day: string; pass: number; fail: number; blocked: number }>(
      `SELECT to_char(date_trunc('day', e.executed_at), 'YYYY-MM-DD') AS day,
              count(*) FILTER (WHERE e.status = 'pass')::int AS pass,
              count(*) FILTER (WHERE e.status = 'fail')::int AS fail,
              count(*) FILTER (WHERE e.status = 'blocked')::int AS blocked
         FROM executions e
        WHERE e.executed_at > now() - interval '14 days'
          AND ($1::uuid IS NULL OR e.project_id = $1)
        GROUP BY 1 ORDER BY 1 ASC`,
      [p]
    ),
    query(
      `SELECT e.id, e.status, e.executed_at, tc.title AS test_case_title, u.display_name AS executor
         FROM executions e
         JOIN test_cases tc ON tc.id = e.test_case_id
         JOIN users u ON u.id = e.executed_by
        WHERE ($1::uuid IS NULL OR e.project_id = $1)
        ORDER BY e.executed_at DESC, e.id DESC LIMIT 8`,
      [p]
    ),
    query<{ count: number }>('SELECT count(*)::int AS count FROM qa_projects')
  ]);

  const row = counts.rows[0];
  const totalCases = row.total_cases;
  const executed = row.executed;
  const openDefects = defectsByStatus.rows
    .filter((r) => r.status === 'open' || r.status === 'in_progress')
    .reduce((sum, r) => sum + r.count, 0);
  const totalDefects = defectsByStatus.rows.reduce((sum, r) => sum + r.count, 0);

  res.json({
    data: {
      totals: {
        projects: projects.rows[0].count,
        testCases: totalCases,
        executedCases: executed,
        passedCases: row.passed,
        failedCases: row.failed,
        blockedCases: row.blocked,
        notRunCases: Math.max(0, totalCases - executed),
        openDefects,
        totalDefects,
        criticalOpenDefects: row.critical_open
      },
      rates: {
        coverage: totalCases === 0 ? 0 : round(executed / totalCases),
        passRate: executed === 0 ? 0 : round(row.passed / executed),
        failureRate: executed === 0 ? 0 : round(row.failed / executed)
      },
      byModule: byModule.rows,
      defectsByStatus: defectsByStatus.rows,
      defectsBySeverity: defectsBySeverity.rows,
      executionsByDay: byDay.rows,
      recentExecutions: recent.rows
    }
  });
});
