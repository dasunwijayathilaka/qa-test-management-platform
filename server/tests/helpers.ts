import request from 'supertest';
import { createApp } from '../app';
import { query } from '../db/pool';
import { hashPassword } from '../lib/password';
import type { Role } from '../modules/auth/types';

export const app = createApp();

let counter = 0;
export function nextId(prefix = 'x'): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  role: Role;
  displayName: string;
}

export async function createUser(role: Role, label = 'user'): Promise<TestUser> {
  const email = `${label}-${nextId()}@qa.test.local`;
  const password = 'TestPass!2345';
  const displayName = `${label}-${counter}`;
  const hash = await hashPassword(password);
  const result = await query<{ id: string }>(
    'INSERT INTO users (email, password_hash, display_name, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [email, hash, displayName, role]
  );
  return { id: result.rows[0].id, email, password, role, displayName };
}

export async function login(user: TestUser): Promise<string> {
  const res = await request(app)
    .post('/api/auth/login')
    .set('X-Requested-With', 'XMLHttpRequest')
    .send({ email: user.email, password: user.password });
  if (res.status !== 201) {
    throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  const cookies = (res.headers['set-cookie'] ?? []) as unknown as string[];
  return cookies.map((c) => c.split(';')[0]).join('; ');
}

export async function createSession(role: Role, label = 'user') {
  const user = await createUser(role, label);
  const cookie = await login(user);
  return { user, cookie };
}

/**
 * Authenticated request helper (also satisfies the CSRF custom-header rule).
 * supertest v7 returns a method-builder from request(app), so we wrap it.
 */
export function req(cookie?: string) {
  const builder = request(app);
  const make = (method: 'get' | 'post' | 'patch' | 'put' | 'delete') => (path: string) => {
    const test = builder[method](path);
    if (cookie) test.set('Cookie', cookie);
    test.set('X-Requested-With', 'XMLHttpRequest');
    return test;
  };
  return { get: make('get'), post: make('post'), patch: make('patch'), put: make('put'), delete: make('delete') };
}

let setupCookiePromise: Promise<string> | null = null;
/** Shared setup account (qa_lead): project creation is a setup concern, not the subject of role tests. */
function setupCookie(): Promise<string> {
  if (!setupCookiePromise) {
    setupCookiePromise = createSession('qa_lead', 'setup').then((s) => s.cookie);
  }
  return setupCookiePromise;
}

export async function createProject(_cookie?: string, key?: string) {
  const cookie = await setupCookie();
  const projectKey = (key ?? nextId('P')).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'PRJ';
  const res = await req(cookie)
    .post('/api/projects')
    .send({ projectKey, name: `Project ${projectKey}`, description: 'test project' });
  if (res.status !== 201) throw new Error(`createProject failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; project_key: string; name: string };
}

export async function createCase(cookie: string, projectId: string, title?: string) {
  const res = await req(cookie)
    .post(`/api/projects/${projectId}/cases`)
    .send({ title: title ?? `Case ${nextId('c')}`, priority: 'high', caseType: 'functional' });
  if (res.status !== 201) throw new Error(`createCase failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as { id: string; project_id: string; title: string };
}
