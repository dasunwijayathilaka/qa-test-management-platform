import { describe, expect, it } from 'vitest';
import { createCase, createProject, createSession, req } from './helpers';

interface DashboardPayload {
  totals: {
    projects: number;
    testCases: number;
    executedCases: number;
    passedCases: number;
    failedCases: number;
    blockedCases: number;
    notRunCases: number;
    openDefects: number;
    totalDefects: number;
    criticalOpenDefects: number;
  };
  rates: { coverage: number; passRate: number; failureRate: number };
  byModule: { module_name: string; total: number; executed: number; passed: number }[];
  defectsByStatus: { status: string; count: number }[];
  defectsBySeverity: { severity: string; count: number }[];
  executionsByDay: { day: string; pass: number; fail: number; blocked: number }[];
  recentExecutions: unknown[];
}

async function buildFixture() {
  const { cookie } = await createSession('qa_lead', 'dash');
  const project = await createProject(cookie);

  const mod = await req(cookie).post(`/api/projects/${project.id}/modules`).send({ name: 'Checkout' });
  expect(mod.status).toBe(201);
  const moduleId = mod.body.data.id as string;

  const caseA = await createCase(cookie, project.id, 'A pass case');
  const caseB = await createCase(cookie, project.id, 'B fail case');
  const caseC = await createCase(cookie, project.id, 'C blocked case');
  const caseD = await createCase(cookie, project.id, 'D never executed');
  const caseE = await createCase(cookie, project.id, 'E regressed case');

  for (const id of [caseA.id, caseB.id, caseE.id]) {
    await req(cookie).patch(`/api/cases/${id}`).send({ moduleId }).expect(200);
  }

  await req(cookie).post(`/api/cases/${caseA.id}/executions`).send({ status: 'pass' }).expect(201);
  await req(cookie).post(`/api/cases/${caseB.id}/executions`).send({ status: 'fail' }).expect(201);
  await req(cookie).post(`/api/cases/${caseC.id}/executions`).send({ status: 'blocked' }).expect(201);
  // E passed earlier but the latest execution failed: latest status wins
  await req(cookie).post(`/api/cases/${caseE.id}/executions`).send({ status: 'pass' }).expect(201);
  await req(cookie).post(`/api/cases/${caseE.id}/executions`).send({ status: 'fail' }).expect(201);

  await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'Blocker defect', severity: 'blocker' }).expect(201);
  await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'Major defect', severity: 'major' }).expect(201);
  const resolved = await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'Resolved defect', severity: 'minor' }).expect(201);
  await req(cookie).patch(`/api/defects/${resolved.body.data.id}`).send({ status: 'resolved' }).expect(200);

  return { cookie, projectId: project.id };
}

describe('dashboard metrics', () => {
  it('computes exact coverage, pass rates and defect metrics for a scoped project', async () => {
    const { cookie, projectId } = await buildFixture();
    const res = await req(cookie).get(`/api/dashboard?projectId=${projectId}`);
    expect(res.status).toBe(200);
    const data = res.body.data as DashboardPayload;

    expect(data.totals).toMatchObject({
      testCases: 5,
      executedCases: 4,
      passedCases: 1,
      failedCases: 2,
      blockedCases: 1,
      notRunCases: 1,
      totalDefects: 3,
      openDefects: 2,
      criticalOpenDefects: 1
    });

    expect(data.rates.coverage).toBeCloseTo(0.8, 4);
    expect(data.rates.passRate).toBeCloseTo(0.25, 4);
    expect(data.rates.failureRate).toBeCloseTo(0.5, 4);

    const checkout = data.byModule.find((m) => m.module_name === 'Checkout');
    expect(checkout).toMatchObject({ total: 3, executed: 3, passed: 1 });
    const unassigned = data.byModule.find((m) => m.module_name === 'Unassigned');
    expect(unassigned).toMatchObject({ total: 2, executed: 1, passed: 0 });

    const statusMap = Object.fromEntries(data.defectsByStatus.map((d) => [d.status, d.count]));
    expect(statusMap.open).toBe(2);
    expect(statusMap.resolved).toBe(1);

    const severityMap = Object.fromEntries(data.defectsBySeverity.map((d) => [d.severity, d.count]));
    expect(severityMap.blocker).toBe(1);
    expect(severityMap.major).toBe(1);
    expect(severityMap.minor).toBe(1);

    const today = new Date().toISOString().slice(0, 10);
    const todayRow = data.executionsByDay.find((d) => d.day === today);
    expect(todayRow).toBeDefined();
    // caseA pass + caseE's earlier pass (latest status still counts as fail)
    expect(todayRow!.pass).toBe(2);
    expect(todayRow!.fail).toBe(2);
    expect(todayRow!.blocked).toBe(1);

    expect(data.recentExecutions.length).toBeGreaterThan(0);
  });

  it('returns safe zero values for an empty project (no division by zero)', async () => {
    const { cookie, projectId } = await createSession('qa_lead', 'dash').then(async ({ cookie }) => {
      const project = await createProject(cookie);
      return { cookie, projectId: project.id };
    });
    const res = await req(cookie).get(`/api/dashboard?projectId=${projectId}`);
    expect(res.status).toBe(200);
    const data = res.body.data as DashboardPayload;
    expect(data.totals.testCases).toBe(0);
    expect(data.rates).toEqual({ coverage: 0, passRate: 0, failureRate: 0 });
    expect(data.byModule).toEqual([]);
  });

  it('aggregates across all projects when no projectId is given', async () => {
    const { cookie } = await createSession('qa_lead', 'dash');
    const res = await req(cookie).get('/api/dashboard');
    expect(res.status).toBe(200);
    const data = res.body.data as DashboardPayload;
    expect(data.totals.projects).toBeGreaterThanOrEqual(1);
    expect(data.totals.testCases).toBeGreaterThanOrEqual(5);
  });

  it('requires authentication', async () => {
    const res = await req().get('/api/dashboard');
    expect(res.status).toBe(401);
  });

  it('rejects a malformed projectId', async () => {
    const { cookie } = await createSession('tester', 'dash');
    const res = await req(cookie).get('/api/dashboard?projectId=not-a-uuid');
    expect(res.status).toBe(400);
  });
});
