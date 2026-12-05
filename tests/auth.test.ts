// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../worker/index';
import { lineEmail } from '../worker/auth';
import type { Env } from '../worker/d1';
import { createMigratedD1 } from './helpers/migratedD1';

const ORIGIN = 'http://localhost:8787';
let env: Env;

function call(path: string, init: RequestInit = {}) {
  return worker.fetch(new Request(`${ORIGIN}${path}`, init), env);
}

function signIn(provider: string) {
  return call('/api/auth/sign-in/social', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN },
    body: JSON.stringify({ provider, callbackURL: '/' }),
  });
}

beforeEach(() => {
  env = {
    DB: createMigratedD1(),
    ASSETS: { fetch: async () => new Response('asset') },
    BETTER_AUTH_SECRET: 'test-secret-0123456789abcdef0123456789',
    BETTER_AUTH_URL: ORIGIN,
    GOOGLE_CLIENT_ID: 'google-client',
    GOOGLE_CLIENT_SECRET: 'google-secret',
    LINE_CHANNEL_ID: 'line-channel',
    LINE_CHANNEL_SECRET: 'line-secret',
  };
});

describe('login (Better Auth on D1)', () => {
  it('reports only configured providers and never their secrets', async () => {
    const res = await call('/api/auth-providers');
    expect(await res.json()).toEqual({ google: true, line: true });
    delete env.LINE_CHANNEL_SECRET;
    const text = await (await call('/api/auth-providers')).text();
    expect(JSON.parse(text)).toEqual({ google: true, line: false });
    expect(text).not.toContain('secret');
  });

  it('is unavailable until the secret and a provider are set', async () => {
    delete env.BETTER_AUTH_SECRET;
    expect((await signIn('google')).status).toBe(503);
    expect(await (await call('/api/auth-providers')).json()).toEqual({
      google: false,
      line: false,
    });
  });

  it('starts Google sign-in and stores the state in D1', async () => {
    const res = await signIn('google');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const { url } = (await res.json()) as { url: string };
    const u = new URL(url);
    expect(u.origin).toBe('https://accounts.google.com');
    expect(u.searchParams.get('client_id')).toBe('google-client');
    expect(u.searchParams.get('redirect_uri')).toBe(
      `${ORIGIN}/api/auth/callback/google`,
    );
    const rows = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM verification',
    ).first<{ n: number }>();
    expect(rows?.n).toBe(1);
  });

  it('asks LINE only for openid and profile (no email)', async () => {
    const res = await signIn('line');
    const { url } = (await res.json()) as { url: string };
    const u = new URL(url);
    expect(u.origin).toBe('https://access.line.me');
    expect(u.searchParams.get('scope')).toBe('openid profile');
    expect(lineEmail('U1234abcd')).toBe('line-u1234abcd@users.lespot.invalid');
  });

  it('returns no session for anonymous visitors', async () => {
    const res = await call('/api/auth/get-session');
    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });
});
