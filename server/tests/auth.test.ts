import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { query } from '../db/pool';
import { createApp } from '../app';
import { app, createSession, createUser, login, nextId, req } from './helpers';

describe('authentication', () => {
  it('logs in with valid credentials, sets an httpOnly session cookie and returns the user', async () => {
    const user = await createUser('tester', 'auth');
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: user.email, password: user.password });

    expect(res.status).toBe(201);
    expect(res.body.data.email).toBe(user.email.toLowerCase());
    expect(res.body.data).not.toHaveProperty('password_hash');
    const cookie = (res.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('rejects an invalid password with 401 and a generic message', async () => {
    const user = await createUser('tester', 'auth');
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: user.email, password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid email or password');
  });

  it('rejects an unknown account with 401 (no user enumeration)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: `ghost-${nextId()}@qa.test.local`, password: 'whatever123' });
    expect(res.status).toBe(401);
    expect(res.body.error.message).toBe('Invalid email or password');
  });

  it('validates the login payload', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: 'not-an-email', password: '' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('bad_request');
    expect(Array.isArray(res.body.error.details)).toBe(true);
  });

  it('returns 401 for /api/auth/me without a session', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('supports logout and revokes the session', async () => {
    const { cookie } = await createSession('tester', 'logout');
    const me = await req(cookie).get('/api/auth/me');
    expect(me.status).toBe(200);

    const out = await req(cookie).post('/api/auth/logout');
    expect(out.status).toBe(200);

    const after = await req(cookie).get('/api/auth/me');
    expect(after.status).toBe(401);
  });

  it('treats an expired session as unauthenticated', async () => {
    const { cookie, user } = await createSession('tester', 'exp');
    await query('UPDATE sessions SET expires_at = now() - interval \'1 minute\' WHERE user_id = $1', [user.id]);
    const res = await req(cookie).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('revokes sessions when a user is deactivated', async () => {
    const admin = await createSession('admin', 'deact-admin');
    const victim = await createUser('tester', 'victim');
    const victimCookie = await login(victim);
    expect((await req(victimCookie).get('/api/auth/me')).status).toBe(200);

    const res = await req(admin.cookie).patch(`/api/auth/users/${victim.id}`).send({ isActive: false });
    expect(res.status).toBe(200);
    expect((await req(victimCookie).get('/api/auth/me')).status).toBe(401);
  });

  it('rejects login attempts without the X-Requested-With header (CSRF defence)', async () => {
    const user = await createUser('tester', 'csrf');
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: user.email, password: user.password });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/X-Requested-With/);
  });

  it('rejects cross-origin mutations', async () => {
    const { cookie } = await createSession('tester', 'origin');
    const res = await req(cookie)
      .post('/api/projects')
      .set('Origin', 'https://evil.example')
      .send({ projectKey: 'EVIL1', name: 'Evil project' });
    expect(res.status).toBe(403);
    expect(res.body.error.message).toMatch(/Cross-origin/);
  });

  it('rate-limits repeated login attempts for one account', async () => {
    const limited = createAppWithLowLoginLimit();
    const user = await createUser('tester', 'rl');
    for (let i = 0; i < 3; i++) {
      await request(limited)
        .post('/api/auth/login')
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({ email: user.email, password: 'bad-password' });
    }
    const res = await request(limited)
      .post('/api/auth/login')
      .set('X-Requested-With', 'XMLHttpRequest')
      .send({ email: user.email, password: 'bad-password' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('rate_limited');
  });
});

function createAppWithLowLoginLimit() {
  // Separate app instance so the low limit does not affect other tests.
  return createApp({ rateLimitAuth: 3, rateLimitApi: 1000000 });
}
