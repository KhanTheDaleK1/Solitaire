import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const PORT = 34567;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = 'test-admin-token-iter1';

let server: ChildProcess;
let workdir: string;
let ghStub: Server;
let ghMode = 'ok';

function syncTokenFor(uid: string): string {
  return createHmac('sha256', ADMIN).update(uid).digest('hex');
}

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
  // Stub GitHub API so /api/auth/github/profile tests are hermetic.
  ghStub = createServer((req, res) => {
    if (ghMode === 'ratelimit') {
      res.writeHead(403, { 'Content-Type': 'application/json', 'Retry-After': '60' });
      res.end(JSON.stringify({ message: 'API rate limit exceeded' }));
    } else if (ghMode === '500') {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'boom' }));
    } else if (ghMode === 'missing') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 42, login: 'octocat', name: 'The Octocat', email: null, avatar_url: 'https://avatars.githubusercontent.com/u/42' }));
    }
  });
  await new Promise<void>((resolve) => ghStub.listen(0, '127.0.0.1', resolve));
  const ghPort = (ghStub.address() as AddressInfo).port;

  // Run the server from a temp copy so tests never touch the repo .env / data.
  const repoRoot = process.cwd();
  workdir = mkdtempSync(path.join(tmpdir(), 'solitaire-test-'));
  const { cpSync } = await import('node:fs');
  cpSync(path.join(repoRoot, 'server.js'), path.join(workdir, 'server.js'));
  cpSync(path.join(repoRoot, 'dist'), path.join(workdir, 'dist'), { recursive: true });
  server = spawn(process.execPath, ['server.js'], {
    cwd: workdir,
    env: {
      ...process.env, PORT: String(PORT), HOST: '127.0.0.1',
      SOLITAIRE_ADMIN_TOKEN: ADMIN,
      GITHUB_API_BASE: `http://127.0.0.1:${ghPort}`
    },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(async () => {
  server?.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  ghStub?.close();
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

  it('cloud sync requires per-user token: 401 without, 403 cross-uid, 200 with own token', async () => {
    const uid = 'test-uid-1';
    const token = syncTokenFor(uid);
    const otherToken = syncTokenFor('someone-else');

    const missing = await fetch(`${BASE}/api/cloud/sync?uid=`);
    assert.equal(missing.status, 400);

    const noTokenPost = await fetch(`${BASE}/api/cloud/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid, stats: { gamesPlayed: 3 }, user: null }),
    });
    assert.equal(noTokenPost.status, 401);

    const noTokenGet = await fetch(`${BASE}/api/cloud/sync?uid=${uid}`);
    assert.equal(noTokenGet.status, 401);

    const crossPost = await fetch(`${BASE}/api/cloud/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${otherToken}` },
      body: JSON.stringify({ uid, stats: { gamesPlayed: 3 }, user: null }),
    });
    assert.equal(crossPost.status, 403);

    const crossGet = await fetch(`${BASE}/api/cloud/sync?uid=${uid}`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert.equal(crossGet.status, 403);

    const post = await fetch(`${BASE}/api/cloud/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ uid, stats: { gamesPlayed: 3 }, user: null }),
    });
    assert.equal(post.status, 200);

    const get = await fetch(`${BASE}/api/cloud/sync?uid=${uid}`, {
      headers: { 'X-Sync-Token': token },
    });
    assert.equal(get.status, 200);
    const body = await get.json();
    assert.equal(body.stats.gamesPlayed, 3);
    assert.ok(body.stats.updatedAt);
  });

  it('cloud sync guest uids remain unauthenticated (compat)', async () => {
    const post = await fetch(`${BASE}/api/cloud/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: 'guest_1', stats: { gamesPlayed: 1 }, user: null }),
    });
    assert.equal(post.status, 200);
    const get = await fetch(`${BASE}/api/cloud/sync?uid=guest_1`);
    assert.equal(get.status, 200);
  });

  it('Google profile response is labelled unverified with a sync token', async () => {
    const res = await fetch(`${BASE}/api/auth/google/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sync@example.com', name: 'Sync User' }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.user.unverified, true);
    assert.equal(body.user.syncToken, syncTokenFor(body.user.uid));
  });

  it('GitHub profile: ok is unverified, 404 stays 404, rate-limit/upstream errors are 502 without a fabricated user', async () => {
    ghMode = 'ok';
    const ok = await fetch(`${BASE}/api/auth/github/profile?username=octocat`);
    assert.equal(ok.status, 200);
    const okBody = await ok.json();
    assert.equal(okBody.user.unverified, true);
    assert.equal(okBody.user.uid, 'gh_42');
    assert.equal(okBody.user.syncToken, syncTokenFor('gh_42'));

    ghMode = 'missing';
    const missing = await fetch(`${BASE}/api/auth/github/profile?username=ghost-user-xyz`);
    assert.equal(missing.status, 404);
    const missingBody = await missing.json();
    assert.equal(missingBody.user, undefined);

    ghMode = 'ratelimit';
    const limited = await fetch(`${BASE}/api/auth/github/profile?username=octocat`);
    assert.equal(limited.status, 502);
    const limitedBody = await limited.json();
    assert.equal(limitedBody.user, undefined);
    assert.match(limitedBody.error, /rate limit/i);

    ghMode = '500';
    const broken = await fetch(`${BASE}/api/auth/github/profile?username=octocat`);
    assert.equal(broken.status, 502);
    const brokenBody = await broken.json();
    assert.equal(brokenBody.user, undefined);

    ghMode = 'ok';
  });

  it('path traversal does not escape dist', async () => {
    const res = await fetch(`${BASE}/../server.js`);
    const text = await res.text();
    assert.doesNotMatch(text, /createServer/);
  });

  it('server survives a newline-poisoned client id in the OAuth redirect Location header', async () => {
    // Regression: the injection test above puts a newline into the stored
    // GitHub client id; building the 302 Location from it unencoded threw
    // ERR_INVALID_CHAR and crashed the whole server.
    const res = await fetch(`${BASE}/api/auth/github`, { redirect: 'manual' });
    const loc = res.headers.get('location') || '';
    assert.ok([200, 302].includes(res.status), `unexpected status ${res.status}`);
    assert.doesNotMatch(loc, /[\r\n]/);
    await res.text().catch(() => '');
    const status = await fetch(`${BASE}/api/auth/status`);
    assert.equal(status.status, 200);
  });

  it('OAuth popup pages label instant profiles as unverified', async () => {
    // The GitHub popup is a 302 to real OAuth once credentials are
    // configured (the earlier configure test sets them), otherwise it is the
    // unverified instant-profile form. Accept either, but never a 200
    // instant-profile page without the unverified label.
    const gh = await fetch(`${BASE}/api/auth/github`, { redirect: 'manual' });
    assert.ok([200, 302].includes(gh.status));
    if (gh.status === 200) {
      const ghHtml = await gh.text();
      assert.match(ghHtml, /Unverified instant profile/);
    } else {
      await gh.text().catch(() => '');
    }
    const res = await fetch(`${BASE}/api/auth/google`, { redirect: 'manual' });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Unverified instant profile/);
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
