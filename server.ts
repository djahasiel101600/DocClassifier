import 'dotenv/config';
import express, { Request, Response } from 'express';
import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { up as initialSchema } from './migrations/001-initial-schema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const COVERS_DIR = path.resolve(DATA_DIR, 'covers');
const DB_PATH = process.env.DB_PATH
  ? path.resolve(process.env.DB_PATH)
  : path.resolve(DATA_DIR, 'dolku-track.db');

fs.mkdirSync(COVERS_DIR, { recursive: true });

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

const BINDER_SELECT_SQL = `
  SELECT
    b.*,
    c.name AS category_name,
    c.code_prefix AS category_prefix,
    l.zone AS zone,
    l.cabinet AS cabinet,
    l.shelf AS shelf,
    hl.cabinet AS home_cabinet,
    hl.shelf AS home_shelf
  FROM binders b
  LEFT JOIN categories c ON b.category_id = c.id
  LEFT JOIN locations l ON b.location_id = l.id
  LEFT JOIN locations hl ON b.home_location_id = hl.id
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
  for (const cat of categories) {
    if (haystack.includes(cat.code_prefix.toLowerCase())) {
      return cat.id;
    }
    const kwList = cat.keywords
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    if (kwList.some((kw) => haystack.includes(kw))) {
      return cat.id;
    }
  }
  return categories[0]?.id ?? null;
}

const app = express();
app.use(express.json({ limit: '15mb' }));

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

// Server-side OpenRouter Vision Cover-Page OCR & Auto-Categorization
app.post('/api/ocr/cover', async (req: Request, res: Response) => {
  try {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error: 'OPENROUTER_API_KEY is not configured on the server. Add it to the server environment.',
      });
      return;
    }

    const { imageBase64, mimeType } = req.body ?? {};
    if (typeof imageBase64 !== 'string' || typeof mimeType !== 'string') {
      res.status(400).json({ error: 'imageBase64 and mimeType are required.' });
      return;
    }

    const allowedMimeTypes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
    const normalizedMime = mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : mimeType.toLowerCase();
    if (!allowedMimeTypes.has(normalizedMime)) {
      res.status(400).json({ error: 'Unsupported image format. Please use JPEG, PNG, or WebP.' });
      return;
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
    if (cleanBase64.length > 11_000_000) {
      res.status(400).json({ error: 'Image is too large (max ~8MB).' });
      return;
    }

    const categories = db
      .prepare(`SELECT id, name, code_prefix, keywords FROM categories ORDER BY id ASC`)
      .all() as Array<{ id: number; name: string; code_prefix: string; keywords: string }>;

    const categoryCatalogText = categories
      .map((c) => `- ${c.code_prefix}: ${c.name} (keywords: ${c.keywords})`)
      .join('\n');

    const prompt = `You are a physical records indexing specialist. Read this photograph or scan of a physical office binder cover page and extract its structured archival metadata accurately.

Available document categories:
${categoryCatalogText}

Instructions:
1. Extract the concise canonical binder title as it appears on the cover (for example: "SDN LFPS RADAI May 1-31, 2025 1 of 2" or "SDN COB RD June 1-30, 2025").
2. Separate the unit/office code (e.g. "SDN", "REGION X", "FINANCE") and record series code (e.g. "LFPS RADAI", "COB RD", "CARP RD").
3. Extract the exact date coverage / period string (e.g. "June 1-30, 2025", "Feb. 1-28, 2026") if shown.
4. Extract volume/part designation (e.g. "1 of 2", "Vol. 2", or "Single Volume" if unspecified).
5. Pick the best matching category code_prefix from the list above (e.g., RADAI, RD, LFPS, COB, CARP, GEN).
6. Transcribe key visible cover text into rawCoverText.
7. Rate extraction confidence ("high", "medium", or "low") and explain briefly if blurry, handwritten, or partially obscured.
Use an empty string for unknown fields. Return only the requested structured data.`;

    const providerResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL?.trim() || 'openrouter/free',
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            {
              type: 'image_url',
              image_url: {
                url: `data:${normalizedMime};base64,${cleanBase64}`,
                detail: 'auto',
              },
            },
          ],
        }],
        response_format: {
          type: 'json_schema',
          json_schema: {
            name: 'binder_cover_metadata',
            strict: true,
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Canonical binder title from cover page.' },
                unitCode: { type: 'string', description: 'Unit, office, or branch code if present.' },
                seriesCode: { type: 'string', description: 'Document series or report code.' },
                dateCoverage: { type: 'string', description: 'Date range or fiscal period covered.' },
                volumeInfo: { type: 'string', description: 'Volume or part label such as 1 of 2.' },
                suggestedCategoryPrefix: { type: 'string', description: 'Matching category code prefix.' },
                rawCoverText: { type: 'string', description: 'Transcribed text visible on the cover.' },
                confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
                confidenceReason: { type: 'string', description: 'Brief note on legibility or ambiguities.' },
              },
              required: [
                'title',
                'unitCode',
                'seriesCode',
                'dateCoverage',
                'volumeInfo',
                'suggestedCategoryPrefix',
                'rawCoverText',
                'confidence',
                'confidenceReason',
              ],
              additionalProperties: false,
            },
          },
        },
        provider: { require_parameters: true },
      }),
    });

    const responseData: unknown = await providerResponse.json();
    const isRecord = (value: unknown): value is Record<string, unknown> =>
      value !== null && typeof value === 'object' && !Array.isArray(value);
    const responseRecord = isRecord(responseData) ? responseData : null;

    if (!providerResponse.ok) {
      const errorRecord = responseRecord && isRecord(responseRecord.error) ? responseRecord.error : null;
      const errorMessage = typeof errorRecord?.message === 'string'
        ? errorRecord.message
        : `OpenRouter request failed with status ${providerResponse.status}.`;
      res.status(providerResponse.status).json({ error: errorMessage });
      return;
    }

    const choices = Array.isArray(responseRecord?.choices) ? responseRecord.choices : [];
    const firstChoice = isRecord(choices[0]) ? choices[0] : null;
    const message = firstChoice && isRecord(firstChoice.message) ? firstChoice.message : null;
    const rawJson = typeof message?.content === 'string' ? message.content.trim() : '';
    if (!rawJson) {
      res.status(502).json({ error: 'OpenRouter returned no structured OCR result.' });
      return;
    }

    let parsedValue: unknown;
    try {
      parsedValue = JSON.parse(rawJson);
    } catch {
      res.status(502).json({ error: 'OpenRouter returned invalid JSON for the OCR result.' });
      return;
    }
    if (!isRecord(parsedValue)) {
      res.status(502).json({ error: 'OpenRouter returned an invalid OCR result.' });
      return;
    }
    const getString = (key: string, fallback = ''): string => {
      const value = parsedValue[key];
      return typeof value === 'string' ? value : fallback;
    };

    const title = getString('title', 'Untitled Physical Binder').trim() || 'Untitled Physical Binder';
    const rawCoverText = getString('rawCoverText').trim();
    const suggestedPrefix = getString('suggestedCategoryPrefix').trim();
    const matchedCategoryId = matchCategoryId(suggestedPrefix, rawCoverText, title, categories);

    const confRaw = getString('confidence', 'medium').toLowerCase();
    const confidence = confRaw === 'high' || confRaw === 'low' ? confRaw : 'medium';

    res.json({
      title,
      unitCode: getString('unitCode').trim(),
      seriesCode: getString('seriesCode').trim(),
      dateCoverage: getString('dateCoverage').trim(),
      volumeInfo: getString('volumeInfo', 'Single Volume').trim() || 'Single Volume',
      suggestedCategoryPrefix: suggestedPrefix,
      matchedCategoryId,
      rawCoverText,
      confidence,
      confidenceReason: getString('confidenceReason').trim(),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'OCR processing failed.';
    res.status(500).json({ error: message });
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
      const like = `%${search}%`;
      whereClauses.push(`(
        b.title LIKE ? OR
        b.binder_code LIKE ? OR
        b.qr_token LIKE ? OR
        COALESCE(b.unit_code, '') LIKE ? OR
        COALESCE(b.series_code, '') LIKE ? OR
        COALESCE(b.date_coverage, '') LIKE ? OR
        COALESCE(b.ocr_raw_text, '') LIKE ? OR
        COALESCE(b.current_borrower, '') LIKE ? OR
        COALESCE(l.cabinet, '') LIKE ? OR
        COALESCE(l.shelf, '') LIKE ?
      )`);
      params.push(like, like, like, like, like, like, like, like, like, like);
    }

    if (status && ['available', 'borrowed', 'relocated', 'missing'].includes(status)) {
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

    const sortColumns: Record<string, string> = {
      title: 'b.title',
      binderCode: 'b.binder_code',
      status: 'b.status',
      updatedAt: 'b.updated_at',
      createdAt: 'b.created_at',
      location: 'l.cabinet, l.shelf',
    };
    const sortByKey = typeof req.query.sortBy === 'string' && sortColumns[req.query.sortBy] ? req.query.sortBy : 'updatedAt';
    const sortDir = req.query.sortDir === 'asc' ? 'ASC' : 'DESC';
    const orderBy = sortColumns[sortByKey];

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const rows = db
      .prepare(`${BINDER_SELECT_SQL} ${whereSql} ORDER BY ${orderBy} ${sortDir}, b.id DESC`)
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
        status, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', ?)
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
          typeof rawItem.notes === 'string' ? rawItem.notes.trim() || null : null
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

  db.prepare(`
    UPDATE binders
    SET title = ?, unit_code = ?, series_code = ?, date_coverage = ?, volume_info = ?,
        category_id = ?, home_location_id = ?, notes = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(title, unitCode, seriesCode, dateCoverage, volumeInfo, categoryId, homeLocationId, notes, id);

  const updated = db.prepare(`${BINDER_SELECT_SQL} WHERE b.id = ?`).get(id) as Record<string, unknown>;
  res.json(mapBinderRow(updated));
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
  const whereSql = action ? `WHERE cl.action = ?` : '';
  const params = action ? [action] : [];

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
      ORDER BY cl.created_at DESC, cl.id DESC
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
    console.log(`Dolku Track server listening on http://localhost:${PORT}`);
  });
}

startServer();
