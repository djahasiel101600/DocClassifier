// Per-column registry filter state plus the client-side residual gates that
// the server query params do not cover (title substring, created/updated
// date ranges, and exact-match trimming for prefix-queried identifiers).
import type { Binder } from '../types';
import { matchesSearch } from './listQuery';

export type PrefixMatchMode = 'prefix' | 'exact';

export interface BinderColumnFilters {
  title: string;
  binderCode: string;
  binderCodeMode: PrefixMatchMode;
  qrToken: string;
  qrTokenMode: PrefixMatchMode;
  statuses: string[];
  categoryIds: number[];
  cabinets: string[];
  shelves: string[];
  dateCoverage: string;
  dueDateAfter: string;
  dueDateBefore: string;
  borrower: string;
  createdAtAfter: string;
  createdAtBefore: string;
  updatedAtAfter: string;
  updatedAtBefore: string;
}

export type BinderFilterColumnKey =
  | 'title'
  | 'binderCode'
  | 'qrToken'
  | 'status'
  | 'category'
  | 'location'
  | 'dateCoverage'
  | 'dueDate'
  | 'borrower'
  | 'createdAt'
  | 'updatedAt';

export function createEmptyBinderColumnFilters(): BinderColumnFilters {
  return {
    title: '',
    binderCode: '',
    binderCodeMode: 'prefix',
    qrToken: '',
    qrTokenMode: 'prefix',
    statuses: [],
    categoryIds: [],
    cabinets: [],
    shelves: [],
    dateCoverage: '',
    dueDateAfter: '',
    dueDateBefore: '',
    borrower: '',
    createdAtAfter: '',
    createdAtBefore: '',
    updatedAtAfter: '',
    updatedAtBefore: '',
  };
}

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function readDate(value: unknown): string {
  return typeof value === 'string' && DATE_ONLY_RE.test(value) ? value : '';
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? Array.from(new Set(value.filter((item): item is string => typeof item === 'string' && item !== '')))
    : [];
}

function readNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  const ids = value.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return Array.from(new Set(ids));
}

function readMode(value: unknown): PrefixMatchMode {
  return value === 'exact' ? 'exact' : 'prefix';
}

/** Coerces untrusted persisted/partial state into a complete filter object. */
export function normalizeBinderColumnFilters(value: unknown): BinderColumnFilters {
  const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  return {
    title: readString(raw.title),
    binderCode: readString(raw.binderCode),
    binderCodeMode: readMode(raw.binderCodeMode),
    qrToken: readString(raw.qrToken),
    qrTokenMode: readMode(raw.qrTokenMode),
    statuses: readStringArray(raw.statuses),
    categoryIds: readNumberArray(raw.categoryIds),
    cabinets: readStringArray(raw.cabinets),
    shelves: readStringArray(raw.shelves),
    dateCoverage: readString(raw.dateCoverage),
    dueDateAfter: readDate(raw.dueDateAfter),
    dueDateBefore: readDate(raw.dueDateBefore),
    borrower: readString(raw.borrower),
    createdAtAfter: readDate(raw.createdAtAfter),
    createdAtBefore: readDate(raw.createdAtBefore),
    updatedAtAfter: readDate(raw.updatedAtAfter),
    updatedAtBefore: readDate(raw.updatedAtBefore),
  };
}

export function hasActiveColumnFilter(
  filters: BinderColumnFilters,
  key: BinderFilterColumnKey,
): boolean {
  switch (key) {
    case 'title':
      return filters.title.trim() !== '';
    case 'binderCode':
      return filters.binderCode.trim() !== '';
    case 'qrToken':
      return filters.qrToken.trim() !== '';
    case 'status':
      return filters.statuses.length > 0;
    case 'category':
      return filters.categoryIds.length > 0;
    case 'location':
      return filters.cabinets.length > 0 || filters.shelves.length > 0;
    case 'dateCoverage':
      return filters.dateCoverage.trim() !== '';
    case 'dueDate':
      return filters.dueDateAfter !== '' || filters.dueDateBefore !== '';
    case 'borrower':
      return filters.borrower.trim() !== '';
    case 'createdAt':
      return filters.createdAtAfter !== '' || filters.createdAtBefore !== '';
    case 'updatedAt':
      return filters.updatedAtAfter !== '' || filters.updatedAtBefore !== '';
  }
}

/** Counts each active column group once, matching the summary bar's "N filters active". */
export function countActiveBinderColumnFilters(filters: BinderColumnFilters): number {
  let count = 0;
  if (hasActiveColumnFilter(filters, 'title')) count += 1;
  if (hasActiveColumnFilter(filters, 'binderCode')) count += 1;
  if (hasActiveColumnFilter(filters, 'qrToken')) count += 1;
  if (hasActiveColumnFilter(filters, 'status')) count += 1;
  if (hasActiveColumnFilter(filters, 'category')) count += 1;
  if (hasActiveColumnFilter(filters, 'location')) count += 1;
  if (hasActiveColumnFilter(filters, 'dateCoverage')) count += 1;
  if (hasActiveColumnFilter(filters, 'dueDate')) count += 1;
  if (hasActiveColumnFilter(filters, 'borrower')) count += 1;
  if (hasActiveColumnFilter(filters, 'createdAt')) count += 1;
  if (hasActiveColumnFilter(filters, 'updatedAt')) count += 1;
  return count;
}

function datePart(value: string | null | undefined): string {
  return typeof value === 'string' ? value.slice(0, 10) : '';
}

function withinDateRange(date: string, after: string, before: string): boolean {
  if (!after && !before) return true;
  // A range gate excludes rows that have no date at all.
  if (!date) return false;
  if (after && date < after) return false;
  if (before && date > before) return false;
  return true;
}

export function applyResidualBinderFilters(
  rows: Binder[],
  filters: BinderColumnFilters,
): Binder[] {
  const titleQuery = filters.title.trim();
  const code = filters.binderCode.trim().toLowerCase();
  const qr = filters.qrToken.trim().toLowerCase();
  const trimCode = code !== '' && filters.binderCodeMode === 'exact';
  const trimQr = qr !== '' && filters.qrTokenMode === 'exact';
  const hasCreatedRange = filters.createdAtAfter !== '' || filters.createdAtBefore !== '';
  const hasUpdatedRange = filters.updatedAtAfter !== '' || filters.updatedAtBefore !== '';
  if (!titleQuery && !trimCode && !trimQr && !hasCreatedRange && !hasUpdatedRange) {
    return rows;
  }
  return rows.filter((binder) => {
    if (titleQuery && !matchesSearch(titleQuery, binder.title)) return false;
    if (trimCode && binder.binderCode.toLowerCase() !== code) return false;
    if (trimQr && binder.qrToken.toLowerCase() !== qr) return false;
    if (
      hasCreatedRange &&
      !withinDateRange(datePart(binder.createdAt), filters.createdAtAfter, filters.createdAtBefore)
    ) {
      return false;
    }
    if (
      hasUpdatedRange &&
      !withinDateRange(datePart(binder.updatedAt), filters.updatedAtAfter, filters.updatedAtBefore)
    ) {
      return false;
    }
    return true;
  });
}
