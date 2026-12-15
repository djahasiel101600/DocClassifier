import 'dotenv/config';
import express, { Request, Response } from 'express';
import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { up as initialSchema } from './migrations/001-initial-schema.ts';
import { up as ocrDocumentSchemasMigration } from './migrations/002-ocr-document-schemas.ts';
import { up as engineRunsMigration } from './migrations/003-engine-runs.ts';
import { up as fieldCorrectionsMigration } from './migrations/004-field-corrections.ts';
import { up as circulationLogActionsMigration } from './migrations/005-circulation-log-actions.ts';
import type { OcrMetadataField } from './src/types.ts';
import {
  BINDER_SORT_COLUMNS,
  CIRCULATION_SORT_COLUMNS,
  type BinderSortKey,
  type CirculationSortKey,
} from './src/lib/listSort.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_ENGINE_TIMEOUT_MS = 120_000;
const MAX_ENGINE_TIMEOUT_MS = 600_000;
const configuredEngineTimeout = process.env.ENGINE_REQUEST_TIMEOUT_MS;
const ENGINE_REQUEST_TIMEOUT_MS = configuredEngineTimeout
  ? Number(configuredEngineTimeout)
  : DEFAULT_ENGINE_TIMEOUT_MS;
if (
  !Number.isSafeInteger(ENGINE_REQUEST_TIMEOUT_MS) ||
  ENGINE_REQUEST_TIMEOUT_MS < 1_000 ||
  ENGINE_REQUEST_TIMEOUT_MS > MAX_ENGINE_TIMEOUT_MS
) {
  throw new Error(
    'ENGINE_REQUEST_TIMEOUT_MS must be an integer between 1000 and 600000.',
  );
}
const ENGINE_URL = (
  process.env.ENGINE_URL?.trim() || 'http://127.0.0.1:8100'
).replace(/\/+$/, '');
const ENGINE_MAX_DIMENSION = readBoundedInt(process.env.ENGINE_MAX_DIMENSION, 1600, 640, 4000);
// The PP-OCR session is not thread-safe, and this runs on one CPU box: the
// queue drains a cover at a time unless the engine is explicitly widened.
const ENGINE_CONCURRENCY = readBoundedInt(process.env.ENGINE_CONCURRENCY, 1, 1, 4);
const ENGINE_DEVICE = (process.env.ENGINE_DEVICE || 'cpu').trim().toLowerCase();
const ENGINE_DET_MODEL = (process.env.ENGINE_DET_MODEL || 'PP-OCRv5_mobile_det').trim();
const ENGINE_REC_MODEL = (process.env.ENGINE_REC_MODEL || 'PP-OCRv5_mobile_rec').trim();
const BUILT_IN_DOCUMENT_TYPES = new Set([
  'REPORT_CHECK_ISSUED',
  'REPORT_LIQUIDATION',
  'REPORT_ADA',
  'EQUIPMENT_MONTHLY',
  'FUEL_TRIP_TICKET',
  'CONSTRUCTION_PROJECT',
]);
const DATA_DIR = path.resolve(__dirname, 'data');
const COVERS_DIR = path.resolve(DATA_DIR, 'covers');
// Shared with the engine container: it trains on the same folder the API writes
// corrections into, so a correction is visible to the next train run.
const DATASET_DIR = process.env.DATASET_DIR
  ? path.resolve(process.env.DATASET_DIR)
  : path.resolve(__dirname, 'dataset');
const CORRECTIONS_PATH = path.resolve(DATASET_DIR, 'corrections.jsonl');
const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.resolve(DATA_DIR, 'docclassifier.db');

fs.mkdirSync(COVERS_DIR, { recursive: true });
fs.mkdirSync(DATASET_DIR, { recursive: true });

function readBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    return fallback;
  }
  return value;
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS schema_migrations (
    id TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
const initialMigrationApplied = db.prepare(
  'SELECT 1 FROM schema_migrations WHERE id = ?'
).get('001-initial-schema');
if (!initialMigrationApplied) {
  db.transaction(() => {
    initialSchema(db);
    db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run('001-initial-schema');
  })();
}
const ocrDocumentSchemasMigrationApplied = db.prepare(
  'SELECT 1 FROM schema_migrations WHERE id = ?'
).get('002-ocr-document-schemas');
if (!ocrDocumentSchemasMigrationApplied) {
  db.transaction(() => {
    ocrDocumentSchemasMigration(db);
    db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run('002-ocr-document-schemas');
  })();
}
for (const [id, migrate] of [
  ['003-engine-runs', engineRunsMigration],
  ['004-field-corrections', fieldCorrectionsMigration],
  ['005-circulation-log-actions', circulationLogActionsMigration],
] as const) {
  const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE id = ?').get(id);
  if (!applied) {
    db.transaction(() => {
      migrate(db);
      db.prepare('INSERT INTO schema_migrations (id) VALUES (?)').run(id);
    })();
  }
}

function generateQrToken(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.randomBytes(10);
  let token = '';
  for (let i = 0; i < 10; i++) {
    token += alphabet[bytes[i] % alphabet.length];
  }
  return token;
}

function getNextBinderNumber(): number {
  const bRows = db.prepare(`SELECT binder_code FROM binders`).all() as Array<{ binder_code: string }>;
  const rRows = db.prepare(`SELECT binder_code FROM reserved_stickers`).all() as Array<{ binder_code: string }>;
  let maxNum = 0;
  for (const row of [...bRows, ...rRows]) {
    const match = /^BND-(\d+)$/i.exec(row.binder_code || '');
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return maxNum + 1;
}

function formatBinderCode(num: number): string {
  return `BND-${String(num).padStart(4, '0')}`;
}

function getNextBinderCode(): string {
  return formatBinderCode(getNextBinderNumber());
}

function normalizeQrLookup(raw: string): { tokenOrCode: string; altCode: string | null } {
  const clean = raw.trim();
  const fvMatch = /^FV:BND:([^:]+):([^:]+)$/i.exec(clean);
  if (fvMatch) {
    return { tokenOrCode: fvMatch[2].trim(), altCode: fvMatch[1].trim() };
  }
  return { tokenOrCode: clean, altCode: null };
}

function saveBase64CoverImage(base64Data: string, mimeType: string): string {
  const allowedMimes: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
  };
  const ext = allowedMimes[mimeType.toLowerCase()];
  if (!ext) {
    throw new Error('Unsupported cover image format. Use JPEG, PNG, or WebP.');
  }
  const cleanBase64 = base64Data.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length === 0 || buffer.length > 8 * 1024 * 1024) {
    throw new Error('Cover image exceeds size limit (max 8MB).');
  }
  const filename = `cover-${crypto.randomUUID()}${ext}`;
  const targetPath = path.resolve(COVERS_DIR, filename);
  if (!targetPath.startsWith(COVERS_DIR + path.sep)) {
    throw new Error('Invalid destination path.');
  }
  fs.writeFileSync(targetPath, buffer);
  return `/api/covers/${filename}`;
}

function mapBinderRow(row: Record<string, unknown>) {
  const locationLabel =
    row.cabinet && row.shelf ? `${row.cabinet} · ${row.shelf}` : null;
  const homeLocationLabel =
    row.home_cabinet && row.home_shelf ? `${row.home_cabinet} · ${row.home_shelf}` : null;
  return {
    id: row.id,
    binderCode: row.binder_code,
    qrToken: row.qr_token,
    title: row.title,
    unitCode: row.unit_code,
    seriesCode: row.series_code,
    dateCoverage: row.date_coverage,
    volumeInfo: row.volume_info,
    documentType: row.document_type ?? null,
    schemaVersion: row.schema_version ?? null,
    metadata: parseJsonObject(row.metadata_json),
    metadataSchema: parseJsonArray(row.metadata_schema_json),
    ocrRawText: row.ocr_raw_text,
    coverImageUrl: row.cover_image_path,
    categoryId: row.category_id,
    categoryName: row.category_name,
    categoryPrefix: row.category_prefix,
    locationId: row.location_id,
    homeLocationId: row.home_location_id,
    locationLabel,
    cabinet: row.cabinet,
    shelf: row.shelf,
    zone: row.zone,
    homeLocationLabel,
    status: row.status,
    currentBorrower: row.current_borrower,
    borrowerDept: row.borrower_dept,
    dueDate: row.due_date,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseJsonObject(value: unknown): Record<string, string> {
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
    );
  } catch {
    return {};
  }
}

function parseJsonArray(value: unknown): OcrMetadataField[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed as OcrMetadataField[] : [];
  } catch {
    return [];
  }
}

// Escapes LIKE wildcards so user search terms match literally; pair with ESCAPE '!'.
function escapeLike(value: string): string {
  return value.replace(/[!%_]/g, '!$&');
}

const VALID_BINDER_STATUSES = new Set(['available', 'borrowed', 'relocated', 'missing']);
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Comma-separated query params (`statusIn=available,missing`) are trimmed and
// de-duplicated; empty entries are dropped so trailing commas are harmless.
function parseCsvParam(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const value = part.trim();
    if (value) seen.add(value);
  }
  return Array.from(seen);
}

function parseDateOnlyParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return DATE_ONLY_RE.test(value) ? value : null;
}

function parseBinderIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const ids = raw
    .map(Number)
    .filter((n: number) => Number.isInteger(n) && n > 0);
  return Array.from(new Set(ids));
}

const BINDER_SELECT_SQL = `
  SELECT
    b.*,
    c.name AS category_name,
    c.code_prefix AS category_prefix,
    l.zone AS zone,
    l.cabinet AS cabinet,
    l.shelf AS shelf,
    hl.cabinet AS home_cabinet,
    hl.shelf AS home_shelf,
    os.fields_json AS metadata_schema_json
  FROM binders b
  LEFT JOIN categories c ON b.category_id = c.id
  LEFT JOIN locations l ON b.location_id = l.id
  LEFT JOIN locations hl ON b.home_location_id = hl.id
  LEFT JOIN ocr_document_schemas os
    ON os.document_type = b.document_type
    AND os.schema_version = b.schema_version
`;

function matchCategoryId(
  suggestedPrefix: string,
  rawText: string,
  title: string,
  categories: Array<{ id: number; name: string; code_prefix: string; keywords: string }>
): number | null {
  const upperPrefix = (suggestedPrefix || '').trim().toUpperCase();
  if (upperPrefix) {
    const exact = categories.find((c) => c.code_prefix.toUpperCase() === upperPrefix);
    if (exact) return exact.id;
  }
  const haystack = `${title} ${rawText}`.toLowerCase();
  const matches = categories.filter((cat) => {
    const kwList = cat.keywords
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter((keyword) => keyword.length >= 3);
    return kwList.some((keyword) => haystack.includes(keyword));
  });
  return matches.length === 1 ? matches[0].id : null;
}

function parseJsonStringArray(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

interface StoredOcrSchema {
  document_type: string;
  schema_version: number;
  display_name: string;
  description: string;
  detection_keywords_json: string;
  fields_json: string;
  is_active: number;
}

function mapOcrSchema(row: StoredOcrSchema) {
  return {
    documentType: row.document_type,
    schemaVersion: row.schema_version,
    displayName: row.display_name,
    description: row.description,
    detectionKeywords: parseJsonStringArray(row.detection_keywords_json),
    fields: parseJsonArray(row.fields_json),
    builtIn: BUILT_IN_DOCUMENT_TYPES.has(row.document_type),
  };
}

function getActiveOcrSchemas() {
  const rows = db.prepare(`
    SELECT document_type, schema_version, display_name, description,
           detection_keywords_json, fields_json, is_active
    FROM ocr_document_schemas
    WHERE is_active = 1
    ORDER BY display_name COLLATE NOCASE
  `).all() as StoredOcrSchema[];
  return rows.map(mapOcrSchema);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateOcrSchemaInput(
  documentType: string,
  body: unknown,
): { displayName: string; description: string; detectionKeywords: string[]; fields: OcrMetadataField[] } {
  if (!/^[A-Z][A-Z0-9_]{1,49}$/.test(documentType) || documentType === 'UNKNOWN') {
    throw new Error('Document type must be an uppercase identifier with letters, numbers, or underscores.');
  }
  if (!isRecord(body)) throw new Error('A schema object is required.');
  const { displayName, description, detectionKeywords, fields } = body;
  if (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > 100) {
    throw new Error('Display name is required and must be 100 characters or fewer.');
  }
  if (typeof description !== 'string' || description.length > 500) {
    throw new Error('Description must be 500 characters or fewer.');
  }
  if (
    !Array.isArray(detectionKeywords) ||
    detectionKeywords.length > 30 ||
    detectionKeywords.some((keyword) =>
      typeof keyword !== 'string' || !keyword.trim() || keyword.trim().length > 100
    )
  ) {
    throw new Error('Provide up to 30 non-empty detection keywords, each no longer than 100 characters.');
  }
  if (!BUILT_IN_DOCUMENT_TYPES.has(documentType) && detectionKeywords.length === 0) {
    throw new Error('Custom document types require at least one detection keyword.');
  }
  if (BUILT_IN_DOCUMENT_TYPES.has(documentType) && detectionKeywords.length > 0) {
    throw new Error('Built-in document types use the existing classifier rules and do not accept keyword overrides.');
  }
  if (!Array.isArray(fields) || fields.length > 50) {
    throw new Error('A document type can have up to 50 metadata fields.');
  }
  const allowedTypes = new Set(['text', 'date', 'number', 'boolean', 'select']);
  const reservedKeys = new Set([
    'title', 'unitCode', 'seriesCode', 'dateCoverage', 'volumeInfo',
    'suggestedCategoryPrefix', 'rawCoverText', 'confidence', 'confidenceReason',
  ]);
  const seenKeys = new Set<string>();
  const normalizedFields: OcrMetadataField[] = fields.map((rawField, index) => {
    if (!isRecord(rawField)) throw new Error(`Metadata field ${index + 1} must be an object.`);
    const { key, label, type, required, helpText, options } = rawField;
    const fieldName = typeof label === 'string' && label.trim()
      ? `Metadata field "${label.trim()}"`
      : `Metadata field ${index + 1}`;
    if (typeof key !== 'string' || !key.trim()) {
      throw new Error(`${fieldName} is missing a stable key.`);
    }
    if (reservedKeys.has(key)) {
      throw new Error(`${fieldName} uses reserved key "${key}". Choose a different key.`);
    }
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) {
      throw new Error(
        `${fieldName} has invalid key "${key}". Use lowercase letters, digits, and underscores; start with a letter (maximum 40 characters).`,
      );
    }
    if (seenKeys.has(key)) {
      throw new Error(`${fieldName} repeats key "${key}", which is already used by another field.`);
    }
    if (typeof label !== 'string' || !label.trim() || label.trim().length > 80) {
      throw new Error(`Metadata field '${key}' requires a label of up to 80 characters.`);
    }
    if (typeof type !== 'string' || !allowedTypes.has(type)) {
      throw new Error(`Metadata field '${key}' has an unsupported field type.`);
    }
    if (typeof required !== 'boolean') {
      throw new Error(`Metadata field '${key}' must specify whether it is required.`);
    }
    if (typeof helpText !== 'string' || helpText.length > 300) {
      throw new Error(`Metadata field '${key}' help text must be 300 characters or fewer.`);
    }
    if (!Array.isArray(options) || options.length > 40) {
      throw new Error(`Metadata field '${key}' has invalid options.`);
    }
    if (type === 'select') {
      if (
        options.length === 0 ||
        options.some((option) =>
          typeof option !== 'string' || !option.trim() || option.trim().length > 80
        )
      ) {
        throw new Error(`Select field '${key}' needs valid options.`);
      }
    } else if (options.length > 0) {
      throw new Error(`Only select field '${key}' can have options.`);
    }
    seenKeys.add(key);
    return {
      key,
      label: label.trim(),
      type: type as OcrMetadataField['type'],
      required,
      helpText: helpText.trim(),
      options: options.map((option: string) => option.trim()),
    };
  });
  return {
    displayName: displayName.trim(),
    description: description.trim(),
    detectionKeywords: detectionKeywords.map((keyword: string) => keyword.trim()),
    fields: normalizedFields,
  };
}

function authorizeOcrTraining(req: Request, res: Response): boolean {
  const configuredToken = process.env.OCR_TRAINING_TOKEN?.trim();
  if (!configuredToken) {
    res.status(503).json({ error: 'OCR training changes are disabled. Configure OCR_TRAINING_TOKEN on the server.' });
    return false;
  }
  const presentedToken = req.get('x-training-token') || '';
  const expected = Buffer.from(configuredToken);
  const received = Buffer.from(presentedToken);
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    res.status(403).json({ error: 'A valid OCR training token is required.' });
    return false;
  }
  return true;
}

function validateBinderMetadata(
  documentTypeValue: unknown,
  schemaVersionValue: unknown,
  metadataValue: unknown,
): { documentType: string | null; schemaVersion: number | null; metadataJson: string } {
  const noSchemaProvided =
    (documentTypeValue === undefined || documentTypeValue === null) &&
    (schemaVersionValue === undefined || schemaVersionValue === null);
  if (
    noSchemaProvided &&
    (metadataValue === undefined || (isRecord(metadataValue) && Object.keys(metadataValue).length === 0))
  ) {
    return { documentType: null, schemaVersion: null, metadataJson: '{}' };
  }
  if (
    typeof documentTypeValue !== 'string' ||
    !Number.isInteger(schemaVersionValue) ||
    !isRecord(metadataValue)
  ) {
    throw new Error('Document type, schema version, and metadata must be supplied together.');
  }
  const schema = db.prepare(`
    SELECT fields_json FROM ocr_document_schemas
    WHERE document_type = ? AND schema_version = ?
  `).get(documentTypeValue, schemaVersionValue) as { fields_json: string } | undefined;
  if (!schema) throw new Error('The metadata schema version for this staged binder no longer exists.');
  const fields = parseJsonArray(schema.fields_json);
  const knownKeys = new Set(fields.map((field) => field.key));
  for (const [key, value] of Object.entries(metadataValue)) {
    if (!knownKeys.has(key) || typeof value !== 'string' || value.length > 2_000) {
      throw new Error(`Invalid custom metadata value for '${key}'.`);
    }
  }
  for (const field of fields) {
    const value = metadataValue[field.key];
    if (field.required && (typeof value !== 'string' || !value.trim())) {
      throw new Error(`Required metadata field '${field.label}' is empty.`);
    }
    if (field.type === 'select' && typeof value === 'string' && value && !field.options.includes(value)) {
      throw new Error(`Metadata field '${field.label}' must use one of its configured options.`);
    }
    if (field.type === 'boolean' && typeof value === 'string' && value && !['Yes', 'No'].includes(value)) {
      throw new Error(`Metadata field '${field.label}' must be Yes or No.`);
    }
    if (field.type === 'number' && typeof value === 'string' && value && !Number.isFinite(Number(value))) {
      throw new Error(`Metadata field '${field.label}' must be a number.`);
    }
  }
  return {
    documentType: documentTypeValue,
    schemaVersion: schemaVersionValue as number,
    metadataJson: JSON.stringify(
      Object.fromEntries(fields.map((field) => [field.key, metadataValue[field.key] || ''])),
    ),
  };
}

const app = express();
app.use(express.json({ limit: '15mb' }));

// What the scanner is about to talk to. Reported from configuration rather than
// probed so the header renders on a cold start, before any model is loaded.
app.get('/api/engine/config', (_req: Request, res: Response) => {
  res.json({
    engine: 'PP-OCRv5',
    device: ENGINE_DEVICE,
    maxDimension: ENGINE_MAX_DIMENSION,
    models: [ENGINE_DET_MODEL, ENGINE_REC_MODEL],
    concurrency: ENGINE_CONCURRENCY,
    timeoutMs: ENGINE_REQUEST_TIMEOUT_MS,
  });
});

// Load the model set so the first scanned cover is not penalized by a cold start.
app.post('/api/engine/warmup', async (_req: Request, res: Response) => {
  try {
    const engineResponse = await fetch(`${ENGINE_URL}/warmup`, {
      method: 'POST',
      signal: AbortSignal.timeout(ENGINE_REQUEST_TIMEOUT_MS),
    });
    const responseBody = await engineResponse.text();
    let responseValue: unknown;
    try {
      responseValue = responseBody ? JSON.parse(responseBody) : {};
    } catch {
      res.status(502).json({
        error: 'The engine returned a non-JSON warmup response.',
        detail: responseBody.slice(0, 500),
      });
      return;
    }
    res.status(engineResponse.ok ? 200 : 502).json(responseValue);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Unable to reach the engine.',
    });
  }
});

// Corpus size and outstanding corrections, for the engine view. Counted from
// disk on demand: the dataset is small and this keeps no second source of truth.
app.get('/api/engine/corpus', (_req: Request, res: Response) => {
  const perClass: Record<string, number> = {};
  let documents = 0;
  try {
    for (const entry of fs.readdirSync(DATASET_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const files = fs.readdirSync(path.resolve(DATASET_DIR, entry.name))
        .filter((name) => name.toLowerCase().endsWith('.txt'));
      if (files.length === 0) continue;
      perClass[entry.name] = files.length;
      documents += files.length;
    }
  } catch {
    // An unreadable dataset directory is reported as an empty corpus.
  }

  let corrections = 0;
  let correctionsPending = 0;
  if (fs.existsSync(CORRECTIONS_PATH)) {
    for (const line of fs.readFileSync(CORRECTIONS_PATH, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      corrections += 1;
      try {
        const record = JSON.parse(line) as { exportedAt?: string | null };
        if (!record.exportedAt) correctionsPending += 1;
      } catch {
        correctionsPending += 1;
      }
    }
  }

  res.json({
    datasetPath: DATASET_DIR,
    documents,
    classes: Object.keys(perClass).length,
    perClass,
    corrections,
    correctionsPending,
  });
});

app.get('/api/ocr/schemas', (_req: Request, res: Response) => {
  res.json({ schemas: getActiveOcrSchemas() });
});

app.post('/api/ocr/schemas', (req: Request, res: Response) => {
  if (!authorizeOcrTraining(req, res)) return;
  const documentType = typeof req.body?.documentType === 'string'
    ? req.body.documentType.trim()
    : '';
  try {
    const schema = validateOcrSchemaInput(documentType, req.body);
    const exists = db.prepare(`
      SELECT 1 FROM ocr_document_schemas WHERE document_type = ? AND is_active = 1
    `).get(documentType);
    if (exists) {
      res.status(409).json({ error: `A schema for ${documentType} already exists.` });
      return;
    }
    db.prepare(`
      INSERT INTO ocr_document_schemas (
        document_type, schema_version, display_name, description,
        detection_keywords_json, fields_json, is_active
      ) VALUES (?, 1, ?, ?, ?, ?, 1)
    `).run(
      documentType,
      schema.displayName,
      schema.description,
      JSON.stringify(schema.detectionKeywords),
      JSON.stringify(schema.fields),
    );
    const row = db.prepare(`
      SELECT document_type, schema_version, display_name, description,
             detection_keywords_json, fields_json, is_active
      FROM ocr_document_schemas WHERE document_type = ? AND is_active = 1
    `).get(documentType) as StoredOcrSchema;
    res.status(201).json(mapOcrSchema(row));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid OCR schema.' });
  }
});

app.put('/api/ocr/schemas/:documentType', (req: Request, res: Response) => {
  if (!authorizeOcrTraining(req, res)) return;
  const documentType = String(req.params.documentType || '').trim();
  try {
    const schema = validateOcrSchemaInput(documentType, req.body);
    const current = db.prepare(`
      SELECT schema_version FROM ocr_document_schemas
      WHERE document_type = ? AND is_active = 1
    `).get(documentType) as { schema_version: number } | undefined;
    if (!current) {
      res.status(404).json({ error: `No active schema exists for ${documentType}.` });
      return;
    }
    const nextVersion = current.schema_version + 1;
    const replaceSchema = db.transaction(() => {
      db.prepare(`
        UPDATE ocr_document_schemas SET is_active = 0
        WHERE document_type = ? AND is_active = 1
      `).run(documentType);
      db.prepare(`
        INSERT INTO ocr_document_schemas (
          document_type, schema_version, display_name, description,
          detection_keywords_json, fields_json, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, 1)
      `).run(
        documentType,
        nextVersion,
        schema.displayName,
        schema.description,
        JSON.stringify(schema.detectionKeywords),
        JSON.stringify(schema.fields),
      );
    });
    replaceSchema();
    const row = db.prepare(`
      SELECT document_type, schema_version, display_name, description,
             detection_keywords_json, fields_json, is_active
      FROM ocr_document_schemas WHERE document_type = ? AND is_active = 1
    `).get(documentType) as StoredOcrSchema;
    res.json(mapOcrSchema(row));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid OCR schema.' });
  }
});

app.post('/api/engine/train', async (req: Request, res: Response) => {
  if (!authorizeOcrTraining(req, res)) return;
  try {
    // The corpus lives beside the API's corrections file, so the engine is told
    // where it is rather than assuming its own default.
    const engineResponse = await fetch(`${ENGINE_URL}/train`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ datasetPath: DATASET_DIR }),
      signal: AbortSignal.timeout(ENGINE_REQUEST_TIMEOUT_MS),
    });
    const responseText = await engineResponse.text();
    let responseValue: unknown;
    try {
      responseValue = JSON.parse(responseText);
    } catch {
      res.status(502).json({ error: `The engine returned a non-JSON training response (HTTP ${engineResponse.status}).` });
      return;
    }
    if (!engineResponse.ok) {
      const detail = isRecord(responseValue) && typeof responseValue.detail === 'string'
        ? responseValue.detail
        : `The engine returned HTTP ${engineResponse.status}.`;
      res.status(engineResponse.status >= 400 && engineResponse.status < 500 ? engineResponse.status : 502)
        .json({ error: detail });
      return;
    }
    // Corrections are exported to the corpus by the engine; mark them so the
    // pending count on the engine view drops back to zero.
    db.prepare(`UPDATE field_corrections SET exported_at = datetime('now') WHERE exported_at IS NULL`).run();
    res.json(responseValue);
  } catch (err) {
    const isTimeout = err instanceof Error && (
      err.name === 'TimeoutError' || err.name === 'AbortError'
    );
    res.status(isTimeout ? 504 : 502).json({
      error: isTimeout
        ? 'Classifier training timed out.'
        : `Unable to reach the engine: ${err instanceof Error ? err.message : 'unknown error'}`,
    });
  }
});

app.post('/api/engine/lexicon', async (req: Request, res: Response) => {
  if (!authorizeOcrTraining(req, res)) return;
  try {
    const engineResponse = await fetch(`${ENGINE_URL}/lexicon`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ datasetPath: DATASET_DIR }),
      signal: AbortSignal.timeout(ENGINE_REQUEST_TIMEOUT_MS),
    });
    const responseText = await engineResponse.text();
    let responseValue: unknown;
    try {
      responseValue = JSON.parse(responseText);
    } catch {
      res.status(502).json({ error: `The engine returned a non-JSON lexicon response (HTTP ${engineResponse.status}).` });
      return;
    }
    res.status(engineResponse.ok ? 200 : 502).json(responseValue);
  } catch (err) {
    res.status(502).json({
      error: `Unable to reach the engine: ${err instanceof Error ? err.message : 'unknown error'}`,
    });
  }
});

// Safely serve stored binder cover images
app.get('/api/covers/:filename', (req: Request, res: Response) => {
  const filename = path.basename(String(req.params.filename || ''));
  if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename)) {
    res.status(400).json({ error: 'Invalid filename' });
    return;
  }
  const resolved = path.resolve(COVERS_DIR, filename);
  if (!resolved.startsWith(COVERS_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Cover image not found' });
    return;
  }
  res.sendFile(resolved);
});

// Server-side cover-page reading and auto-categorization.
app.post('/api/engine/process', async (req: Request, res: Response) => {
  try {
    const { imageBase64, mimeType } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || typeof mimeType !== 'string') {
      res.status(400).json({ error: 'imageBase64 and mimeType are required.' });
      return;
    }

    const normalizedMime = mimeType.toLowerCase() === 'image/jpg'
      ? 'image/jpeg'
      : mimeType.toLowerCase();
    if (!new Set(['image/jpeg', 'image/png', 'image/webp']).has(normalizedMime)) {
      res.status(400).json({ error: 'Unsupported image format. Please use JPEG, PNG, or WebP.' });
      return;
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    if (
      cleanBase64.length === 0 ||
      cleanBase64.length > 11_000_000 ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(cleanBase64)
    ) {
      res.status(400).json({ error: 'Image data is empty, invalid, or too large (maximum ~8 MB).' });
      return;
    }

    const imageBytes = Buffer.from(cleanBase64, 'base64');
    if (imageBytes.length > 8 * 1024 * 1024) {
      res.status(400).json({ error: 'Image is too large (maximum 8 MB).' });
      return;
    }

    const form = new FormData();
    form.append(
      'file',
      new Blob([imageBytes], { type: normalizedMime }),
      normalizedMime === 'image/png' ? 'cover.png' : normalizedMime === 'image/webp' ? 'cover.webp' : 'cover.jpg',
    );
    form.append('schemas_json', JSON.stringify(getActiveOcrSchemas().map((schema) => ({
      documentType: schema.documentType,
      schemaVersion: schema.schemaVersion,
      displayName: schema.displayName,
      description: schema.description,
      detectionKeywords: schema.detectionKeywords,
      fields: schema.fields,
    }))));
    const engineResponse = await fetch(`${ENGINE_URL}/process`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(ENGINE_REQUEST_TIMEOUT_MS),
    });
    const responseBody = await engineResponse.text();
    let responseValue: unknown;
    try {
      responseValue = JSON.parse(responseBody);
    } catch {
      res.status(502).json({
        error: `The engine returned a non-JSON response (HTTP ${engineResponse.status}).`,
      });
      return;
    }

    if (!isRecord(responseValue)) {
      res.status(502).json({ error: 'The engine returned an invalid response.' });
      return;
    }
    if (!engineResponse.ok) {
      const detail = typeof responseValue.detail === 'string'
        ? responseValue.detail
        : typeof responseValue.error === 'string'
          ? responseValue.error
          : `The engine returned HTTP ${engineResponse.status}.`;
      res.status(engineResponse.status >= 400 && engineResponse.status < 500 ? engineResponse.status : 502)
        .json({ error: detail });
      return;
    }

    const getString = (key: string): string => {
      const value = responseValue[key];
      return typeof value === 'string' ? value.trim() : '';
    };
    const documentType = getString('documentType');
    const schemaVersionValue = responseValue.schemaVersion;
    const schemaRow = documentType && Number.isInteger(schemaVersionValue)
      ? db.prepare(`
          SELECT fields_json FROM ocr_document_schemas
          WHERE document_type = ? AND schema_version = ?
        `).get(documentType, schemaVersionValue) as { fields_json: string } | undefined
      : undefined;
    const metadataFields = schemaRow ? parseJsonArray(schemaRow.fields_json) : [];
    const rawMetadata = isRecord(responseValue.metadata) ? responseValue.metadata : {};
    const metadata = Object.fromEntries(
      metadataFields.map((field) => [
        field.key,
        typeof rawMetadata[field.key] === 'string' ? rawMetadata[field.key] as string : '',
      ]),
    );
    const title = getString('title');
    const rawCoverText = getString('rawCoverText');
    const suggestedPrefix = getString('suggestedCategoryPrefix');
    const confidenceValue = getString('confidence').toLowerCase();
    // A blank or faded cover is a legitimate outcome now, and the review queue
    // is where it goes. Only a malformed payload is an error.
    if (!['high', 'medium', 'low'].includes(confidenceValue)) {
      res.status(502).json({ error: 'The engine omitted a usable confidence value.' });
      return;
    }

    const categories = db
      .prepare(`SELECT id, name, code_prefix, keywords FROM categories ORDER BY id ASC`)
      .all() as Array<{ id: number; name: string; code_prefix: string; keywords: string }>;
    const matchedCategoryId = matchCategoryId(
      suggestedPrefix,
      rawCoverText,
      title,
      categories,
    );

    const asStringArray = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
    const asObject = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});
    const asNumber = (value: unknown): number =>
      typeof value === 'number' && Number.isFinite(value) ? value : 0;

    const reviewReasons = asStringArray(responseValue.reviewReasons);
    const fieldEvidence = asObject(responseValue.fieldEvidence);
    const fieldScores = asObject(responseValue.fieldScores);
    const lines = Array.isArray(responseValue.lines) ? responseValue.lines : [];
    const engineInfo = asObject(responseValue.engine);

    // The payload caps its line list to keep the queue responsive; this row does
    // not. It is the retraining corpus and the record of what was actually read.
    const engineRun = db.prepare(`
      INSERT INTO engine_runs (
        document_type, type_confidence, confidence, page_rotation,
        engine_name, engine_version, engine_device, engine_ms,
        image_width, image_height,
        line_count, review_reasons_json, field_evidence_json, lines_json, raw_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      documentType || 'UNKNOWN',
      asNumber(responseValue.typeConfidence),
      confidenceValue,
      asNumber(engineInfo.pageRotation),
      typeof engineInfo.name === 'string' ? engineInfo.name : '',
      typeof engineInfo.version === 'string' ? engineInfo.version : '',
      typeof engineInfo.device === 'string' ? engineInfo.device : '',
      asNumber(engineInfo.ms),
      asNumber(engineInfo.width),
      asNumber(engineInfo.height),
      lines.length,
      JSON.stringify(reviewReasons),
      JSON.stringify(fieldEvidence),
      JSON.stringify(lines),
      rawCoverText,
    );

    res.json({
      title,
      unitCode: getString('unitCode'),
      seriesCode: getString('seriesCode'),
      dateCoverage: getString('dateCoverage'),
      volumeInfo: getString('volumeInfo'),
      suggestedCategoryPrefix: suggestedPrefix,
      matchedCategoryId,
      rawCoverText,
      confidence: confidenceValue,
      confidenceReason: getString('confidenceReason'),
      documentType: documentType && documentType !== 'UNKNOWN' ? documentType : undefined,
      schemaVersion: schemaRow ? schemaVersionValue : undefined,
      typeConfidence: asNumber(responseValue.typeConfidence),
      metadata,
      metadataSchema: metadataFields,
      reviewReasons,
      fieldEvidence,
      fieldScores,
      lines,
      engine: engineInfo,
      engineRunId: Number(engineRun.lastInsertRowid),
    });
  } catch (err: unknown) {
    const isTimeout = err instanceof Error && (
      err.name === 'TimeoutError' || err.name === 'AbortError'
    );
    const message = isTimeout
      ? `The engine did not respond within ${ENGINE_REQUEST_TIMEOUT_MS} ms. The cover remains staged and can be retried.`
      : err instanceof Error
        ? `Unable to reach the engine: ${err.message}`
        : 'Cover processing failed.';
    res.status(isTimeout ? 504 : 502).json({ error: message });
  }
});

// List binders with filtering & sorting
app.get('/api/binders', (req: Request, res: Response) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
    const categoryId = typeof req.query.categoryId === 'string' && req.query.categoryId ? Number(req.query.categoryId) : null;
    const locationId = typeof req.query.locationId === 'string' && req.query.locationId ? Number(req.query.locationId) : null;
    const cabinet = typeof req.query.cabinet === 'string' ? req.query.cabinet.trim() : '';
    const overdueOnly = req.query.overdueOnly === 'true';

    const whereClauses: string[] = [];
    const params: Array<string | number> = [];

    if (search) {
      const like = `%${escapeLike(search)}%`;
      whereClauses.push(`(
        b.title LIKE ? ESCAPE '!' OR
        b.binder_code LIKE ? ESCAPE '!' OR
        b.qr_token LIKE ? ESCAPE '!' OR
        COALESCE(b.unit_code, '') LIKE ? ESCAPE '!' OR
        COALESCE(b.series_code, '') LIKE ? ESCAPE '!' OR
        COALESCE(b.date_coverage, '') LIKE ? ESCAPE '!' OR
        COALESCE(b.metadata_json, '') LIKE ? ESCAPE '!' OR
        COALESCE(b.ocr_raw_text, '') LIKE ? ESCAPE '!' OR
        COALESCE(b.current_borrower, '') LIKE ? ESCAPE '!' OR
        COALESCE(l.cabinet, '') LIKE ? ESCAPE '!' OR
        COALESCE(l.shelf, '') LIKE ? ESCAPE '!'
      )`);
      params.push(like, like, like, like, like, like, like, like, like, like, like);
    }

    if (status && VALID_BINDER_STATUSES.has(status)) {
      whereClauses.push(`b.status = ?`);
      params.push(status);
    }

    if (categoryId && Number.isInteger(categoryId)) {
      whereClauses.push(`b.category_id = ?`);
      params.push(categoryId);
    }

    if (locationId && Number.isInteger(locationId)) {
      whereClauses.push(`b.location_id = ?`);
      params.push(locationId);
    }

    if (cabinet) {
      whereClauses.push(`l.cabinet = ?`);
      params.push(cabinet);
    }

    if (overdueOnly) {
      whereClauses.push(`b.status = 'borrowed' AND b.due_date IS NOT NULL AND date(b.due_date) < date('now')`);
    }

    // Dynamic facet filters. Every value is parameterized and every column
    // reference is a fixed literal, so user input can never reach the SQL text.
    const statusIn = parseCsvParam(req.query.statusIn).filter((value) => VALID_BINDER_STATUSES.has(value));
    if (statusIn.length > 0) {
      whereClauses.push(`b.status IN (${statusIn.map(() => '?').join(', ')})`);
      params.push(...statusIn);
    }

    const categoryIds = parseCsvParam(req.query.categoryIds)
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0);
    if (categoryIds.length > 0) {
      whereClauses.push(`b.category_id IN (${categoryIds.map(() => '?').join(', ')})`);
      params.push(...categoryIds);
    }

    const cabinetIn = parseCsvParam(req.query.cabinetIn);
    if (cabinetIn.length > 0) {
      whereClauses.push(`l.cabinet IN (${cabinetIn.map(() => '?').join(', ')})`);
      params.push(...cabinetIn);
    }

    const shelfIn = parseCsvParam(req.query.shelfIn);
    if (shelfIn.length > 0) {
      whereClauses.push(`l.shelf IN (${shelfIn.map(() => '?').join(', ')})`);
      params.push(...shelfIn);
    }

    const dueDateBefore = parseDateOnlyParam(req.query.dueDateBefore);
    if (dueDateBefore) {
      whereClauses.push(`b.due_date IS NOT NULL AND date(b.due_date) <= date(?)`);
      params.push(dueDateBefore);
    }

    const dueDateAfter = parseDateOnlyParam(req.query.dueDateAfter);
    if (dueDateAfter) {
      whereClauses.push(`b.due_date IS NOT NULL AND date(b.due_date) >= date(?)`);
      params.push(dueDateAfter);
    }

    const dateCoverageContains = typeof req.query.dateCoverageContains === 'string'
      ? req.query.dateCoverageContains.trim()
      : '';
    if (dateCoverageContains) {
      whereClauses.push(`COALESCE(b.date_coverage, '') LIKE ? ESCAPE '!'`);
      params.push(`%${escapeLike(dateCoverageContains)}%`);
    }

    const borrowerContains = typeof req.query.borrowerContains === 'string'
      ? req.query.borrowerContains.trim()
      : '';
    if (borrowerContains) {
      whereClauses.push(`COALESCE(b.current_borrower, '') LIKE ? ESCAPE '!'`);
      params.push(`%${escapeLike(borrowerContains)}%`);
    }

    const qrTokenPrefix = typeof req.query.qrTokenPrefix === 'string' ? req.query.qrTokenPrefix.trim() : '';
    if (qrTokenPrefix) {
      whereClauses.push(`b.qr_token LIKE ? ESCAPE '!'`);
      params.push(`${escapeLike(qrTokenPrefix)}%`);
    }

    const binderCodePrefix = typeof req.query.binderCodePrefix === 'string'
      ? req.query.binderCodePrefix.trim()
      : '';
    if (binderCodePrefix) {
      whereClauses.push(`b.binder_code LIKE ? ESCAPE '!'`);
      params.push(`${escapeLike(binderCodePrefix)}%`);
    }

    const sortKeyRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : '';
    const sortByKey: BinderSortKey = Object.prototype.hasOwnProperty.call(
      BINDER_SORT_COLUMNS,
      sortKeyRaw,
    )
      ? (sortKeyRaw as BinderSortKey)
      : 'updatedAt';
    const sortDir = req.query.sortDir === 'asc' ? 'ASC' : 'DESC';
    // Apply the direction to every column so multi-column keys (location)
    // sort consistently, and stay whitelist-only.
    const orderBy = BINDER_SORT_COLUMNS[sortByKey].sql
      .map((column) => `${column} COLLATE NOCASE ${sortDir}`)
      .join(', ');

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`${BINDER_SELECT_SQL} ${whereSql} ORDER BY ${orderBy}, b.id DESC`)
      .all(...params) as Array<Record<string, unknown>>;

    res.json(rows.map(mapBinderRow));
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to fetch binders' });
  }
});

// Lookup binder by QR token, FV:BND payload, or Binder Code
app.get('/api/binders/by-qr/:token', (req: Request, res: Response) => {
  const rawToken = String(req.params.token || '').trim();
  if (!rawToken) {
    res.status(400).json({ error: 'QR token or Binder ID is required.' });
    return;
  }
  const { tokenOrCode, altCode } = normalizeQrLookup(rawToken);
  const row = db
    .prepare(
      `${BINDER_SELECT_SQL} WHERE LOWER(b.qr_token) = LOWER(?) OR LOWER(b.binder_code) = LOWER(?) OR (? IS NOT NULL AND LOWER(b.binder_code) = LOWER(?))`
    )
    .get(tokenOrCode, tokenOrCode, altCode, altCode) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: `No physical binder found matching "${rawToken}".` });
    return;
  }

  const logs = db
    .prepare(`
      SELECT cl.*, fl.cabinet AS from_cab, fl.shelf AS from_shelf, tl.cabinet AS to_cab, tl.shelf AS to_shelf
      FROM circulation_logs cl
      LEFT JOIN locations fl ON cl.from_location_id = fl.id
      LEFT JOIN locations tl ON cl.to_location_id = tl.id
      WHERE cl.binder_id = ?
      ORDER BY cl.created_at DESC, cl.id DESC
    `)
    .all(row.id) as Array<Record<string, unknown>>;

  res.json({
    binder: mapBinderRow(row),
    logs: logs.map((l) => ({
      id: l.id,
      binderId: l.binder_id,
      action: l.action,
      fromLocationId: l.from_location_id,
      fromLocationLabel: l.from_cab && l.from_shelf ? `${l.from_cab} · ${l.from_shelf}` : null,
      toLocationId: l.to_location_id,
      toLocationLabel: l.to_cab && l.to_shelf ? `${l.to_cab} · ${l.to_shelf}` : null,
      actorName: l.actor_name,
      department: l.department,
      dueDate: l.due_date,
      notes: l.notes,
      createdAt: l.created_at,
    })),
  });
});

// Get single binder + circulation timeline
app.get('/api/binders/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid binder ID' });
    return;
  }
  const row = db.prepare(`${BINDER_SELECT_SQL} WHERE b.id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Binder not found' });
    return;
  }
  const logs = db
    .prepare(`
      SELECT cl.*, fl.cabinet AS from_cab, fl.shelf AS from_shelf, tl.cabinet AS to_cab, tl.shelf AS to_shelf
      FROM circulation_logs cl
      LEFT JOIN locations fl ON cl.from_location_id = fl.id
      LEFT JOIN locations tl ON cl.to_location_id = tl.id
      WHERE cl.binder_id = ?
      ORDER BY cl.created_at DESC, cl.id DESC
    `)
    .all(id) as Array<Record<string, unknown>>;

  res.json({
    binder: mapBinderRow(row),
    logs: logs.map((l) => ({
      id: l.id,
      binderId: l.binder_id,
      action: l.action,
      fromLocationId: l.from_location_id,
      fromLocationLabel: l.from_cab && l.from_shelf ? `${l.from_cab} · ${l.from_shelf}` : null,
      toLocationId: l.to_location_id,
      toLocationLabel: l.to_cab && l.to_shelf ? `${l.to_cab} · ${l.to_shelf}` : null,
      actorName: l.actor_name,
      department: l.department,
      dueDate: l.due_date,
      notes: l.notes,
      createdAt: l.created_at,
    })),
  });
});

// Reserve & list pre-printed sequential QR stickers
app.get('/api/stickers/reserved', (_req: Request, res: Response) => {
  const rows = db
    .prepare(`SELECT id, binder_code, qr_token, status, created_at, used_at FROM reserved_stickers ORDER BY id DESC LIMIT 300`)
    .all() as Array<Record<string, unknown>>;
  const counts = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status = 'reserved' THEN 1 ELSE 0 END) AS availableCount,
        SUM(CASE WHEN status = 'used' THEN 1 ELSE 0 END) AS usedCount
      FROM reserved_stickers
    `)
    .get() as { availableCount: number | null; usedCount: number | null };

  res.json({
    availableCount: Number(counts?.availableCount ?? 0),
    usedCount: Number(counts?.usedCount ?? 0),
    stickers: rows.map((r) => ({
      id: r.id,
      binderCode: r.binder_code,
      qrToken: r.qr_token,
      status: r.status,
      createdAt: r.created_at,
      usedAt: r.used_at,
    })),
  });
});

app.post('/api/stickers/reserve', (req: Request, res: Response) => {
  const count = Number(req.body?.count);
  if (!Number.isInteger(count) || count < 1 || count > 250) {
    res.status(400).json({ error: 'Sticker batch count must be between 1 and 250.' });
    return;
  }

  const insertSticker = db.prepare(`
    INSERT INTO reserved_stickers (binder_code, qr_token, status) VALUES (?, ?, 'reserved')
  `);
  const createdIds: number[] = [];

  const tx = db.transaction(() => {
    let nextNum = getNextBinderNumber();
    for (let i = 0; i < count; i++) {
      const code = formatBinderCode(nextNum);
      const token = generateQrToken();
      const info = insertSticker.run(code, token);
      createdIds.push(Number(info.lastInsertRowid));
      nextNum += 1;
    }
  });
  tx();

  const placeholders = createdIds.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT id, binder_code, qr_token, status, created_at, used_at FROM reserved_stickers WHERE id IN (${placeholders}) ORDER BY id ASC`)
    .all(...createdIds) as Array<Record<string, unknown>>;

  res.status(201).json({
    count: rows.length,
    stickers: rows.map((r) => ({
      id: r.id,
      binderCode: r.binder_code,
      qrToken: r.qr_token,
      status: r.status,
      createdAt: r.created_at,
      usedAt: r.used_at,
    })),
  });
});

function normalizeMetaText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .toLowerCase()
    .replace(/\b(jan|feb|mar|apr|aug|sept|sep|oct|nov|dec)\./g, '$1')
    .replace(/[,./_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeVolumeText(value: unknown): string {
  const cleaned = normalizeMetaText(value).replace(/^vol\s+/, '');
  if (!cleaned || cleaned === 'single volume') return '';
  return cleaned;
}

function tokenOverlapRatio(a: string, b: string): number {
  const aTokens = new Set(a.split(' ').filter((t) => t.length > 1));
  const bTokens = new Set(b.split(' ').filter((t) => t.length > 1));
  if (aTokens.size === 0 || bTokens.size === 0) return 0;
  let shared = 0;
  for (const t of aTokens) {
    if (bTokens.has(t)) shared += 1;
  }
  return shared / Math.max(aTokens.size, bTokens.size);
}

function stripDateFromTitle(normTitle: string, normDate: string): string {
  if (!normDate) return normTitle;
  const dateTokens = new Set(normDate.split(' ').filter(Boolean));
  return normTitle
    .split(' ')
    .filter((t) => !dateTokens.has(t))
    .join(' ')
    .trim();
}

// Pre-commit duplicate check against existing registry records and intra-batch items
app.post('/api/binders/check-duplicates', (req: Request, res: Response) => {
  try {
    const rawItems: unknown[] = Array.isArray(req.body?.items) ? req.body.items : [];
    const items: Array<Record<string, unknown>> = rawItems.filter(
      (entry): entry is Record<string, unknown> =>
        Boolean(entry && typeof entry === 'object' && !Array.isArray(entry))
    );
    if (items.length === 0) {
      res.json({ matches: {} });
      return;
    }
    if (items.length > 500) {
      res.status(400).json({ error: 'Maximum 500 staged items per duplicate check.' });
      return;
    }

    const existingBinders = db
      .prepare(`
        SELECT b.id, b.binder_code, b.title, b.unit_code, b.series_code, b.date_coverage, b.volume_info, b.status,
               l.cabinet, l.shelf
        FROM binders b
        LEFT JOIN locations l ON b.location_id = l.id
      `)
      .all() as Array<Record<string, unknown>>;

    const normalizedDb = existingBinders.map((b) => {
      const normTitle = normalizeMetaText(b.title);
      const normDate = normalizeMetaText(b.date_coverage);
      return {
        id: Number(b.id),
        binderCode: String(b.binder_code),
        title: String(b.title),
        dateCoverage: b.date_coverage ? String(b.date_coverage) : null,
        status: String(b.status),
        locationLabel: b.cabinet && b.shelf ? `${b.cabinet} · ${b.shelf}` : null,
        normTitle,
        normTitleCore: stripDateFromTitle(normTitle, normDate),
        normSeries: normalizeMetaText([b.unit_code, b.series_code].filter(Boolean).join(' ')),
        normDate,
        normVol: normalizeVolumeText(b.volume_info),
      };
    });

    const normalizedBatch = items.map((raw) => {
      const normTitle = normalizeMetaText(raw.title);
      const normDate = normalizeMetaText(raw.dateCoverage);
      return {
        tempId: typeof raw.tempId === 'string' ? raw.tempId.slice(0, 128) : '',
        title: typeof raw.title === 'string' ? raw.title.trim() : '',
        dateCoverage: typeof raw.dateCoverage === 'string' ? raw.dateCoverage.trim() || null : null,
        normTitle,
        normTitleCore: stripDateFromTitle(normTitle, normDate),
        normSeries: normalizeMetaText([raw.unitCode, raw.seriesCode].filter(Boolean).join(' ')),
        normDate,
        normVol: normalizeVolumeText(raw.volumeInfo),
      };
    });

    const matches: Record<
      string,
      Array<{
        source: 'registry' | 'batch';
        matchReason: string;
        binderId?: number;
        binderCode?: string;
        title: string;
        dateCoverage: string | null;
        locationLabel: string | null;
        status?: string;
      }>
    > = {};

    for (let i = 0; i < normalizedBatch.length; i++) {
      const item = normalizedBatch[i];
      if (!item.tempId || (!item.normTitle && !item.normDate)) continue;
      const itemMatches: typeof matches[string] = [];

      // 1. Check against existing registry records
      for (const dbRow of normalizedDb) {
        const sameVolumeOrUnspecified =
          !item.normVol || !dbRow.normVol || item.normVol === dbRow.normVol;

        if (item.normTitle && item.normTitle === dbRow.normTitle && sameVolumeOrUnspecified) {
          itemMatches.push({
            source: 'registry',
            matchReason: 'Exact title match in registry',
            binderId: dbRow.id,
            binderCode: dbRow.binderCode,
            title: dbRow.title,
            dateCoverage: dbRow.dateCoverage,
            locationLabel: dbRow.locationLabel,
            status: dbRow.status,
          });
          continue;
        }

        if (
          item.normDate &&
          dbRow.normDate &&
          item.normDate === dbRow.normDate &&
          sameVolumeOrUnspecified
        ) {
          const bothHaveSeries = Boolean(item.normSeries && dbRow.normSeries);
          const seriesMatch = bothHaveSeries && item.normSeries === dbRow.normSeries;
          const seriesConflict = bothHaveSeries && item.normSeries !== dbRow.normSeries;
          const coreSimilarity = tokenOverlapRatio(item.normTitleCore, dbRow.normTitleCore);
          if (seriesMatch || (!seriesConflict && coreSimilarity >= 0.75)) {
            itemMatches.push({
              source: 'registry',
              matchReason: seriesMatch
                ? 'Same series & date coverage'
                : 'Similar title & identical date coverage',
              binderId: dbRow.id,
              binderCode: dbRow.binderCode,
              title: dbRow.title,
              dateCoverage: dbRow.dateCoverage,
              locationLabel: dbRow.locationLabel,
              status: dbRow.status,
            });
          }
        }
      }

      // 2. Check against other staged items in this same batch
      for (let j = 0; j < normalizedBatch.length; j++) {
        if (i === j) continue;
        const other = normalizedBatch[j];
        const sameVolumeOrUnspecified =
          !item.normVol || !other.normVol || item.normVol === other.normVol;
        const sameTitle = Boolean(
          item.normTitle && item.normTitle === other.normTitle && sameVolumeOrUnspecified
        );
        const bothHaveSeries = Boolean(item.normSeries && other.normSeries);
        const seriesMatch = bothHaveSeries && item.normSeries === other.normSeries;
        const seriesConflict = bothHaveSeries && item.normSeries !== other.normSeries;
        const sameDateAndSeries = Boolean(
          item.normDate &&
            other.normDate &&
            item.normDate === other.normDate &&
            sameVolumeOrUnspecified &&
            (seriesMatch ||
              (!seriesConflict && tokenOverlapRatio(item.normTitleCore, other.normTitleCore) >= 0.75))
        );

        if (sameTitle || sameDateAndSeries) {
          itemMatches.push({
            source: 'batch',
            matchReason: sameTitle
              ? 'Duplicate title within this staged batch'
              : 'Same series & date coverage within this batch',
            title: other.title || 'Staged Binder',
            dateCoverage: other.dateCoverage,
            locationLabel: 'Current Batch Queue',
          });
          break;
        }
      }

      if (itemMatches.length > 0) {
        matches[item.tempId] = itemMatches.slice(0, 3);
      }
    }

    res.json({ matches });
  } catch (err) {
    console.error('Failed to check batch duplicates:', err);
    res.status(500).json({ error: 'Failed to check staged batch for duplicates.' });
  }
});

// Batch commit indexed binders from the Batch Cover Scanner
app.post('/api/binders/batch', (req: Request, res: Response) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const operatorName =
      typeof req.body?.operatorName === 'string' && req.body.operatorName.trim()
        ? req.body.operatorName.trim()
        : 'Intake Desk';

    if (items.length === 0) {
      res.status(400).json({ error: 'At least one binder item is required.' });
      return;
    }

    const insertBinder = db.prepare(`
      INSERT INTO binders (
        binder_code, qr_token, title, unit_code, series_code, date_coverage, volume_info,
        ocr_raw_text, cover_image_path, category_id, location_id, home_location_id,
        status, notes, document_type, schema_version, metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', ?, ?, ?, ?)
    `);

    const insertLog = db.prepare(`
      INSERT INTO circulation_logs (
        binder_id, action, to_location_id, actor_name, department, notes
      ) VALUES (?, 'indexed', ?, ?, 'Records Management', ?)
    `);

    const markStickerUsed = db.prepare(`
      UPDATE reserved_stickers SET status = 'used', used_at = datetime('now')
      WHERE LOWER(binder_code) = LOWER(?) OR LOWER(qr_token) = LOWER(?)
    `);

    const findExisting = db.prepare(`
      SELECT id FROM binders WHERE LOWER(binder_code) = LOWER(?) OR LOWER(qr_token) = LOWER(?)
    `);

    const createdIds: number[] = [];

    const tx = db.transaction(() => {
      for (const rawItem of items) {
        const title = typeof rawItem.title === 'string' ? rawItem.title.trim() : '';
        if (!title) {
          throw new Error('Every binder in the batch must have a title.');
        }

        const binderMetadata = validateBinderMetadata(
          rawItem.documentType,
          rawItem.schemaVersion,
          rawItem.metadata,
        );
        let coverPath: string | null = null;
        if (typeof rawItem.imageBase64 === 'string' && rawItem.imageBase64.length > 0) {
          const mime = typeof rawItem.mimeType === 'string' ? rawItem.mimeType : 'image/jpeg';
          coverPath = saveBase64CoverImage(rawItem.imageBase64, mime);
        }

        const preCode = typeof rawItem.preAssignedBinderCode === 'string' ? rawItem.preAssignedBinderCode.trim().toUpperCase() : '';
        const preToken = typeof rawItem.preAssignedQrToken === 'string' ? rawItem.preAssignedQrToken.trim().toLowerCase() : '';

        const binderCode = preCode || getNextBinderCode();
        const qrToken = preToken || generateQrToken();

        const dup = findExisting.get(binderCode, qrToken) as { id: number } | undefined;
        if (dup) {
          throw new Error(`Sticker ${binderCode} (${qrToken}) is already assigned to an indexed binder.`);
        }

        const categoryId = rawItem.categoryId ? Number(rawItem.categoryId) : null;
        const locationId = rawItem.locationId ? Number(rawItem.locationId) : null;

        const info = insertBinder.run(
          binderCode,
          qrToken,
          title,
          typeof rawItem.unitCode === 'string' ? rawItem.unitCode.trim() || null : null,
          typeof rawItem.seriesCode === 'string' ? rawItem.seriesCode.trim() || null : null,
          typeof rawItem.dateCoverage === 'string' ? rawItem.dateCoverage.trim() || null : null,
          typeof rawItem.volumeInfo === 'string' ? rawItem.volumeInfo.trim() || null : null,
          typeof rawItem.rawCoverText === 'string' ? rawItem.rawCoverText.trim() || null : null,
          coverPath,
          categoryId,
          locationId,
          locationId,
          typeof rawItem.notes === 'string' ? rawItem.notes.trim() || null : null,
          binderMetadata.documentType,
          binderMetadata.schemaVersion,
          binderMetadata.metadataJson,
        );

        markStickerUsed.run(binderCode, qrToken);

        const newId = Number(info.lastInsertRowid);
        createdIds.push(newId);
        insertLog.run(
          newId,
          locationId,
          operatorName,
          preCode ? 'Hands-free pre-printed sticker intake' : 'Batch cover-page OCR intake'
        );
      }
    });

    tx();

    const placeholders = createdIds.map(() => '?').join(',');
    const createdRows = db
      .prepare(`${BINDER_SELECT_SQL} WHERE b.id IN (${placeholders}) ORDER BY b.id DESC`)
      .all(...createdIds) as Array<Record<string, unknown>>;

    res.status(201).json({
      count: createdRows.length,
      binders: createdRows.map(mapBinderRow),
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Batch creation failed' });
  }
});

// Update binder metadata
app.patch('/api/binders/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid binder ID' });
    return;
  }

  const existing = db.prepare(`SELECT * FROM binders WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Binder not found' });
    return;
  }

  const body = req.body ?? {};
  const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : String(existing.title);
  const unitCode = body.unitCode !== undefined ? (String(body.unitCode || '').trim() || null) : existing.unit_code;
  const seriesCode = body.seriesCode !== undefined ? (String(body.seriesCode || '').trim() || null) : existing.series_code;
  const dateCoverage = body.dateCoverage !== undefined ? (String(body.dateCoverage || '').trim() || null) : existing.date_coverage;
  const volumeInfo = body.volumeInfo !== undefined ? (String(body.volumeInfo || '').trim() || null) : existing.volume_info;
  const categoryId = body.categoryId !== undefined ? (body.categoryId ? Number(body.categoryId) : null) : existing.category_id;
  const homeLocationId = body.homeLocationId !== undefined ? (body.homeLocationId ? Number(body.homeLocationId) : null) : existing.home_location_id;
  const notes = body.notes !== undefined ? (String(body.notes || '').trim() || null) : existing.notes;
  let metadataJson = String(existing.metadata_json || '{}');
  if (body.metadata !== undefined) {
    try {
      const validated = validateBinderMetadata(
        existing.document_type,
        existing.schema_version,
        body.metadata,
      );
      metadataJson = validated.metadataJson;
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid custom metadata.' });
      return;
    }
  }

  db.prepare(`
    UPDATE binders
    SET title = ?, unit_code = ?, series_code = ?, date_coverage = ?, volume_info = ?,
        category_id = ?, home_location_id = ?, notes = ?, metadata_json = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(title, unitCode, seriesCode, dateCoverage, volumeInfo, categoryId, homeLocationId, notes, metadataJson, id);

  const updated = db.prepare(`${BINDER_SELECT_SQL} WHERE b.id = ?`).get(id) as Record<string, unknown>;
  res.json(mapBinderRow(updated));
});

// A clerk disagreeing with the engine. With no model in the loop this is the
// only learning signal the system has, so the row keeps what the engine said,
// what the clerk typed, and the transcript that produced it.
const CORRECTION_COLUMNS: Record<string, string> = {
  title: 'title',
  unitCode: 'unit_code',
  seriesCode: 'series_code',
  dateCoverage: 'date_coverage',
  volumeInfo: 'volume_info',
};

app.patch('/api/binders/:id/correction', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid binder ID' });
    return;
  }

  const binder = db.prepare(`SELECT * FROM binders WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!binder) {
    res.status(404).json({ error: 'Binder not found' });
    return;
  }

  const submitted = req.body?.corrections;
  if (!Array.isArray(submitted) || submitted.length === 0 || submitted.length > 10) {
    res.status(400).json({ error: 'corrections must be a list of 1 to 10 field changes.' });
    return;
  }
  const operatorName = typeof req.body?.operatorName === 'string'
    ? req.body.operatorName.trim().slice(0, 120)
    : '';

  const accepted: Array<{ field: string; engineValue: string; correctedValue: string }> = [];
  for (const entry of submitted as unknown[]) {
    const field = isRecord(entry) && typeof entry.field === 'string' ? entry.field.trim() : '';
    const column = CORRECTION_COLUMNS[field];
    if (!column) {
      res.status(400).json({ error: `Unsupported correction field '${field}'.` });
      return;
    }
    const correctedValue = isRecord(entry) && typeof entry.correctedValue === 'string'
      ? entry.correctedValue.trim().slice(0, 500)
      : '';
    const engineValue = String(binder[column] ?? '');
    // An unchanged value teaches nothing, and a cleared title cannot be stored.
    if (!correctedValue || correctedValue === engineValue) continue;
    accepted.push({ field, engineValue, correctedValue });
  }

  if (accepted.length === 0) {
    res.json({ corrections: 0, binder: mapBinderRow(binder) });
    return;
  }

  const rawText = String(binder.ocr_raw_text || '');
  const priorRun = rawText
    ? db.prepare(`SELECT id FROM engine_runs WHERE raw_text = ? ORDER BY id DESC LIMIT 1`)
      .get(rawText) as { id: number } | undefined
    : undefined;
  const documentType = typeof binder.document_type === 'string' && binder.document_type
    ? binder.document_type
    : 'UNKNOWN';

  const insertCorrection = db.prepare(`
    INSERT INTO field_corrections (
      binder_id, engine_run_id, document_type, field,
      engine_value, corrected_value, raw_text, operator_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const applyCorrection = db.prepare(`
    UPDATE binders SET ${accepted.map((item) => `${CORRECTION_COLUMNS[item.field]} = ?`).join(', ')},
      updated_at = datetime('now')
    WHERE id = ?
  `);

  db.transaction(() => {
    for (const item of accepted) {
      insertCorrection.run(
        id,
        priorRun?.id ?? null,
        documentType,
        item.field,
        item.engineValue,
        item.correctedValue,
        rawText,
        operatorName,
      );
    }
    applyCorrection.run(...accepted.map((item) => item.correctedValue), id);
  })();

  // The engine trains from this file, so it is written on the correction path
  // rather than by a later export step that could be forgotten.
  const createdAt = new Date().toISOString();
  const records = accepted.map((item) => JSON.stringify({
    createdAt,
    binderId: id,
    engineRunId: priorRun?.id ?? null,
    documentType,
    field: item.field,
    engineValue: item.engineValue,
    correctedValue: item.correctedValue,
    rawText: rawText.slice(0, 4_000),
    operatorName,
    exportedAt: null,
  }));
  try {
    fs.appendFileSync(CORRECTIONS_PATH, `${records.join('\n')}\n`, 'utf8');
  } catch (err) {
    res.status(500).json({
      error: `Corrections were saved but could not be exported: ${err instanceof Error ? err.message : 'unknown error'}`,
    });
    return;
  }

  const updated = db.prepare(`${BINDER_SELECT_SQL} WHERE b.id = ?`).get(id) as Record<string, unknown>;
  res.json({ corrections: accepted.length, binder: mapBinderRow(updated) });
});

// Delete binder
app.delete('/api/binders/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid binder ID' });
    return;
  }
  const result = db.prepare(`DELETE FROM binders WHERE id = ?`).run(id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Binder not found' });
    return;
  }
  res.json({ deleted: true });
});

// Circulate binder: pull_out / borrow / return / relocate / mark_missing
app.post('/api/binders/:id/circulate', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid binder ID' });
    return;
  }

  const existing = db.prepare(`SELECT * FROM binders WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Binder not found' });
    return;
  }

  const { action, actorName, department, dueDate, targetLocationId, notes } = req.body ?? {};
  const validActions = new Set(['pulled_out', 'borrowed', 'returned', 'relocated', 'marked_missing']);
  if (typeof action !== 'string' || !validActions.has(action)) {
    res.status(400).json({ error: 'Invalid circulation action.' });
    return;
  }

  const cleanActor = typeof actorName === 'string' ? actorName.trim() : '';
  const cleanDept = typeof department === 'string' ? department.trim() : '';
  const cleanDue = typeof dueDate === 'string' && dueDate.trim() ? dueDate.trim() : null;
  const cleanNotes = typeof notes === 'string' ? notes.trim() : '';
  const fromLocationId = existing.location_id ? Number(existing.location_id) : null;

  let nextStatus = String(existing.status);
  let nextLocationId = fromLocationId;
  let nextHomeLocationId = existing.home_location_id ? Number(existing.home_location_id) : fromLocationId;
  let nextBorrower: string | null = existing.current_borrower ? String(existing.current_borrower) : null;
  let nextBorrowerDept: string | null = existing.borrower_dept ? String(existing.borrower_dept) : null;
  let nextDueDate: string | null = existing.due_date ? String(existing.due_date) : null;
  let toLocationId: number | null = null;

  if (action === 'borrowed' || action === 'pulled_out') {
    if (!cleanActor) {
      res.status(400).json({ error: 'Borrower or handler name is required when pulling out a binder.' });
      return;
    }
    nextStatus = 'borrowed';
    nextBorrower = cleanActor;
    nextBorrowerDept = cleanDept || null;
    nextDueDate = cleanDue;
    nextLocationId = null;
  } else if (action === 'returned') {
    const destId = targetLocationId ? Number(targetLocationId) : nextHomeLocationId;
    nextStatus = 'available';
    nextLocationId = destId;
    nextHomeLocationId = destId;
    nextBorrower = null;
    nextBorrowerDept = null;
    nextDueDate = null;
    toLocationId = destId;
  } else if (action === 'relocated') {
    const destId = targetLocationId ? Number(targetLocationId) : null;
    if (!destId) {
      res.status(400).json({ error: 'Target cabinet and shelf are required to relocate a binder.' });
      return;
    }
    nextStatus = 'relocated';
    nextLocationId = destId;
    nextBorrower = null;
    nextBorrowerDept = null;
    nextDueDate = null;
    toLocationId = destId;
  } else if (action === 'marked_missing') {
    nextStatus = 'missing';
    nextLocationId = null;
  }

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE binders
      SET status = ?, location_id = ?, home_location_id = ?,
          current_borrower = ?, borrower_dept = ?, due_date = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextStatus, nextLocationId, nextHomeLocationId, nextBorrower, nextBorrowerDept, nextDueDate, id);

    db.prepare(`
      INSERT INTO circulation_logs (
        binder_id, action, from_location_id, to_location_id, actor_name, department, due_date, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      action,
      fromLocationId,
      toLocationId,
      cleanActor || 'Records Desk',
      cleanDept || null,
      cleanDue,
      cleanNotes || null
    );
  });

  tx();

  const updated = db.prepare(`${BINDER_SELECT_SQL} WHERE b.id = ?`).get(id) as Record<string, unknown>;
  res.json(mapBinderRow(updated));
});

// Bulk relocate multiple binders
app.post('/api/binders/bulk-relocate', (req: Request, res: Response) => {
  const binderIds = Array.isArray(req.body?.binderIds)
    ? req.body.binderIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
    : [];
  const targetLocationId = Number(req.body?.targetLocationId);
  const actorName = typeof req.body?.actorName === 'string' && req.body.actorName.trim() ? req.body.actorName.trim() : 'Records Desk';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : 'Bulk shelf relocation';

  if (binderIds.length === 0 || !Number.isInteger(targetLocationId) || targetLocationId <= 0) {
    res.status(400).json({ error: 'Select binders and a valid target shelf.' });
    return;
  }

  const locExists = db.prepare(`SELECT id FROM locations WHERE id = ?`).get(targetLocationId);
  if (!locExists) {
    res.status(404).json({ error: 'Target location does not exist.' });
    return;
  }

  const selectOld = db.prepare(`SELECT id, location_id FROM binders WHERE id = ?`);
  const updateStmt = db.prepare(`
    UPDATE binders
    SET status = 'relocated', location_id = ?, current_borrower = NULL, borrower_dept = NULL, due_date = NULL, updated_at = datetime('now')
    WHERE id = ?
  `);
  const logStmt = db.prepare(`
    INSERT INTO circulation_logs (binder_id, action, from_location_id, to_location_id, actor_name, notes)
    VALUES (?, 'relocated', ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    for (const id of binderIds) {
      const prev = selectOld.get(id) as { id: number; location_id: number | null } | undefined;
      if (!prev) continue;
      updateStmt.run(targetLocationId, id);
      logStmt.run(id, prev.location_id, targetLocationId, actorName, notes);
    }
  });
  tx();

  res.json({ updatedCount: binderIds.length });
});

// Bulk status change (available / borrowed / relocated / missing)
app.post('/api/binders/bulk-status', (req: Request, res: Response) => {
  const binderIds = parseBinderIds(req.body?.binderIds);
  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  if (binderIds.length === 0 || !VALID_BINDER_STATUSES.has(status)) {
    res.status(400).json({ error: 'Select binders and a valid status.' });
    return;
  }

  const rawActor = typeof req.body?.actorName === 'string' ? req.body.actorName.trim() : '';
  const actorName = rawActor || 'Records Desk';
  const department = typeof req.body?.department === 'string' && req.body.department.trim() ? req.body.department.trim() : null;
  const dueDate = typeof req.body?.dueDate === 'string' && req.body.dueDate.trim() ? req.body.dueDate.trim() : null;
  const notes = typeof req.body?.notes === 'string' && req.body.notes.trim()
    ? req.body.notes.trim()
    : `Bulk status change to ${status}`;

  if (status === 'borrowed' && !rawActor) {
    res.status(400).json({ error: 'Borrower or handler name is required when marking binders as borrowed.' });
    return;
  }

  let targetLocationId: number | null = null;
  if (req.body?.targetLocationId !== undefined && req.body?.targetLocationId !== null && req.body?.targetLocationId !== '') {
    const parsed = Number(req.body.targetLocationId);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      res.status(400).json({ error: 'Invalid target shelf.' });
      return;
    }
    targetLocationId = parsed;
  }
  if (targetLocationId !== null) {
    const locExists = db.prepare(`SELECT id FROM locations WHERE id = ?`).get(targetLocationId);
    if (!locExists) {
      res.status(404).json({ error: 'Target location does not exist.' });
      return;
    }
  }

  const selectOld = db.prepare(`
    SELECT id, status, location_id, home_location_id, current_borrower, borrower_dept, due_date
    FROM binders WHERE id = ?
  `);
  const updateStmt = db.prepare(`
    UPDATE binders
    SET status = ?, location_id = ?, home_location_id = ?,
        current_borrower = ?, borrower_dept = ?, due_date = ?, updated_at = datetime('now')
    WHERE id = ?
  `);
  const logStmt = db.prepare(`
    INSERT INTO circulation_logs (
      binder_id, action, from_location_id, to_location_id, actor_name, department, due_date, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let updatedCount = 0;
  const tx = db.transaction(() => {
    for (const id of binderIds) {
      const prev = selectOld.get(id) as {
        id: number;
        status: string;
        location_id: number | null;
        home_location_id: number | null;
        current_borrower: string | null;
        borrower_dept: string | null;
        due_date: string | null;
      } | undefined;
      if (!prev) continue;

      const prevLocation = prev.location_id != null ? Number(prev.location_id) : null;
      const prevHome = prev.home_location_id != null ? Number(prev.home_location_id) : prevLocation;
      let nextLocation: number | null = prevLocation;
      let nextHome: number | null = prevHome;
      let nextBorrower: string | null = prev.current_borrower;
      let nextDept: string | null = prev.borrower_dept;
      let nextDue: string | null = prev.due_date;
      let logAction = 'marked_missing';
      const logFrom: number | null = prevLocation;
      let logTo: number | null = null;
      let logDept: string | null = null;
      let logDue: string | null = null;

      if (status === 'available') {
        nextLocation = prevLocation ?? prevHome;
        nextHome = prevHome ?? nextLocation;
        nextBorrower = null;
        nextDept = null;
        nextDue = null;
        logAction = 'returned';
        logTo = nextLocation;
      } else if (status === 'borrowed') {
        nextLocation = null;
        nextBorrower = rawActor;
        nextDept = department;
        nextDue = dueDate;
        logAction = 'borrowed';
        logDept = department;
        logDue = dueDate;
      } else if (status === 'relocated') {
        nextLocation = targetLocationId ?? prevLocation;
        nextBorrower = null;
        nextDept = null;
        nextDue = null;
        logAction = 'relocated';
        logTo = nextLocation;
      } else {
        // missing: shelf assignment clears, matching the single circulate action.
        nextLocation = null;
        logAction = 'marked_missing';
      }

      updateStmt.run(status, nextLocation, nextHome, nextBorrower, nextDept, nextDue, id);
      logStmt.run(id, logAction, logFrom, logTo, actorName, logDept, logDue, notes);
      updatedCount++;
    }
  });
  tx();

  res.json({ updatedCount });
});

// Bulk category reassignment
app.post('/api/binders/bulk-category', (req: Request, res: Response) => {
  const binderIds = parseBinderIds(req.body?.binderIds);
  if (binderIds.length === 0) {
    res.status(400).json({ error: 'Select at least one binder.' });
    return;
  }
  if (!Object.prototype.hasOwnProperty.call(req.body ?? {}, 'categoryId')) {
    res.status(400).json({ error: 'Choose a target category.' });
    return;
  }

  const rawCategoryId = req.body.categoryId;
  const categoryId: number | null = rawCategoryId === null || rawCategoryId === '' ? null : Number(rawCategoryId);
  if (categoryId !== null && (!Number.isInteger(categoryId) || categoryId <= 0)) {
    res.status(400).json({ error: 'Invalid category.' });
    return;
  }

  let nextPrefix = 'Uncategorized';
  if (categoryId !== null) {
    const category = db.prepare(`SELECT id, code_prefix FROM categories WHERE id = ?`).get(categoryId) as
      | { id: number; code_prefix: string }
      | undefined;
    if (!category) {
      res.status(404).json({ error: 'Target category does not exist.' });
      return;
    }
    nextPrefix = category.code_prefix;
  }

  const actorName = typeof req.body?.actorName === 'string' && req.body.actorName.trim()
    ? req.body.actorName.trim()
    : 'Records Desk';
  const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

  const selectOld = db.prepare(`
    SELECT b.id, b.category_id, c.code_prefix
    FROM binders b
    LEFT JOIN categories c ON b.category_id = c.id
    WHERE b.id = ?
  `);
  const updateStmt = db.prepare(`
    UPDATE binders SET category_id = ?, updated_at = datetime('now') WHERE id = ?
  `);
  const logStmt = db.prepare(`
    INSERT INTO circulation_logs (binder_id, action, actor_name, notes)
    VALUES (?, 'categorized', ?, ?)
  `);

  let updatedCount = 0;
  const tx = db.transaction(() => {
    for (const id of binderIds) {
      const prev = selectOld.get(id) as
        | { id: number; category_id: number | null; code_prefix: string | null }
        | undefined;
      if (!prev) continue;
      const prevCategoryId = prev.category_id != null ? Number(prev.category_id) : null;
      if (prevCategoryId === categoryId) continue;
      updateStmt.run(categoryId, id);
      logStmt.run(
        id,
        actorName,
        notes || `Category reassigned: ${prev.code_prefix || 'Uncategorized'} → ${nextPrefix}`,
      );
      updatedCount++;
    }
  });
  tx();

  res.json({ updatedCount });
});

// Bulk borrower / loan creation
app.post('/api/binders/bulk-loan', (req: Request, res: Response) => {
  const binderIds = parseBinderIds(req.body?.binderIds);
  const borrower = typeof req.body?.borrower === 'string' ? req.body.borrower.trim() : '';
  if (binderIds.length === 0 || !borrower) {
    res.status(400).json({ error: 'Select binders and provide a borrower name.' });
    return;
  }
  const department = typeof req.body?.department === 'string' && req.body.department.trim()
    ? req.body.department.trim()
    : null;
  const dueDate = typeof req.body?.dueDate === 'string' && req.body.dueDate.trim()
    ? req.body.dueDate.trim()
    : null;
  const notes = typeof req.body?.notes === 'string' && req.body.notes.trim()
    ? req.body.notes.trim()
    : 'Bulk loan creation';

  const selectOld = db.prepare(`SELECT id, location_id FROM binders WHERE id = ?`);
  const updateStmt = db.prepare(`
    UPDATE binders
    SET status = 'borrowed', location_id = NULL,
        current_borrower = ?, borrower_dept = ?, due_date = ?, updated_at = datetime('now')
    WHERE id = ?
  `);
  const logStmt = db.prepare(`
    INSERT INTO circulation_logs (
      binder_id, action, from_location_id, to_location_id, actor_name, department, due_date, notes
    ) VALUES (?, 'borrowed', ?, NULL, ?, ?, ?, ?)
  `);

  let updatedCount = 0;
  const tx = db.transaction(() => {
    for (const id of binderIds) {
      const prev = selectOld.get(id) as { id: number; location_id: number | null } | undefined;
      if (!prev) continue;
      updateStmt.run(borrower, department, dueDate, id);
      logStmt.run(id, prev.location_id ?? null, borrower, department, dueDate, notes);
      updatedCount++;
    }
  });
  tx();

  res.json({ updatedCount });
});

// Locations CRUD
app.get('/api/locations', (_req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT l.*,
        COUNT(b.id) AS binder_count,
        SUM(CASE WHEN b.status IN ('available', 'relocated') THEN 1 ELSE 0 END) AS available_count
      FROM locations l
      LEFT JOIN binders b ON b.location_id = l.id
      GROUP BY l.id
      ORDER BY l.zone ASC, l.cabinet ASC, l.shelf ASC
    `)
    .all() as Array<Record<string, unknown>>;

  res.json(
    rows.map((r) => ({
      id: r.id,
      zone: r.zone,
      cabinet: r.cabinet,
      shelf: r.shelf,
      capacity: r.capacity,
      description: r.description,
      binderCount: Number(r.binder_count ?? 0),
      availableCount: Number(r.available_count ?? 0),
      createdAt: r.created_at,
    }))
  );
});

app.post('/api/locations', (req: Request, res: Response) => {
  const zone = typeof req.body?.zone === 'string' && req.body.zone.trim() ? req.body.zone.trim() : 'Main Records Room';
  const cabinet = typeof req.body?.cabinet === 'string' ? req.body.cabinet.trim() : '';
  const shelf = typeof req.body?.shelf === 'string' ? req.body.shelf.trim() : '';
  const capacity = Number(req.body?.capacity) > 0 ? Number(req.body.capacity) : 30;
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() || null : null;

  if (!cabinet || !shelf) {
    res.status(400).json({ error: 'Cabinet and Shelf labels are required.' });
    return;
  }

  try {
    const info = db
      .prepare(`INSERT INTO locations (zone, cabinet, shelf, capacity, description) VALUES (?, ?, ?, ?, ?)`)
      .run(zone, cabinet, shelf, capacity, description);
    const created = db.prepare(`SELECT * FROM locations WHERE id = ?`).get(info.lastInsertRowid) as Record<string, unknown>;
    res.status(201).json({
      id: created.id,
      zone: created.zone,
      cabinet: created.cabinet,
      shelf: created.shelf,
      capacity: created.capacity,
      description: created.description,
      binderCount: 0,
      availableCount: 0,
      createdAt: created.created_at,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Location already exists.' });
  }
});

app.delete('/api/locations/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid location ID' });
    return;
  }
  const bound = db.prepare(`SELECT COUNT(*) as cnt FROM binders WHERE location_id = ?`).get(id) as { cnt: number };
  if (bound.cnt > 0) {
    res.status(400).json({ error: 'Move binders off this shelf before deleting the location.' });
    return;
  }
  db.prepare(`DELETE FROM locations WHERE id = ?`).run(id);
  res.json({ deleted: true });
});

// Categories CRUD
app.get('/api/categories', (_req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT c.*, COUNT(b.id) AS binder_count
      FROM categories c
      LEFT JOIN binders b ON b.category_id = c.id
      GROUP BY c.id
      ORDER BY c.code_prefix ASC
    `)
    .all() as Array<Record<string, unknown>>;

  res.json(
    rows.map((r) => ({
      id: r.id,
      name: r.name,
      codePrefix: r.code_prefix,
      keywords: r.keywords,
      description: r.description,
      binderCount: Number(r.binder_count ?? 0),
      createdAt: r.created_at,
    }))
  );
});

app.post('/api/categories', (req: Request, res: Response) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const codePrefix = typeof req.body?.codePrefix === 'string' ? req.body.codePrefix.trim().toUpperCase() : '';
  const keywords = typeof req.body?.keywords === 'string' ? req.body.keywords.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() || null : null;

  if (!name || !codePrefix) {
    res.status(400).json({ error: 'Category name and code prefix are required.' });
    return;
  }

  try {
    const info = db
      .prepare(`INSERT INTO categories (name, code_prefix, keywords, description) VALUES (?, ?, ?, ?)`)
      .run(name, codePrefix, keywords, description);
    const created = db.prepare(`SELECT * FROM categories WHERE id = ?`).get(info.lastInsertRowid) as Record<string, unknown>;
    res.status(201).json({
      id: created.id,
      name: created.name,
      codePrefix: created.code_prefix,
      keywords: created.keywords,
      description: created.description,
      binderCount: 0,
      createdAt: created.created_at,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Category prefix already exists.' });
  }
});

app.patch('/api/categories/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid category ID' });
    return;
  }
  const existing = db.prepare(`SELECT * FROM categories WHERE id = ?`).get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Category not found' });
    return;
  }
  const name = typeof req.body?.name === 'string' && req.body.name.trim() ? req.body.name.trim() : String(existing.name);
  const keywords = req.body?.keywords !== undefined ? String(req.body.keywords || '').trim() : String(existing.keywords);
  const description = req.body?.description !== undefined ? String(req.body.description || '').trim() || null : existing.description;

  db.prepare(`UPDATE categories SET name = ?, keywords = ?, description = ? WHERE id = ?`).run(
    name,
    keywords,
    description,
    id
  );
  const updated = db.prepare(`SELECT * FROM categories WHERE id = ?`).get(id) as Record<string, unknown>;
  res.json({
    id: updated.id,
    name: updated.name,
    codePrefix: updated.code_prefix,
    keywords: updated.keywords,
    description: updated.description,
    createdAt: updated.created_at,
  });
});

app.delete('/api/categories/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid category ID' });
    return;
  }
  db.prepare(`DELETE FROM categories WHERE id = ?`).run(id);
  res.json({ deleted: true });
});

// Circulation global log
app.get('/api/circulation', (req: Request, res: Response) => {
  const action = typeof req.query.action === 'string' ? req.query.action.trim() : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const whereClauses: string[] = [];
  const params: Array<string | number> = [];

  if (action) {
    whereClauses.push(`cl.action = ?`);
    params.push(action);
  }

  if (search) {
    const like = `%${escapeLike(search)}%`;
    whereClauses.push(`(
      b.binder_code LIKE ? ESCAPE '!' OR
      b.title LIKE ? ESCAPE '!' OR
      COALESCE(cl.actor_name, '') LIKE ? ESCAPE '!' OR
      COALESCE(cl.department, '') LIKE ? ESCAPE '!' OR
      COALESCE(cl.notes, '') LIKE ? ESCAPE '!' OR
      COALESCE(cl.action, '') LIKE ? ESCAPE '!'
    )`);
    params.push(like, like, like, like, like, like);
  }

  const sortKeyRaw = typeof req.query.sortBy === 'string' ? req.query.sortBy : '';
  const sortByKey: CirculationSortKey = Object.prototype.hasOwnProperty.call(
    CIRCULATION_SORT_COLUMNS,
    sortKeyRaw,
  )
    ? (sortKeyRaw as CirculationSortKey)
    : 'createdAt';
  const sortDir = req.query.sortDir === 'asc' ? 'ASC' : 'DESC';
  const orderBy = CIRCULATION_SORT_COLUMNS[sortByKey].sql
    .map((column) => `${column} COLLATE NOCASE ${sortDir}`)
    .join(', ');
  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  const rows = db
    .prepare(`
      SELECT cl.*,
        b.binder_code, b.title AS binder_title,
        fl.cabinet AS from_cab, fl.shelf AS from_shelf,
        tl.cabinet AS to_cab, tl.shelf AS to_shelf
      FROM circulation_logs cl
      JOIN binders b ON cl.binder_id = b.id
      LEFT JOIN locations fl ON cl.from_location_id = fl.id
      LEFT JOIN locations tl ON cl.to_location_id = tl.id
      ${whereSql}
      ORDER BY ${orderBy}, cl.id DESC
      LIMIT 250
    `)
    .all(...params) as Array<Record<string, unknown>>;

  res.json(
    rows.map((l) => ({
      id: l.id,
      binderId: l.binder_id,
      binderCode: l.binder_code,
      binderTitle: l.binder_title,
      action: l.action,
      fromLocationId: l.from_location_id,
      fromLocationLabel: l.from_cab && l.from_shelf ? `${l.from_cab} · ${l.from_shelf}` : null,
      toLocationId: l.to_location_id,
      toLocationLabel: l.to_cab && l.to_shelf ? `${l.to_cab} · ${l.to_shelf}` : null,
      actorName: l.actor_name,
      department: l.department,
      dueDate: l.due_date,
      notes: l.notes,
      createdAt: l.created_at,
    }))
  );
});

// Shelf Audits
app.get('/api/audits', (_req: Request, res: Response) => {
  const rows = db
    .prepare(`
      SELECT a.*, l.cabinet, l.shelf
      FROM audits a
      LEFT JOIN locations l ON a.location_id = l.id
      ORDER BY a.created_at DESC, a.id DESC
    `)
    .all() as Array<Record<string, unknown>>;

  res.json(
    rows.map((r) => ({
      id: r.id,
      title: r.title,
      locationId: r.location_id,
      locationLabel: r.cabinet && r.shelf ? `${r.cabinet} · ${r.shelf}` : r.cabinet_filter ? String(r.cabinet_filter) : 'All Shelves',
      cabinetFilter: r.cabinet_filter,
      auditorName: r.auditor_name,
      status: r.status,
      expectedCount: r.expected_count,
      verifiedCount: r.verified_count,
      missingCount: r.missing_count,
      createdAt: r.created_at,
      completedAt: r.completed_at,
    }))
  );
});

app.post('/api/audits', (req: Request, res: Response) => {
  const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : `Shelf Audit ${new Date().toISOString().slice(0, 10)}`;
  const locationId = req.body?.locationId ? Number(req.body.locationId) : null;
  const cabinetFilter = typeof req.body?.cabinetFilter === 'string' && req.body.cabinetFilter.trim() ? req.body.cabinetFilter.trim() : null;
  const auditorName = typeof req.body?.auditorName === 'string' && req.body.auditorName.trim() ? req.body.auditorName.trim() : 'Records Officer';

  let expectedBinders: Array<{ id: number }> = [];
  if (locationId) {
    expectedBinders = db
      .prepare(`SELECT id FROM binders WHERE location_id = ? AND status IN ('available', 'relocated')`)
      .all(locationId) as Array<{ id: number }>;
  } else if (cabinetFilter) {
    expectedBinders = db
      .prepare(`
        SELECT b.id FROM binders b
        JOIN locations l ON b.location_id = l.id
        WHERE l.cabinet = ? AND b.status IN ('available', 'relocated')
      `)
      .all(cabinetFilter) as Array<{ id: number }>;
  } else {
    expectedBinders = db
      .prepare(`SELECT id FROM binders WHERE status IN ('available', 'relocated')`)
      .all() as Array<{ id: number }>;
  }

  let auditId = 0;
  const tx = db.transaction(() => {
    const info = db
      .prepare(`
        INSERT INTO audits (title, location_id, cabinet_filter, auditor_name, expected_count)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(title, locationId, cabinetFilter, auditorName, expectedBinders.length);
    auditId = Number(info.lastInsertRowid);
    const insertItem = db.prepare(`INSERT INTO audit_items (audit_id, binder_id, result) VALUES (?, ?, 'pending')`);
    for (const b of expectedBinders) {
      insertItem.run(auditId, b.id);
    }
  });
  tx();

  res.status(201).json({ id: auditId });
});

app.get('/api/audits/:id', (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid audit ID' });
    return;
  }
  const audit = db
    .prepare(`
      SELECT a.*, l.cabinet, l.shelf
      FROM audits a
      LEFT JOIN locations l ON a.location_id = l.id
      WHERE a.id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;

  if (!audit) {
    res.status(404).json({ error: 'Audit not found' });
    return;
  }

  const items = db
    .prepare(`
      SELECT ai.*, b.binder_code, b.qr_token, b.title, b.cover_image_path, l.cabinet, l.shelf
      FROM audit_items ai
      JOIN binders b ON ai.binder_id = b.id
      LEFT JOIN locations l ON b.location_id = l.id
      WHERE ai.audit_id = ?
      ORDER BY ai.result ASC, b.binder_code ASC
    `)
    .all(id) as Array<Record<string, unknown>>;

  res.json({
    id: audit.id,
    title: audit.title,
    locationId: audit.location_id,
    locationLabel: audit.cabinet && audit.shelf ? `${audit.cabinet} · ${audit.shelf}` : audit.cabinet_filter ? String(audit.cabinet_filter) : 'All Shelves',
    cabinetFilter: audit.cabinet_filter,
    auditorName: audit.auditor_name,
    status: audit.status,
    expectedCount: audit.expected_count,
    verifiedCount: audit.verified_count,
    missingCount: audit.missing_count,
    createdAt: audit.created_at,
    completedAt: audit.completed_at,
    items: items.map((i) => ({
      id: i.id,
      auditId: i.audit_id,
      binderId: i.binder_id,
      binderCode: i.binder_code,
      qrToken: i.qr_token,
      title: i.title,
      coverImageUrl: i.cover_image_path,
      expectedLocationLabel: i.cabinet && i.shelf ? `${i.cabinet} · ${i.shelf}` : null,
      result: i.result,
      scannedAt: i.scanned_at,
      notes: i.notes,
    })),
  });
});

app.post('/api/audits/:id/scan', (req: Request, res: Response) => {
  const auditId = Number(req.params.id);
  const { binderId, token, result } = req.body ?? {};
  const validResults = new Set(['verified', 'missing', 'misplaced', 'pending']);
  const nextResult = typeof result === 'string' && validResults.has(result) ? result : 'verified';

  let targetBinderId = binderId ? Number(binderId) : null;
  if (!targetBinderId && typeof token === 'string' && token.trim()) {
    const { tokenOrCode, altCode } = normalizeQrLookup(token);
    const found = db
      .prepare(
        `SELECT id FROM binders WHERE LOWER(qr_token) = LOWER(?) OR LOWER(binder_code) = LOWER(?) OR (? IS NOT NULL AND LOWER(binder_code) = LOWER(?))`
      )
      .get(tokenOrCode, tokenOrCode, altCode, altCode) as { id: number } | undefined;
    if (!found) {
      res.status(404).json({ error: `No binder found matching "${token.trim()}".` });
      return;
    }
    targetBinderId = found.id;
  }

  if (!targetBinderId) {
    res.status(400).json({ error: 'Binder ID or QR token is required.' });
    return;
  }

  const tx = db.transaction(() => {
    const existingItem = db
      .prepare(`SELECT id FROM audit_items WHERE audit_id = ? AND binder_id = ?`)
      .get(auditId, targetBinderId) as { id: number } | undefined;

    if (existingItem) {
      db.prepare(`UPDATE audit_items SET result = ?, scanned_at = datetime('now') WHERE id = ?`).run(
        nextResult,
        existingItem.id
      );
    } else {
      db.prepare(`INSERT INTO audit_items (audit_id, binder_id, result, scanned_at, notes) VALUES (?, ?, 'misplaced', datetime('now'), 'Found on shelf during audit')`).run(
        auditId,
        targetBinderId
      );
    }

    const counts = db
      .prepare(`
        SELECT
          SUM(CASE WHEN result = 'verified' THEN 1 ELSE 0 END) AS verified_cnt,
          SUM(CASE WHEN result = 'missing' THEN 1 ELSE 0 END) AS missing_cnt
        FROM audit_items
        WHERE audit_id = ?
      `)
      .get(auditId) as { verified_cnt: number; missing_cnt: number };

    db.prepare(`UPDATE audits SET verified_count = ?, missing_count = ? WHERE id = ?`).run(
      counts.verified_cnt ?? 0,
      counts.missing_cnt ?? 0,
      auditId
    );
  });

  tx();
  res.json({ ok: true });
});

app.post('/api/audits/:id/complete', (req: Request, res: Response) => {
  const auditId = Number(req.params.id);
  const audit = db.prepare(`SELECT * FROM audits WHERE id = ?`).get(auditId) as Record<string, unknown> | undefined;
  if (!audit) {
    res.status(404).json({ error: 'Audit not found' });
    return;
  }

  const tx = db.transaction(() => {
    // Mark remaining pending items as missing when finalizing, or keep explicit statuses
    db.prepare(`UPDATE audit_items SET result = 'missing' WHERE audit_id = ? AND result = 'pending'`).run(auditId);

    const counts = db
      .prepare(`
        SELECT
          SUM(CASE WHEN result = 'verified' THEN 1 ELSE 0 END) AS verified_cnt,
          SUM(CASE WHEN result = 'missing' THEN 1 ELSE 0 END) AS missing_cnt
        FROM audit_items WHERE audit_id = ?
      `)
      .get(auditId) as { verified_cnt: number; missing_cnt: number };

    db.prepare(`
      UPDATE audits
      SET status = 'completed', verified_count = ?, missing_count = ?, completed_at = datetime('now')
      WHERE id = ?
    `).run(counts.verified_cnt ?? 0, counts.missing_cnt ?? 0, auditId);

    const verifiedRows = db
      .prepare(`SELECT binder_id FROM audit_items WHERE audit_id = ? AND result = 'verified'`)
      .all(auditId) as Array<{ binder_id: number }>;
    const logAudit = db.prepare(`
      INSERT INTO circulation_logs (binder_id, action, actor_name, notes)
      VALUES (?, 'audited', ?, ?)
    `);
    for (const vr of verifiedRows) {
      logAudit.run(vr.binder_id, String(audit.auditor_name), `Verified in audit: ${String(audit.title)}`);
    }
  });

  tx();
  res.json({ completed: true });
});

// Reports & Inventory Summary
app.get('/api/reports', (_req: Request, res: Response) => {
  const totals = db
    .prepare(`
      SELECT
        COUNT(*) AS totalBinders,
        SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS availableCount,
        SUM(CASE WHEN status = 'borrowed' THEN 1 ELSE 0 END) AS borrowedCount,
        SUM(CASE WHEN status = 'relocated' THEN 1 ELSE 0 END) AS relocatedCount,
        SUM(CASE WHEN status = 'missing' THEN 1 ELSE 0 END) AS missingCount,
        SUM(CASE WHEN status = 'borrowed' AND due_date IS NOT NULL AND date(due_date) < date('now') THEN 1 ELSE 0 END) AS overdueCount
      FROM binders
    `)
    .get() as Record<string, number>;

  const locCount = (db.prepare(`SELECT COUNT(*) as cnt FROM locations`).get() as { cnt: number }).cnt;
  const catCount = (db.prepare(`SELECT COUNT(*) as cnt FROM categories`).get() as { cnt: number }).cnt;

  const byCategory = db
    .prepare(`
      SELECT c.id, COALESCE(c.name, 'Uncategorized') AS name, COALESCE(c.code_prefix, 'UNC') AS codePrefix, COUNT(b.id) AS count
      FROM categories c
      LEFT JOIN binders b ON b.category_id = c.id
      GROUP BY c.id
      ORDER BY count DESC, c.code_prefix ASC
    `)
    .all() as Array<{ id: number | null; name: string; codePrefix: string; count: number }>;

  const byCabinet = db
    .prepare(`
      SELECT l.cabinet, l.zone, COUNT(b.id) AS binderCount, SUM(l.capacity) / MAX(1, COUNT(DISTINCT l.id)) AS avgCap,
        (SELECT SUM(l2.capacity) FROM locations l2 WHERE l2.cabinet = l.cabinet AND l2.zone = l.zone) AS capacity,
        COUNT(DISTINCT l.id) AS shelfCount
      FROM locations l
      LEFT JOIN binders b ON b.location_id = l.id
      GROUP BY l.zone, l.cabinet
      ORDER BY l.zone ASC, l.cabinet ASC
    `)
    .all() as Array<{ cabinet: string; zone: string; binderCount: number; capacity: number; shelfCount: number }>;

  const recentMovements = db
    .prepare(`
      SELECT cl.*, b.binder_code, b.title AS binder_title,
        fl.cabinet AS from_cab, fl.shelf AS from_shelf,
        tl.cabinet AS to_cab, tl.shelf AS to_shelf
      FROM circulation_logs cl
      JOIN binders b ON cl.binder_id = b.id
      LEFT JOIN locations fl ON cl.from_location_id = fl.id
      LEFT JOIN locations tl ON cl.to_location_id = tl.id
      ORDER BY cl.created_at DESC, cl.id DESC
      LIMIT 15
    `)
    .all() as Array<Record<string, unknown>>;

  res.json({
    totals: {
      totalBinders: Number(totals.totalBinders ?? 0),
      availableCount: Number(totals.availableCount ?? 0),
      borrowedCount: Number(totals.borrowedCount ?? 0),
      relocatedCount: Number(totals.relocatedCount ?? 0),
      missingCount: Number(totals.missingCount ?? 0),
      overdueCount: Number(totals.overdueCount ?? 0),
      totalLocations: locCount,
      totalCategories: catCount,
    },
    byCategory,
    byCabinet,
    recentMovements: recentMovements.map((l) => ({
      id: l.id,
      binderId: l.binder_id,
      binderCode: l.binder_code,
      binderTitle: l.binder_title,
      action: l.action,
      fromLocationId: l.from_location_id,
      fromLocationLabel: l.from_cab && l.from_shelf ? `${l.from_cab} · ${l.from_shelf}` : null,
      toLocationId: l.to_location_id,
      toLocationLabel: l.to_cab && l.to_shelf ? `${l.to_cab} · ${l.to_shelf}` : null,
      actorName: l.actor_name,
      department: l.department,
      dueDate: l.due_date,
      notes: l.notes,
      createdAt: l.created_at,
    })),
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DocClassifier listening on http://localhost:${PORT} (engine: ${ENGINE_URL})`);
  });
}

startServer();
