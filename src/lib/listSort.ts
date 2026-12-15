// Single source of truth for sortable columns, shared by server whitelists
// (server.ts) and client controls (SortSelect / SortableTh). Keep this file
// free of React and DOM dependencies so server.ts can import it directly.

export type SortDirection = 'asc' | 'desc';

export interface SortColumnMeta {
  key: string;
  label: string;
  /** SQL expressions, already table-qualified. Multi-column keys sort all columns in the same direction. */
  sql: string[];
  defaultDir: SortDirection;
}

export const BINDER_SORT_COLUMNS = {
  title: { key: 'title', label: 'Name', sql: ['b.title'], defaultDir: 'asc' },
  binderCode: { key: 'binderCode', label: 'Binder ID', sql: ['b.binder_code'], defaultDir: 'asc' },
  qrToken: { key: 'qrToken', label: 'QR ID', sql: ['b.qr_token'], defaultDir: 'asc' },
  status: { key: 'status', label: 'Status', sql: ['b.status'], defaultDir: 'asc' },
  category: { key: 'category', label: 'Category', sql: ['c.code_prefix'], defaultDir: 'asc' },
  location: {
    key: 'location',
    label: 'Cabinet & Shelf',
    sql: ['l.cabinet', 'l.shelf'],
    defaultDir: 'asc',
  },
  dateCoverage: { key: 'dateCoverage', label: 'Date Coverage', sql: ['b.date_coverage'], defaultDir: 'asc' },
  dueDate: { key: 'dueDate', label: 'Due Date', sql: ['b.due_date'], defaultDir: 'desc' },
  borrower: { key: 'borrower', label: 'Borrower', sql: ['b.current_borrower'], defaultDir: 'asc' },
  createdAt: { key: 'createdAt', label: 'Created', sql: ['b.created_at'], defaultDir: 'desc' },
  updatedAt: { key: 'updatedAt', label: 'Updated', sql: ['b.updated_at'], defaultDir: 'desc' },
} as const satisfies Record<string, SortColumnMeta>;

export type BinderSortKey = keyof typeof BINDER_SORT_COLUMNS;

export const BINDER_SORT_LIST: SortColumnMeta[] = Object.values(BINDER_SORT_COLUMNS);

export const CIRCULATION_SORT_COLUMNS = {
  createdAt: { key: 'createdAt', label: 'Timestamp', sql: ['cl.created_at'], defaultDir: 'desc' },
  action: { key: 'action', label: 'Action', sql: ['cl.action'], defaultDir: 'asc' },
  binderCode: { key: 'binderCode', label: 'Binder ID', sql: ['b.binder_code'], defaultDir: 'asc' },
  binderTitle: { key: 'binderTitle', label: 'Binder', sql: ['b.title'], defaultDir: 'asc' },
  actorName: { key: 'actorName', label: 'Handler / Borrower', sql: ['cl.actor_name'], defaultDir: 'asc' },
  department: { key: 'department', label: 'Department', sql: ['cl.department'], defaultDir: 'asc' },
  dueDate: { key: 'dueDate', label: 'Due Date', sql: ['cl.due_date'], defaultDir: 'desc' },
} as const satisfies Record<string, SortColumnMeta>;

export type CirculationSortKey = keyof typeof CIRCULATION_SORT_COLUMNS;

export const CIRCULATION_SORT_LIST: SortColumnMeta[] = Object.values(CIRCULATION_SORT_COLUMNS);
