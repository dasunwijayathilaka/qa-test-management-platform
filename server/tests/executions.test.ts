import { describe, expect, it } from 'vitest';
import { query } from '../db/pool';
import { createCase, createProject, createSession, req } from './helpers';

describe('executions & defect links', () => {
  it('records an execution and preserves history', async () => {
    const { cookie, user } = await createSession('tester', 'exec');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);

    const first = await req(cookie)
      .post(`/api/cases/${testCase.id}/executions`)
      .send({ status: 'fail', notes: 'first run', build: 'b1' });
    expect(first.status).toBe(201);

    const second = await req(cookie)
      .post(`/api/cases/${testCase.id}/executions`)
      .send({ status: 'pass', notes: 'second run', build: 'b2' });
    expect(second.status).toBe(201);

    const history = await req(cookie).get(`/api/cases/${testCase.id}/executions`);
    expect(history.body.meta.total).toBe(2);
    expect(history.body.data[0].executed_by_name).toBe(user.displayName);
    // history is ordered newest first and both records are kept
    expect(history.body.data.map((e: { status: string }) => e.status)).toEqual(['pass', 'fail']);
  });

  it('exposes no update or delete route for executions (immutable history)', async () => {
    const { cookie } = await createSession('tester', 'exec');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);
    const created = await req(cookie)
      .post(`/api/cases/${testCase.id}/executions`)
      .send({ status: 'pass' });

    const patch = await req(cookie).patch(`/api/executions/${created.body.data.id}`).send({ status: 'fail' });
    expect(patch.status).toBe(404);
    const del = await req(cookie).delete(`/api/executions/${created.body.data.id}`);
    expect(del.status).toBe(404);
  });

  it('validates execution input', async () => {
    const { cookie } = await createSession('tester', 'exec');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);
    const res = await req(cookie)
      .post(`/api/cases/${testCase.id}/executions`)
      .send({ status: 'maybe', durationMs: -5 });
    expect(res.status).toBe(400);
  });

  it('blocks execution of archived cases', async () => {
    const { cookie } = await createSession('qa_lead', 'exec');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);
    await req(cookie).post(`/api/cases/${testCase.id}/archive`).expect(200);
    const res = await req(cookie).post(`/api/cases/${testCase.id}/executions`).send({ status: 'pass' });
    expect(res.status).toBe(409);
  });

  it('links a defect only to failed executions', async () => {
    const { cookie } = await createSession('qa_lead', 'exec');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);
    const defect = await req(cookie)
      .post(`/api/projects/${project.id}/defects`)
      .send({ title: 'Broken button' });
    expect(defect.status).toBe(201);

    const passed = await req(cookie).post(`/api/cases/${testCase.id}/executions`).send({ status: 'pass' });
    const failed = await req(cookie).post(`/api/cases/${testCase.id}/executions`).send({ status: 'fail' });

    const invalid = await req(cookie)
      .post(`/api/executions/${passed.body.data.id}/defects`)
      .send({ defectId: defect.body.data.id });
    expect(invalid.status).toBe(409);
    expect(invalid.body.error.message).toMatch(/fail/);

    const valid = await req(cookie)
      .post(`/api/executions/${failed.body.data.id}/defects`)
      .send({ defectId: defect.body.data.id });
    expect(valid.status).toBe(201);

    const duplicate = await req(cookie)
      .post(`/api/executions/${failed.body.data.id}/defects`)
      .send({ defectId: defect.body.data.id });
    expect(duplicate.status).toBe(409);
  });

  it('prevents linking defects across projects', async () => {
    const { cookie } = await createSession('qa_lead', 'exec');
    const projectA = await createProject(cookie);
    const projectB = await createProject(cookie);
    const caseA = await createCase(cookie, projectA.id);
    const defectB = await req(cookie).post(`/api/projects/${projectB.id}/defects`).send({ title: 'Other project bug' });
    const failedA = await req(cookie).post(`/api/cases/${caseA.id}/executions`).send({ status: 'fail' });

    const res = await req(cookie)
      .post(`/api/executions/${failedA.body.data.id}/defects`)
      .send({ defectId: defectB.body.data.id });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/different project/);
  });

  it('enforces the fail-only link rule at the database level (trigger backstop)', async () => {
    const { cookie, user } = await createSession('qa_lead', 'exec');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);
    const defect = await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'DB level check' });
    const passed = await req(cookie).post(`/api/cases/${testCase.id}/executions`).send({ status: 'pass' });

    await expect(
      query('INSERT INTO execution_defects (execution_id, defect_id, linked_by) VALUES ($1, $2, $3)', [
        passed.body.data.id,
        defect.body.data.id,
        user.id
      ])
    ).rejects.toMatchObject({ code: 'P0001' });
  });

  it('requires lead role to unlink defects', async () => {
    const { cookie: lead } = await createSession('qa_lead', 'exec');
    const { cookie: tester } = await createSession('tester', 'exec');
    const project = await createProject(lead);
    const testCase = await createCase(lead, project.id);
    const defect = await req(lead).post(`/api/projects/${project.id}/defects`).send({ title: 'Unlink me' });
    const failed = await req(lead).post(`/api/cases/${testCase.id}/executions`).send({ status: 'fail' });
    await req(lead)
      .post(`/api/executions/${failed.body.data.id}/defects`)
      .send({ defectId: defect.body.data.id })
      .expect(201);

    const forbidden = await req(tester).delete(`/api/executions/${failed.body.data.id}/defects/${defect.body.data.id}`);
    expect(forbidden.status).toBe(403);

    const allowed = await req(lead).delete(`/api/executions/${failed.body.data.id}/defects/${defect.body.data.id}`);
    expect(allowed.status).toBe(200);
  });

  it('deletes a case with executions only via archive (history protection)', async () => {
    const { cookie } = await createSession('qa_lead', 'exec');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);
    await req(cookie).post(`/api/cases/${testCase.id}/executions`).send({ status: 'pass' }).expect(201);

    const del = await req(cookie).delete(`/api/cases/${testCase.id}`);
    expect(del.status).toBe(409);
    expect(del.body.error.message).toMatch(/execution history/);
  });
});
