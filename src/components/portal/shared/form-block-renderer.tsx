"use client";
import {
  isRatingHeading,
  ratingNumber,
  ratingSummary,
} from "@/domain/form-templates";
import type { FormRatingCriterion } from "@/lib/types";
import { formBlockVisible } from "@/domain/form-templates";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Separator } from "@/components/ui/separator";
import type { FormBlock } from "@/lib/types";
import { resolveAutoFillForBlock, resolveAutoFillValue } from "@/lib/selectors";

/**
 * Read-only / interactive renderer for a single form block.
 *
 * Used by:
 *  - the supervisor viewer (interactive=true, fields editable in-memory)
 *  - the editor's live preview (interactive=false, fields inert)
 *  - the editor itself (NOT — the editor uses inline editable wrappers)
 */
export interface FormBlockRendererProps {
  block: FormBlock;
  /** When true, fill-in / info-field / rating-table / signature are interactive. */
  interactive?: boolean;
  /** Optional callback when an interactive value changes (in-memory only). */
  onValueChange?: (
    blockId: string,
    value: string | Record<string, string>,
  ) => void;
  /** Pre-fill values keyed by block id (interactive mode). */
  values?: Record<string, string | Record<string, string>>;
  /**
   * Auto-fill context map for info-field blocks. When a block's label matches
   * a known key (Student Name, Company, Supervisor, Term, Date…) and the field
   * is empty, it auto-populates on first render. The value is also pushed into
   * the form's `values` state via onValueChange so it persists on submit.
   */
  autoFill?: Record<string, string>;
  className?: string;
}

export function FormBlockRenderer({
  block,
  interactive = false,
  onValueChange,
  values,
  autoFill,
  className,
}: FormBlockRendererProps) {
  const value = values?.[block.id];
  if (values && !formBlockVisible(block, values)) return null;

  switch (block.type) {
    case "heading": {
      const level = block.level ?? 2;
      const cls =
        level === 1
          ? "font-heading text-lg font-semibold tracking-tight text-foreground sm:text-xl"
          : level === 2
            ? "font-heading text-[15px] font-semibold tracking-tight text-foreground"
            : "font-heading text-sm font-semibold tracking-tight text-foreground";
      const Tag = (
        level === 1 ? "h2" : level === 2 ? "h3" : "h4"
      ) as keyof React.JSX.IntrinsicElements;
      return (
        <Tag className={cn(cls, "mt-2 first:mt-0", className)}>
          {block.text || (level === 1 ? "Untitled section" : "New heading")}
        </Tag>
      );
    }

    case "paragraph":
      return (
        <p
          className={cn(
            "text-[13.5px] leading-relaxed text-foreground/90",
            className,
          )}
        >
          {block.text || (
            <span className="text-muted-foreground/60">Empty paragraph</span>
          )}
        </p>
      );

    case "instruction":
      return (
        <p
          className={cn(
            "rounded-md bg-muted/40 px-3 py-2 text-[12.5px] italic leading-relaxed text-muted-foreground",
            className,
          )}
        >
          {block.text || "Instruction text"}
        </p>
      );

    case "divider":
      return <Separator className={cn("my-1 bg-border/70", className)} />;

    case "info-field":
      return (
        <InfoField
          label={block.label || "Label"}
          placeholder={block.placeholder}
          interactive={interactive}
          value={(typeof value === "string" ? value : "") || ""}
          onChange={(v) => onValueChange?.(block.id, v)}
          autoFill={autoFill}
          autoFillKey={block.autoFill}
          onAutoFill={(v) => onValueChange?.(block.id, v)}
          className={className}
        />
      );

    case "fill-in":
      return (
        <FillIn
          label={block.label || "Question"}
          placeholder={block.placeholder}
          multiline={block.multiline}
          interactive={interactive}
          value={(typeof value === "string" ? value : "") || ""}
          onChange={(v) => onValueChange?.(block.id, v)}
          autoFill={autoFill}
          autoFillKey={block.autoFill}
          onAutoFill={(v) => onValueChange?.(block.id, v)}
          className={className}
        />
      );

    case "rating-table":
      return (
        <RatingTable
          scoreMode={block.scoreMode}
          summaryMode={block.summaryMode}
          scaleLabels={block.scaleLabels ?? []}
          criteria={block.criteria ?? []}
          interactive={interactive}
          selectedMap={
            (typeof value === "object" && value ? value : {}) as Record<
              string,
              string
            >
          }
          onSelect={(criterionId, scaleLabel) =>
            onValueChange?.(block.id, {
              ...(typeof value === "object" && value ? value : {}),
              [criterionId]: scaleLabel,
            })
          }
          className={className}
        />
      );

    case "signature":
      return (
        <SignatureBlock
          caption={block.caption || "Signature over Printed Name"}
          interactive={interactive}
          value={(typeof value === "string" ? value : "") || ""}
          onChange={(v) => onValueChange?.(block.id, v)}
          className={className}
        />
      );

    // ---------- C: expanded builder block types ----------
    case "short-answer":
    case "number":
    case "date":
    case "time": {
      const inputType =
        block.type === "number" ? "number" : block.type === "date" ? "date" : block.type === "time" ? "time" : "text";
      return (
        <div className={cn("space-y-1", className)}>
          <label className="text-[13px] font-medium text-foreground">
            {block.label || "Question"}
            {block.required ?? block.type === "short-answer" ? (
              <span className="ml-1 text-destructive">*</span>
            ) : null}
          </label>
          {block.helpText ? (
            <p className="text-[12px] text-muted-foreground">{block.helpText}</p>
          ) : null}
          <QuestionInput
            inputType={inputType}
            block={block}
            interactive={interactive}
            value={(typeof value === "string" ? value : "") || ""}
            autoFill={autoFill}
            placeholder={block.placeholder || (block.type === "number" ? "0" : "")}
            onChange={(v) => onValueChange?.(block.id, v)}
          />
        </div>
      );
    }

    case "long-answer":
      return (
        <div className={cn("space-y-1", className)}>
          <label className="text-[13px] font-medium text-foreground">
            {block.label || "Question"}
            <span className="ml-1 text-destructive">*</span>
          </label>
          {block.helpText ? (
            <p className="text-[12px] text-muted-foreground">{block.helpText}</p>
          ) : null}
          <textarea
            rows={4}
            disabled={!interactive}
            placeholder={block.placeholder || "Long answer"}
            value={(typeof value === "string" ? value : "") || ""}
            onChange={(e) => onValueChange?.(block.id, e.target.value)}
            className="w-full rounded-md border border-border bg-background p-3 text-[14px] disabled:bg-muted/30"
          />
        </div>
      );

    case "multiple-choice":
    case "dropdown": {
      const options = block.options ?? [];
      if (block.type === "dropdown") {
        return (
          <div className={cn("space-y-1", className)}>
            <label className="text-[13px] font-medium text-foreground">
              {block.label || "Select"}
              {block.required ? <span className="ml-1 text-destructive">*</span> : null}
            </label>
            {block.helpText ? <p className="text-[12px] text-muted-foreground">{block.helpText}</p> : null}
            <select
              disabled={!interactive}
              value={(typeof value === "string" ? value : "") || ""}
              onChange={(e) => onValueChange?.(block.id, e.target.value)}
              className="h-10 w-full max-w-md rounded-md border border-border bg-background px-3 text-[14px] disabled:bg-muted/30"
            >
              <option value="">Choose…</option>
              {options.map((o) => (
                <option key={o} value={o}>{o}</option>
              ))}
            </select>
          </div>
        );
      }
      return (
        <div className={cn("space-y-1", className)}>
          <label className="text-[13px] font-medium text-foreground">
            {block.label || "Choose one"}
            {block.required ? <span className="ml-1 text-destructive">*</span> : null}
          </label>
          {block.helpText ? <p className="text-[12px] text-muted-foreground">{block.helpText}</p> : null}
          <div className="space-y-1.5">
            {options.map((o) => (
              <label key={o} className="flex min-h-11 items-center gap-2.5 text-[14px]">
                <input
                  type="radio"
                  disabled={!interactive}
                  checked={(typeof value === "string" ? value : "") === o}
                  onChange={() => onValueChange?.(block.id, o)}
                  className="size-4"
                />
                {o}
              </label>
            ))}
          </div>
        </div>
      );
    }

    case "checkboxes": {
      const options = block.options ?? [];
      const chosen = new Set(
        (typeof value === "string" ? value : "")
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      );
      return (
        <div className={cn("space-y-1", className)}>
          <label className="text-[13px] font-medium text-foreground">
            {block.label || "Choose all that apply"}
            {block.required ? <span className="ml-1 text-destructive">*</span> : null}
          </label>
          {block.helpText ? <p className="text-[12px] text-muted-foreground">{block.helpText}</p> : null}
          <div className="space-y-1.5">
            {options.map((o) => (
              <label key={o} className="flex min-h-11 items-center gap-2.5 text-[14px]">
                <input
                  type="checkbox"
                  disabled={!interactive}
                  checked={chosen.has(o)}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.target.checked) next.add(o);
                    else next.delete(o);
                    onValueChange?.(block.id, Array.from(next).join(", "));
                  }}
                  className="size-4"
                />
                {o}
              </label>
            ))}
          </div>
        </div>
      );
    }

    case "linear-scale": {
      const min = block.min ?? 1;
      const max = block.max ?? 5;
      const step = block.step ?? 1;
      const levels: number[] = [];
      for (let v = min; v <= max; v += step) levels.push(v);
      return (
        <div className={cn("space-y-1", className)}>
          <label className="text-[13px] font-medium text-foreground">
            {block.label || "Rate"}
            {block.required ? <span className="ml-1 text-destructive">*</span> : null}
          </label>
          {block.helpText ? <p className="text-[12px] text-muted-foreground">{block.helpText}</p> : null}
          <div className="flex flex-wrap gap-1.5">
            {levels.map((v) => (
              <button
                key={v}
                type="button"
                disabled={!interactive}
                onClick={() => onValueChange?.(block.id, String(v))}
                className={cn(
                  "min-h-11 min-w-11 rounded-md border px-3 text-[14px]",
                  (typeof value === "string" ? value : "") === String(v)
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background",
                )}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      );
    }

    case "table": {
      const rows = block.rows ?? [];
      const columns = block.columns ?? [];
      const record = (typeof value === "object" && value ? value : {}) as Record<string, string>;
      const cellKey = (r: string, c: string) => `${r}|${c}`;
      return (
        <div className={cn("space-y-1", className)}>
          <label className="text-[13px] font-medium text-foreground">{block.label || "Table"}</label>
          {block.helpText ? <p className="text-[12px] text-muted-foreground">{block.helpText}</p> : null}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse text-[13px]">
              <thead>
                <tr>
                  <th className="border border-border bg-muted/40 px-2 py-1.5 text-left" />
                  {columns.map((c) => (
                    <th key={c} className="border border-border bg-muted/40 px-2 py-1.5 text-left font-medium">{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r}>
                    <td className="border border-border px-2 py-1.5 font-medium">{r}</td>
                    {columns.map((c) => (
                      <td key={c} className="border border-border p-0">
                        <input
                          disabled={!interactive}
                          value={record[cellKey(r, c)] ?? ""}
                          onChange={(e) =>
                            onValueChange?.(block.id, {
                              ...record,
                              [cellKey(r, c)]: e.target.value,
                            })
                          }
                          className="h-9 w-full bg-background px-2 disabled:bg-muted/30"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      );
    }

    case "bulleted-list":
    case "numbered-list": {
      const items = block.items ?? [];
      const List = block.type === "bulleted-list" ? "ul" : "ol";
      return (
        <div className={cn("space-y-1", className)}>
          {block.text ? (
            <p className="text-[13.5px] font-medium text-foreground">{block.text}</p>
          ) : null}
          <List
            className={cn(
              "ml-5 space-y-1 text-[13.5px] text-foreground/90",
              block.type === "bulleted-list" ? "list-disc" : "list-decimal",
            )}
            style={{ textAlign: block.alignment ?? "left" }}
          >
            {items.map((it, i) => (
              <li key={i}>{it}</li>
            ))}
          </List>
        </div>
      );
    }

    case "image":
      return block.src ? (
        <figure className={cn("space-y-1", className)} style={{ textAlign: block.alignment ?? "left" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={block.src}
            alt={block.caption || "Form image"}
            className="max-h-72 max-w-full rounded-md border border-border/60"
          />
          {block.caption ? (
            <figcaption className="text-[12px] text-muted-foreground">{block.caption}</figcaption>
          ) : null}
        </figure>
      ) : (
        <p className={cn("text-[12px] italic text-muted-foreground/70", className)}>
          [Image placeholder{block.caption ? `: ${block.caption}` : ""}]
        </p>
      );

    case "page-break":
      return (
        <div
          className={cn(
            "my-3 flex items-center gap-2 text-[11px] uppercase tracking-wide text-muted-foreground/60 print:break-after-page",
            className,
          )}
        >
          <span className="h-px flex-1 bg-border" />
          page break
          <span className="h-px flex-1 bg-border" />
        </div>
      );

    case "header":
      return (
        <div
          className={cn(
            "rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-[13px] font-semibold text-foreground",
            className,
          )}
          style={{ textAlign: block.alignment ?? "left" }}
        >
          {block.text || "Header"}
        </div>
      );

    case "footer":
      return (
        <div
          className={cn(
            "rounded-md border-border/60 border-t bg-muted/20 px-3 py-2 text-[12px] text-muted-foreground",
            className,
          )}
          style={{ textAlign: block.alignment ?? "left" }}
        >
          {block.text || "Footer"}
        </div>
      );

    default:
      return null;
  }
}

// ---------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------

/**
 * One-shot auto-fill for question inputs (short-answer / number / date /
 * time). An explicit `block.autoFill` key wins; a recognised label is the
 * fallback. The value stays editable — once the user changes or clears the
 * field, it is NEVER overwritten again.
 */
function QuestionInput({
  block,
  interactive,
  value,
  autoFill,
  inputType,
  placeholder,
  onChange,
}: {
  block: FormBlock;
  interactive: boolean;
  value: string;
  autoFill?: Record<string, string>;
  inputType: "text" | "number" | "date" | "time";
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  // Once the user types in (or clears) this field, auto-fill stands down.
  // State (not a ref) because the value is read during render.
  const [touched, setTouched] = React.useState(false);
  const auto = React.useMemo(() => {
    if (!interactive || !autoFill || touched) return "";
    if (value && value.trim()) return "";
    return resolveAutoFillForBlock(block, autoFill);
  }, [interactive, autoFill, value, touched, block.autoFill, block.label]);
  // Push the auto-filled value into the form state so it persists on save.
  React.useEffect(() => {
    if (auto && value !== auto) onChange(auto);
  }, [auto]);
  return (
    <input
      type={inputType}
      disabled={!interactive}
      min={block.type === "number" ? block.min : undefined}
      max={block.type === "number" ? block.max : undefined}
      step={block.type === "number" ? block.step : undefined}
      placeholder={placeholder || (block.type === "number" ? "0" : "")}
      value={value || auto}
      onChange={(e) => {
        setTouched(true);
        onChange(e.target.value);
      }}
      className="h-10 w-full max-w-md rounded-md border border-border bg-background px-3 text-[14px] disabled:bg-muted/30"
    />
  );
}

function InfoField({
  label,
  placeholder,
  interactive,
  value,
  onChange,
  autoFill,
  autoFillKey,
  onAutoFill,
  className,
}: {
  label: string;
  placeholder?: string;
  interactive: boolean;
  value: string;
  onChange: (v: string) => void;
  autoFill?: Record<string, string>;
  /** Explicit "Fill automatically with:" key from the builder (wins). */
  autoFillKey?: string;
  /** One-shot push of the auto-fill value into the form's values state. */
  onAutoFill?: (v: string) => void;
  className?: string;
}) {
  // Compute the auto-fill value for this label (if any) when interactive
  // AND the current value is empty. Once the user edits or clears the
  // field, it is never overwritten again.
  const [touched, setTouched] = React.useState(false);
  const auto = React.useMemo(() => {
    if (!interactive || !autoFill || touched) return "";
    if (value && value.trim()) return "";
    if (autoFillKey) return autoFill[autoFillKey] ?? "";
    return resolveAutoFillValue(label, autoFill);
  }, [interactive, autoFill, value, label, autoFillKey, touched]);

  // On mount (or when auto becomes available), push it once into the form
  // state so it persists on submit.
  React.useEffect(() => {
    if (auto && onAutoFill) onAutoFill(auto);
  }, [auto]);

  const effective = value || auto;

  if (!interactive) {
    return (
      <div className={cn("flex items-baseline gap-2", className)}>
        <span className="shrink-0 text-[13px] font-medium text-foreground">
          {label}:
        </span>
        <span
          className={cn(
            "flex-1 border-b border-dashed border-border/80 pb-0.5 text-[13px]",
            effective ? "text-foreground" : "text-muted-foreground/70",
          )}
        >
          {effective || placeholder || "\u00A0"}
        </span>
      </div>
    );
  }
  return (
    <div className={cn("flex items-baseline gap-2", className)}>
      <label className="shrink-0 text-[13px] font-medium text-foreground">
        {label}:
      </label>
      <input
        type="text"
        value={effective}
        placeholder={placeholder}
        onChange={(e) => {
          setTouched(true);
          onChange(e.target.value);
        }}
        className="min-w-0 flex-1 border-b border-dashed border-border bg-transparent pb-0.5 text-[13px] text-foreground placeholder:text-muted-foreground/50 focus:border-primary focus:outline-none"
      />
    </div>
  );
}

function FillIn({
  label,
  placeholder,
  multiline,
  interactive,
  value,
  onChange,
  autoFill,
  autoFillKey,
  onAutoFill,
  className,
}: {
  label: string;
  placeholder?: string;
  multiline?: boolean;
  interactive: boolean;
  value: string;
  onChange: (v: string) => void;
  autoFill?: Record<string, string>;
  autoFillKey?: string;
  /** One-shot push of the auto-fill value into the form's values state. */
  onAutoFill?: (v: string) => void;
  className?: string;
}) {
  // Identity pre-fill applies to fill-in fields too when the builder set a
  // key (label matching is NOT applied to answers — those stay blank).
  // Like every auto-filled field, it stands down once the user edits it.
  const [touched, setTouched] = React.useState(false);
  const auto = React.useMemo(() => {
    if (!interactive || !autoFill || !autoFillKey || touched) return "";
    if (value && value.trim()) return "";
    return autoFill[autoFillKey] ?? "";
  }, [interactive, autoFill, autoFillKey, value, touched]);
  React.useEffect(() => {
    if (auto && onAutoFill) onAutoFill(auto);
  }, [auto]);
  const effective = value || auto;
  if (!interactive) {
    return (
      <div className={cn("space-y-1", className)}>
        <div className="text-[12.5px] font-medium text-foreground">{label}</div>
        {multiline ? (
          <div
            className={cn(
              "min-h-[60px] whitespace-pre-wrap rounded-md border border-dashed border-border/80 p-2 text-[12.5px]",
              value
                ? "border-border/60 bg-muted/30 text-foreground"
                : "bg-muted/20 text-muted-foreground/60",
            )}
          >
            {value || placeholder || "\u00A0"}
          </div>
        ) : (
          <div
            className={cn(
              "border-b border-dashed border-border/80 pb-0.5 text-[13px]",
              value ? "text-foreground" : "text-muted-foreground/70",
            )}
          >
            {value || placeholder || "\u00A0"}
          </div>
        )}
      </div>
    );
  }
  return (
    <div className={cn("space-y-1", className)}>
      <label className="block text-[12.5px] font-medium text-foreground">
        {label}
      </label>
      {multiline ? (
        <textarea
          aria-label={label}
          value={effective}
          placeholder={placeholder}
          rows={3}
          onChange={(e) => {
            setTouched(true);
            onChange(e.target.value);
          }}
          className="w-full resize-y rounded-md border border-border bg-background px-2.5 py-1.5 text-[13px] text-foreground placeholder:text-muted-foreground/50 focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
        />
      ) : (
        <input
          type="text"
          aria-label={label}
          value={effective}
          placeholder={placeholder}
          onChange={(e) => {
            setTouched(true);
            onChange(e.target.value);
          }}
          className="w-full border-b border-dashed border-border bg-transparent pb-0.5 text-[13px] text-foreground placeholder:text-muted-foreground/50 focus:border-primary focus:outline-none"
        />
      )}
    </div>
  );
}

function RatingTable({
  scoreMode,
  summaryMode,
  scaleLabels,
  criteria,
  interactive,
  selectedMap,
  onSelect,
  className,
}: {
  scoreMode?: boolean;
  summaryMode?: "none" | "total" | "average";
  scaleLabels: string[];
  criteria: FormRatingCriterion[];
  interactive: boolean;
  selectedMap: Record<string, string>;
  onSelect: (criterionId: string, scaleLabel: string) => void;
  className?: string;
}) {
  if (criteria.length === 0 || (!scoreMode && scaleLabels.length === 0)) {
    return (
      <div
        className={cn(
          "rounded-md border border-dashed border-border/70 p-3 text-[12px] text-muted-foreground",
          className,
        )}
      >
        Empty rating table — add criteria and scale columns.
      </div>
    );
  }
  if (scoreMode) {
    return (
      <ScoreTable
        criteria={criteria}
        summaryMode={summaryMode}
        interactive={interactive}
        selectedMap={selectedMap}
        onSelect={onSelect}
        className={className}
      />
    );
  }
  return (
    <div
      className={cn(
        "overflow-x-auto rounded-md border border-border/60",
        className,
      )}
    >
      <table className="w-full border-collapse text-left text-[12.5px]">
        <thead>
          <tr className="bg-muted/50">
            <th className="border-b border-border/60 px-2.5 py-1.5 font-medium text-muted-foreground">
              Criterion
            </th>
            {scaleLabels.map((s) => (
              <th
                key={s}
                className="border-b border-l border-border/60 px-2 py-1.5 text-center font-medium text-muted-foreground"
              >
                {s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {criteria.map((c, idx) => {
            const isGroupHeader = isRatingHeading(c);
            if (isGroupHeader)
              return (
                <tr key={c.id} className="bg-muted/50">
                  <th
                    scope="rowgroup"
                    colSpan={scaleLabels.length + 1}
                    className="border-b px-2.5 py-2 text-left font-semibold"
                  >
                    {c.label}
                  </th>
                </tr>
              );
            return (
              <tr key={c.id} className={cn(idx % 2 === 1 && "bg-muted/20")}>
                <td
                  className={cn(
                    "border-b border-border/40 px-2.5 py-1.5 align-top text-foreground",
                    isGroupHeader && "font-semibold",
                  )}
                >
                  {c.label}
                </td>
                {scaleLabels.map((s, i) => {
                  const selected =
                    ratingNumber({ scaleLabels }, selectedMap[c.id]) === i + 1;
                  return (
                    <td
                      key={s}
                      className="border-b border-l border-border/40 px-2 py-1.5 text-center"
                    >
                      {interactive ? (
                        <button
                          type="button"
                          onClick={() => onSelect(c.id, String(i + 1))}
                          className={cn(
                            "mx-auto flex h-5 w-5 items-center justify-center rounded-full border text-[11px] transition-colors",
                            selected
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border/80 text-transparent hover:border-primary/60 hover:bg-primary/5",
                          )}
                          aria-label={`Rate "${c.label}" as ${s}`}
                          aria-pressed={selected}
                        >
                          {selected ? "✓" : ""}
                        </button>
                      ) : selected ? (
                        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                          ✓
                        </span>
                      ) : (
                        <span className="text-muted-foreground/25">·</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
        {ratingSummary(
          {
            id: "rating",
            type: "rating-table",
            criteria,
            scaleLabels,
            summaryMode,
          },
          selectedMap,
        ) && (
          <tfoot>
            <tr>
              <th className="border-t px-2.5 py-2">
                {
                  ratingSummary(
                    {
                      id: "rating",
                      type: "rating-table",
                      criteria,
                      scaleLabels,
                      summaryMode,
                    },
                    selectedMap,
                  )!.label
                }
              </th>
              <td
                colSpan={scaleLabels.length}
                className="border-t px-2 py-2 text-center"
              >
                {
                  ratingSummary(
                    {
                      id: "rating",
                      type: "rating-table",
                      criteria,
                      scaleLabels,
                      summaryMode,
                    },
                    selectedMap,
                  )!.value
                }
              </td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/**
 * ScoreTable — weighted rating table (Criterion | Max | Score input).
 * Used by the OJT Performance Evaluation Sheet which scores each job
 * factor against a max percentage (20% / 15% / 10% …). Faithful to the
 * uploaded practicum-application-form2.docx "JOB FACTORS" table.
 */
function ScoreTable({
  criteria,
  summaryMode = "total",
  interactive,
  selectedMap,
  onSelect,
  className,
}: {
  criteria: FormRatingCriterion[];
  summaryMode?: "none" | "total" | "average";
  interactive: boolean;
  selectedMap: Record<string, string>;
  onSelect: (criterionId: string, score: string) => void;
  className?: string;
}) {
  const maximum = criteria
    .filter((c) => !isRatingHeading(c))
    .reduce((sum, c) => sum + parseFloat(c.max ?? "0"), 0);
  const summary = ratingSummary(
    {
      id: "weighted",
      type: "rating-table",
      scoreMode: true,
      summaryMode,
      criteria,
    },
    selectedMap,
  );
  return (
    <div
      className={cn(
        "overflow-x-auto rounded-md border border-border/60",
        className,
      )}
    >
      <table className="w-full border-collapse text-left text-[12.5px]">
        <thead>
          <tr className="bg-muted/50">
            <th className="border-b border-border/60 px-2.5 py-1.5 font-medium text-muted-foreground">
              Job Factor
            </th>
            <th className="border-b border-l border-border/60 px-2 py-1.5 text-center font-medium text-muted-foreground w-[64px]">
              Max
            </th>
            <th className="border-b border-l border-border/60 px-2 py-1.5 text-center font-medium text-muted-foreground w-[88px]">
              Rating
            </th>
          </tr>
        </thead>
        <tbody>
          {criteria.map((c, idx) =>
            isRatingHeading(c) ? (
              <tr key={c.id} className="bg-muted/50">
                <th
                  scope="rowgroup"
                  colSpan={3}
                  className="px-2.5 py-2 text-left font-semibold"
                >
                  {c.label}
                </th>
              </tr>
            ) : (
              <tr key={c.id} className={cn(idx % 2 === 1 && "bg-muted/20")}>
                <td className="border-b border-border/40 px-2.5 py-1.5 align-top text-foreground">
                  {c.label}
                </td>
                <td className="border-b border-l border-border/40 px-2 py-1.5 text-center align-top tabular-nums text-muted-foreground">
                  {c.max ?? "—"}
                </td>
                <td className="border-b border-l border-border/40 px-2 py-1.5 text-center align-top">
                  {interactive ? (
                    <input
                      type="number"
                      inputMode="decimal"
                      value={selectedMap[c.id] ?? ""}
                      onChange={(e) => onSelect(c.id, e.target.value)}
                      placeholder="—"
                      aria-label={`Rating for ${c.label}`}
                      className="w-full min-w-[56px] rounded border border-border/70 bg-background px-1.5 py-0.5 text-center tabular-nums text-[12.5px] text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                    />
                  ) : (
                    <span className="tabular-nums text-foreground">
                      {selectedMap[c.id] || "—"}
                    </span>
                  )}
                </td>
              </tr>
            ),
          )}
          {summaryMode !== "none" && (
            <tr className="bg-muted/40 font-semibold">
              <td className="border-t border-border/60 px-2.5 py-1.5 text-foreground">
                {summaryMode === "average" ? "Average score" : "Total score"}
              </td>
              <td className="border-t border-l border-border/60 px-2 py-1.5 text-center tabular-nums text-muted-foreground">
                {summaryMode === "average" ? "—" : maximum}
              </td>
              <td className="border-t border-l border-border/60 px-2 py-1.5 text-center tabular-nums text-foreground">
                {summary?.value ?? "Incomplete"}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function SignatureBlock({
  caption,
  interactive,
  value,
  onChange,
  className,
}: {
  caption: string;
  interactive: boolean;
  value: string;
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <div className={cn("pt-2", className)}>
      {interactive ? (
        <input
          type="text"
          value={value}
          placeholder="Type your full name to sign"
          onChange={(e) => onChange(e.target.value)}
          className="w-full max-w-xs border-b border-border bg-transparent pb-0.5 font-[400] italic text-[14px] text-foreground placeholder:text-muted-foreground/50 focus:border-primary focus:outline-none"
          style={{ fontFamily: "'Brush Script MT', cursive, system-ui" }}
        />
      ) : (
        <div className="flex h-7 w-full max-w-xs items-end border-b border-border pb-0.5">
          {value && (
            <span
              className="font-[400] italic text-[14px] text-foreground"
              style={{ fontFamily: "'Brush Script MT', cursive, system-ui" }}
            >
              {value}
            </span>
          )}
        </div>
      )}
      <div className="mt-1 text-[11.5px] text-muted-foreground">{caption}</div>
    </div>
  );
}
