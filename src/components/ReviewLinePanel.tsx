import { useMemo, useState } from "react";
import { ScanLine } from "lucide-react";
import type { BatchStagedItem, OcrLine } from "../types";

/**
 * What the engine actually read, line by line, with the boxes it read them in.
 *
 * This panel exists because there is no second model call to fall back on: when
 * a cover needs a human, the honest thing to show is the raw recognition
 * result. Hovering a line highlights its box and vice versa; hovering a field
 * highlights every line that field was read from.
 */

const FIELD_LABELS: Record<string, string> = {
  documentType: "Document type",
  title: "Title",
  unitCode: "Unit",
  seriesCode: "Series",
  dateCoverage: "Date coverage",
  volumeInfo: "Volume info",
};

const REASON_COPY: Record<string, string> = {
  blank_cover: "Nothing legible on this cover",
  engine_unavailable: "The engine could not read this cover",
  unknown_type: "No document type matched",
  rotated_label_unread: "A rotated label could not be read",
};

function describeReason(reason: string): string {
  if (REASON_COPY[reason]) return REASON_COPY[reason];
  const separator = reason.indexOf(":");
  if (separator === -1) return reason;
  const kind = reason.slice(0, separator);
  const rawField = reason.slice(separator + 1);
  const field = FIELD_LABELS[rawField] ?? rawField;
  if (kind === "field_missing") return `${field} was not found`;
  if (kind === "spacing_uncertain") return `${field} may be missing spaces`;
  if (kind === "low_confidence") return `${field} was read with low confidence`;
  return reason;
}

function scoreTone(score: number): string {
  if (score >= 0.85) return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (score >= 0.6) return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-red-200 bg-red-50 text-red-700";
}

function boxRect(box: OcrLine["box"]): [number, number, number, number] | null {
  if (!Array.isArray(box) || box.length === 0) return null;
  if (box.length === 4 && box.every((value) => typeof value === "number")) {
    return box as [number, number, number, number];
  }
  const points = (box as number[][]).filter(
    (point) => Array.isArray(point) && point.length >= 2,
  );
  if (points.length === 0) return null;
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const percent = (value: number, total: number): number => {
  if (!(total > 0)) return 0;
  return Math.min(100, Math.max(0, (value / total) * 100));
};

interface ReviewLinePanelProps {
  item: BatchStagedItem;
}

export function ReviewLinePanel({ item }: ReviewLinePanelProps) {
  const [activeLine, setActiveLine] = useState<number | null>(null);
  const [activeField, setActiveField] = useState<string | null>(null);

  const lines = item.lines ?? [];
  const reviewReasons = item.reviewReasons ?? [];
  const evidence = item.fieldEvidence ?? {};
  const engine = item.engine;

  // Which field(s) each line is evidence for, so the list can say why a line
  // matters instead of just showing a wall of text.
  const fieldsByLine = useMemo(() => {
    const map = new Map<number, string[]>();
    for (const [field, entry] of Object.entries(evidence)) {
      for (const lineId of entry?.lineIds ?? []) {
        map.set(lineId, [...(map.get(lineId) ?? []), field]);
      }
    }
    return map;
  }, [evidence]);

  const highlighted = useMemo(() => {
    if (activeLine !== null) return new Set<number>([activeLine]);
    if (activeField) return new Set<number>(evidence[activeField]?.lineIds ?? []);
    return new Set<number>();
  }, [activeLine, activeField, evidence]);

  if (lines.length === 0 && reviewReasons.length === 0) return null;

  // Boxes are measured against the image the engine actually read. A rotated
  // page puts them in a different frame, and drawing them against the preview
  // would show a clerk confidently wrong boxes — so the text list stands alone.
  const rotation = engine?.pageRotation ?? 0;
  const canOverlay = Boolean(
    engine && engine.width > 0 && engine.height > 0 && rotation % 360 === 0,
  );

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <div className="flex items-center gap-2">
          <ScanLine className="h-4 w-4 text-orange-600" />
          <span className="text-xs font-semibold text-slate-900">
            What the engine read
          </span>
          <span className="text-[11px] text-slate-500">
            {lines.length} line{lines.length === 1 ? "" : "s"}
          </span>
        </div>
        {engine && (
          <span className="font-mono text-[11px] text-slate-500">
            {engine.name} {engine.version} · {engine.device} ·{" "}
            {(engine.ms / 1000).toFixed(1)}s
          </span>
        )}
      </div>

      {reviewReasons.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 px-3 py-2">
          {reviewReasons.map((reason) => (
            <span
              key={reason}
              className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900"
            >
              {describeReason(reason)}
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 p-3 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-white">
            <img
              src={item.previewDataUrl}
              alt={`Cover of ${item.fileName}`}
              className="block w-full"
            />
            {canOverlay &&
              lines.map((line) => {
                const rect = boxRect(line.box);
                if (!rect) return null;
                const [x0, y0, x1, y1] = rect;
                const isActive = highlighted.has(line.id);
                const isEvidence = fieldsByLine.has(line.id);
                return (
                  <div
                    key={line.id}
                    onMouseEnter={() => setActiveLine(line.id)}
                    onMouseLeave={() => setActiveLine(null)}
                    style={{
                      left: `${percent(x0, engine!.width)}%`,
                      top: `${percent(y0, engine!.height)}%`,
                      width: `${percent(x1 - x0, engine!.width)}%`,
                      height: `${percent(y1 - y0, engine!.height)}%`,
                    }}
                    className={`absolute rounded-sm border transition-colors ${
                      isActive
                        ? "border-orange-500 bg-orange-400/30"
                        : isEvidence
                          ? "border-orange-400/70 bg-orange-300/10"
                          : "border-slate-400/40 bg-slate-400/5"
                    }`}
                    title={`${line.text} · ${(line.score * 100).toFixed(0)}%`}
                  />
                );
              })}
          </div>
          {!canOverlay && (
            <p className="mt-1.5 text-[11px] leading-snug text-slate-500">
              {rotation % 360 === 0
                ? "Box positions were not reported for this read."
                : `Cover was auto-rotated ${rotation}° — the text below is still what the engine read.`}
            </p>
          )}
        </div>

        <div className="lg:col-span-3">
          {lines.length === 0 ? (
            <p className="text-xs text-slate-500">
              The engine returned no text lines for this cover.
            </p>
          ) : (
            <ul className="max-h-64 space-y-1 overflow-y-auto pr-1">
              {lines.map((line) => {
                const isActive = highlighted.has(line.id);
                const fieldKeys = fieldsByLine.get(line.id) ?? [];
                return (
                  <li key={line.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveLine(line.id)}
                      onMouseLeave={() => setActiveLine(null)}
                      onFocus={() => setActiveLine(line.id)}
                      onBlur={() => setActiveLine(null)}
                      className={`flex w-full items-start gap-2 rounded border px-2 py-1 text-left transition-colors ${
                        isActive
                          ? "border-orange-300 bg-orange-50"
                          : "border-transparent hover:border-slate-200 hover:bg-white"
                      }`}
                    >
                      <span className="mt-0.5 w-5 shrink-0 text-right font-mono text-[10px] text-slate-400">
                        {line.id}
                      </span>
                      <span className="min-w-0 flex-1 break-words font-mono text-[11px] leading-snug text-slate-800">
                        {line.text || "—"}
                        {fieldKeys.length > 0 && (
                          <span className="ml-1.5 font-sans text-[10px] font-medium text-orange-700">
                            {fieldKeys
                              .map((field) => FIELD_LABELS[field] ?? field)
                              .join(", ")}
                          </span>
                        )}
                      </span>
                      <span
                        className={`shrink-0 rounded border px-1 font-mono text-[10px] ${scoreTone(line.score)}`}
                      >
                        {(line.score * 100).toFixed(0)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {Object.keys(evidence).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {Object.entries(evidence).map(([field, entry]) => (
                <button
                  key={field}
                  type="button"
                  onMouseEnter={() => setActiveField(field)}
                  onMouseLeave={() => setActiveField(null)}
                  onFocus={() => setActiveField(field)}
                  onBlur={() => setActiveField(null)}
                  className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                    activeField === field
                      ? "border-orange-300 bg-orange-100 text-orange-900"
                      : "border-slate-200 bg-white text-slate-600 hover:border-orange-200 hover:text-orange-800"
                  }`}
                  title={`rule: ${entry?.rule ?? "unknown"}`}
                >
                  {FIELD_LABELS[field] ?? field}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
