import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, createProject, createSession, req } from './helpers';

describe('security behaviour', () => {
  it('serves health without auth and sets security headers', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
  });

  it('returns a consistent JSON error for unknown routes', async () => {
    const res = await request(app).get('/api/definitely-not-a-route');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('not_found');
    expect(res.body).not.toHaveProperty('stack');
  });

  it('handles malformed JSON without leaking details', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send('{"email": ');
    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Malformed JSON body');
    expect(JSON.stringify(res.body)).not.toMatch(/workspace|node_modules|at Object\./);
  });

  it('rejects oversized payloads with 413', async () => {
    const big = JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(200_000) });
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send(big);
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('payload_too_large');
  });

  it('does not send CORS headers to disallowed origins', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('sends CORS headers to the configured app origin', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'http://localhost:3001');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:3001');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('requires authentication on every protected API namespace', async () => {
    const paths = [
      '/api/projects',
      '/api/dashboard',
      '/api/auth/users',
      '/api/cases/00000000-0000-4000-8000-000000000000',
      '/api/defects/00000000-0000-4000-8000-000000000000'
    ];
    for (const path of paths) {
      const res = await request(app).get(path);
      expect(res.status, `${path} must require auth`).toBe(401);
    }
  });

  it('rejects unauthenticated mutations', async () => {
    const res = await request(app)
      .post('/api/projects')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ projectKey: 'NOAU1', name: 'No auth project' });
    expect(res.status).toBe(401);
  });

  it('keeps other users out of admin-only operations (IDOR check)', async () => {
    const { cookie: tester } = await createSession('tester', 'sec');
    const { user: admin } = await createSession('admin', 'sec');
    const res = await req(tester).patch(`/api/auth/users/${admin.id}`).send({ role: 'tester' });
    expect(res.status).toBe(403);
  });

  it('validates route parameters as UUIDs', async () => {
    const { cookie } = await createSession('tester', 'sec');
    const res = await req(cookie).get('/api/cases/definitely-not-a-uuid');
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('bad_request');
  });

  it('does not expose password hashes in any user listing', async () => {
    const { cookie } = await createSession('admin', 'sec');
    const res = await req(cookie).get('/api/auth/users');
    expect(res.status).toBe(200);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain('password_hash');
    expect(raw).not.toContain('scrypt$');
  });

  it('gates project mutation by role for authenticated non-managers', async () => {
    const { cookie: lead } = await createSession('qa_lead', 'sec');
    const { cookie: tester } = await createSession('tester', 'sec');
    const project = await createProject(lead);

    // read access is part of the shared-workspace model
    const read = await req(tester).get(`/api/projects/${project.id}`);
    expect(read.status).toBe(200);

    const write = await req(tester).patch(`/api/projects/${project.id}`).send({ name: 'Hijacked' });
    expect(write.status).toBe(403);
  });
});
