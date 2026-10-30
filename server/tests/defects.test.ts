import { describe, expect, it } from 'vitest';
import { query } from '../db/pool';
import { createCase, createProject, createSession, createUser, nextId, req } from './helpers';

describe('defects API', () => {
  it('assigns sequential per-project defect keys', async () => {
    const { cookie } = await createSession('qa_lead', 'def');
    const project = await createProject(cookie);
    const a = await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'First defect' });
    const b = await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'Second defect' });
    expect(a.body.data.defect_key).toBe(1);
    expect(b.body.data.defect_key).toBe(2);

    const other = await createProject(cookie);
    const c = await req(cookie).post(`/api/projects/${other.id}/defects`).send({ title: 'Other project defect' });
    expect(c.body.data.defect_key).toBe(1);
  });

  it('generates unique defect keys under concurrent creation', async () => {
    const { cookie } = await createSession('qa_lead', 'def');
    const project = await createProject(cookie);
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: `Concurrent defect ${nextId()} ${i}` })
      )
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    const keys = results.map((r) => r.body.data.defect_key as number).sort((x, y) => x - y);
    expect(new Set(keys).size).toBe(6);
  });

  it('enforces valid status transitions and rejects invalid ones', async () => {
    const { cookie } = await createSession('qa_lead', 'def');
    const project = await createProject(cookie);
    const defect = await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'Transition case' });

    const ok1 = await req(cookie).patch(`/api/defects/${defect.body.data.id}`).send({ status: 'in_progress' });
    expect(ok1.status).toBe(200);

    const ok2 = await req(cookie).patch(`/api/defects/${defect.body.data.id}`).send({ status: 'resolved' });
    expect(ok2.status).toBe(200);
    expect(ok2.body.data.resolved_at).not.toBeNull();

    // resolved -> closed allowed
    const ok3 = await req(cookie).patch(`/api/defects/${defect.body.data.id}`).send({ status: 'closed' });
    expect(ok3.status).toBe(200);

    // closed -> in_progress is invalid
    const bad = await req(cookie).patch(`/api/defects/${defect.body.data.id}`).send({ status: 'in_progress' });
    expect(bad.status).toBe(409);
    expect(bad.body.error.details.allowed).toContain('open');

    // reopen clears resolved_at (CHECK constraint consistency)
    const reopened = await req(cookie).patch(`/api/defects/${defect.body.data.id}`).send({ status: 'open' });
    expect(reopened.status).toBe(200);
    expect(reopened.body.data.resolved_at).toBeNull();
  });

  it('keeps resolved_at consistent with status at the database level', async () => {
    const { cookie } = await createSession('qa_lead', 'def');
    const project = await createProject(cookie);
    const defect = await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'CHECK test' });
    // status resolved without resolved_at violates the CHECK constraint
    await expect(
      query("UPDATE defects SET status = 'resolved' WHERE id = $1", [defect.body.data.id])
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects assignment to an inactive or unknown user', async () => {
    const { cookie } = await createSession('qa_lead', 'def');
    const project = await createProject(cookie);
    const defect = await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'Assign me' });

    const unknown = await req(cookie)
      .patch(`/api/defects/${defect.body.data.id}`)
      .send({ assignedTo: '00000000-0000-4000-8000-000000000000' });
    expect(unknown.status).toBe(409);

    const victim = await createUser('tester', 'inactive');
    const { cookie: adminCookie } = await createSession('admin', 'def');
    const deact = await req(adminCookie).patch(`/api/auth/users/${victim.id}`).send({ isActive: false });
    expect(deact.status).toBe(200);
    const inactive = await req(cookie).patch(`/api/defects/${defect.body.data.id}`).send({ assignedTo: victim.id });
    expect(inactive.status).toBe(409);
  });

  it('forbids testers from updating defects but allows reporting', async () => {
    const { cookie: tester } = await createSession('tester', 'def');
    const { cookie: lead } = await createSession('qa_lead', 'def');
    const project = await createProject(lead);
    const defect = await req(tester).post(`/api/projects/${project.id}/defects`).send({ title: 'Reported by tester' });
    expect(defect.status).toBe(201);

    const update = await req(tester).patch(`/api/defects/${defect.body.data.id}`).send({ status: 'closed' });
    expect(update.status).toBe(403);
  });

  it('blocks deletion of defects linked to execution history', async () => {
    const { cookie } = await createSession('qa_lead', 'def');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);
    const defect = await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'Linked defect' });
    const failed = await req(cookie).post(`/api/cases/${testCase.id}/executions`).send({ status: 'fail' });
    await req(cookie).post(`/api/executions/${failed.body.data.id}/defects`).send({ defectId: defect.body.data.id }).expect(201);

    const del = await req(cookie).delete(`/api/defects/${defect.body.data.id}`);
    expect(del.status).toBe(409);
    expect(del.body.error.details.linkCount).toBe(1);

    // after unlinking, deletion succeeds
    await req(cookie).delete(`/api/executions/${failed.body.data.id}/defects/${defect.body.data.id}`).expect(200);
    const ok = await req(cookie).delete(`/api/defects/${defect.body.data.id}`);
    expect(ok.status).toBe(200);
  });

  it('filters defects by status and severity', async () => {
    const { cookie } = await createSession('qa_lead', 'def');
    const project = await createProject(cookie);
    await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'Blocker one', severity: 'blocker' });
    await req(cookie).post(`/api/projects/${project.id}/defects`).send({ title: 'Minor one', severity: 'minor' });

    const blockers = await req(cookie).get(`/api/projects/${project.id}/defects?severity=blocker`);
    expect(blockers.body.meta.total).toBe(1);
    expect(blockers.body.data[0].severity).toBe('blocker');

    const open = await req(cookie).get(`/api/projects/${project.id}/defects?status=open`);
    expect(open.body.meta.total).toBe(2);
  });
});
