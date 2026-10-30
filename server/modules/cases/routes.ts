import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool';
import { conflict, notFound } from '../../lib/errors';
import { offset, pageMeta, paginationQuery } from '../../lib/pagination';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');

const caseBody = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(300),
  objective: z.string().trim().max(2000).default(''),
  preconditions: z.string().trim().max(2000).default(''),
  steps: z.array(z.string().trim().min(1).max(1000)).max(50).default([]),
  expectedResult: z.string().trim().max(4000).default(''),
  priority: z.enum(['critical', 'high', 'medium', 'low']).default('medium'),
  caseType: z
    .enum(['functional', 'regression', 'smoke', 'integration', 'negative', 'performance', 'security'])
    .default('functional'),
  isMandatory: z.boolean().default(true),
  moduleId: uuid.nullable().default(null),
  categoryId: uuid.nullable().default(null)
});

const caseUpdateSchema = caseBody.partial().refine((v) => Object.keys(v).length > 0, {
  message: 'At least one field must be provided'
});

const listQuery = paginationQuery.extend({
  query: z.string().trim().max(100).default(''),
  moduleId: z.preprocess((v) => (v === '' ? undefined : v), uuid.optional()),
  categoryId: z.preprocess((v) => (v === '' ? undefined : v), uuid.optional()),
  priority: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['critical', 'high', 'medium', 'low']).optional()),
  caseType: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['functional', 'regression', 'smoke', 'integration', 'negative', 'performance', 'security']).optional()
  ),
  status: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.enum(['pass', 'fail', 'blocked', 'not_run', 'unexecuted']).optional()
  ),
  archived: z.enum(['true', 'false']).default('false'),
  sort: z.enum(['title', 'priority', 'created_at', 'updated_at']).default('created_at'),
  dir: z.enum(['asc', 'desc']).default('desc')
});

const PRIORITY_ORDER = `CASE tc.priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END`;

async function assertTaxonomyBelongsToProject(moduleId: string | null, categoryId: string | null, projectId: string) {
  if (moduleId) {
    const r = await query('SELECT project_id FROM modules WHERE id = $1', [moduleId]);
    if (r.rows.length === 0) throw conflict('Module does not exist');
    if (r.rows[0].project_id !== projectId) throw conflict('Module belongs to a different project');
  }
  if (categoryId) {
    const r = await query('SELECT project_id FROM categories WHERE id = $1', [categoryId]);
    if (r.rows.length === 0) throw conflict('Category does not exist');
    if (r.rows[0].project_id !== projectId) throw conflict('Category belongs to a different project');
  }
}

export const casesRouter = Router();

casesRouter.get(
  '/projects/:projectId/cases',
  requireAuth,
  validate({ params: z.object({ projectId: uuid }), query: listQuery }),
  async (req, res) => {
    const { projectId } = req.params as { projectId: string };
    const q = req.query as unknown as z.infer<typeof listQuery>;

    const project = await query('SELECT 1 FROM qa_projects WHERE id = $1', [projectId]);
    if (project.rows.length === 0) throw notFound('Project not found');

    const params: unknown[] = [projectId];
    const where: string[] = [`tc.project_id = $1`];
    const add = (value: unknown) => {
      params.push(value);
      where.push(`$${params.length}`);
    };

    let sqlWhere = `WHERE ${where.join(' AND ')}`;
    if (q.query) {
      params.push(`%${q.query}%`);
      sqlWhere += ` AND (tc.title ILIKE $${params.length} OR tc.objective ILIKE $${params.length})`;
    }
    if (q.moduleId) {
      params.push(q.moduleId);
      sqlWhere += ` AND tc.module_id = $${params.length}`;
    }
    if (q.categoryId) {
      params.push(q.categoryId);
      sqlWhere += ` AND tc.category_id = $${params.length}`;
    }
    if (q.priority) {
      params.push(q.priority);
      sqlWhere += ` AND tc.priority = $${params.length}`;
    }
    if (q.caseType) {
      params.push(q.caseType);
      sqlWhere += ` AND tc.case_type = $${params.length}`;
    }
    sqlWhere += q.archived === 'true' ? ' AND tc.archived_at IS NOT NULL' : ' AND tc.archived_at IS NULL';
    if (q.status === 'unexecuted') {
      sqlWhere += ` AND NOT EXISTS (SELECT 1 FROM executions e WHERE e.test_case_id = tc.id AND e.status <> 'not_run')`;
    } else if (q.status) {
      params.push(q.status);
      sqlWhere += ` AND (SELECT e.status FROM executions e WHERE e.test_case_id = tc.id
                          ORDER BY e.executed_at DESC, e.id DESC LIMIT 1) = $${params.length}`;
    }

    const sortColumn =
      q.sort === 'priority' ? PRIORITY_ORDER : `tc.${q.sort}`;
    const orderClause = q.sort === 'priority' ? `${PRIORITY_ORDER} ${q.dir.toUpperCase()}` : `${sortColumn} ${q.dir.toUpperCase()}, tc.id DESC`;

    const totalResult = await query<{ count: number }>(
      `SELECT count(*)::int AS count FROM test_cases tc ${sqlWhere}`,
      params
    );
    const rows = await query(
      `SELECT tc.id, tc.title, tc.objective, tc.priority, tc.case_type, tc.is_mandatory,
              tc.archived_at, tc.created_at, tc.updated_at, tc.steps, tc.expected_result, tc.preconditions,
              tc.module_id, tc.category_id, m.name AS module_name, c.name AS category_name,
              u.display_name AS created_by_name,
              (SELECT e.status FROM executions e WHERE e.test_case_id = tc.id
                ORDER BY e.executed_at DESC, e.id DESC LIMIT 1) AS last_status,
              (SELECT count(*)::int FROM executions e WHERE e.test_case_id = tc.id AND e.status <> 'not_run') AS run_count
         FROM test_cases tc
         LEFT JOIN modules m ON m.id = tc.module_id
         LEFT JOIN categories c ON c.id = tc.category_id
         JOIN users u ON u.id = tc.created_by
         ${sqlWhere}
        ORDER BY ${orderClause}
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.pageSize, offset(q)]
    );
    res.json({ data: rows.rows, meta: pageMeta(q.page, q.pageSize, totalResult.rows[0].count) });
  }
);

casesRouter.post(
  '/projects/:projectId/cases',
  requireAuth,
  validate({ params: z.object({ projectId: uuid }), body: caseBody }),
  async (req, res) => {
    const { projectId } = req.params as { projectId: string };
    const body = req.body as z.infer<typeof caseBody>;
    const project = await query('SELECT 1 FROM qa_projects WHERE id = $1', [projectId]);
    if (project.rows.length === 0) throw notFound('Project not found');
    await assertTaxonomyBelongsToProject(body.moduleId, body.categoryId, projectId);
    const result = await query(
      `INSERT INTO test_cases
         (project_id, module_id, category_id, title, objective, preconditions, steps,
          expected_result, priority, case_type, is_mandatory, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING *`,
      [
        projectId,
        body.moduleId,
        body.categoryId,
        body.title,
        body.objective,
        body.preconditions,
        body.steps,
        body.expectedResult,
        body.priority,
        body.caseType,
        body.isMandatory,
        req.user!.id
      ]
    );
    res.status(201).json({ data: result.rows[0] });
  }
);

casesRouter.get('/cases/:id', requireAuth, validate({ params: z.object({ id: uuid }) }), async (req, res) => {
  const { id } = req.params as { id: string };
  const result = await query(
    `SELECT tc.*, m.name AS module_name, c.name AS category_name, u.display_name AS created_by_name,
            p.project_key, p.name AS project_name
       FROM test_cases tc
       LEFT JOIN modules m ON m.id = tc.module_id
       LEFT JOIN categories c ON c.id = tc.category_id
       JOIN users u ON u.id = tc.created_by
       JOIN qa_projects p ON p.id = tc.project_id
      WHERE tc.id = $1`,
    [id]
  );
  if (result.rows.length === 0) throw notFound('Test case not found');
  res.json({ data: result.rows[0] });
});

casesRouter.patch(
  '/cases/:id',
  requireAuth,
  validate({ params: z.object({ id: uuid }), body: caseUpdateSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as Partial<z.infer<typeof caseBody>>;
    const current = await query<{ project_id: string; archived_at: Date | null }>(
      'SELECT project_id, archived_at FROM test_cases WHERE id = $1',
      [id]
    );
    if (current.rows.length === 0) throw notFound('Test case not found');
    if (current.rows[0].archived_at) throw conflict('Archived test cases cannot be edited; unarchive first');
    await assertTaxonomyBelongsToProject(body.moduleId ?? null, body.categoryId ?? null, current.rows[0].project_id);

    const map: Record<string, string> = {
      title: 'title',
      objective: 'objective',
      preconditions: 'preconditions',
      steps: 'steps',
      expectedResult: 'expected_result',
      priority: 'priority',
      caseType: 'case_type',
      isMandatory: 'is_mandatory',
      moduleId: 'module_id',
      categoryId: 'category_id'
    };
    const sets: string[] = [];
    const values: unknown[] = [];
    for (const [key, column] of Object.entries(map)) {
      const value = (body as Record<string, unknown>)[key];
      if (value !== undefined) {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      }
    }
    if (sets.length === 0) throw conflict('No valid fields to update');
    values.push(id);
    const result = await query(
      `UPDATE test_cases SET ${sets.join(', ')}, updated_at = now()
        WHERE id = $${values.length} RETURNING *`,
      values as never
    );
    res.json({ data: result.rows[0] });
  }
);

casesRouter.post(
  '/cases/:id/archive',
  requireRole('admin', 'qa_lead'),
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const result = await query(
      `UPDATE test_cases SET archived_at = now(), updated_at = now()
        WHERE id = $1 AND archived_at IS NULL RETURNING id, archived_at`,
      [id]
    );
    if (result.rows.length === 0) throw notFound('Test case not found or already archived');
    res.json({ data: result.rows[0] });
  }
);

casesRouter.post(
  '/cases/:id/unarchive',
  requireRole('admin', 'qa_lead'),
  validate({ params: z.object({ id: uuid }) }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const result = await query(
      `UPDATE test_cases SET archived_at = NULL, updated_at = now()
        WHERE id = $1 AND archived_at IS NOT NULL RETURNING id, archived_at`,
      [id]
    );
    if (result.rows.length === 0) throw notFound('Test case not found or not archived');
    res.json({ data: result.rows[0] });
  }
);

casesRouter.delete('/cases/:id', requireRole('admin', 'qa_lead'), validate({ params: z.object({ id: uuid }) }), async (req, res) => {
  const { id } = req.params as { id: string };
  const info = await query<{ has_executions: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM executions WHERE test_case_id = $1) AS has_executions`,
    [id]
  );
  if (info.rows.length === 0) throw notFound('Test case not found');
  if (info.rows[0].has_executions) {
    throw conflict('Test case has execution history and cannot be deleted; archive it instead');
  }
  await query('DELETE FROM test_cases WHERE id = $1', [id]);
  res.json({ data: { ok: true } });
});
