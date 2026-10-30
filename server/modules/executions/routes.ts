import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool';
import { conflict, notFound } from '../../lib/errors';
import { offset, pageMeta, paginationQuery } from '../../lib/pagination';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');

const executionBody = z.object({
  status: z.enum(['pass', 'fail', 'blocked', 'not_run']),
  notes: z.string().trim().max(4000).default(''),
  build: z.string().trim().max(60).default(''),
  durationMs: z.number().int().min(0).max(86_400_000).nullable().default(null)
});

const linkBody = z.object({ defectId: uuid });

export const executionsRouter = Router();

executionsRouter.post(
  '/cases/:id/executions',
  requireAuth,
  validate({ params: z.object({ id: uuid }), body: executionBody }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as z.infer<typeof executionBody>;
    // Atomic insert: project_id is derived from the (non-archived) test case.
    const result = await query(
      `INSERT INTO executions (test_case_id, project_id, status, notes, build, duration_ms, executed_by)
       SELECT tc.id, tc.project_id, $2, $3, $4, $5, $6
         FROM test_cases tc
        WHERE tc.id = $1 AND tc.archived_at IS NULL
       RETURNING *`,
      [id, body.status, body.notes, body.build, body.durationMs, req.user!.id]
    );
    if (result.rows.length === 0) {
      const exists = await query('SELECT 1 FROM test_cases WHERE id = $1', [id]);
      if (exists.rows.length === 0) throw notFound('Test case not found');
      throw conflict('Archived test cases cannot be executed');
    }
    res.status(201).json({ data: result.rows[0] });
  }
);

executionsRouter.get(
  '/cases/:id/executions',
  requireAuth,
  validate({ params: z.object({ id: uuid }), query: paginationQuery }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const q = req.query as unknown as z.infer<typeof paginationQuery>;
    const testCase = await query('SELECT 1 FROM test_cases WHERE id = $1', [id]);
    if (testCase.rows.length === 0) throw notFound('Test case not found');
    const total = await query<{ count: number }>('SELECT count(*)::int AS count FROM executions WHERE test_case_id = $1', [id]);
    const rows = await query(
      `SELECT e.id, e.status, e.notes, e.build, e.duration_ms, e.executed_at,
              u.display_name AS executed_by_name, e.executed_by,
              (SELECT count(*)::int FROM execution_defects ed WHERE ed.execution_id = e.id) AS linked_defects
         FROM executions e JOIN users u ON u.id = e.executed_by
        WHERE e.test_case_id = $1
        ORDER BY e.executed_at DESC, e.id DESC
        LIMIT $2 OFFSET $3`,
      [id, q.pageSize, offset(q)]
    );
    res.json({ data: rows.rows, meta: pageMeta(q.page, q.pageSize, total.rows[0].count) });
  }
);

executionsRouter.get('/executions/:id', requireAuth, validate({ params: z.object({ id: uuid }) }), async (req, res) => {
  const { id } = req.params as { id: string };
  const result = await query(
    `SELECT e.*, u.display_name AS executed_by_name, tc.title AS test_case_title, p.project_key
       FROM executions e
       JOIN users u ON u.id = e.executed_by
       JOIN test_cases tc ON tc.id = e.test_case_id
       JOIN qa_projects p ON p.id = e.project_id
      WHERE e.id = $1`,
    [id]
  );
  if (result.rows.length === 0) throw notFound('Execution not found');
  const links = await query(
    `SELECT d.id, d.defect_key, d.title, d.severity, d.status, p.project_key
       FROM execution_defects ed
       JOIN defects d ON d.id = ed.defect_id
       JOIN qa_projects p ON p.id = d.project_id
      WHERE ed.execution_id = $1
      ORDER BY d.defect_key`,
    [id]
  );
  res.json({ data: { ...result.rows[0], defects: links.rows } });
});

executionsRouter.post(
  '/executions/:id/defects',
  requireAuth,
  validate({ params: z.object({ id: uuid }), body: linkBody }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const { defectId } = req.body as z.infer<typeof linkBody>;

    const execution = await query<{ status: string; project_id: string }>(
      'SELECT status, project_id FROM executions WHERE id = $1',
      [id]
    );
    if (execution.rows.length === 0) throw notFound('Execution not found');
    if (execution.rows[0].status !== 'fail') {
      throw conflict('Defects can only be linked to executions whose status is "fail"');
    }
    const defect = await query<{ project_id: string }>('SELECT project_id FROM defects WHERE id = $1', [defectId]);
    if (defect.rows.length === 0) throw notFound('Defect not found');
    if (defect.rows[0].project_id !== execution.rows[0].project_id) {
      throw conflict('The defect belongs to a different project than the execution');
    }
    const inserted = await query(
      `INSERT INTO execution_defects (execution_id, defect_id, linked_by)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING execution_id`,
      [id, defectId, req.user!.id]
    );
    if (inserted.rows.length === 0) throw conflict('This defect is already linked to the execution');
    res.status(201).json({ data: { executionId: id, defectId } });
  }
);

executionsRouter.delete(
  '/executions/:id/defects/:defectId',
  requireRole('admin', 'qa_lead'),
  validate({ params: z.object({ id: uuid, defectId: uuid }) }),
  async (req, res) => {
    const { id, defectId } = req.params as { id: string; defectId: string };
    const result = await query('DELETE FROM execution_defects WHERE execution_id = $1 AND defect_id = $2', [id, defectId]);
    if ((result.rowCount ?? 0) === 0) throw notFound('Link not found');
    res.json({ data: { ok: true } });
  }
);
