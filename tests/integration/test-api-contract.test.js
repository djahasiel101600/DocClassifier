import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('API contract smoke test with an empty database', async (t) => {
  const port = 3199;
  const dbPath = path.join(os.tmpdir(), `docclassifier-contract-${process.pid}.db`);
  const datasetPath = path.join(os.tmpdir(), `docclassifier-dataset-${process.pid}`);
  const child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      DB_PATH: dbPath,
      DATASET_DIR: datasetPath,
      NODE_ENV: 'production',
      OCR_TRAINING_TOKEN: 'contract-test-token',
      ENGINE_URL: 'http://127.0.0.1:1',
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
    fs.rmSync(datasetPath, { force: true, recursive: true });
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

  const schemasRes = await fetch(`http://127.0.0.1:${port}/api/ocr/schemas`);
  assert.equal(schemasRes.status, 200);
  const schemas = await schemasRes.json();
  assert.equal(schemas.schemas.length, 6);

  const unauthorizedSchemaRes = await fetch(`http://127.0.0.1:${port}/api/ocr/schemas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ documentType: 'PROCUREMENT_AWARD' }),
  });
  assert.equal(unauthorizedSchemaRes.status, 403);

  const invalidKeyRes = await fetch(`http://127.0.0.1:${port}/api/ocr/schemas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-training-token': 'contract-test-token',
    },
    body: JSON.stringify({
      documentType: 'INVALID_KEY_SAMPLE',
      displayName: 'Invalid Key Sample',
      description: '',
      detectionKeywords: ['sample'],
      fields: [{
        key: 'Contract Number',
        label: 'Contract Number',
        type: 'text',
        required: false,
        helpText: '',
        options: [],
      }],
    }),
  });
  assert.equal(invalidKeyRes.status, 400);
  assert.match((await invalidKeyRes.json()).error, /"Contract Number".*invalid key "Contract Number"/);

  const duplicateKeyRes = await fetch(`http://127.0.0.1:${port}/api/ocr/schemas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-training-token': 'contract-test-token',
    },
    body: JSON.stringify({
      documentType: 'DUPLICATE_KEY_SAMPLE',
      displayName: 'Duplicate Key Sample',
      description: '',
      detectionKeywords: ['sample'],
      fields: [
        {
          key: 'document_number',
          label: 'Document Number',
          type: 'text',
          required: false,
          helpText: '',
          options: [],
        },
        {
          key: 'document_number',
          label: 'Award Number',
          type: 'text',
          required: false,
          helpText: '',
          options: [],
        },
      ],
    }),
  });
  assert.equal(duplicateKeyRes.status, 400);
  assert.match((await duplicateKeyRes.json()).error, /"Award Number".*key "document_number"/);

  const customSchemaPayload = {
    documentType: 'PROCUREMENT_AWARD',
    displayName: 'Procurement Award',
    description: 'Award documents',
    detectionKeywords: ['notice of award'],
    fields: [{
      key: 'contract_number',
      label: 'Contract Number',
      type: 'text',
      required: true,
      helpText: '',
      options: [],
    }],
  };
  const createSchemaRes = await fetch(`http://127.0.0.1:${port}/api/ocr/schemas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-training-token': 'contract-test-token',
    },
    body: JSON.stringify(customSchemaPayload),
  });
  assert.equal(createSchemaRes.status, 201);
  const createdSchema = await createSchemaRes.json();
  assert.equal(createdSchema.schemaVersion, 1);
  assert.equal(createdSchema.builtIn, false);

  const invalidBatchRes = await fetch(`http://127.0.0.1:${port}/api/binders/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: [{
        title: 'Award File',
        documentType: 'PROCUREMENT_AWARD',
        schemaVersion: 1,
        metadata: { contract_number: '' },
      }],
    }),
  });
  assert.equal(invalidBatchRes.status, 400);
  assert.match((await invalidBatchRes.json()).error, /Required metadata field/);

  const commitRes = await fetch(`http://127.0.0.1:${port}/api/binders/batch`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      items: [{
        title: 'Award File',
        documentType: 'PROCUREMENT_AWARD',
        schemaVersion: 1,
        metadata: { contract_number: 'NIA-2026-001' },
      }],
    }),
  });
  assert.equal(commitRes.status, 201);
  const committed = await commitRes.json();
  const binderId = committed.binders[0].id;
  assert.deepEqual(committed.binders[0].metadata, { contract_number: 'NIA-2026-001' });

  const updateSchemaRes = await fetch(
    `http://127.0.0.1:${port}/api/ocr/schemas/PROCUREMENT_AWARD`,
    {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'x-training-token': 'contract-test-token',
      },
      body: JSON.stringify({
        ...customSchemaPayload,
        fields: [{ ...customSchemaPayload.fields[0], label: 'Agreement Number' }],
      }),
    },
  );
  assert.equal(updateSchemaRes.status, 200);
  assert.equal((await updateSchemaRes.json()).schemaVersion, 2);

  const detailRes = await fetch(`http://127.0.0.1:${port}/api/binders/${binderId}`);
  assert.equal(detailRes.status, 200);
  const detail = await detailRes.json();
  assert.equal(detail.binder.schemaVersion, 1);
  assert.equal(detail.binder.metadataSchema[0].label, 'Contract Number');

  const bindersRes = await fetch(`http://127.0.0.1:${port}/api/binders`);
  assert.equal(bindersRes.status, 200);
  const binders = await bindersRes.json();
  assert.equal(binders.length, 1);
  assert.equal(binders[0].documentType, 'PROCUREMENT_AWARD');

  // Dynamic facet filters are optional, parameterized AND gates. Each one is
  // exercised against both a matching and non-matching value.
  const binderCode = committed.binders[0].binderCode;
  const binderQr = committed.binders[0].qrToken;
  const fetchBinderRows = async (query) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/binders?${query}`);
    assert.equal(res.status, 200);
    return res.json();
  };
  assert.equal((await fetchBinderRows('statusIn=available,missing')).length, 1);
  assert.equal((await fetchBinderRows('statusIn=missing')).length, 0);
  assert.equal((await fetchBinderRows('categoryIds=999')).length, 0);
  assert.equal((await fetchBinderRows('cabinetIn=ZZZ')).length, 0);
  assert.equal((await fetchBinderRows('shelfIn=ZZZ')).length, 0);
  assert.equal((await fetchBinderRows('dueDateBefore=2030-01-01')).length, 0);
  assert.equal((await fetchBinderRows('dueDateAfter=2000-01-01')).length, 0);
  assert.equal((await fetchBinderRows('dateCoverageContains=Award')).length, 0);
  assert.equal((await fetchBinderRows('borrowerContains=Award')).length, 0);
  assert.equal((await fetchBinderRows('dueDateBefore=not-a-date')).length, 1);
  assert.equal(
    (await fetchBinderRows(`qrTokenPrefix=${encodeURIComponent(binderQr.slice(0, 4))}`)).length,
    1,
  );
  assert.equal(
    (await fetchBinderRows(`binderCodePrefix=${encodeURIComponent(binderCode.slice(0, 4))}`)).length,
    1,
  );
  assert.equal(
    (
      await fetchBinderRows(
        `statusIn=available&binderCodePrefix=${encodeURIComponent(binderCode.slice(0, 4))}`,
      )
    ).length,
    1,
  );

  // Optional sort/search params must stay additive: unknown keys fall back
  // instead of erroring, and multi-column sort keys accept both directions.
  const sortedBindersRes = await fetch(
    `http://127.0.0.1:${port}/api/binders?sortBy=binderCode&sortDir=asc`,
  );
  assert.equal(sortedBindersRes.status, 200);
  assert.ok(Array.isArray(await sortedBindersRes.json()));

  const unknownSortRes = await fetch(
    `http://127.0.0.1:${port}/api/binders?sortBy=bogus&sortDir=sideways`,
  );
  assert.equal(unknownSortRes.status, 200);
  assert.ok(Array.isArray(await unknownSortRes.json()));

  const locationSortRes = await fetch(
    `http://127.0.0.1:${port}/api/binders?sortBy=location&sortDir=desc`,
  );
  assert.equal(locationSortRes.status, 200);
  assert.ok(Array.isArray(await locationSortRes.json()));

  const circulationFilteredRes = await fetch(
    `http://127.0.0.1:${port}/api/circulation?search=Award&sortBy=action&sortDir=asc`,
  );
  assert.equal(circulationFilteredRes.status, 200);
  assert.ok(Array.isArray(await circulationFilteredRes.json()));

  const circulationRes = await fetch(`http://127.0.0.1:${port}/api/circulation`);
  assert.equal(circulationRes.status, 200);
  assert.ok(Array.isArray(await circulationRes.json()));

  const engineConfigRes = await fetch(`http://127.0.0.1:${port}/api/engine/config`);
  assert.equal(engineConfigRes.status, 200);
  const engineConfig = await engineConfigRes.json();
  assert.equal(engineConfig.engine, 'PP-OCRv5');
  assert.equal(engineConfig.device, 'cpu');
  assert.equal(engineConfig.maxDimension, 1600);
  assert.equal(engineConfig.concurrency, 1);
  assert.equal(engineConfig.models.length, 2);

  const corpusBefore = await fetch(`http://127.0.0.1:${port}/api/engine/corpus`);
  assert.equal(corpusBefore.status, 200);
  assert.equal((await corpusBefore.json()).corrections, 0);

  // A clerk correcting a field is the only training signal, so it has to land
  // on the binder and in the corpus export in one call.
  const correctionRes = await fetch(
    `http://127.0.0.1:${port}/api/binders/${binderId}/correction`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        operatorName: 'Contract Test',
        corrections: [{ field: 'title', correctedValue: 'Award File (corrected)' }],
      }),
    },
  );
  assert.equal(correctionRes.status, 200);
  const correction = await correctionRes.json();
  assert.equal(correction.corrections, 1);
  assert.equal(correction.binder.title, 'Award File (corrected)');

  const corpusAfter = await (await fetch(`http://127.0.0.1:${port}/api/engine/corpus`)).json();
  assert.equal(corpusAfter.corrections, 1);
  assert.equal(corpusAfter.correctionsPending, 1);

  const unknownFieldRes = await fetch(
    `http://127.0.0.1:${port}/api/binders/${binderId}/correction`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ corrections: [{ field: 'colour', correctedValue: 'blue' }] }),
    },
  );
  assert.equal(unknownFieldRes.status, 400);

  const invalidLocationRes = await fetch(`http://127.0.0.1:${port}/api/locations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cabinet: '', shelf: '' }),
  });
  assert.equal(invalidLocationRes.status, 400);
  assert.equal(typeof (await invalidLocationRes.json()).error, 'string');

  const ocrRes = await fetch(`http://127.0.0.1:${port}/api/engine/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'aW1hZ2U=', mimeType: 'image/jpeg' }),
  });
  assert.equal(ocrRes.status, 502);
  assert.match((await ocrRes.json()).error, /Unable to reach the engine/);

  const reportsRes = await fetch(`http://127.0.0.1:${port}/api/reports`);
  assert.equal(reportsRes.status, 200);
  const reports = await reportsRes.json();
  assert.equal(reports.totals.totalBinders, 1);

  // Bulk operations run in a single transaction, log each change to
  // circulation_logs, and return the affected count.
  const bulkCategoryRes = await fetch(`http://127.0.0.1:${port}/api/categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Bulk Target', codePrefix: 'BULK', keywords: 'bulk' }),
  });
  assert.equal(bulkCategoryRes.status, 201);
  const bulkCategory = await bulkCategoryRes.json();

  const invalidBulkStatusRes = await fetch(`http://127.0.0.1:${port}/api/binders/bulk-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ binderIds: [], status: 'missing' }),
  });
  assert.equal(invalidBulkStatusRes.status, 400);

  const borrowedWithoutActorRes = await fetch(`http://127.0.0.1:${port}/api/binders/bulk-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ binderIds: [binderId], status: 'borrowed' }),
  });
  assert.equal(borrowedWithoutActorRes.status, 400);

  const bulkStatusRes = await fetch(`http://127.0.0.1:${port}/api/binders/bulk-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ binderIds: [binderId], status: 'missing', notes: 'Contract test' }),
  });
  assert.equal(bulkStatusRes.status, 200);
  assert.equal((await bulkStatusRes.json()).updatedCount, 1);
  const missingBinder = await (await fetch(`http://127.0.0.1:${port}/api/binders/${binderId}`)).json();
  assert.equal(missingBinder.binder.status, 'missing');

  const bulkCategoryUpdateRes = await fetch(`http://127.0.0.1:${port}/api/binders/bulk-category`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ binderIds: [binderId], categoryId: bulkCategory.id }),
  });
  assert.equal(bulkCategoryUpdateRes.status, 200);
  assert.equal((await bulkCategoryUpdateRes.json()).updatedCount, 1);
  const categorizedBinder = await (await fetch(`http://127.0.0.1:${port}/api/binders/${binderId}`)).json();
  assert.equal(categorizedBinder.binder.categoryId, bulkCategory.id);

  const bulkCategoryNoopRes = await fetch(`http://127.0.0.1:${port}/api/binders/bulk-category`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ binderIds: [binderId], categoryId: bulkCategory.id }),
  });
  assert.equal(bulkCategoryNoopRes.status, 200);
  assert.equal((await bulkCategoryNoopRes.json()).updatedCount, 0);

  const bulkLoanRes = await fetch(`http://127.0.0.1:${port}/api/binders/bulk-loan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      binderIds: [binderId],
      borrower: 'Jane Doe',
      department: 'Finance',
      dueDate: '2027-01-15',
    }),
  });
  assert.equal(bulkLoanRes.status, 200);
  assert.equal((await bulkLoanRes.json()).updatedCount, 1);
  const loanedBinder = await (await fetch(`http://127.0.0.1:${port}/api/binders/${binderId}`)).json();
  assert.equal(loanedBinder.binder.status, 'borrowed');
  assert.equal(loanedBinder.binder.currentBorrower, 'Jane Doe');
  assert.equal(loanedBinder.binder.borrowerDept, 'Finance');
  assert.equal(loanedBinder.binder.dueDate, '2027-01-15');

  // Bulk filters should now find the borrowed binder by due date and borrower.
  assert.equal(
    (await fetchBinderRows('dueDateAfter=2027-01-01&dueDateBefore=2027-12-31')).length,
    1,
  );
  assert.equal((await fetchBinderRows('borrowerContains=jane')).length, 1);
  assert.equal((await fetchBinderRows(`categoryIds=${bulkCategory.id}`)).length, 1);

  const categorizedLogs = await (
    await fetch(`http://127.0.0.1:${port}/api/circulation?action=categorized`)
  ).json();
  assert.ok(categorizedLogs.length >= 1);
  const borrowedLogs = await (
    await fetch(`http://127.0.0.1:${port}/api/circulation?action=borrowed`)
  ).json();
  assert.ok(borrowedLogs.some((log) => log.actorName === 'Jane Doe'));
});

test('the process endpoint proxies covers to the extraction engine', async (t) => {
  const appPort = 32000 + (process.pid % 20000);
  const dbPath = path.join(os.tmpdir(), `docclassifier-engine-proxy-${process.pid}.db`);
  const datasetPath = path.join(os.tmpdir(), `docclassifier-engine-dataset-${process.pid}`);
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
        documentType: 'PROCUREMENT_AWARD',
        schemaVersion: 1,
        typeConfidence: 0.91,
        metadata: { contract_number: 'NIA-2026-001' },
        reviewReasons: ['spacing_uncertain:title'],
        fieldEvidence: { title: { lineIds: [2], rule: 'type_label' } },
        fieldScores: { title: 0.9 },
        lines: [
          { id: 0, text: 'ASDI IMO', score: 0.94, box: [10, 10, 200, 40], rotation: 0 },
          { id: 1, text: 'FUND 501 COB', score: 0.93, box: [10, 50, 300, 80], rotation: 0 },
        ],
        engine: {
          name: 'paddleocr',
          version: '3.3.1',
          models: ['PP-OCRv5_mobile_det', 'PP-OCRv5_mobile_rec'],
          device: 'cpu',
          ms: 2800,
          pageRotation: 0,
        },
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
      DATASET_DIR: datasetPath,
      NODE_ENV: 'production',
      OCR_TRAINING_TOKEN: 'contract-test-token',
      ENGINE_URL: `http://127.0.0.1:${serviceAddress.port}`,
      ENGINE_REQUEST_TIMEOUT_MS: '1000',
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
    fs.rmSync(datasetPath, { force: true, recursive: true });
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

  const engineConfigRes = await fetch(`http://127.0.0.1:${appPort}/api/engine/config`);
  assert.equal(engineConfigRes.status, 200);
  const engineConfig = await engineConfigRes.json();
  assert.equal(engineConfig.engine, 'PP-OCRv5');
  assert.equal(engineConfig.concurrency, 1);
  assert.equal(engineConfig.timeoutMs, 1000);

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

  const customSchemaRes = await fetch(`http://127.0.0.1:${appPort}/api/ocr/schemas`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-training-token': 'contract-test-token',
    },
    body: JSON.stringify({
      documentType: 'PROCUREMENT_AWARD',
      displayName: 'Procurement Award',
      description: '',
      detectionKeywords: ['notice of award'],
      fields: [{
        key: 'contract_number',
        label: 'Contract Number',
        type: 'text',
        required: true,
        helpText: '',
        options: [],
      }],
    }),
  });
  assert.equal(customSchemaRes.status, 201);

  const ocrRes = await fetch(`http://127.0.0.1:${appPort}/api/engine/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'aW1hZ2U=', mimeType: 'image/jpeg' }),
  });
  assert.equal(ocrRes.status, 200);
  const result = await ocrRes.json();
  assert.equal(result.title, 'Report of Checks Issued');
  assert.equal(result.confidence, 'medium');
  assert.equal(result.matchedCategoryId, null);
  assert.equal(result.documentType, 'PROCUREMENT_AWARD');
  assert.deepEqual(result.metadata, { contract_number: 'NIA-2026-001' });
  assert.equal(result.metadataSchema[0].label, 'Contract Number');
  assert.deepEqual(result.reviewReasons, ['spacing_uncertain:title']);
  assert.equal(result.lines.length, 2);
  assert.equal(result.fieldEvidence.title.rule, 'type_label');
  assert.equal(result.engine.name, 'paddleocr');
  assert.equal(result.engine.pageRotation, 0);
  assert.equal(typeof result.engineRunId, 'number');
  assert.match(receivedContentType, /^multipart\/form-data; boundary=/);
  assert.match(receivedBody, /name="file"; filename="cover\.jpg"/);
  assert.match(receivedBody, /name="schemas_json"/);
  assert.match(receivedBody, /PROCUREMENT_AWARD/);
  assert.match(receivedBody, /\r\n\r\nimage\r\n/);
  assert.equal(result.rawCoverText, 'ASDI IMO\nFUND 501 COB\nREPORT OF CHECKS ISSUED');

  responseAsHtml = true;
  const nonJsonRes = await fetch(`http://127.0.0.1:${appPort}/api/engine/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'aW1hZ2U=', mimeType: 'image/jpeg' }),
  });
  assert.equal(nonJsonRes.status, 502);
  assert.match((await nonJsonRes.json()).error, /non-JSON response \(HTTP 502\)/);
  responseAsHtml = false;

  responseDelayMs = 1200;
  const timeoutRes = await fetch(`http://127.0.0.1:${appPort}/api/engine/process`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64: 'aW1hZ2U=', mimeType: 'image/jpeg' }),
  });
  assert.equal(timeoutRes.status, 504);
  assert.match((await timeoutRes.json()).error, /did not respond within 1000 ms/);
});
