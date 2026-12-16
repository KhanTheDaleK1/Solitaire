import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const PORT = 34567;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = 'test-admin-token-iter1';

let server: ChildProcess;
let workdir: string;

async function waitForServer(timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/auth/status`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('server did not start in time');
}

before(async () => {
  // Run the server from a temp copy so tests never touch the repo .env / data.
  const repoRoot = process.cwd();
  workdir = mkdtempSync(path.join(tmpdir(), 'solitaire-test-'));
  const { cpSync } = await import('node:fs');
  cpSync(path.join(repoRoot, 'server.js'), path.join(workdir, 'server.js'));
  cpSync(path.join(repoRoot, 'dist'), path.join(workdir, 'dist'), { recursive: true });
  server = spawn(process.execPath, ['server.js'], {
    cwd: workdir,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', SOLITAIRE_ADMIN_TOKEN: ADMIN },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(async () => {
  server?.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  if (workdir) rmSync(workdir, { recursive: true, force: true });
});

describe('server API', () => {
  it('GET / serves the SPA and /api/auth/status reports config booleans', async () => {
    const home = await fetch(`${BASE}/`);
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.match(html, /Solitaire/);
    const res = await fetch(`${BASE}/api/auth/status`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(typeof body.githubConfigured, 'boolean');
    assert.equal(typeof body.googleConfigured, 'boolean');
    assert.match(body.callbackUrl, /\/api\/auth\/github\/callback$/);
  });

  it('POST /api/auth/configure rejects unauthenticated writes (401)', async () => {
    const res = await fetch(`${BASE}/api/auth/configure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ githubClientId: 'x', githubClientSecret: 'y' }),
    });
    assert.equal(res.status, 401);
  });

  it('POST /api/auth/configure accepts the admin token and persists .env (0600)', async () => {
    const res = await fetch(`${BASE}/api/auth/configure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN },
      body: JSON.stringify({ githubClientId: 'testid123', githubClientSecret: 'testsecret456' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.githubConfigured, true);
    const { readFileSync, statSync } = await import('node:fs');
    const envText = readFileSync(path.join(workdir, '.env'), 'utf8');
    assert.match(envText, /GITHUB_CLIENT_ID=testid123/);
    // Owner-only permissions (POSIX). Skip mode check on non-POSIX.
    if (process.platform !== 'win32') {
      const mode = statSync(path.join(workdir, '.env')).mode & 0o777;
      assert.equal(mode, 0o600);
    }
  });

  it('setEnvVar injection via newline in secret cannot create extra keys', async () => {
    const res = await fetch(`${BASE}/api/auth/configure`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN },
      body: JSON.stringify({ githubClientId: `evil\nINJECTED=1`, githubClientSecret: 's' }),
    });
    assert.equal(res.status, 200);
    const { readFileSync } = await import('node:fs');
    const envText = readFileSync(path.join(workdir, '.env'), 'utf8');
    assert.doesNotMatch(envText, /^INJECTED=/m);
  });

  it('Google profile sign-in returns a sanitized user; bad email is 400', async () => {
    const ok = await fetch(`${BASE}/api/auth/google/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'Player@Example.com', name: '<script>alert(1)</script>' }),
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.user.provider, 'google');
    assert.equal(body.user.email, 'player@example.com');
    const bad = await fetch(`${BASE}/api/auth/google/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email' }),
    });
    assert.equal(bad.status, 400);
  });

  it('cloud sync round-trips stats and requires uid', async () => {
    const missing = await fetch(`${BASE}/api/cloud/sync?uid=`);
    assert.equal(missing.status, 400);
    const post = await fetch(`${BASE}/api/cloud/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: 'test-uid-1', stats: { gamesPlayed: 3 }, user: null }),
    });
    assert.equal(post.status, 200);
    const get = await fetch(`${BASE}/api/cloud/sync?uid=test-uid-1`);
    assert.equal(get.status, 200);
    const body = await get.json();
    assert.equal(body.stats.gamesPlayed, 3);
    assert.ok(body.stats.updatedAt);
  });

  it('path traversal does not escape dist', async () => {
    const res = await fetch(`${BASE}/../server.js`);
    const text = await res.text();
    assert.doesNotMatch(text, /createServer/);
  });

  it('OAuth popup pages contain no wildcard postMessage and no hardcoded personal prefill', async () => {
    // Google popup is always available (no Google credentials configured in tests).
    const res = await fetch(`${BASE}/api/auth/google`, { redirect: 'manual' });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.doesNotMatch(html, /postMessage\([^)]*'\*'/);
    assert.doesNotMatch(html, /evan\.t\.beechem@gmail\.com/);
    assert.match(html, /window\.location\.origin/);
  });
});
