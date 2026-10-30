/**
 * Synthetic demo data for local development and QA demonstrations.
 * Idempotent: safe to re-run. Never used against production data.
 */
import { runMigrations } from './migrate';
import { pool, query, withTransaction } from './pool';
import { hashPassword } from '../lib/password';

function getAdminPassword(): string {
  const password = process.env.ADMIN_PASSWORD;

  if (!password) {
    throw new Error('ADMIN_PASSWORD must be set in .env before running the seed script.');
  }

  return password;
}

const PASSWORD = getAdminPassword();

async function ensureUser(email: string, displayName: string, role: string): Promise<string> {
  const existing = await query<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower($1)', [email]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const hash = await hashPassword(PASSWORD);
  const result = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash, display_name, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [email.toLowerCase(), hash, displayName, role]
  );
  return result.rows[0].id;
}

async function ensureNamed<T extends { id: string }>(
  table: 'modules' | 'categories',
  projectId: string,
  name: string
): Promise<string> {
  const existing = await query<{ id: string }>(`SELECT id FROM ${table} WHERE project_id = $1 AND lower(name) = lower($2)`, [
    projectId,
    name
  ]);
  if (existing.rows.length > 0) return existing.rows[0].id;
  const result = await query<{ id: string }>(`INSERT INTO ${table} (project_id, name) VALUES ($1, $2) RETURNING id`, [
    projectId,
    name
  ]);
  return result.rows[0].id;
}

async function main() {
  await runMigrations();

  const adminId = await ensureUser('admin@qaportal.local', 'Alex Admin', 'admin');
  const leadId = await ensureUser('lead@qaportal.local', 'Sam Lead', 'qa_lead');
  const testerId = await ensureUser('tester@qaportal.local', 'Toni Tester', 'tester');

  let projectId: string;
  const existingProject = await query<{ id: string }>('SELECT id FROM qa_projects WHERE project_key = $1', ['SHOP']);
  if (existingProject.rows.length > 0) {
    projectId = existingProject.rows[0].id;
    console.log('Demo project already present - ensuring taxonomy and cases only');
  } else {
    const created = await query<{ id: string }>(
      'INSERT INTO qa_projects (project_key, name, description, created_by) VALUES ($1, $2, $3, $4) RETURNING id',
      ['SHOP', 'WebShop Regression Suite', 'Synthetic demo project covering the WebShop customer journey.', leadId]
    );
    projectId = created.rows[0].id;
  }

  const modules: Record<string, string> = {};
  for (const name of ['Authentication', 'Catalog', 'Checkout', 'Search']) {
    modules[name] = await ensureNamed('modules', projectId, name);
  }
  const categories: Record<string, string> = {};
  for (const name of ['Smoke', 'Regression', 'Negative', 'Accessibility']) {
    categories[name] = await ensureNamed('categories', projectId, name);
  }

  const cases: { title: string; module: string; category: string; priority: string; type: string; steps: string[]; status: string | null }[] = [
    { title: 'Login with valid credentials', module: 'Authentication', category: 'Smoke', priority: 'critical', type: 'functional', steps: ['Open /login', 'Enter valid credentials', 'Submit'], status: 'pass' },
    { title: 'Login rejected for wrong password', module: 'Authentication', category: 'Negative', priority: 'high', type: 'negative', steps: ['Open /login', 'Enter wrong password', 'Submit'], status: 'pass' },
    { title: 'Product list renders for anonymous visitor', module: 'Catalog', category: 'Smoke', priority: 'critical', type: 'functional', steps: ['Open /products'], status: 'fail' },
    { title: 'Product filters persist in URL', module: 'Catalog', category: 'Regression', priority: 'medium', type: 'regression', steps: ['Apply brand filter', 'Refresh page'], status: 'fail' },
    { title: 'Add to cart updates badge', module: 'Checkout', category: 'Regression', priority: 'high', type: 'functional', steps: ['Open product', 'Add to cart'], status: 'blocked' },
    { title: 'Checkout total includes VAT', module: 'Checkout', category: 'Regression', priority: 'critical', type: 'functional', steps: ['Add items', 'Go to checkout', 'Review totals'], status: 'pass' },
    { title: 'Keyboard can reach search box', module: 'Search', category: 'Accessibility', priority: 'medium', type: 'functional', steps: ['Press Tab until search is focused'], status: null },
    { title: 'Search returns results for known SKU', module: 'Search', category: 'Smoke', priority: 'high', type: 'functional', steps: ['Type SKU', 'Press Enter'], status: 'pass' },
    { title: 'Search handles empty query', module: 'Search', category: 'Negative', priority: 'low', type: 'negative', steps: ['Submit empty search'], status: null },
    { title: 'Expired session is redirected to login', module: 'Authentication', category: 'Regression', priority: 'high', type: 'security', steps: ['Clear session cookie', 'Open /account'], status: 'fail' }
  ];

  const caseIds: { id: string; status: string | null; title: string }[] = [];
  for (const c of cases) {
    const existing = await query<{ id: string }>('SELECT id FROM test_cases WHERE project_id = $1 AND title = $2', [projectId, c.title]);
    let id: string;
    if (existing.rows.length > 0) {
      id = existing.rows[0].id;
    } else {
      const inserted = await query<{ id: string }>(
        `INSERT INTO test_cases (project_id, module_id, category_id, title, steps, priority, case_type, created_by, objective, expected_result)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
        [projectId, modules[c.module], categories[c.category], c.title, c.steps, c.priority, c.type, testerId, `Covers ${c.module.toLowerCase()} behaviour.`, 'Behaviour matches the expected result.']
      );
      id = inserted.rows[0].id;
    }
    caseIds.push({ id, status: c.status, title: c.title });
  }

  // Executions spread across the last 10 days (synthetic history)
  for (let i = 0; i < caseIds.length; i++) {
    const entry = caseIds[i];
    if (!entry.status) continue;
    const already = await query('SELECT 1 FROM executions WHERE test_case_id = $1 LIMIT 1', [entry.id]);
    if (already.rows.length > 0) continue;
    const daysAgo = (i % 10) + 1;
    await query(
      `INSERT INTO executions (test_case_id, project_id, status, notes, build, duration_ms, executed_by, executed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now() - ($8::int * interval '1 day') - (($9::int * 37) * interval '1 minute'))`,
      [entry.id, projectId, entry.status, `Seeded run ${i + 1}`, `build-1.${i}`, 1000 + i * 100, testerId, daysAgo, i]
    );
  }

  // Defects (explicit keys keep the demo deterministic)
  const defectDefs = [
    { key: 1, title: 'Product list returns 500 for anonymous user', severity: 'blocker', status: 'open', linkStatus: 'fail' },
    { key: 2, title: 'Filter state lost after browser refresh', severity: 'major', status: 'in_progress', linkStatus: 'fail' },
    { key: 3, title: 'Session expiry does not redirect', severity: 'critical', status: 'resolved', linkStatus: 'fail' },
    { key: 4, title: 'Cart badge shows stale count', severity: 'minor', status: 'open', linkStatus: null }
  ];
  for (const d of defectDefs) {
    const existing = await query('SELECT id FROM defects WHERE project_id = $1 AND defect_key = $2', [projectId, d.key]);
    if (existing.rows.length > 0) continue;
    const resolvedAt = ['resolved', 'closed', 'rejected'].includes(d.status) ? new Date(Date.now() - 86_400_000) : null;
    await query(
      `INSERT INTO defects (project_id, defect_key, title, description, severity, status, reported_by, assigned_to, resolved_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [projectId, d.key, d.title, 'Synthetic demo defect seeded for portfolio demonstration.', d.severity, d.status, testerId, leadId, resolvedAt]
    );
  }
  await query('UPDATE qa_projects SET defect_seq = GREATEST(defect_seq, 4) WHERE id = $1', [projectId]);

  // Link failed executions to their defects (only 'fail' executions may link)
  const failed = await query<{ id: string }>(
    `SELECT e.id FROM executions e WHERE e.project_id = $1 AND e.status = 'fail' ORDER BY e.executed_at ASC`,
    [projectId]
  );
  const defects = await query<{ id: string }>(
    `SELECT id FROM defects WHERE project_id = $1 AND status IN ('open','in_progress') ORDER BY defect_key ASC`,
    [projectId]
  );
  for (let i = 0; i < Math.min(failed.rows.length, defects.rows.length); i++) {
    await query(
      `INSERT INTO execution_defects (execution_id, defect_id, linked_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [failed.rows[i].id, defects.rows[i].id, leadId]
    );
  }

  console.log('Seed complete. Credentials came from ADMIN_PASSWORD in .env');
}

main()
  .catch((error) => {
    console.error('Seed failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
