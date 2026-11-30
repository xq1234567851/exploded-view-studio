import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function withServer(fn) {
  let lastErr;
  // A random port can clash with another listener; retry startup a few times
  // instead of failing the suite. Assertion failures inside fn propagate at
  // once (they are not startup problems and must not be retried).
  for (let attempt = 0; attempt < 4; attempt++) {
    const port = 4100 + Math.floor(Math.random() * 500);
    const child = spawn(process.execPath, [path.join(ROOT, 'tools', 'serve.mjs')], {
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('serve.mjs startup timeout')), 5000);
      timer.unref();
    });
    timeout.catch(() => {});
    const died = once(child, 'exit').then(() => {
      throw new Error('serve.mjs exited before listening');
    });
    died.catch(() => {});
    let ready = false;
    try {
      await Promise.race([once(child.stdout, 'data'), died, timeout]);
      ready = true;
    } catch (err) {
      lastErr = err;
    } finally {
      clearTimeout(timer);
    }
    if (!ready) {
      if (child.exitCode === null) child.kill();
      continue;
    }
    try {
      await fn(port);
      return;
    } finally {
      if (child.exitCode === null) child.kill();
      if (child.exitCode === null) await once(child, 'exit');
    }
  }
  throw lastErr;
}

// Raw request: fetch() normalises dot segments client-side, which would hide
// the traversal from the server under test.
function rawGet(port, requestPath, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: requestPath, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        type: res.headers['content-type'] || '',
        headers: res.headers,
        body: Buffer.concat(chunks),
      }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('serve.mjs serves repo files and directory indexes', async () => {
  await withServer(async (port) => {
    const file = await rawGet(port, '/package.json');
    assert.equal(file.status, 200);
    const index = await rawGet(port, '/');
    assert.equal(index.status, 200);
    assert.match(index.type, /text\/html/);
  });
});

test('serve.mjs rejects paths that resolve outside the repo root', async () => {
  await withServer(async (port) => {
    // Bare and single-encoded dot segments are normalised by the URL parser
    // before the check; an encoded slash hides the dot segment from it and
    // reaches path.join decoded.
    const normalized = await rawGet(port, '/../package.json');
    assert.equal(normalized.status, 200);
    const up = await rawGet(port, '/%2e%2e%2fpackage.json');
    assert.equal(up.status, 403);
    // A sibling directory whose name starts with the repo directory name must
    // not slip through a bare prefix check.
    const sibling = await rawGet(port, `/%2e%2e%2f${path.basename(ROOT)}-evil/secret`);
    assert.equal(sibling.status, 403);
  });
});

test('serve.mjs answers malformed URIs with 400 instead of crashing', async () => {
  await withServer(async (port) => {
    const bad = await rawGet(port, '/%zz');
    assert.equal(bad.status, 400);
    const alive = await rawGet(port, '/package.json');
    assert.equal(alive.status, 200);
  });
});

test('serve.mjs survives a null-byte path instead of crashing', async () => {
  await withServer(async (port) => {
    const nul = await rawGet(port, '/%00');
    assert.equal(nul.status, 400);
    const suffix = await rawGet(port, '/package.json%00.png');
    assert.equal(suffix.status, 400);
    const alive = await rawGet(port, '/package.json');
    assert.equal(alive.status, 200);
  });
});

test('serve.mjs hides dotfiles such as .git', async () => {
  await withServer(async (port) => {
    const git = await rawGet(port, '/.git/config');
    assert.equal(git.status, 404);
    const ignore = await rawGet(port, '/.gitignore');
    assert.equal(ignore.status, 404);
    const nested = await rawGet(port, '/src/.hidden');
    assert.equal(nested.status, 404);
    const ok = await rawGet(port, '/package.json');
    assert.equal(ok.status, 200);
  });
});

test('serve.mjs rejects foreign Host headers (DNS rebinding)', async () => {
  await withServer(async (port) => {
    const evil = await rawGet(port, '/package.json', { Host: 'evil.example.com' });
    assert.equal(evil.status, 403);
    const loop = await rawGet(port, '/package.json', { Host: `127.0.0.1:${port}` });
    assert.equal(loop.status, 200);
    const name = await rawGet(port, '/package.json', { Host: `localhost:${port}` });
    assert.equal(name.status, 200);
  });
});

test('serve.mjs sends correct MIME for web assets', async () => {
  await withServer(async (port) => {
    const glb = await rawGet(port, '/assets/model.web.glb');
    assert.equal(glb.status, 200);
    assert.equal(glb.type, 'model/gltf-binary');
    const font = await rawGet(port, '/assets/fonts/InterVariable.woff2');
    assert.equal(font.type, 'font/woff2');
  });
});

test('serve.mjs supports single-range requests for video seeking', async () => {
  await withServer(async (port) => {
    const full = await rawGet(port, '/package.json');
    const size = full.body.length;
    const part = await rawGet(port, '/package.json', { Range: 'bytes=0-99' });
    assert.equal(part.status, 206);
    assert.equal(part.headers['content-range'], `bytes 0-99/${size}`);
    assert.equal(part.body.length, 100);
    assert.deepEqual(part.body, full.body.subarray(0, 100));
    const suffix = await rawGet(port, '/package.json', { Range: 'bytes=-10' });
    assert.equal(suffix.status, 206);
    assert.deepEqual(suffix.body, full.body.subarray(size - 10));
    const open = await rawGet(port, '/package.json', { Range: `bytes=${size - 5}-` });
    assert.equal(open.status, 206);
    assert.equal(open.body.length, 5);
    const beyond = await rawGet(port, '/package.json', { Range: `bytes=${size}-` });
    assert.equal(beyond.status, 416);
    const head = await rawGet(port, '/package.json', {}, 'HEAD');
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
    assert.equal(Number(head.headers['content-length']), size);
  });
});

test('serve.mjs redirects bare directories to a trailing slash', async () => {
  await withServer(async (port) => {
    const dir = await rawGet(port, '/assets');
    assert.equal(dir.status, 301);
    assert.equal(dir.headers.location, '/assets/');
  });
});