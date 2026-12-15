import {
  AuditDetail,
  AuditSummary,
  Binder,
  BinderStatus,
  CategoryItem,
  CirculationAction,
  CirculationLog,
  DuplicateMatch,
  LocationItem,
  OcrEngineInfo,
  OcrExtractionResult,
  OcrDocumentSchema,
  ReportsSummary,
  ReservedSticker,
} from '../types';
import type { BinderSortKey } from './listSort';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`);
  }
  return data as T;
}

export interface BinderQueryParams {
  search?: string;
  status?: string;
  categoryId?: number | '';
  locationId?: number | '';
  cabinet?: string;
  overdueOnly?: boolean;
  sortBy?: BinderSortKey;
  sortDir?: 'asc' | 'desc';
  // Dynamic facet filters (all optional; omitted params reproduce today's output)
  statusIn?: string[];
  categoryIds?: number[];
  cabinetIn?: string[];
  shelfIn?: string[];
  dueDateBefore?: string;
  dueDateAfter?: string;
  dateCoverageContains?: string;
  borrowerContains?: string;
  qrTokenPrefix?: string;
  binderCodePrefix?: string;
}

// What the scanner is talking to. Reported from configuration, not probed, so
// the header renders before the model is loaded.
export interface EngineConfig {
  engine: string;
  device: string;
  maxDimension: number;
  models: string[];
  concurrency: number;
  timeoutMs: number;
}

export interface EngineWarmupResult {
  loaded: boolean;
  ms: number;
  engine?: OcrEngineInfo;
}

export interface EngineCorpusSummary {
  datasetPath: string;
  documents: number;
  classes: number;
  perClass: Record<string, number>;
  corrections: number;
  correctionsPending: number;
}

export interface EngineTrainingResult {
  documents: number;
  classes: number;
  perClass: Record<string, number>;
  corrections: number;
  validation: {
    accuracy: number;
    macroF1: number;
  };
  datasetPath: string;
  artifacts: string[];
}

export interface LexiconRebuildResult {
  words: number;
  added: string[];
  previousWords: number;
  lexiconPath: string;
}

export type CorrectableField =
  | 'title'
  | 'unitCode'
  | 'seriesCode'
  | 'dateCoverage'
  | 'volumeInfo';

export const api = {
  getEngineConfig(): Promise<EngineConfig> {
    return request<EngineConfig>('/api/engine/config');
  },

  warmEngine(): Promise<EngineWarmupResult> {
    return request<EngineWarmupResult>('/api/engine/warmup', { method: 'POST' });
  },

  getEngineCorpus(): Promise<EngineCorpusSummary> {
    return request<EngineCorpusSummary>('/api/engine/corpus');
  },

  rebuildLexicon(token: string): Promise<LexiconRebuildResult> {
    return request<LexiconRebuildResult>('/api/engine/lexicon', {
      method: 'POST',
      headers: { 'x-training-token': token },
    });
  },

  // Records what the engine read against what a clerk says is right. This is the
  // whole learning loop, so it is a first-class call rather than a side effect
  // of a generic update.
  submitFieldCorrection(
    binderId: number,
    corrections: Array<{ field: CorrectableField; correctedValue: string }>,
    operatorName: string,
  ): Promise<{ corrections: number; binder: Binder }> {
    return request<{ corrections: number; binder: Binder }>(
      `/api/binders/${binderId}/correction`,
      {
        method: 'PATCH',
        body: JSON.stringify({ corrections, operatorName }),
      },
    );
  },

  getOcrDocumentSchemas(): Promise<OcrDocumentSchema[]> {
    return request<{ schemas: OcrDocumentSchema[] }>('/api/ocr/schemas').then(
      (result) => result.schemas,
    );
  },

  saveOcrDocumentSchema(
    schema: Pick<OcrDocumentSchema, 'documentType' | 'displayName' | 'description' | 'detectionKeywords' | 'fields'>,
    token: string,
    create: boolean,
  ): Promise<OcrDocumentSchema> {
    const url = create
      ? '/api/ocr/schemas'
      : `/api/ocr/schemas/${encodeURIComponent(schema.documentType)}`;
    return request<OcrDocumentSchema>(url, {
      method: create ? 'POST' : 'PUT',
      headers: { 'x-training-token': token },
      body: JSON.stringify(schema),
    });
  },

  trainOcrClassifier(token: string): Promise<EngineTrainingResult> {
    return request<EngineTrainingResult>('/api/engine/train', {
      method: 'POST',
      headers: { 'x-training-token': token },
    });
  },

  getBinders(params: BinderQueryParams = {}): Promise<Binder[]> {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.status) qs.set('status', params.status);
    if (params.categoryId) qs.set('categoryId', String(params.categoryId));
    if (params.locationId) qs.set('locationId', String(params.locationId));
    if (params.cabinet) qs.set('cabinet', params.cabinet);
    if (params.overdueOnly) qs.set('overdueOnly', 'true');
    if (params.statusIn?.length) qs.set('statusIn', params.statusIn.join(','));
    if (params.categoryIds?.length) qs.set('categoryIds', params.categoryIds.join(','));
    if (params.cabinetIn?.length) qs.set('cabinetIn', params.cabinetIn.join(','));
    if (params.shelfIn?.length) qs.set('shelfIn', params.shelfIn.join(','));
    if (params.dueDateBefore) qs.set('dueDateBefore', params.dueDateBefore);
    if (params.dueDateAfter) qs.set('dueDateAfter', params.dueDateAfter);
    if (params.dateCoverageContains) qs.set('dateCoverageContains', params.dateCoverageContains);
    if (params.borrowerContains) qs.set('borrowerContains', params.borrowerContains);
    if (params.qrTokenPrefix) qs.set('qrTokenPrefix', params.qrTokenPrefix);
    if (params.binderCodePrefix) qs.set('binderCodePrefix', params.binderCodePrefix);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<Binder[]>(`/api/binders${suffix}`);
  },

  getBinderById(id: number): Promise<{ binder: Binder; logs: CirculationLog[] }> {
    return request<{ binder: Binder; logs: CirculationLog[] }>(`/api/binders/${id}`);
  },

  getBinderByQr(token: string): Promise<{ binder: Binder; logs: CirculationLog[] }> {
    return request<{ binder: Binder; logs: CirculationLog[] }>(
      `/api/binders/by-qr/${encodeURIComponent(token.trim())}`
    );
  },

  extractCoverOcr(imageBase64: string, mimeType: string): Promise<OcrExtractionResult> {
    return request<OcrExtractionResult>('/api/engine/process', {
      method: 'POST',
      body: JSON.stringify({ imageBase64, mimeType }),
    });
  },

  getReservedStickers(): Promise<{
    availableCount: number;
    usedCount: number;
    stickers: ReservedSticker[];
  }> {
    return request('/api/stickers/reserved');
  },

  reserveStickers(count: number): Promise<{ count: number; stickers: ReservedSticker[] }> {
    return request('/api/stickers/reserve', {
      method: 'POST',
      body: JSON.stringify({ count }),
    });
  },

  checkBatchDuplicates(
    items: Array<{
      tempId: string;
      title: string;
      dateCoverage: string;
      unitCode: string;
      seriesCode: string;
      volumeInfo: string;
    }>
  ): Promise<{ matches: Record<string, DuplicateMatch[]> }> {
    return request<{ matches: Record<string, DuplicateMatch[]> }>('/api/binders/check-duplicates', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  commitBatch(
    items: Array<{
      title: string;
      unitCode: string;
      seriesCode: string;
      dateCoverage: string;
      volumeInfo: string;
      rawCoverText: string;
      imageBase64: string;
      mimeType: string;
      categoryId: number | null;
      locationId: number | null;
      notes: string;
      preAssignedBinderCode?: string;
      preAssignedQrToken?: string;
      documentType?: string;
      schemaVersion?: number;
      metadata?: Record<string, string>;
    }>,
    operatorName: string
  ): Promise<{ count: number; binders: Binder[] }> {
    return request<{ count: number; binders: Binder[] }>('/api/binders/batch', {
      method: 'POST',
      body: JSON.stringify({ items, operatorName }),
    });
  },

  updateBinder(
    id: number,
    payload: Partial<{
      title: string;
      unitCode: string | null;
      seriesCode: string | null;
      dateCoverage: string | null;
      volumeInfo: string | null;
      categoryId: number | null;
      homeLocationId: number | null;
      notes: string | null;
      metadata: Record<string, string>;
    }>
  ): Promise<Binder> {
    return request<Binder>(`/api/binders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteBinder(id: number): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/binders/${id}`, { method: 'DELETE' });
  },

  circulateBinder(
    id: number,
    payload: {
      action: Exclude<CirculationAction, 'indexed' | 'audited'>;
      actorName?: string;
      department?: string;
      dueDate?: string;
      targetLocationId?: number | null;
      notes?: string;
    }
  ): Promise<Binder> {
    return request<Binder>(`/api/binders/${id}/circulate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  bulkRelocate(binderIds: number[], targetLocationId: number, actorName = 'Records Desk', notes = ''): Promise<{ updatedCount: number }> {
    return request<{ updatedCount: number }>('/api/binders/bulk-relocate', {
      method: 'POST',
      body: JSON.stringify({ binderIds, targetLocationId, actorName, notes }),
    });
  },

  bulkStatus(
    binderIds: number[],
    payload: {
      status: BinderStatus;
      actorName?: string;
      department?: string;
      dueDate?: string;
      notes?: string;
      targetLocationId?: number | null;
    }
  ): Promise<{ updatedCount: number }> {
    return request<{ updatedCount: number }>('/api/binders/bulk-status', {
      method: 'POST',
      body: JSON.stringify({ binderIds, ...payload }),
    });
  },

  bulkCategory(
    binderIds: number[],
    payload: { categoryId: number | null; actorName?: string; notes?: string }
  ): Promise<{ updatedCount: number }> {
    return request<{ updatedCount: number }>('/api/binders/bulk-category', {
      method: 'POST',
      body: JSON.stringify({ binderIds, ...payload }),
    });
  },

  bulkLoan(
    binderIds: number[],
    payload: { borrower: string; department?: string; dueDate?: string; notes?: string }
  ): Promise<{ updatedCount: number }> {
    return request<{ updatedCount: number }>('/api/binders/bulk-loan', {
      method: 'POST',
      body: JSON.stringify({ binderIds, ...payload }),
    });
  },

  getLocations(): Promise<LocationItem[]> {
    return request<LocationItem[]>('/api/locations');
  },

  createLocation(payload: {
    zone: string;
    cabinet: string;
    shelf: string;
    capacity: number;
    description?: string;
  }): Promise<LocationItem> {
    return request<LocationItem>('/api/locations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteLocation(id: number): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/locations/${id}`, { method: 'DELETE' });
  },

  getCategories(): Promise<CategoryItem[]> {
    return request<CategoryItem[]>('/api/categories');
  },

  createCategory(payload: {
    name: string;
    codePrefix: string;
    keywords: string;
    description?: string;
  }): Promise<CategoryItem> {
    return request<CategoryItem>('/api/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateCategory(
    id: number,
    payload: { name?: string; keywords?: string; description?: string }
  ): Promise<CategoryItem> {
    return request<CategoryItem>(`/api/categories/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteCategory(id: number): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(`/api/categories/${id}`, { method: 'DELETE' });
  },

  getCirculationLogs(
    action = '',
    opts: { search?: string; sortBy?: string; sortDir?: 'asc' | 'desc' } = {},
  ): Promise<CirculationLog[]> {
    const qs = new URLSearchParams();
    if (action) qs.set('action', action);
    if (opts.search) qs.set('search', opts.search);
    if (opts.sortBy) qs.set('sortBy', opts.sortBy);
    if (opts.sortDir) qs.set('sortDir', opts.sortDir);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<CirculationLog[]>(`/api/circulation${suffix}`);
  },

  getAudits(): Promise<AuditSummary[]> {
    return request<AuditSummary[]>('/api/audits');
  },

  createAudit(payload: {
    title: string;
    locationId?: number | null;
    cabinetFilter?: string | null;
    auditorName: string;
  }): Promise<{ id: number }> {
    return request<{ id: number }>('/api/audits', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getAuditDetail(id: number): Promise<AuditDetail> {
    return request<AuditDetail>(`/api/audits/${id}`);
  },

  scanAuditItem(
    auditId: number,
    payload: { binderId?: number; token?: string; result?: 'verified' | 'missing' | 'misplaced' | 'pending' }
  ): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>(`/api/audits/${auditId}/scan`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  completeAudit(auditId: number): Promise<{ completed: boolean }> {
    return request<{ completed: boolean }>(`/api/audits/${auditId}/complete`, {
      method: 'POST',
    });
  },

  getReports(): Promise<ReportsSummary> {
    return request<ReportsSummary>('/api/reports');
  },
};
