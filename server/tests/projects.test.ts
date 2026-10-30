import { describe, expect, it } from 'vitest';
import { query } from '../db/pool';
import { createCase, createProject, createSession, nextId, req } from './helpers';

describe('projects API', () => {
  it('creates, reads, updates and lists projects', async () => {
    const { cookie } = await createSession('qa_lead', 'proj');
    const project = await createProject(cookie);

    const read = await req(cookie).get(`/api/projects/${project.id}`);
    expect(read.status).toBe(200);
    expect(read.body.data.project_key).toBe(project.project_key);

    const patched = await req(cookie).patch(`/api/projects/${project.id}`).send({ name: 'Renamed suite' });
    expect(patched.status).toBe(200);
    expect(patched.body.data.name).toBe('Renamed suite');

    const list = await req(cookie).get('/api/projects?pageSize=50');
    expect(list.status).toBe(200);
    expect(Array.isArray(list.body.data)).toBe(true);
    expect(list.body.meta).toHaveProperty('total');
    expect(list.body.data.some((p: { id: string }) => p.id === project.id)).toBe(true);
  });

  it('rejects an invalid project key', async () => {
    const { cookie } = await createSession('qa_lead', 'proj');
    const res = await req(cookie).post('/api/projects').send({ projectKey: 'bad key!', name: 'Invalid key project' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.some((d: { path: string }) => d.path === 'projectKey')).toBe(true);
  });

  it('rejects duplicate project keys with 409', async () => {
    const { cookie } = await createSession('qa_lead', 'proj');
    const key = nextId('DUP').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    await req(cookie).post('/api/projects').send({ projectKey: key, name: 'First project' }).expect(201);
    const dup = await req(cookie).post('/api/projects').send({ projectKey: key, name: 'Second project' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('conflict');
  });

  it('forbids testers from creating projects', async () => {
    const { cookie } = await createSession('tester', 'proj');
    const res = await req(cookie).post('/api/projects').send({ projectKey: 'NOPE1', name: 'Nope project' });
    expect(res.status).toBe(403);
  });

  it('requires authentication for project listing', async () => {
    const res = await req().get('/api/projects');
    expect(res.status).toBe(401);
  });

  it('blocks project deletion while cases or defects exist (no orphaned data)', async () => {
    const { cookie, user } = await createSession('admin', 'proj');
    const project = await createProject(cookie);
    await createCase(cookie, project.id);

    const blocked = await req(cookie).delete(`/api/projects/${project.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.details.testCaseCount).toBe(1);

    // still exists
    const still = await req(cookie).get(`/api/projects/${project.id}`);
    expect(still.status).toBe(200);
    expect(user.role).toBe('admin');
  });

  it('deletes an empty project and cascades its taxonomy', async () => {
    const { cookie } = await createSession('admin', 'proj');
    const project = await createProject(cookie);
    const mod = await req(cookie).post(`/api/projects/${project.id}/modules`).send({ name: `Mod ${nextId()}` });
    expect(mod.status).toBe(201);

    const del = await req(cookie).delete(`/api/projects/${project.id}`);
    expect(del.status).toBe(200);

    const modules = await query('SELECT count(*)::int AS count FROM modules WHERE project_id = $1', [project.id]);
    expect(modules.rows[0].count).toBe(0);
  });

  it('forbids non-admins from deleting projects', async () => {
    const { cookie } = await createSession('qa_lead', 'proj');
    const project = await createProject(cookie);
    const res = await req(cookie).delete(`/api/projects/${project.id}`);
    expect(res.status).toBe(403);
  });

  it('blocks deleting a module referenced by test cases (via API) but detaches safely on allowed delete', async () => {
    const { cookie } = await createSession('qa_lead', 'proj');
    const project = await createProject(cookie);
    const mod = await req(cookie).post(`/api/projects/${project.id}/modules`).send({ name: `Mod ${nextId()}` });
    const categoryId = (await req(cookie).post(`/api/projects/${project.id}/categories`).send({ name: `Cat ${nextId()}` })).body.data.id;
    const testCase = await createCase(cookie, project.id);

    const assigned = await req(cookie)
      .patch(`/api/cases/${testCase.id}`)
      .send({ moduleId: mod.body.data.id, categoryId });
    expect(assigned.status).toBe(200);

    const removed = await req(cookie).delete(`/api/projects/${project.id}/modules/${mod.body.data.id}`);
    expect(removed.status).toBe(200);

    const after = await req(cookie).get(`/api/cases/${testCase.id}`);
    expect(after.body.data.module_id).toBeNull();
    expect(after.body.data.category_id).toBe(categoryId);
  });

  it('rejects assigning a module from another project', async () => {
    const { cookie } = await createSession('qa_lead', 'proj');
    const projectA = await createProject(cookie);
    const projectB = await createProject(cookie);
    const modB = await req(cookie).post(`/api/projects/${projectB.id}/modules`).send({ name: `Mod ${nextId()}` });
    const caseA = await createCase(cookie, projectA.id);

    const res = await req(cookie).patch(`/api/cases/${caseA.id}`).send({ moduleId: modB.body.data.id });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toMatch(/different project/);
  });

  it('returns 404 for an unknown project', async () => {
    const { cookie } = await createSession('tester', 'proj');
    const res = await req(cookie).get('/api/projects/00000000-0000-4000-8000-000000000000');
    expect(res.status).toBe(404);
  });
});
