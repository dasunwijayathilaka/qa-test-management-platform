import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool';
import { conflict, notFound } from '../../lib/errors';
import { offset, pageMeta, paginationQuery } from '../../lib/pagination';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const projectKeySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z][A-Z0-9]{1,9}$/, 'Key must be 2-10 characters: letters and digits, starting with a letter');

const createProjectSchema = z.object({
  projectKey: projectKeySchema,
  name: z.string().trim().min(3, 'Name must be at least 3 characters').max(120),
  description: z.string().trim().max(2000).default('')
});

const updateProjectSchema = z
  .object({
    name: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().max(2000).optional()
  })
  .refine((v) => v.name !== undefined || v.description !== undefined, { message: 'No fields to update' });

const idParams = z.object({ id: z.string().uuid('Invalid id') });
const nameBody = z.object({ name: z.string().trim().min(1, 'Name is required').max(80) });
const listQuery = paginationQuery.extend({ query: z.string().trim().max(100).default('') });

export const projectsRouter = Router();

projectsRouter.get('/projects', requireAuth, validate({ query: listQuery }), async (req, res) => {
  const q = req.query as unknown as z.infer<typeof listQuery>;
  const params: unknown[] = [];
  let where = '';
  if (q.query) {
    params.push(`%${q.query}%`);
    where = `WHERE (p.name ILIKE $1 OR p.project_key ILIKE $1 OR p.description ILIKE $1)`;
  }
  const totalResult = await query<{ count: number }>(`SELECT count(*)::int AS count FROM qa_projects p ${where}`, params);
  const rows = await query(
    `SELECT p.id, p.project_key, p.name, p.description, p.created_at, p.updated_at,
            (SELECT count(*)::int FROM test_cases tc
              WHERE tc.project_id = p.id AND tc.archived_at IS NULL) AS case_count,
            (SELECT count(*)::int FROM defects d
              WHERE d.project_id = p.id AND d.status IN ('open','in_progress')) AS open_defects
       FROM qa_projects p
       ${where}
      ORDER BY p.name ASC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, q.pageSize, offset(q)]
  );
  res.json({ data: rows.rows, meta: pageMeta(q.page, q.pageSize, totalResult.rows[0].count) });
});

projectsRouter.post(
  '/projects',
  requireRole('admin', 'qa_lead'),
  validate({ body: createProjectSchema }),
  async (req, res) => {
    const body = req.body as z.infer<typeof createProjectSchema>;
    const existing = await query('SELECT 1 FROM qa_projects WHERE project_key = $1', [body.projectKey]);
    if ((existing.rowCount ?? 0) > 0) throw conflict('A project with that key already exists');
    const result = await query(
      `INSERT INTO qa_projects (project_key, name, description, created_by)
       VALUES ($1, $2, $3, $4)
       RETURNING id, project_key, name, description, created_at, updated_at`,
      [body.projectKey, body.name, body.description, req.user!.id]
    );
    res.status(201).json({ data: result.rows[0] });
  }
);

projectsRouter.get('/projects/:id', requireAuth, validate({ params: idParams }), async (req, res) => {
  const { id } = req.params as { id: string };
  const result = await query(
    `SELECT p.id, p.project_key, p.name, p.description, p.created_at, p.updated_at,
            u.display_name AS created_by_name,
            (SELECT count(*)::int FROM test_cases tc WHERE tc.project_id = p.id AND tc.archived_at IS NULL) AS case_count,
            (SELECT count(*)::int FROM defects d WHERE d.project_id = p.id AND d.status IN ('open','in_progress')) AS open_defects
       FROM qa_projects p JOIN users u ON u.id = p.created_by
      WHERE p.id = $1`,
    [id]
  );
  if (result.rows.length === 0) throw notFound('Project not found');
  res.json({ data: result.rows[0] });
});

projectsRouter.patch(
  '/projects/:id',
  requireRole('admin', 'qa_lead'),
  validate({ params: idParams, body: updateProjectSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as z.infer<typeof updateProjectSchema>;
    const sets: string[] = [];
    const values: unknown[] = [];
    if (body.name !== undefined) {
      values.push(body.name);
      sets.push(`name = $${values.length}`);
    }
    if (body.description !== undefined) {
      values.push(body.description);
      sets.push(`description = $${values.length}`);
    }
    values.push(id);
    const result = await query(
      `UPDATE qa_projects SET ${sets.join(', ')}, updated_at = now()
        WHERE id = $${values.length}
        RETURNING id, project_key, name, description, created_at, updated_at`,
      values as never
    );
    if (result.rows.length === 0) throw notFound('Project not found');
    res.json({ data: result.rows[0] });
  }
);

projectsRouter.delete('/projects/:id', requireRole('admin'), validate({ params: idParams }), async (req, res) => {
  const { id } = req.params as { id: string };
  const counts = await query<{ cases: number; defects: number }>(
    `SELECT (SELECT count(*)::int FROM test_cases WHERE project_id = $1) AS cases,
            (SELECT count(*)::int FROM defects WHERE project_id = $1) AS defects`,
    [id]
  );
  if (counts.rows.length === 0) throw notFound('Project not found');
  const { cases, defects } = counts.rows[0];
  if (cases > 0 || defects > 0) {
    throw conflict('Project cannot be deleted while it still contains test cases or defects', {
      testCaseCount: cases,
      defectCount: defects
    });
  }
  await query('DELETE FROM qa_projects WHERE id = $1', [id]);
  res.json({ data: { ok: true } });
});

projectsRouter.get('/projects/:id/modules', requireAuth, validate({ params: idParams }), async (req, res) => {
  const { id } = req.params as { id: string };
  const result = await query(
    `SELECT m.id, m.name, m.created_at,
            (SELECT count(*)::int FROM test_cases tc WHERE tc.module_id = m.id) AS case_count
       FROM modules m WHERE m.project_id = $1 ORDER BY lower(m.name) ASC`,
    [id]
  );
  res.json({ data: result.rows });
});

projectsRouter.post(
  '/projects/:id/modules',
  requireRole('admin', 'qa_lead'),
  validate({ params: idParams, body: nameBody }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const { name } = req.body as z.infer<typeof nameBody>;
    const project = await query('SELECT 1 FROM qa_projects WHERE id = $1', [id]);
    if (project.rows.length === 0) throw notFound('Project not found');
    try {
      const result = await query(`INSERT INTO modules (project_id, name) VALUES ($1, $2) RETURNING id, name, created_at`, [id, name]);
      res.status(201).json({ data: result.rows[0] });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflict('A module with that name already exists');
      throw error;
    }
  }
);

projectsRouter.delete(
  '/projects/:id/modules/:itemId',
  requireRole('admin', 'qa_lead'),
  validate({ params: z.object({ id: z.string().uuid(), itemId: z.string().uuid() }) }),
  async (req, res) => {
    const { id, itemId } = req.params as { id: string; itemId: string };
    const result = await query(`DELETE FROM modules WHERE id = $1 AND project_id = $2`, [itemId, id]);
    if ((result.rowCount ?? 0) === 0) throw notFound('Module not found');
    res.json({ data: { ok: true } });
  }
);

projectsRouter.get('/projects/:id/categories', requireAuth, validate({ params: idParams }), async (req, res) => {
  const { id } = req.params as { id: string };
  const result = await query(
    `SELECT c.id, c.name, c.created_at,
            (SELECT count(*)::int FROM test_cases tc WHERE tc.category_id = c.id) AS case_count
       FROM categories c WHERE c.project_id = $1 ORDER BY lower(c.name) ASC`,
    [id]
  );
  res.json({ data: result.rows });
});

projectsRouter.post(
  '/projects/:id/categories',
  requireRole('admin', 'qa_lead'),
  validate({ params: idParams, body: nameBody }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const { name } = req.body as z.infer<typeof nameBody>;
    const project = await query('SELECT 1 FROM qa_projects WHERE id = $1', [id]);
    if (project.rows.length === 0) throw notFound('Project not found');
    try {
      const result = await query(`INSERT INTO categories (project_id, name) VALUES ($1, $2) RETURNING id, name, created_at`, [id, name]);
      res.status(201).json({ data: result.rows[0] });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') throw conflict('A category with that name already exists');
      throw error;
    }
  }
);

projectsRouter.delete(
  '/projects/:id/categories/:itemId',
  requireRole('admin', 'qa_lead'),
  validate({ params: z.object({ id: z.string().uuid(), itemId: z.string().uuid() }) }),
  async (req, res) => {
    const { id, itemId } = req.params as { id: string; itemId: string };
    const result = await query(`DELETE FROM categories WHERE id = $1 AND project_id = $2`, [itemId, id]);
    if ((result.rowCount ?? 0) === 0) throw notFound('Category not found');
    res.json({ data: { ok: true } });
  }
);
