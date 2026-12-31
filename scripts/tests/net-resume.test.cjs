'use strict';
// A download whose connection breaks half way goes on from where it stopped
// (src/main/net.js: a Range request for the rest), and checks the whole file.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

function loadNet() {
  const orig = Module._load;
  Module._load = function (req, ...rest) {
    if (req === 'electron') return { app: { getVersion: () => 'test', isReady: () => false }, net: {}, session: {} };
    if (req === './proxy') return { forUrl: async () => null };
    if (req === './log') return { info() {}, warn() {}, error() {} };
    return orig.call(this, req, ...rest);
  };
  try {
    const file = require.resolve('../../src/main/net.js');
    delete require.cache[file];
    return require(file);
  } finally {
    Module._load = orig;
  }
}

function server(body, { breakFirst = true, honourRange = true } = {}) {
  const seen = [];
  let first = true;
  const srv = http.createServer((req, res) => {
    const range = req.headers.range;
    seen.push(range || '');
    const m = honourRange && range ? /bytes=(\d+)-/.exec(range) : null;
    const from = m ? Number(m[1]) : 0;
    const part = body.subarray(from);
    res.writeHead(m ? 206 : 200, { 'Content-Length': part.length, ...(m ? { 'Content-Range': `bytes ${from}-${body.length - 1}/${body.length}` } : {}) });
    if (first && breakFirst) {
      first = false;
      // half of it, then the connection drops
      res.write(part.subarray(0, Math.floor(part.length / 2)), () => res.socket.destroy());
      return;
    }
    res.end(part);
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ srv, seen, url: `http://127.0.0.1:${srv.address().port}/f.bin` })));
}

test('a broken download resumes with a Range request and checks the whole file', async (t) => {
  const net = loadNet();
  const body = crypto.randomBytes(300000);
  const sha1 = crypto.createHash('sha1').update(body).digest('hex');
  const { srv, seen, url } = await server(body);
  t.after(() => srv.close());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcl-resume-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dest = path.join(dir, 'f.bin');
  let bytes = 0;
  const n = await net.download(url, dest, { sha1, size: body.length, retries: 2, onBytes: (d) => { bytes += d; } });
  assert.equal(n, body.length);
  assert.ok(fs.readFileSync(dest).equals(body));
  assert.equal(seen.length, 2);
  assert.equal(seen[0], '');
  assert.match(seen[1], /^bytes=\d+-$/);
  assert.ok(Number(/\d+/.exec(seen[1])[0]) > 0, 'asked only for the rest');
  assert.equal(bytes, body.length, 'the read-out counts every byte once');
  assert.ok(!fs.existsSync(`${dest}.part`));
});

test('a server that ignores Range sends the whole file again, and it still comes out right', async (t) => {
  const net = loadNet();
  const body = crypto.randomBytes(200000);
  const sha1 = crypto.createHash('sha1').update(body).digest('hex');
  const { srv, url } = await server(body, { honourRange: false });
  t.after(() => srv.close());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcl-resume-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dest = path.join(dir, 'f.bin');
  let bytes = 0;
  await net.download(url, dest, { sha1, size: body.length, retries: 2, onBytes: (d) => { bytes += d; } });
  assert.ok(fs.readFileSync(dest).equals(body));
  assert.equal(bytes, body.length);
});

test('a .part left by an earlier run is picked up, and a wrong one is thrown away', async (t) => {
  const net = loadNet();
  const body = crypto.randomBytes(120000);
  const sha1 = crypto.createHash('sha1').update(body).digest('hex');
  const { srv, seen, url } = await server(body, { breakFirst: false });
  t.after(() => srv.close());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcl-resume-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const dest = path.join(dir, 'f.bin');
  fs.writeFileSync(`${dest}.part`, body.subarray(0, 50000));
  await net.download(url, dest, { sha1, size: body.length, retries: 1 });
  assert.ok(fs.readFileSync(dest).equals(body));
  assert.equal(seen[0], 'bytes=50000-');
  // a part with the wrong bytes: the hash fails, it starts again from nothing
  fs.rmSync(dest);
  fs.writeFileSync(`${dest}.part`, Buffer.alloc(40000, 7));
  seen.length = 0;
  await net.download(url, dest, { sha1, size: body.length, retries: 2 });
  assert.ok(fs.readFileSync(dest).equals(body));
  assert.deepEqual(seen, ['bytes=40000-', '']);
});
