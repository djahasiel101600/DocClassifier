import { useMemo, useState } from 'react';
import { FolderTree, Plus, Trash2 } from 'lucide-react';
import { CategoryItem } from '../types';
import { api } from '../lib/api';
import { SortDir, SortState, flipSort, matchesSearch, sortRows } from '../lib/listQuery';
import { ListToolbar, SortSelect } from './ListControls';

const CATEGORY_SORT_OPTIONS = [
  { key: 'codePrefix', label: 'Code Prefix' },
  { key: 'name', label: 'Name' },
  { key: 'binderCount', label: 'Binders (count)' },
];

const CATEGORY_SORT_DEFAULTS: Record<string, SortDir> = {
  codePrefix: 'asc',
  name: 'asc',
  binderCount: 'desc',
};

const CATEGORY_ACCESSORS = {
  codePrefix: (c: CategoryItem) => c.codePrefix,
  name: (c: CategoryItem) => c.name,
  binderCount: (c: CategoryItem) => c.binderCount ?? 0,
};

interface CategoriesViewProps {
  categories: CategoryItem[];
  onFilterByCategory: (categoryId: number) => void;
  onRefresh: () => void;
}

export function CategoriesView({
  categories,
  onFilterByCategory,
  onRefresh,
}: CategoriesViewProps) {
  const [name, setName] = useState('');
  const [codePrefix, setCodePrefix] = useState('');
  const [keywords, setKeywords] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortState>({ by: 'codePrefix', dir: 'asc' });

  const visibleCategories = useMemo(() => {
    const filtered = categories.filter((cat) =>
      matchesSearch(query, cat.name, cat.codePrefix, cat.keywords, cat.description)
    );
    return sortRows(filtered, sort.by, sort.dir, CATEGORY_ACCESSORS);
  }, [categories, query, sort]);

  const handleSort = (key: string) => {
    setSort((prev) => flipSort(prev, key, CATEGORY_SORT_DEFAULTS[key] ?? 'asc'));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !codePrefix.trim()) return;
    setSaving(true);
    setError('');
    try {
      await api.createCategory({
        name: name.trim(),
        codePrefix: codePrefix.trim().toUpperCase(),
        keywords: keywords.trim(),
        description: description.trim(),
      });
      setName('');
      setCodePrefix('');
      setKeywords('');
      setDescription('');
      onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to create category.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    setError('');
    try {
      await api.deleteCategory(id);
      onRefresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to delete category.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
            <FolderTree className="w-4 h-4 text-orange-600" />
            <span>Document Categories & OCR Auto-Routing Rules</span>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-slate-500">
            {categories.length} categories
          </span>
        </div>

        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/40">
          <ListToolbar
            query={query}
            onQueryChange={setQuery}
            placeholder="Search name, prefix, keywords..."
            shown={visibleCategories.length}
            total={categories.length}
            isFiltered={query.trim() !== ''}
            onClearFilters={() => setQuery('')}
          >
            <SortSelect
              sortBy={sort.by}
              sortDir={sort.dir}
              options={CATEGORY_SORT_OPTIONS}
              onSortChange={handleSort}
              onDirToggle={() => handleSort(sort.by)}
            />
          </ListToolbar>
        </div>

        <div className="divide-y divide-slate-100">
          {visibleCategories.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500">
              {categories.length === 0
                ? 'No categories defined yet.'
                : 'No categories match the current filters.'}
            </div>
          ) : (
            visibleCategories.map((cat) => (
              <div key={cat.id} className="px-4 py-3 flex items-start justify-between gap-4 hover:bg-slate-50/70">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-orange-700">
                    {cat.codePrefix}
                  </span>
                  <span className="text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => onFilterByCategory(cat.id)}
                    className="text-xs font-semibold text-slate-900 hover:text-orange-700 text-left"
                  >
                    {cat.name}
                  </button>
                </div>
                {cat.description && <div className="text-xs text-slate-600">{cat.description}</div>}
                <div className="text-[11px] text-slate-500">
                  OCR Keywords: <span className="font-mono text-slate-700">{cat.keywords || 'None'}</span>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => onFilterByCategory(cat.id)}
                  className="text-xs font-mono tabular-nums text-slate-700 hover:text-orange-700 underline decoration-slate-300"
                >
                  {cat.binderCount ?? 0} binders
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(cat.id)}
                  className="p-1 text-slate-400 hover:text-red-600"
                  title="Delete category"
                  aria-label={`Delete ${cat.name}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            ))
          )}
        </div>
      </div>

      <form
        onSubmit={handleCreate}
        className="lg:col-span-4 bg-white border border-slate-200 rounded-md p-4 space-y-3"
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
          <Plus className="w-4 h-4 text-orange-600" />
          <span>Add Category Rule</span>
        </div>
        <p className="text-[11px] text-slate-500">
          Cover-page OCR automatically matches scanned binders against these prefixes and keywords.
        </p>

        {error && (
          <div className="p-2.5 bg-red-50 border border-red-200 rounded text-xs text-red-700">{error}</div>
        )}

        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">Code Prefix *</label>
          <input
            type="text"
            value={codePrefix}
            onChange={(e) => setCodePrefix(e.target.value)}
            placeholder="e.g. PAYROLL"
            required
            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">Category Name *</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Monthly Payroll Registers"
            required
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">
            OCR Matching Keywords (comma-separated)
          </label>
          <input
            type="text"
            value={keywords}
            onChange={(e) => setKeywords(e.target.value)}
            placeholder="payroll,salary,remittance"
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-slate-600 mb-1">Description</label>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full py-2 text-xs font-medium rounded bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {saving ? 'Saving...' : 'Create Category Rule'}
        </button>
      </form>
    </div>
  );
}
