// Shared filtering/sorting helpers for in-memory list views.
// The Binders registry filters on the server (GET /api/binders); every other
// list surface derives its rows from data it already holds with these helpers
// so matching and ordering behave the same everywhere.

export type SortDir = 'asc' | 'desc';

export type SortValue = string | number | null | undefined;

export type SortAccessors<T> = Record<string, (row: T) => SortValue>;

export interface SortState {
  by: string;
  dir: SortDir;
}

export function matchesSearch(
  query: string,
  ...fields: Array<string | null | undefined>
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((field) => typeof field === 'string' && field.toLowerCase().includes(q));
}

function isEmptyValue(value: SortValue): boolean {
  return value === null || value === undefined || value === '';
}

function compareValues(a: SortValue, b: SortValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'number' || typeof b === 'number') {
    const an = Number(a);
    const bn = Number(b);
    if (!Number.isNaN(an) && !Number.isNaN(bn)) return an - bn;
  }
  return String(a).localeCompare(String(b), undefined, {
    numeric: true,
    sensitivity: 'base',
  });
}

/**
 * Returns a new sorted array without mutating the input. Rows with an empty
 * value for the sort key always sort last, regardless of direction. Unknown
 * sort keys return the original array untouched (server order preserved).
 */
export function sortRows<T>(
  rows: T[],
  sortBy: string,
  sortDir: SortDir,
  accessors: SortAccessors<T>,
): T[] {
  const accessor = accessors[sortBy];
  if (!accessor) return rows;
  const dir = sortDir === 'asc' ? 1 : -1;

  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const av = accessor(a.row);
      const bv = accessor(b.row);
      const aEmpty = isEmptyValue(av);
      const bEmpty = isEmptyValue(bv);
      if (aEmpty !== bEmpty) return aEmpty ? 1 : -1;
      if (aEmpty && bEmpty) return a.index - b.index;
      const cmp = compareValues(av, bv);
      if (cmp !== 0) return cmp * dir;
      return a.index - b.index;
    })
    .map((entry) => entry.row);
}

/**
 * Toggles sort direction when the same column is re-selected, otherwise
 * switches to the column with its default direction.
 */
export function flipSort(state: SortState, key: string, defaultDir: SortDir): SortState {
  if (state.by === key) {
    return { by: key, dir: state.dir === 'asc' ? 'desc' : 'asc' };
  }
  return { by: key, dir: defaultDir };
}
