import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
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
      OCR_PROVIDER: 'openrouter',
      OPENROUTER_API_KEY: '',
      OCR_SERVICE_URL: 'http://127.0.0.1:1',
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
  for (let attempt = 0; attempt < 60; attempt += 1) {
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

  const ocrConfigRes = await fetch(`http://127.0.0.1:${port}/api/ocr/config`);
  assert.equal(ocrConfigRes.status, 200);
  const ocrConfig = await ocrConfigRes.json();
  assert.equal(ocrConfig.provider, 'openrouter');
  assert.equal(ocrConfig.maxConcurrency, 3);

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
  assert.equal(ocrRes.status, 502);
  assert.match((await ocrRes.json()).error, /Unable to reach the OCR service/);

  const reportsRes = await fetch(`http://127.0.0.1:${port}/api/reports`);
  assert.equal(reportsRes.status, 200);
  const reports = await reportsRes.json();
  assert.equal(reports.totals.totalBinders, 0);
});

test('OCR endpoint proxies covers to the two-stage OCR service', async (t) => {
  const appPort = 32000 + (process.pid % 20000);
  const dbPath = path.join(os.tmpdir(), `dolku-track-ocr-proxy-${process.pid}.db`);
  let receivedContentType;
  let receivedBody = '';
  let responseDelayMs = 0;
  let responseAsHtml = false;
  const ocrService = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    receivedContentType = req.headers['content-type'];
    receivedBody = Buffer.concat(chunks).toString('latin1');
    setTimeout(() => {
      if (res.destroyed) return;
      if (responseAsHtml) {
        res.writeHead(502, { 'Content-Type': 'text/html' });
        res.end('<!DOCTYPE html><html><body>Upstream unavailable</body></html>');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        title: 'Report of Checks Issued',
        unitCode: 'ASDI IMO',
        seriesCode: '501 COB',
        dateCoverage: 'June 1-15, 2026',
        volumeInfo: 'BND-0022 | CHECK #1318693-1318742',
        suggestedCategoryPrefix: 'REPORT_CHECK_ISSUED',
        rawCoverText: 'ASDI IMO\nFUND 501 COB\nREPORT OF CHECKS ISSUED',
        confidence: 'medium',
        confidenceReason: 'Test fixture requires verification.',
      }));
    }, responseDelayMs);
  });
  ocrService.listen(0, '127.0.0.1');
  await new Promise((resolve) => ocrService.once('listening', resolve));
  const serviceAddress = ocrService.address();
  assert.ok(serviceAddress && typeof serviceAddress === 'object');

  const child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(appPort),
      DB_PATH: dbPath,
      NODE_ENV: 'production',
      OCR_PROVIDER: 'ollama',
      OCR_SERVICE_URL: `http://127.0.0.1:${serviceAddress.port}`,
      OCR_SERVICE_REQUEST_TIMEOUT_MS: '1000',
    },
    stdio: 'ignore',
  });

  t.after(async () => {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 1000))]);
    await new Promise((resolve) => ocrService.close(resolve));
    for (const suffix of ['', '-shm', '-wal']) {
      fs.rmSync(`${dbPath}${suffix}`, { force: true });
    }
  });

  let ready = false;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${appPort}/api/binders`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.equal(ready, true, 'server should become reachable');

  const ocrConfigRes = await fetch(`http://127.0.0.1:${appPort}/api/ocr/config`);
  assert.equal(ocrConfigRes.status, 200);
  const ocrConfig = await ocrConfigRes.json();
  assert.equal(ocrConfig.provider, 'ollama');
  assert.equal(ocrConfig.maxConcurrency, 1);
  assert.equal(ocrConfig.timeoutMs, 1000);

  const categoryRes = await fetch(`http://127.0.0.1:${appPort}/api/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Unrelated Category',
      codePrefix: 'UNRELATED',
      keywords: 'unrelated terms',
    }),
  });
  assert.equal(categoryRes.status, 201);

  const ocrRes = await fetch(`http://127.0.0.1:${appPort}/api/ocr/cover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'aW1hZ2U=', mimeType: 'image/jpeg' }),
  });
  assert.equal(ocrRes.status, 200);
  const result = await ocrRes.json();
  assert.equal(result.title, 'Report of Checks Issued');
  assert.equal(result.confidence, 'medium');
  assert.equal(result.matchedCategoryId, null);
  assert.match(receivedContentType, /^multipart\/form-data; boundary=/);
  assert.match(receivedBody, /name="file"; filename="cover\.jpg"/);
  assert.match(receivedBody, /\r\n\r\nimage\r\n/);
  assert.equal(result.rawCoverText, 'ASDI IMO\nFUND 501 COB\nREPORT OF CHECKS ISSUED');

  responseAsHtml = true;
  const nonJsonRes = await fetch(`http://127.0.0.1:${appPort}/api/ocr/cover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'aW1hZ2U=', mimeType: 'image/jpeg' }),
  });
  assert.equal(nonJsonRes.status, 502);
  assert.match((await nonJsonRes.json()).error, /non-JSON response \(HTTP 502\)/);
  responseAsHtml = false;

  responseDelayMs = 1200;
  const timeoutRes = await fetch(`http://127.0.0.1:${appPort}/api/ocr/cover`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'aW1hZ2U=', mimeType: 'image/jpeg' }),
  });
  assert.equal(timeoutRes.status, 504);
  assert.match((await timeoutRes.json()).error, /did not respond within 1000 ms/);
});
