import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool';
import { badRequest, conflict, notFound } from '../../lib/errors';
import { offset, pageMeta, paginationQuery } from '../../lib/pagination';
import { validate } from '../../lib/validate';
import { requireAuth, requireRole } from '../../middleware/auth';

const uuid = z.string().uuid('Invalid id');

const createDefectSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(300),
  description: z.string().trim().max(8000).default(''),
  severity: z.enum(['blocker', 'critical', 'major', 'minor', 'trivial']).default('major'),
  assignedTo: uuid.nullable().optional()
});

const updateDefectSchema = z
  .object({
    title: z.string().trim().min(3).max(300).optional(),
    description: z.string().trim().max(8000).optional(),
    severity: z.enum(['blocker', 'critical', 'major', 'minor', 'trivial']).optional(),
    status: z.enum(['open', 'in_progress', 'resolved', 'closed', 'rejected']).optional(),
    assignedTo: uuid.nullable().optional()
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'No fields to update' });

/** Documented defect lifecycle. Anything else is rejected with a 409. */
const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  open: ['in_progress', 'resolved', 'rejected'],
  in_progress: ['resolved', 'open'],
  resolved: ['closed', 'open'],
  closed: ['open'],
  rejected: ['open']
};

const listQuery = paginationQuery.extend({
  query: z.string().trim().max(100).default(''),
  status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['open', 'in_progress', 'resolved', 'closed', 'rejected']).optional()),
  severity: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['blocker', 'critical', 'major', 'minor', 'trivial']).optional()),
  assignedTo: z.preprocess((v) => (v === '' ? undefined : v), uuid.optional())
});

export const defectsRouter = Router();

defectsRouter.get(
  '/projects/:projectId/defects',
  requireAuth,
  validate({ params: z.object({ projectId: uuid }), query: listQuery }),
  async (req, res) => {
    const { projectId } = req.params as { projectId: string };
    const q = req.query as unknown as z.infer<typeof listQuery>;
    const project = await query('SELECT 1 FROM qa_projects WHERE id = $1', [projectId]);
    if (project.rows.length === 0) throw notFound('Project not found');

    const params: unknown[] = [projectId];
    let where = 'WHERE d.project_id = $1';
    if (q.query) {
      params.push(`%${q.query}%`);
      where += ` AND (d.title ILIKE $${params.length} OR d.description ILIKE $${params.length} OR (p.project_key || '-' || d.defect_key) ILIKE $${params.length})`;
    }
    if (q.status) {
      params.push(q.status);
      where += ` AND d.status = $${params.length}`;
    }
    if (q.severity) {
      params.push(q.severity);
      where += ` AND d.severity = $${params.length}`;
    }
    if (q.assignedTo) {
      params.push(q.assignedTo);
      where += ` AND d.assigned_to = $${params.length}`;
    }

    const total = await query<{ count: number }>(
      `SELECT count(*)::int AS count FROM defects d JOIN qa_projects p ON p.id = d.project_id ${where}`,
      params
    );
    const rows = await query(
      `SELECT d.id, d.defect_key, d.title, d.severity, d.status, d.created_at, d.updated_at, d.resolved_at,
              (p.project_key || '-' || d.defect_key) AS display_key,
              a.display_name AS assignee_name, d.assigned_to,
              r.display_name AS reporter_name, d.reported_by,
              (SELECT count(*)::int FROM execution_defects ed WHERE ed.defect_id = d.id) AS linked_executions
         FROM defects d
         JOIN qa_projects p ON p.id = d.project_id
         LEFT JOIN users a ON a.id = d.assigned_to
         JOIN users r ON r.id = d.reported_by
         ${where}
        ORDER BY d.created_at DESC, d.id DESC
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, q.pageSize, offset(q)]
    );
    res.json({ data: rows.rows, meta: pageMeta(q.page, q.pageSize, total.rows[0].count) });
  }
);

defectsRouter.post(
  '/projects/:projectId/defects',
  requireAuth,
  validate({ params: z.object({ projectId: uuid }), body: createDefectSchema }),
  async (req, res) => {
    const { projectId } = req.params as { projectId: string };
    const body = req.body as z.infer<typeof createDefectSchema>;
    const row = await withTransaction(async (client) => {
      const project = await client.query('SELECT 1 FROM qa_projects WHERE id = $1 FOR UPDATE', [projectId]);
      if (project.rows.length === 0) throw notFound('Project not found');
      if (body.assignedTo) {
        const assignee = await client.query('SELECT 1 FROM users WHERE id = $1 AND is_active = true', [body.assignedTo]);
        if (assignee.rows.length === 0) throw conflict('Assignee is not an active user');
      }
      const seq = await client.query<{ defect_seq: number }>(
        'UPDATE qa_projects SET defect_seq = defect_seq + 1, updated_at = now() WHERE id = $1 RETURNING defect_seq',
        [projectId]
      );
      const inserted = await client.query(
        `INSERT INTO defects (project_id, defect_key, title, description, severity, assigned_to, reported_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [projectId, seq.rows[0].defect_seq, body.title, body.description, body.severity, body.assignedTo ?? null, req.user!.id]
      );
      return inserted.rows[0];
    });
    res.status(201).json({ data: row });
  }
);

defectsRouter.get('/defects/:id', requireAuth, validate({ params: z.object({ id: uuid }) }), async (req, res) => {
  const { id } = req.params as { id: string };
  const result = await query(
    `SELECT d.*, (p.project_key || '-' || d.defect_key) AS display_key, p.name AS project_name, p.id AS project_id,
            a.display_name AS assignee_name, r.display_name AS reporter_name
       FROM defects d
       JOIN qa_projects p ON p.id = d.project_id
       LEFT JOIN users a ON a.id = d.assigned_to
       JOIN users r ON r.id = d.reported_by
      WHERE d.id = $1`,
    [id]
  );
  if (result.rows.length === 0) throw notFound('Defect not found');
  const links = await query(
    `SELECT e.id AS execution_id, e.status, e.executed_at, tc.title AS test_case_title, tc.id AS test_case_id,
            u.display_name AS executed_by_name, ed.linked_at
       FROM execution_defects ed
       JOIN executions e ON e.id = ed.execution_id
       JOIN test_cases tc ON tc.id = e.test_case_id
       JOIN users u ON u.id = e.executed_by
      WHERE ed.defect_id = $1
      ORDER BY e.executed_at DESC`,
    [id]
  );
  res.json({ data: { ...result.rows[0], executions: links.rows } });
});

defectsRouter.patch(
  '/defects/:id',
  requireRole('admin', 'qa_lead'),
  validate({ params: z.object({ id: uuid }), body: updateDefectSchema }),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const body = req.body as z.infer<typeof updateDefectSchema>;
    const row = await withTransaction(async (client) => {
      const current = await client.query<{ status: string }>('SELECT status FROM defects WHERE id = $1 FOR UPDATE', [id]);
      if (current.rows.length === 0) throw notFound('Defect not found');
      const currentStatus = current.rows[0].status;

      if (body.status && body.status !== currentStatus) {
        const allowed = ALLOWED_TRANSITIONS[currentStatus] ?? [];
        if (!allowed.includes(body.status)) {
          throw conflict(`Invalid status transition: ${currentStatus} -> ${body.status}`, {
            from: currentStatus,
            to: body.status,
            allowed
          });
        }
      }
      if (body.assignedTo) {
        const assignee = await client.query('SELECT 1 FROM users WHERE id = $1 AND is_active = true', [body.assignedTo]);
        if (assignee.rows.length === 0) throw conflict('Assignee is not an active user');
      }

      const sets: string[] = [];
      const values: unknown[] = [];
      const add = (col: string, val: unknown) => {
        values.push(val);
        sets.push(`${col} = $${values.length}`);
      };
      if (body.title !== undefined) add('title', body.title);
      if (body.description !== undefined) add('description', body.description);
      if (body.severity !== undefined) add('severity', body.severity);
      if (body.assignedTo !== undefined) add('assigned_to', body.assignedTo);
      if (body.status !== undefined) {
        add('status', body.status);
        if (['resolved', 'closed', 'rejected'].includes(body.status)) {
          sets.push(`resolved_at = COALESCE(resolved_at, now())`);
        } else {
          sets.push(`resolved_at = NULL`);
        }
      }
      if (sets.length === 0) throw badRequest('No valid fields to update');
      values.push(id);
      const updated = await client.query(
        `UPDATE defects SET ${sets.join(', ')}, updated_at = now() WHERE id = $${values.length} RETURNING *`,
        values as never
      );
      return updated.rows[0];
    });
    res.json({ data: row });
  }
);

defectsRouter.delete('/defects/:id', requireRole('admin', 'qa_lead'), validate({ params: z.object({ id: uuid }) }), async (req, res) => {
  const { id } = req.params as { id: string };
  const info = await query<{ links: number }>(
    'SELECT (SELECT count(*)::int FROM execution_defects WHERE defect_id = $1) AS links',
    [id]
  );
  if (info.rows.length === 0) throw notFound('Defect not found');
  if (info.rows[0].links > 0) {
    throw conflict('Defect is linked to execution history and cannot be deleted; unlink it first', {
      linkCount: info.rows[0].links
    });
  }
  await query('DELETE FROM defects WHERE id = $1', [id]);
  res.json({ data: { ok: true } });
});
