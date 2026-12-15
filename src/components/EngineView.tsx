import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Copy,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  Plus,
  Save,
  Search,
  SpellCheck,
  Trash2,
  TriangleAlert,
  WandSparkles,
  X,
} from "lucide-react";
import {
  api,
  EngineConfig,
  EngineCorpusSummary,
  EngineTrainingResult,
  LexiconRebuildResult,
} from "../lib/api";
import {
  OcrDocumentSchema,
  OcrMetadataField,
  OcrMetadataFieldType,
} from "../types";
import {
  SortDir,
  SortState,
  flipSort,
  matchesSearch,
  sortRows,
} from "../lib/listQuery";
import { SortSelect } from "./ListControls";

const FIELD_TYPES: Array<{ value: OcrMetadataFieldType; label: string }> = [
  { value: "text", label: "Text" },
  { value: "date", label: "Date" },
  { value: "number", label: "Number" },
  { value: "boolean", label: "Yes / No" },
  { value: "select", label: "Choose from list" },
];

const FIELD_TYPE_LABEL: Record<string, string> = Object.fromEntries(
  FIELD_TYPES.map((t) => [t.value, t.label]),
);

const SCHEMA_SORT_OPTIONS = [
  { key: "displayName", label: "Name" },
  { key: "documentType", label: "Document type" },
  { key: "fieldCount", label: "Fields (count)" },
];

const SCHEMA_SORT_DEFAULTS: Record<string, SortDir> = {
  displayName: "asc",
  documentType: "asc",
  fieldCount: "desc",
};

const SCHEMA_ACCESSORS = {
  displayName: (schema: OcrDocumentSchema) => schema.displayName,
  documentType: (schema: OcrDocumentSchema) => schema.documentType,
  fieldCount: (schema: OcrDocumentSchema) => schema.fields.length,
};

/* Shared interaction tokens: one focus ring, one set of button styles. */
const FOCUS =
  "focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2";
const BTN_BASE = `inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS}`;
const BTN_PRIMARY = `${BTN_BASE} bg-orange-600 text-white hover:bg-orange-700`;
const BTN_DARK = `${BTN_BASE} bg-slate-900 text-white hover:bg-slate-800`;
const BTN_OUTLINE = `${BTN_BASE} border border-slate-300 bg-white text-slate-700 hover:bg-slate-50`;
const BTN_SMALL = `inline-flex min-h-9 items-center gap-1 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors motion-reduce:transition-none hover:bg-slate-50 ${FOCUS}`;
const ICON_BTN = `rounded-md p-2 text-slate-500 transition-colors motion-reduce:transition-none hover:bg-slate-200 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30 ${FOCUS}`;

const INPUT =
  "w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 " +
  "focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200 min-h-10";

const NOTICE_TIMEOUT_MS = 6000;
const RESERVED_FIELD_KEYS = new Set([
  "title",
  "unitCode",
  "seriesCode",
  "dateCoverage",
  "volumeInfo",
  "suggestedCategoryPrefix",
  "rawCoverText",
  "confidence",
  "confidenceReason",
]);

function createField(): OcrMetadataField {
  return {
    key: "",
    label: "",
    type: "text",
    required: false,
    helpText: "",
    options: [],
  };
}

function createDraft(): OcrDocumentSchema {
  return {
    documentType: "",
    schemaVersion: 0,
    displayName: "",
    description: "",
    detectionKeywords: [],
    fields: [],
    builtIn: false,
  };
}

function keyFromLabel(label: string): string {
  return label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

function uniqueCopiedFieldKey(
  baseKey: string,
  fields: OcrMetadataField[],
): string {
  const base = keyFromLabel(baseKey) || "field";
  const existing = new Set(fields.map((field) => field.key));
  let suffix = 1;
  while (true) {
    const tail = suffix === 1 ? "_copy" : `_${suffix}`;
    const candidate = `${base.slice(0, 40 - tail.length)}${tail}`;
    if (!existing.has(candidate)) return candidate;
    suffix += 1;
  }
}

function toPercent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

function snapshot(schema: OcrDocumentSchema): string {
  return JSON.stringify({
    displayName: schema.displayName,
    description: schema.description,
    detectionKeywords: schema.detectionKeywords,
    fields: schema.fields,
  });
}

/* ------------------------------------------------------------------ */
/* Chip / tag input: type a value, press Enter or comma to add it.     */
/* Produces the same string[] as the old comma-separated inputs.       */
/* ------------------------------------------------------------------ */
function TagInput({
  id,
  values,
  onChange,
  placeholder,
}: {
  id?: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState("");

  const commit = (raw: string) => {
    const parts = raw
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      setText("");
      return;
    }
    const next = [...values];
    parts.forEach((part) => {
      if (
        !next.some((existing) => existing.toLowerCase() === part.toLowerCase())
      )
        next.push(part);
    });
    onChange(next);
    setText("");
  };

  return (
    <div className="flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2 py-1.5 focus-within:border-orange-500 focus-within:ring-2 focus-within:ring-orange-200">
      {values.map((value) => (
        <span
          key={value}
          className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-xs font-medium text-slate-800"
        >
          {value}
          <button
            type="button"
            onClick={() => onChange(values.filter((item) => item !== value))}
            aria-label={`Remove ${value}`}
            className="rounded-full p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          if (next.includes(",")) commit(next);
          else setText(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit(text);
          } else if (event.key === "Backspace" && !text && values.length > 0) {
            onChange(values.slice(0, -1));
          }
        }}
        onBlur={() => commit(text)}
        placeholder={values.length === 0 ? placeholder : "Add another…"}
        className="min-w-[8rem] flex-1 border-0 bg-transparent p-1 text-sm outline-none placeholder:text-slate-400"
      />
    </div>
  );
}

function Badge({
  children,
  tone = "slate",
}: {
  children: React.ReactNode;
  tone?: "slate" | "orange" | "blue" | "amber" | "red";
}) {
  const tones: Record<string, string> = {
    slate: "bg-slate-100 text-slate-700",
    orange: "bg-orange-100 text-orange-800",
    blue: "bg-blue-100 text-blue-800",
    amber: "bg-amber-100 text-amber-900",
    red: "bg-red-100 text-red-800",
  };
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={htmlFor}
        className="mb-1 block text-xs font-medium text-slate-700"
      >
        {label}
      </label>
      {children}
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

/* A single labelled number, used for every stats grid on the page. */
function Stat({
  label,
  value,
  mono = true,
  emphasis = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
  emphasis?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd
        className={`tabular-nums text-slate-900 ${mono ? "font-mono text-sm" : ""} ${
          emphasis ? "text-base font-semibold" : ""
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">
        {value}
      </dd>
    </div>
  );
}

function DismissButton({
  onClick,
  label,
  hover = "hover:bg-slate-100 hover:text-slate-700",
}: {
  onClick: () => void;
  label: string;
  hover?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`rounded-md p-1.5 text-slate-400 transition-colors motion-reduce:transition-none ${hover} focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500`}
    >
      <X className="h-4 w-4" />
    </button>
  );
}

export function EngineView() {
  const [schemas, setSchemas] = useState<OcrDocumentSchema[]>([]);
  const [selectedType, setSelectedType] = useState("");
  const [draft, setDraft] = useState<OcrDocumentSchema>(createDraft);
  const [fieldIds, setFieldIds] = useState<string[]>([]);
  const [baseline, setBaseline] = useState(() => snapshot(createDraft()));
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [focusId, setFocusId] = useState("");
  const [creating, setCreating] = useState(false);
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [filter, setFilter] = useState("");
  const [schemaSort, setSchemaSort] = useState<SortState>({
    by: "displayName",
    dir: "asc",
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [training, setTraining] = useState(false);
  const [trainingResult, setTrainingResult] =
    useState<EngineTrainingResult | null>(null);
  const [engineConfig, setEngineConfig] = useState<EngineConfig | null>(null);
  const [corpus, setCorpus] = useState<EngineCorpusSummary | null>(null);
  const [corpusError, setCorpusError] = useState("");
  const [rebuilding, setRebuilding] = useState(false);
  const [lexiconResult, setLexiconResult] =
    useState<LexiconRebuildResult | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const dirty = useMemo(() => snapshot(draft) !== baseline, [draft, baseline]);

  const applyDraft = (schema: OcrDocumentSchema) => {
    const copy = structuredClone(schema);
    setDraft(copy);
    setFieldIds(copy.fields.map(newId));
    setCollapsed({});
    setFocusId("");
    setBaseline(snapshot(copy));
  };

  const confirmDiscard = () =>
    !dirty || window.confirm("You have unsaved changes. Discard them?");

  const loadSchemas = async (selectType?: string) => {
    setLoading(true);
    setError("");
    try {
      const result = await api.getOcrDocumentSchemas();
      setSchemas(result);
      const nextType =
        selectType || selectedType || result[0]?.documentType || "";
      setSelectedType(nextType);
      const selected = result.find(
        (schema) => schema.documentType === nextType,
      );
      applyDraft(selected ?? createDraft());
      setCreating(false);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Unable to load OCR schemas.";
      setError(message);
      throw err;
    } finally {
      setLoading(false);
    }
  };

  // Engine status is read from configuration, not probed, so this page renders
  // instantly and never starts a cold model load as a side effect.
  const loadEngine = useCallback(async () => {
    setCorpusError("");
    const [config, summary] = await Promise.all([
      api.getEngineConfig(),
      api.getEngineCorpus(),
    ]);
    setEngineConfig(config);
    setCorpus(summary);
  }, []);

  useEffect(() => {
    void loadEngine().catch((err: unknown) => {
      setCorpusError(
        err instanceof Error
          ? err.message
          : "Unable to read the engine status.",
      );
    });
  }, [loadEngine]);

  useEffect(() => {
    void loadSchemas().catch(() => undefined);
    // Load once; later reloads are explicit after saving.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-dismiss success notices.
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(""), NOTICE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Warn before leaving the page with unsaved edits.
  useEffect(() => {
    if (!dirty) return undefined;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  const updateDraft = (patch: Partial<OcrDocumentSchema>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };

  const customTypeKey = useMemo(
    () => keyFromLabel(draft.displayName).toUpperCase(),
    [draft.displayName],
  );

  const beginNewSchema = () => {
    if (!confirmDiscard()) return;
    setCreating(true);
    setSelectedType("");
    applyDraft(createDraft());
    setError("");
    setNotice("");
  };

  const selectSchema = (schema: OcrDocumentSchema) => {
    if (!creating && schema.documentType === selectedType) return;
    if (!confirmDiscard()) return;
    setSelectedType(schema.documentType);
    applyDraft(schema);
    setCreating(false);
    setError("");
    setNotice("");
  };

  const saveSchema = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const documentType = creating ? customTypeKey : draft.documentType;
      if (!documentType) throw new Error("Enter a document type name.");
      if (!token.trim())
        throw new Error("Enter the OCR training token to save schema changes.");
      const saved = await api.saveOcrDocumentSchema(
        {
          documentType,
          displayName: draft.displayName,
          description: draft.description,
          detectionKeywords: draft.detectionKeywords,
          fields: draft.fields,
        },
        token.trim(),
        creating,
      );
      await loadSchemas(saved.documentType);
      setNotice(
        `Saved ${saved.displayName} as schema version ${saved.schemaVersion}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to save the OCR schema.",
      );
    } finally {
      setSaving(false);
    }
  };

  const trainClassifier = async () => {
    setTraining(true);
    setError("");
    setTrainingResult(null);
    try {
      if (!token.trim())
        throw new Error("Enter the training token to refine the classifier.");
      const result = await api.trainOcrClassifier(token.trim());
      setTrainingResult(result);
      setCorpus(await api.getEngineCorpus());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Classifier training failed.",
      );
    } finally {
      setTraining(false);
    }
  };

  // Re-spacing free text is the one place where the rules cannot win on their
  // own: the lexicon is what lets SANJOSECIS become SAN JOSE CIS.
  const rebuildLexicon = async () => {
    setRebuilding(true);
    setError("");
    setLexiconResult(null);
    try {
      if (!token.trim())
        throw new Error("Enter the training token to rebuild the lexicon.");
      const result = await api.rebuildLexicon(token.trim());
      setLexiconResult(result);
      setNotice(
        `Lexicon rebuilt: ${result.words} words, ${result.added.length} new.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Lexicon rebuild failed.",
      );
    } finally {
      setRebuilding(false);
    }
  };

  // Ctrl/Cmd+S saves the current schema.
  const saveRef = useRef(saveSchema);
  saveRef.current = saveSchema;
  const canSaveRef = useRef(false);
  const onKeyDown = useCallback((event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      if (canSaveRef.current) void saveRef.current();
    }
  }, []);
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKeyDown]);

  /* ---------------------------- field helpers ---------------------------- */
  const changeField = (index: number, patch: Partial<OcrMetadataField>) => {
    setDraft((current) => ({
      ...current,
      fields: current.fields.map((field, fieldIndex) =>
        fieldIndex === index ? { ...field, ...patch } : field,
      ),
    }));
  };

  const addField = () => {
    const id = newId();
    setDraft((current) => ({
      ...current,
      fields: [...current.fields, createField()],
    }));
    setFieldIds((current) => [...current, id]);
    setFocusId(id);
  };

  const removeField = (index: number) => {
    const field = draft.fields[index];
    if (
      (field.label || field.key) &&
      !window.confirm(`Remove the field "${field.label || field.key}"?`)
    )
      return;
    setDraft((current) => ({
      ...current,
      fields: current.fields.filter((_, fieldIndex) => fieldIndex !== index),
    }));
    setFieldIds((current) => current.filter((_, i) => i !== index));
  };

  const moveField = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= draft.fields.length) return;
    const swap = <T,>(list: T[]) => {
      const next = [...list];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    };
    setDraft((current) => ({ ...current, fields: swap(current.fields) }));
    setFieldIds((current) => swap(current));
  };

  const duplicateField = (index: number) => {
    const source = draft.fields[index];
    const copy: OcrMetadataField = {
      ...structuredClone(source),
      key: uniqueCopiedFieldKey(source.key || source.label, draft.fields),
      label: source.label ? `${source.label} (copy)` : "",
    };
    const id = newId();
    setDraft((current) => {
      const fields = [...current.fields];
      fields.splice(index + 1, 0, copy);
      return { ...current, fields };
    });
    setFieldIds((current) => {
      const next = [...current];
      next.splice(index + 1, 0, id);
      return next;
    });
    setFocusId(id);
  };

  const duplicateKeys = useMemo(() => {
    const counts = new Map<string, number>();
    draft.fields.forEach((field) => {
      const key = field.key.trim();
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return new Set(
      [...counts.entries()]
        .filter(([, count]) => count > 1)
        .map(([key]) => key),
    );
  }, [draft.fields]);

  const fieldIssues = (field: OcrMetadataField): string[] => {
    const issues: string[] = [];
    if (!field.label.trim()) issues.push("Add a field label.");
    if (!field.key.trim()) issues.push("Add a stable key.");
    else if (RESERVED_FIELD_KEYS.has(field.key.trim()))
      issues.push(`"${field.key.trim()}" is reserved for a standard OCR field.`);
    else if (!/^[a-z][a-z0-9_]{0,39}$/.test(field.key.trim()))
      issues.push(
        "Use lowercase letters, digits, and underscores; start with a letter (maximum 40 characters).",
      );
    else if (duplicateKeys.has(field.key.trim()))
      issues.push(`Key "${field.key.trim()}" is already used by another field.`);
    if (field.type === "select" && field.options.length === 0)
      issues.push("Add at least one allowed value.");
    return issues;
  };

  const totalIssues = useMemo(
    () =>
      draft.fields.reduce((sum, field) => sum + fieldIssues(field).length, 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft.fields, duplicateKeys],
  );
  canSaveRef.current =
    !saving &&
    !loading &&
    totalIssues === 0 &&
    (creating || Boolean(selectedType));

  const selectedSchema = schemas.find(
    (schema) => schema.documentType === selectedType,
  );

  const visibleSchemas = useMemo(() => {
    const filtered = schemas.filter((schema) =>
      matchesSearch(
        filter,
        schema.displayName,
        schema.documentType,
        schema.description,
        ...(schema.detectionKeywords ?? []),
      ),
    );
    return sortRows(filtered, schemaSort.by, schemaSort.dir, SCHEMA_ACCESSORS);
  }, [schemas, filter, schemaSort]);

  const handleSchemaSort = (key: string) => {
    setSchemaSort((prev) =>
      flipSort(prev, key, SCHEMA_SORT_DEFAULTS[key] ?? "asc"),
    );
  };

  const allCollapsed =
    draft.fields.length > 0 && fieldIds.every((id) => collapsed[id]);
  const toggleAll = () => {
    setCollapsed(
      allCollapsed ? {} : Object.fromEntries(fieldIds.map((id) => [id, true])),
    );
  };

  return (
    <div className="space-y-4">
      {/* ----------------------------- Header ----------------------------- */}
      <section
        aria-labelledby="engine-heading"
        className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-orange-50 p-2 text-orange-700">
              <Cpu className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="engine-heading"
                className="text-base font-semibold text-slate-900"
              >
                Engine &amp; Learning Loop
              </h2>
              <p className="mt-1 max-w-prose text-sm leading-relaxed text-slate-600">
                There is no language model behind this reader. Text comes from a
                local PaddleOCR engine, and naming only improves when a clerk
                corrects a field. Every correction is recorded the moment it is
                saved and becomes training data for the next refinement.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void rebuildLexicon()}
              disabled={rebuilding || training}
              className={BTN_OUTLINE}
            >
              {rebuilding ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              ) : (
                <SpellCheck className="h-4 w-4" />
              )}
              {rebuilding ? "Rebuilding..." : "Rebuild lexicon"}
            </button>
            <button
              type="button"
              onClick={() => void trainClassifier()}
              disabled={training || loading || rebuilding}
              className={BTN_PRIMARY}
            >
              {training ? (
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              ) : (
                <WandSparkles className="h-4 w-4" />
              )}
              {training ? "Refining..." : "Refine classifier"}
            </button>
          </div>
        </div>

        {corpusError && (
          <p
            role="alert"
            className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {corpusError}
          </p>
        )}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Cpu className="h-3.5 w-3.5" aria-hidden="true" /> Recognition
              engine
            </h3>
            {engineConfig ? (
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
                <Stat label="Engine" value={engineConfig.engine} />
                <Stat
                  label="Device"
                  value={engineConfig.device.toUpperCase()}
                />
                <Stat
                  label="Max dimension"
                  value={`${engineConfig.maxDimension}px`}
                />
                <Stat label="Workers" value={String(engineConfig.concurrency)} />
              </dl>
            ) : (
              <p
                className="mt-2 text-xs text-slate-500"
                role="status"
                aria-live="polite"
              >
                {corpusError ? "Unavailable" : "Reading configuration..."}
              </p>
            )}
            {engineConfig && engineConfig.models.length > 0 && (
              <p
                className="mt-2 truncate font-mono text-[11px] text-slate-500"
                title={engineConfig.models.join(" · ")}
              >
                {engineConfig.models.join(" · ")}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Database className="h-3.5 w-3.5" aria-hidden="true" /> Training
              corpus
            </h3>
            {corpus ? (
              <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2">
                <Stat label="Transcripts" value={String(corpus.documents)} />
                <Stat label="Classes" value={String(corpus.classes)} />
                <Stat label="Corrections" value={String(corpus.corrections)} />
                <Stat
                  label="Not yet trained"
                  value={String(corpus.correctionsPending)}
                />
              </dl>
            ) : (
              <p
                className="mt-2 text-xs text-slate-500"
                role="status"
                aria-live="polite"
              >
                {corpusError ? "Unavailable" : "Reading corpus..."}
              </p>
            )}
            {corpus && corpus.correctionsPending > 0 && (
              <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-100/70 px-2 py-1.5 text-[11px] leading-snug text-amber-900">
                <TriangleAlert className="mt-px h-3 w-3 shrink-0" />
                <span>
                  {corpus.correctionsPending} correction
                  {corpus.correctionsPending === 1 ? "" : "s"} not yet folded in
                  — refine the classifier or rebuild the lexicon to use them.
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-start">
          <div>
            <label
              htmlFor="ocr-training-token"
              className="mb-1 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-amber-950"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> Training
              access token
              {token.trim() && (
                <span className="ml-1 inline-flex items-center gap-1 font-medium text-emerald-700">
                  <CircleCheck className="h-3.5 w-3.5" /> Ready
                </span>
              )}
            </label>
            <div className="relative">
              <input
                id="ocr-training-token"
                type={showToken ? "text" : "password"}
                autoComplete="off"
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="Set OCR_TRAINING_TOKEN on the server"
                className={`${INPUT} border-amber-300 pr-11`}
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                aria-label={showToken ? "Hide token" : "Show token"}
                aria-pressed={showToken}
                className="absolute right-1 top-1/2 -translate-y-1/2 rounded-md p-2 text-slate-500 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
              >
                {showToken ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              The token is sent only with save, train, and rebuild requests and
              is not stored by this page. Keep this page on a trusted network.
            </p>
          </div>
          <div className="flex items-start gap-2 text-xs leading-relaxed text-amber-950 sm:pt-6">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            Refining trains the document-type classifier from the transcript
            corpus plus confirmed corrections. It does not fine-tune the
            recognition models.
          </div>
        </div>
      </section>

      {/* ----------------------------- Messages ----------------------------- */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800"
        >
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{error}</span>
          <DismissButton
            onClick={() => setError("")}
            label="Dismiss error"
            hover="hover:bg-red-100 hover:text-red-800"
          />
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800"
        >
          <CircleCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{notice}</span>
          <DismissButton
            onClick={() => setNotice("")}
            label="Dismiss message"
            hover="hover:bg-emerald-100 hover:text-emerald-800"
          />
        </div>
      )}

      {/* ----------------------------- Training results ----------------------------- */}
      {training && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600"
        >
          <Loader2 className="h-4 w-4 animate-spin text-orange-600 motion-reduce:animate-none" />{" "}
          Refining the classifier. This can take a moment.
        </div>
      )}

      {lexiconResult && (
        <section
          aria-label="Lexicon rebuild results"
          className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Lexicon rebuild
            </h3>
            <DismissButton
              onClick={() => setLexiconResult(null)}
              label="Dismiss lexicon results"
            />
          </div>

          <dl className="mt-3 grid grid-cols-3 gap-3">
            <StatTile
              label="Words in lexicon"
              value={String(lexiconResult.words)}
            />
            <StatTile label="Added" value={String(lexiconResult.added.length)} />
            <StatTile label="Before" value={String(lexiconResult.previousWords)} />
          </dl>

          {lexiconResult.added.length > 0 ? (
            <p className="mt-3 max-h-32 overflow-y-auto break-words rounded-lg bg-slate-50 p-2.5 font-mono text-[11px] leading-relaxed text-slate-600">
              {lexiconResult.added.join(" · ")}
            </p>
          ) : (
            <p className="mt-3 text-sm text-slate-600">
              Nothing new to add: every word in the confirmed corrections is
              already known.
            </p>
          )}

          <p className="mt-3 text-xs text-slate-500">
            The lexicon is what lets de-spaced text become readable again, so a
            rebuilt lexicon changes results on the next scan — no restart.
          </p>
        </section>
      )}

      {trainingResult && (
        <section
          aria-label="Classifier results"
          className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Document-type classifier results
            </h3>
            <DismissButton
              onClick={() => setTrainingResult(null)}
              label="Dismiss results"
            />
          </div>

          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatTile
              label="Transcripts"
              value={String(trainingResult.documents)}
            />
            <StatTile label="Classes" value={String(trainingResult.classes)} />
            <StatTile
              label="Held-out accuracy"
              value={toPercent(trainingResult.validation.accuracy)}
            />
            <StatTile
              label="Macro-F1"
              value={toPercent(trainingResult.validation.macroF1)}
            />
          </dl>

          <p className="mt-3 text-sm text-slate-600">
            Refined on {trainingResult.documents} transcripts across{" "}
            {trainingResult.classes} classes, including{" "}
            {trainingResult.corrections} confirmed correction
            {trainingResult.corrections === 1 ? "" : "s"}. Artifacts were
            written to{" "}
            <span className="break-all font-mono text-xs">
              {trainingResult.datasetPath}
            </span>
            .
          </p>

          {Object.keys(trainingResult.perClass).length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full min-w-[320px] text-left text-xs">
                <caption className="sr-only">
                  Transcripts per document type
                </caption>
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      Document type
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      Transcripts
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {Object.entries(trainingResult.perClass).map(
                    ([documentType, count]) => (
                      <tr key={documentType}>
                        <td className="px-3 py-2 font-mono">{documentType}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {count}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs text-slate-500">
            These metrics evaluate document-type classification only; they do
            not measure transcription or field accuracy. The rule-based
            classifier still decides the six built-in types, so a low score here
            costs nothing until the model is actually consulted.
          </p>
        </section>
      )}

      {/* ----------------------------- Main grid ----------------------------- */}
      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
        {/* Document type list */}
        <section
          aria-label="Document types"
          className="self-start overflow-hidden rounded-xl border border-slate-200 bg-white lg:sticky lg:top-4"
        >
          <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-3">
            <h3 className="text-sm font-semibold text-slate-800">
              Document types
              {schemas.length > 0 && (
                <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                  {schemas.length}
                </span>
              )}
            </h3>
            <button
              type="button"
              onClick={beginNewSchema}
              className={`inline-flex min-h-9 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors motion-reduce:transition-none ${FOCUS} ${
                creating
                  ? "border-orange-300 bg-orange-50 text-orange-900"
                  : "border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Plus className="h-3.5 w-3.5" /> New
            </button>
          </div>

          {schemas.length > 0 && (
            <div className="space-y-2 border-b border-slate-200 p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  aria-label="Filter document types"
                  value={filter}
                  onChange={(event) => setFilter(event.target.value)}
                  placeholder="Filter types"
                  className={`${INPUT} min-h-9 pl-8`}
                />
              </div>
              <SortSelect
                sortBy={schemaSort.by}
                sortDir={schemaSort.dir}
                options={SCHEMA_SORT_OPTIONS}
                onSortChange={handleSchemaSort}
                onDirToggle={() => handleSchemaSort(schemaSort.by)}
                label="Sort by"
              />
              <div className="text-[11px] tabular-nums text-slate-500">
                Showing {visibleSchemas.length} of {schemas.length}
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-2 p-3" aria-busy="true" role="status">
              <div className="flex items-center gap-2 text-sm text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />{" "}
                Loading schemas...
              </div>
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-11 animate-pulse rounded-lg bg-slate-100 motion-reduce:animate-none"
                />
              ))}
            </div>
          ) : (
            <div
              className="max-h-[520px] overflow-y-auto p-2"
              role="listbox"
              aria-label="Document types"
            >
              {creating && (
                <div className="mb-1 rounded-lg bg-orange-50 px-3 py-2 text-orange-950 ring-1 ring-orange-200">
                  <span className="block truncate text-sm font-medium">
                    {draft.displayName.trim() || "New document type"}
                  </span>
                  <span className="mt-0.5 block text-xs text-orange-800">
                    Not saved yet
                  </span>
                </div>
              )}
              {visibleSchemas.map((schema) => {
                const active =
                  selectedType === schema.documentType && !creating;
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    key={schema.documentType}
                    onClick={() => selectSchema(schema)}
                    className={`mb-1 w-full rounded-lg border-l-4 px-3 py-2 text-left transition-colors motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 ${
                      active
                        ? "border-orange-500 bg-orange-50 text-orange-950"
                        : "border-transparent text-slate-700 hover:bg-slate-50"
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium">
                        {schema.displayName}
                      </span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {active && dirty && (
                          <span
                            className="h-2 w-2 rounded-full bg-orange-500"
                            title="Unsaved changes"
                            aria-label="Unsaved changes"
                          />
                        )}
                        <Badge tone={schema.builtIn ? "slate" : "blue"}>
                          {schema.builtIn ? "Built-in" : "Custom"}
                        </Badge>
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[11px] text-slate-500">
                      {schema.documentType} · v{schema.schemaVersion}
                    </span>
                  </button>
                );
              })}
              {schemas.length === 0 && !creating && (
                <p className="p-3 text-sm text-slate-500">
                  No schemas are configured.
                </p>
              )}
              {schemas.length > 0 && visibleSchemas.length === 0 && (
                <p className="p-3 text-sm text-slate-500">
                  No document types match “{filter}”.
                </p>
              )}
            </div>
          )}
        </section>

        {/* Editor */}
        <section
          aria-label="Schema editor"
          className="min-w-0 rounded-xl border border-slate-200 bg-white"
        >
          {selectedSchema || creating ? (
            <>
              {/* Sticky action bar */}
              <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-t-xl border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:px-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-sm font-semibold text-slate-900">
                      {creating
                        ? "Create document type"
                        : `Edit ${draft.displayName}`}
                    </h3>
                    {dirty && <Badge tone="orange">Unsaved changes</Badge>}
                    {totalIssues > 0 && (
                      <Badge tone="amber">
                        {totalIssues} {totalIssues === 1 ? "issue" : "issues"}{" "}
                        to review
                      </Badge>
                    )}
                  </div>
                  {!creating && (
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {draft.documentType} · current schema v
                      {draft.schemaVersion}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {dirty && !creating && (
                    <button
                      type="button"
                      onClick={() =>
                        selectedSchema && applyDraft(selectedSchema)
                      }
                      className={`min-h-10 rounded-lg px-3 text-xs font-medium text-slate-600 transition-colors motion-reduce:transition-none hover:bg-slate-100 ${FOCUS}`}
                    >
                      Discard changes
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void saveSchema()}
                    disabled={saving || loading || totalIssues > 0}
                    title="Save (Ctrl/Cmd + S)"
                    className={BTN_DARK}
                  >
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    {saving
                      ? "Saving..."
                      : creating
                        ? "Create schema"
                        : "Save new version"}
                  </button>
                </div>
              </div>

              <div className="space-y-5 p-4 sm:p-5">
                {creating && (
                  <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm leading-relaxed text-blue-900">
                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    Custom document types are matched by the keywords below
                    unless a built-in type rule identifies the cover first. Keep
                    keywords distinctive; ambiguous matches remain unclassified.
                  </div>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Display name" htmlFor="schema-display-name">
                    <input
                      id="schema-display-name"
                      value={draft.displayName}
                      onChange={(event) =>
                        updateDraft({ displayName: event.target.value })
                      }
                      className={INPUT}
                      placeholder="e.g. Procurement Award"
                    />
                  </Field>
                  {creating && (
                    <Field
                      label="Document type key"
                      htmlFor="schema-type-key"
                      hint="Generated from the display name."
                    >
                      <input
                        id="schema-type-key"
                        value={customTypeKey}
                        readOnly
                        className={`${INPUT} bg-slate-50 font-mono text-slate-600`}
                      />
                    </Field>
                  )}
                  <div className="sm:col-span-2">
                    <Field label="Description" htmlFor="schema-description">
                      <textarea
                        id="schema-description"
                        rows={2}
                        value={draft.description}
                        onChange={(event) =>
                          updateDraft({ description: event.target.value })
                        }
                        className={`${INPUT} py-2`}
                        placeholder="What kind of records use this schema?"
                      />
                    </Field>
                  </div>
                  <div className="sm:col-span-2">
                    {draft.builtIn ? (
                      <p className="flex items-start gap-2 rounded-md bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                        <Info
                          className="mt-0.5 h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        This built-in type uses the existing classification
                        rules and trained classifier. To add keyword-based
                        matching, create a separate custom document type.
                      </p>
                    ) : (
                      <Field
                        label="Detection keywords"
                        htmlFor="schema-keywords"
                        hint="Press Enter or comma to add a keyword. Custom types use these cues as a deterministic fallback; ambiguous matches remain unclassified."
                      >
                        <TagInput
                          id="schema-keywords"
                          values={draft.detectionKeywords}
                          onChange={(detectionKeywords) =>
                            updateDraft({ detectionKeywords })
                          }
                          placeholder="e.g. notice of award, procurement"
                        />
                      </Field>
                    )}
                  </div>
                </div>

                {/* Fields */}
                <div className="border-t border-slate-200 pt-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-800">
                        Fields returned to staging
                        {draft.fields.length > 0 && (
                          <span className="ml-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                            {draft.fields.length}
                          </span>
                        )}
                      </h4>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Use stable field keys; values remain editable before
                        indexing.
                      </p>
                      {totalIssues > 0 && (
                        <p
                          className="mt-1 text-xs text-amber-800"
                          role="status"
                        >
                          Expand the highlighted fields to see each issue. Save
                          stays disabled until all field issues are fixed.
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {draft.fields.length > 1 && (
                        <button
                          type="button"
                          onClick={toggleAll}
                          className={`min-h-9 rounded-md px-2.5 text-xs font-medium text-slate-600 transition-colors motion-reduce:transition-none hover:bg-slate-100 ${FOCUS}`}
                        >
                          {allCollapsed ? "Expand all" : "Collapse all"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={addField}
                        className={BTN_SMALL}
                      >
                        <Plus className="h-3.5 w-3.5" /> Add field
                      </button>
                    </div>
                  </div>

                  {draft.fields.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-6 text-center">
                      <p className="mx-auto max-w-sm text-sm text-slate-600">
                        No custom fields yet. Existing title, unit, series,
                        date, and volume fields remain available.
                      </p>
                      <button
                        type="button"
                        onClick={addField}
                        className={`mt-3 inline-flex min-h-9 items-center gap-1 rounded-md bg-orange-600 px-3 text-xs font-semibold text-white transition-colors motion-reduce:transition-none hover:bg-orange-700 ${FOCUS}`}
                      >
                        <Plus className="h-3.5 w-3.5" /> Add your first field
                      </button>
                    </div>
                  ) : (
                    <ol className="space-y-3">
                      {draft.fields.map((field, index) => {
                        const id = fieldIds[index] ?? `fallback-${index}`;
                        const isCollapsed = Boolean(collapsed[id]);
                        const issues = fieldIssues(field);
                        const bodyId = `field-body-${id}`;
                        return (
                          <li
                            key={id}
                            className={`overflow-hidden rounded-lg border border-l-4 bg-slate-50 ${
                              issues.length
                                ? "border-amber-300 border-l-amber-500"
                                : "border-slate-200 border-l-slate-300"
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                              <button
                                type="button"
                                onClick={() =>
                                  setCollapsed((c) => ({ ...c, [id]: !c[id] }))
                                }
                                aria-expanded={!isCollapsed}
                                aria-controls={bodyId}
                                className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
                              >
                                {isCollapsed ? (
                                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
                                ) : (
                                  <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
                                )}
                                <span className="truncate text-sm font-medium text-slate-900">
                                  {field.label.trim() || "Untitled field"}
                                </span>
                                {field.key && (
                                  <span className="hidden truncate font-mono text-[11px] text-slate-500 sm:inline">
                                    {field.key}
                                  </span>
                                )}
                                <Badge>
                                  {FIELD_TYPE_LABEL[field.type] ?? field.type}
                                </Badge>
                                {field.required && (
                                  <Badge tone="orange">Required</Badge>
                                )}
                                {issues.length > 0 && (
                                  <TriangleAlert
                                    className="h-4 w-4 shrink-0 text-amber-600"
                                    aria-label="Needs attention"
                                  />
                                )}
                              </button>
                              <div className="flex items-center">
                                <button
                                  type="button"
                                  onClick={() => moveField(index, -1)}
                                  disabled={index === 0}
                                  aria-label={`Move field ${index + 1} up`}
                                  title="Move up"
                                  className={ICON_BTN}
                                >
                                  <ArrowUp className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => moveField(index, 1)}
                                  disabled={index === draft.fields.length - 1}
                                  aria-label={`Move field ${index + 1} down`}
                                  title="Move down"
                                  className={ICON_BTN}
                                >
                                  <ArrowDown className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => duplicateField(index)}
                                  aria-label={`Duplicate field ${index + 1}`}
                                  title="Duplicate"
                                  className={ICON_BTN}
                                >
                                  <Copy className="h-4 w-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeField(index)}
                                  aria-label={`Remove field ${index + 1}`}
                                  title="Remove"
                                  className="rounded-md p-2 text-red-600 transition-colors motion-reduce:transition-none hover:bg-red-50 hover:text-red-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>

                            {!isCollapsed && (
                              <div
                                id={bodyId}
                                className="grid gap-3 border-t border-slate-200 bg-white p-3 sm:grid-cols-2"
                              >
                                <Field
                                  label="Field label"
                                  htmlFor={`${bodyId}-label`}
                                >
                                  <input
                                    id={`${bodyId}-label`}
                                    autoFocus={focusId === id}
                                    value={field.label}
                                    onChange={(event) => {
                                      const label = event.target.value;
                                      changeField(index, {
                                        label,
                                        key: field.key || keyFromLabel(label),
                                      });
                                    }}
                                    className={INPUT}
                                    placeholder="e.g. Contract Number"
                                  />
                                </Field>
                                <Field
                                  label="Stable key"
                                  htmlFor={`${bodyId}-key`}
                                >
                                  <input
                                    id={`${bodyId}-key`}
                                    value={field.key}
                                    onChange={(event) =>
                                      changeField(index, {
                                        key: event.target.value,
                                      })
                                    }
                                    aria-invalid={
                                      Boolean(field.key.trim()) &&
                                      duplicateKeys.has(field.key.trim())
                                    }
                                    className={`${INPUT} font-mono ${
                                      field.key.trim() &&
                                      duplicateKeys.has(field.key.trim())
                                        ? "border-amber-500 ring-2 ring-amber-200"
                                        : ""
                                    }`}
                                    placeholder="contract_number"
                                  />
                                </Field>
                                <Field
                                  label="Field type"
                                  htmlFor={`${bodyId}-type`}
                                >
                                  <select
                                    id={`${bodyId}-type`}
                                    value={field.type}
                                    onChange={(event) => {
                                      const type = event.target
                                        .value as OcrMetadataFieldType;
                                      changeField(index, {
                                        type,
                                        options:
                                          type === "select"
                                            ? field.options
                                            : [],
                                      });
                                    }}
                                    className={INPUT}
                                  >
                                    {FIELD_TYPES.map((option) => (
                                      <option
                                        key={option.value}
                                        value={option.value}
                                      >
                                        {option.label}
                                      </option>
                                    ))}
                                  </select>
                                </Field>
                                <label className="flex min-h-10 cursor-pointer items-center gap-2 self-end text-sm text-slate-700">
                                  <input
                                    type="checkbox"
                                    checked={field.required}
                                    onChange={(event) =>
                                      changeField(index, {
                                        required: event.target.checked,
                                      })
                                    }
                                    className="h-4 w-4 rounded border-slate-300 text-orange-600 focus:ring-orange-500"
                                  />
                                  Required before indexing
                                </label>
                                <div className="sm:col-span-2">
                                  <Field
                                    label="Extraction guidance"
                                    htmlFor={`${bodyId}-help`}
                                  >
                                    <input
                                      id={`${bodyId}-help`}
                                      value={field.helpText}
                                      onChange={(event) =>
                                        changeField(index, {
                                          helpText: event.target.value,
                                        })
                                      }
                                      className={INPUT}
                                      placeholder="Where to find it or how to format it; do not ask the model to guess."
                                    />
                                  </Field>
                                </div>
                                {field.type === "select" && (
                                  <div className="sm:col-span-2">
                                    <Field
                                      label="Allowed values"
                                      htmlFor={`${bodyId}-options`}
                                      hint="Press Enter or comma to add a value."
                                    >
                                      <TagInput
                                        id={`${bodyId}-options`}
                                        values={field.options}
                                        onChange={(options) =>
                                          changeField(index, { options })
                                        }
                                        placeholder="Original, Copy, Certified Copy"
                                      />
                                    </Field>
                                  </div>
                                )}
                                {issues.length > 0 && (
                                  <ul
                                    className="space-y-1 rounded-md bg-amber-50 p-2.5 text-xs text-amber-900 sm:col-span-2"
                                    role="alert"
                                  >
                                    {issues.map((issue) => (
                                      <li
                                        key={issue}
                                        className="flex items-start gap-1.5"
                                      >
                                        <TriangleAlert className="mt-px h-3.5 w-3.5 shrink-0" />{" "}
                                        {issue}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="flex min-h-56 flex-col items-center justify-center p-6 text-center">
              <CircleAlert className="h-7 w-7 text-slate-300" aria-hidden="true" />
              <p className="mt-2 text-sm text-slate-600">
                Select a document type or create a new one.
              </p>
              <button
                type="button"
                onClick={beginNewSchema}
                className={`mt-3 ${BTN_SMALL}`}
              >
                <Plus className="h-3.5 w-3.5" /> New document type
              </button>
            </div>
          )}
        </section>
      </div>

      <div className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs leading-relaxed text-blue-950">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          <strong>Accuracy note:</strong> schemas constrain output shape and
          provide field-specific hints, but do not by themselves improve
          recognition accuracy. Measure extraction accuracy with a separate blind
          set of verified covers; the classifier metrics above do not cover
          those fields.
        </span>
      </div>
    </div>
  );
}