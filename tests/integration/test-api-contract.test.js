import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('API contract smoke test with an empty database', async (t) => {
  const port = 3199;
  const dbPath = path.join(os.tmpdir(), `dolku-track-contract-${process.pid}.db`);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      NODE_ENV: 'production',
      OPENROUTER_API_KEY: '',
    },
    stdio: 'ignore',
  });

  t.after(async () => {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 1000))]);
    for (const suffix of ['', '-shm', '-wal']) {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    }
  });

  let ready = false;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/binders`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  assert.equal(ready, true, 'server should become reachable');

  const bindersRes = await fetch(`http://127.0.0.1:${port}/api/binders`);
  assert.equal(bindersRes.status, 200);
  assert.deepEqual(await bindersRes.json(), []);

  const invalidLocationRes = await fetch(`http://127.0.0.1:${port}/api/locations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cabinet: '', shelf: '' }),
  });
  assert.equal(invalidLocationRes.status, 400);
  assert.equal(typeof (await invalidLocationRes.json()).error, 'string');

  const ocrRes = await fetch(`http://127.0.0.1:${port}/api/ocr/cover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'aW1hZ2U=', mimeType: 'image/jpeg' }),
  });
  assert.equal(ocrRes.status, 503);
  assert.match((await ocrRes.json()).error, /OPENROUTER_API_KEY/);

  const reportsRes = await fetch(`http://127.0.0.1:${port}/api/reports`);
  assert.equal(reportsRes.status, 200);
  const reports = await reportsRes.json();
  assert.equal(reports.totals.totalBinders, 0);
});
