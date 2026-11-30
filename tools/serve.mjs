import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT || 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.hdr': 'image/vnd.radiance',
  '.exr': 'image/x-exr',
  '.bin': 'application/octet-stream',
};

// Loopback-only dev server: reject foreign Host headers so a DNS-rebinding
// page cannot read the repo through the victim's browser.
const ALLOWED_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

function hostAllowed(req) {
  const host = req.headers.host;
  if (!host) return true;
  try {
    return ALLOWED_HOSTS.has(new URL(`http://${host}`).hostname);
  } catch {
    return false;
  }
}

function fail(res, status, message) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(message);
}

// Single-range support so <video> can seek the captured MP4/WebM reels.
// Malformed or multi-range headers fall back to a full 200 response.
function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start;
  let end;
  if (m[1] === '') {
    const suffix = Number(m[2]);
    if (suffix === 0) return 'invalid';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(m[1]);
    if (start >= size) return 'invalid';
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (end < start) return 'invalid';
  }
  return { start, end };
}

const server = http.createServer((req, res) => {
  let pathname;
  try {
    if (!hostAllowed(req)) return fail(res, 403, 'Forbidden');
    const url = new URL(req.url || '/', 'http://localhost');
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return fail(res, 400, 'Bad request');
  }
  // A null byte reaches fs.stat as ERR_INVALID_ARG_VALUE and would otherwise
  // throw inside the request callback and kill the process.
  if (pathname.includes('\0')) return fail(res, 400, 'Bad request');
  // Never serve dotfiles (.git, .gitignore, ...); pretend they do not exist.
  // '.' and '..' are navigation, not dotfiles: leave them to the join + prefix
  // check below so traversal still answers 403 rather than being masked as 404.
  if (pathname.split('/').some((seg) => seg.startsWith('.') && seg !== '.' && seg !== '..')) {
    return fail(res, 404, 'Not found');
  }
  if (pathname.endsWith('/')) pathname += 'index.html';
  const filePath = path.join(root, pathname);
  // Prefix match on root + separator: a bare startsWith(root) would also admit
  // sibling directories whose name begins with the repo directory name.
  if (filePath !== root && !filePath.startsWith(root + path.sep)) {
    return fail(res, 403, 'Forbidden');
  }

  fs.stat(filePath, (err, stat) => {
    try {
      if (err) return fail(res, 404, 'Not found');
      if (stat.isDirectory()) {
        res.writeHead(301, { Location: `${pathname}/` });
        return res.end();
      }
      if (!stat.isFile()) return fail(res, 404, 'Not found');
      const ext = path.extname(filePath).toLowerCase();
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Accept-Ranges': 'bytes',
      };
      const range = req.method === 'GET' ? parseRange(req.headers.range, stat.size) : null;
      if (range === 'invalid') {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        return res.end();
      }
      const start = range ? range.start : 0;
      const end = range ? range.end : stat.size - 1;
      headers['Content-Length'] = end - start + 1;
      if (range) {
        headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
        res.writeHead(206, headers);
      } else {
        res.writeHead(200, headers);
      }
      if (req.method === 'HEAD' || stat.size === 0) return res.end();
      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch {
      if (!res.headersSent) fail(res, 500, 'Internal error');
      else res.destroy();
    }
  });
});

server.on('error', (err) => {
  console.error(`serve.mjs: ${err.message}`);
  process.exit(1);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Exploded view: http://127.0.0.1:${port}/`);
});