export type BinderStatus = 'available' | 'borrowed' | 'relocated' | 'missing';

export type CirculationAction =
  | 'indexed'
  | 'pulled_out'
  | 'borrowed'
  | 'returned'
  | 'relocated'
  | 'audited'
  | 'marked_missing';

export interface LocationItem {
  id: number;
  zone: string;
  cabinet: string;
  shelf: string;
  capacity: number;
  description: string | null;
  binderCount?: number;
  availableCount?: number;
  createdAt: string;
}

export interface CategoryItem {
  id: number;
  name: string;
  codePrefix: string;
  keywords: string;
  description: string | null;
  binderCount?: number;
  createdAt: string;
}

export interface Binder {
  id: number;
  binderCode: string;
  qrToken: string;
  title: string;
  unitCode: string | null;
  seriesCode: string | null;
  dateCoverage: string | null;
  volumeInfo: string | null;
  ocrRawText: string | null;
  coverImageUrl: string | null;
  categoryId: number | null;
  categoryName?: string | null;
  categoryPrefix?: string | null;
  locationId: number | null;
  homeLocationId: number | null;
  locationLabel?: string | null;
  cabinet?: string | null;
  shelf?: string | null;
  zone?: string | null;
  homeLocationLabel?: string | null;
  status: BinderStatus;
  currentBorrower: string | null;
  borrowerDept: string | null;
  dueDate: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CirculationLog {
  id: number;
  binderId: number;
  binderCode?: string;
  binderTitle?: string;
  action: CirculationAction;
  fromLocationId: number | null;
  fromLocationLabel?: string | null;
  toLocationId: number | null;
  toLocationLabel?: string | null;
  actorName: string | null;
  department: string | null;
  dueDate: string | null;
  notes: string | null;
  createdAt: string;
}

export interface OcrExtractionResult {
  title: string;
  unitCode: string;
  seriesCode: string;
  dateCoverage: string;
  volumeInfo: string;
  suggestedCategoryPrefix: string;
  matchedCategoryId: number | null;
  rawCoverText: string;
  confidence: 'high' | 'medium' | 'low';
  confidenceReason: string;
}

export interface ReservedSticker {
  id: number;
  binderCode: string;
  qrToken: string;
  status: 'reserved' | 'used';
  createdAt: string;
  usedAt: string | null;
}

export interface DuplicateMatch {
  source: 'registry' | 'batch';
  matchReason: string;
  binderId?: number;
  binderCode?: string;
  title: string;
  dateCoverage: string | null;
  locationLabel: string | null;
  status?: string;
}

export interface BatchStagedItem {
  tempId: string;
  fileName: string;
  previewDataUrl: string;
  imageBase64: string;
  mimeType: string;
  ocrState: 'queued' | 'scanning' | 'ready' | 'error';
  ocrError?: string;
  title: string;
  unitCode: string;
  seriesCode: string;
  dateCoverage: string;
  volumeInfo: string;
  rawCoverText: string;
  confidence: 'high' | 'medium' | 'low';
  confidenceReason: string;
  categoryId: number | null;
  locationId: number | null;
  notes: string;
  qrDetected?: boolean;
  preAssignedBinderCode?: string;
  preAssignedQrToken?: string;
  duplicateWarning?: string;
  duplicateMatches?: DuplicateMatch[];
  duplicateAcknowledged?: boolean;
}

export interface AuditSummary {
  id: number;
  title: string;
  locationId: number | null;
  locationLabel: string | null;
  cabinetFilter: string | null;
  auditorName: string;
  status: 'in_progress' | 'completed';
  expectedCount: number;
  verifiedCount: number;
  missingCount: number;
  createdAt: string;
  completedAt: string | null;
}

export interface AuditItemRow {
  id: number;
  auditId: number;
  binderId: number;
  binderCode: string;
  qrToken: string;
  title: string;
  coverImageUrl: string | null;
  expectedLocationLabel: string | null;
  result: 'pending' | 'verified' | 'missing' | 'misplaced';
  scannedAt: string | null;
  notes: string | null;
}

export interface AuditDetail extends AuditSummary {
  items: AuditItemRow[];
}

export interface ReportsSummary {
  totals: {
    totalBinders: number;
    availableCount: number;
    borrowedCount: number;
    relocatedCount: number;
    missingCount: number;
    overdueCount: number;
    totalLocations: number;
    totalCategories: number;
  };
  byCategory: Array<{
    id: number | null;
    name: string;
    codePrefix: string;
    count: number;
  }>;
  byCabinet: Array<{
    cabinet: string;
    zone: string;
    binderCount: number;
    capacity: number;
    shelfCount: number;
  }>;
  recentMovements: CirculationLog[];
}
