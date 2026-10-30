import { describe, expect, it } from 'vitest';
import { createCase, createProject, createSession, nextId, req } from './helpers';

describe('test cases API', () => {
  it('creates and reads a test case with defaults', async () => {
    const { cookie } = await createSession('tester', 'case');
    const project = await createProject(cookie);
    const res = await req(cookie).post(`/api/projects/${project.id}/cases`).send({ title: 'Login happy path' });

    expect(res.status).toBe(201);
    expect(res.body.data.priority).toBe('medium');
    expect(res.body.data.case_type).toBe('functional');
    expect(res.body.data.is_mandatory).toBe(true);
    expect(res.body.data.archived_at).toBeNull();
  });

  it('rejects a too-short title', async () => {
    const { cookie } = await createSession('tester', 'case');
    const project = await createProject(cookie);
    const res = await req(cookie).post(`/api/projects/${project.id}/cases`).send({ title: 'ab' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.some((d: { path: string }) => d.path === 'title')).toBe(true);
  });

  it('rejects an invalid priority enum value', async () => {
    const { cookie } = await createSession('tester', 'case');
    const project = await createProject(cookie);
    const res = await req(cookie).post(`/api/projects/${project.id}/cases`).send({ title: 'Valid title', priority: 'urgent' });
    expect(res.status).toBe(400);
  });

  it('rejects a case created for a nonexistent project', async () => {
    const { cookie } = await createSession('tester', 'case');
    const res = await req(cookie)
      .post('/api/projects/00000000-0000-4000-8000-000000000000/cases')
      .send({ title: 'Orphan case' });
    expect(res.status).toBe(404);
  });

  it('ignores unknown fields (mass assignment protection)', async () => {
    const { cookie } = await createSession('tester', 'case');
    const project = await createProject(cookie);
    const res = await req(cookie)
      .post(`/api/projects/${project.id}/cases`)
      .send({ title: 'Sneaky fields', project_id: 'hacked', archived_at: '2020-01-01', created_by: 'nope' });
    expect(res.status).toBe(201);
    expect(res.body.data.project_id).toBe(project.id);
    expect(res.body.data.archived_at).toBeNull();
  });

  it('filters by priority and search term, and paginates', async () => {
    const { cookie } = await createSession('tester', 'case');
    const project = await createProject(cookie);
    const unique = nextId('S');
    for (let i = 0; i < 3; i++) {
      await req(cookie)
        .post(`/api/projects/${project.id}/cases`)
        .send({ title: `${unique} searchable case ${i}`, priority: i === 0 ? 'critical' : 'low' })
        .expect(201);
    }

    const critical = await req(cookie).get(`/api/projects/${project.id}/cases?priority=critical`);
    expect(critical.body.data).toHaveLength(1);
    expect(critical.body.data[0].priority).toBe('critical');

    const search = await req(cookie).get(`/api/projects/${project.id}/cases?query=${unique}`);
    expect(search.body.meta.total).toBe(3);

    const paged = await req(cookie).get(`/api/projects/${project.id}/cases?pageSize=2&page=2`);
    expect(paged.body.data).toHaveLength(1);
    expect(paged.body.meta.totalPages).toBe(2);
  });

  it('rejects an out-of-range pageSize', async () => {
    const { cookie } = await createSession('tester', 'case');
    const project = await createProject(cookie);
    const res = await req(cookie).get(`/api/projects/${project.id}/cases?pageSize=9999`);
    expect(res.status).toBe(400);
  });

  it('does not allow SQL injection through the search parameter', async () => {
    const { cookie } = await createSession('tester', 'case');
    const project = await createProject(cookie);
    await createCase(cookie, project.id, 'Legit case title');
    const attack = encodeURIComponent("' OR 1=1; DROP TABLE users; --");
    const res = await req(cookie).get(`/api/projects/${project.id}/cases?query=${attack}`);
    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBe(0);
    // table still exists
    const users = await req(cookie).get('/api/auth/users');
    expect(users.status).toBe(200);
  });

  it('archives and restores a test case', async () => {
    const { cookie } = await createSession('qa_lead', 'case');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);

    const archived = await req(cookie).post(`/api/cases/${testCase.id}/archive`);
    expect(archived.status).toBe(200);
    expect(archived.body.data.archived_at).not.toBeNull();

    const list = await req(cookie).get(`/api/projects/${project.id}/cases`);
    expect(list.body.data.find((c: { id: string }) => c.id === testCase.id)).toBeUndefined();

    const archivedList = await req(cookie).get(`/api/projects/${project.id}/cases?archived=true`);
    expect(archivedList.body.data.some((c: { id: string }) => c.id === testCase.id)).toBe(true);

    const restored = await req(cookie).post(`/api/cases/${testCase.id}/unarchive`);
    expect(restored.status).toBe(200);
    expect(restored.body.data.archived_at).toBeNull();
  });

  it('forbids testers from archiving or deleting cases', async () => {
    const { cookie: testerCookie } = await createSession('tester', 'case');
    const { cookie: leadCookie } = await createSession('qa_lead', 'case');
    const project = await createProject(leadCookie);
    const testCase = await createCase(leadCookie, project.id);

    expect((await req(testerCookie).post(`/api/cases/${testCase.id}/archive`)).status).toBe(403);
    expect((await req(testerCookie).delete(`/api/cases/${testCase.id}`)).status).toBe(403);
  });

  it('deletes a case without execution history', async () => {
    const { cookie } = await createSession('qa_lead', 'case');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);
    const del = await req(cookie).delete(`/api/cases/${testCase.id}`);
    expect(del.status).toBe(200);
    expect((await req(cookie).get(`/api/cases/${testCase.id}`)).status).toBe(404);
  });

  it('blocks editing an archived case', async () => {
    const { cookie } = await createSession('qa_lead', 'case');
    const project = await createProject(cookie);
    const testCase = await createCase(cookie, project.id);
    await req(cookie).post(`/api/cases/${testCase.id}/archive`).expect(200);
    const res = await req(cookie).patch(`/api/cases/${testCase.id}`).send({ title: 'Trying to edit' });
    expect(res.status).toBe(409);
  });
});
