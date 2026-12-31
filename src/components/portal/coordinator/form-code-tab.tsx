"use client";
/**
 * C4: "Form code" tab — a safe JSON representation of the form blocks,
 * validated with zod. Code and the visual builder stay in sync (the code is
 * generated from the live/draft blocks; Apply writes through the same
 * draft-aware path the visual builder uses). Invalid code NEVER overwrites
 * the form: the error shows the line and a plain message, with a
 * "Copy error" button. C5: "Copy instructions for ChatGPT" copies the format
 * rules generated from the real schema, one example, the current code and
 * the user's request — never any student data.
 */
import * as React from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useActionRunner } from "@/components/portal/shared/action-feedback";
import { cn } from "@/lib/utils";
import type { FormBlock, FormDocument } from "@/lib/types";

const BLOCK_TYPES = [
  "heading", "paragraph", "instruction", "divider", "info-field", "fill-in",
  "rating-table", "signature", "short-answer", "long-answer", "number",
  "date", "time", "multiple-choice", "checkboxes", "dropdown",
  "linear-scale", "table", "bulleted-list", "numbered-list", "image",
  "page-break", "header", "footer",
] as const;

const codeBlockSchema = z
  .object({
    id: z.string().min(1).max(60),
    type: z.enum(BLOCK_TYPES),
    required: z.boolean().optional(),
    numeric: z.boolean().optional(),
    multiline: z.boolean().optional(),
    text: z.string().max(20000).optional(),
    label: z.string().max(500).optional(),
    placeholder: z.string().max(500).optional(),
    helpText: z.string().max(1000).optional(),
    caption: z.string().max(500).optional(),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    alignment: z.enum(["left", "center", "right"]).optional(),
    options: z.array(z.string().max(500)).max(100).optional(),
    rows: z.array(z.string().max(500)).max(100).optional(),
    columns: z.array(z.string().max(50)).max(50).optional(),
    items: z.array(z.string().max(2000)).max(100).optional(),
    min: z.number().optional(),
    max: z.number().optional(),
    step: z.number().optional(),
    src: z.string().max(1200000).optional(),
    autoFill: z
      .enum([
        "studentName", "studentNumber", "course", "section", "schoolYear",
        "companyName", "companyAddress", "supervisorName", "supervisorTitle",
        "requiredHours", "date", "cumulativeHours", "weekHours", "weekNumber",
        "weekStart", "weekEnd",
      ])
      .optional(),
    showIf: z
      .object({ blockId: z.string().min(1).max(60), equals: z.string().max(1000) })
      .strict()
      .optional(),
  })
  .strict();

const codeSchema = z.array(codeBlockSchema).max(200);

/** One line per form-block type, generated from the schema above. */
const FORMAT_RULES = [
  "Return ONLY a JSON array of blocks — no prose, no markdown fences.",
  "Each block needs a unique `id` (short kebab-case string) and a `type` from:",
  `  ${BLOCK_TYPES.join(", ")}`,
  "Common optional fields: required (bool), label, placeholder, helpText, text, caption, level (1-3), alignment (left|center|right).",
  "multiple-choice / checkboxes / dropdown: add `options`: [strings].",
  "table: add `rows` and `columns`: [strings].",
  "linear-scale: add min, max, step (numbers).",
  "bulleted-list / numbered-list: add `items`: [strings].",
  "image: add `src` (small data URL) or leave it out for a placeholder.",
  "number fields validate as numbers on submit (set `numeric: true` for a text field that must be numeric).",
  "conditional display: add `showIf`: { blockId, equals } to show a block only when another block's answer equals `equals`.",
].join("\n");

const EXAMPLE = JSON.stringify(
  [
    { id: "week-header", type: "heading", level: 2, text: "Week 1 Journal" },
    { id: "week-no", type: "number", label: "Week #", required: true, numeric: true, helpText: "Must be a number" },
    { id: "tasks", type: "long-answer", label: "Tasks performed", required: true },
    {
      id: "rating",
      type: "linear-scale",
      label: "How productive was the week?",
      min: 1, max: 5, step: 1,
    },
    { id: "break", type: "divider" },
  ],
  null,
  2,
);

function lineOfError(issue: z.ZodIssue, raw: string): number {
  // Best effort: point at the offending path fragment in the raw text.
  const path = issue.path.join(".");
  if (!path) return 1;
  const needle = /"([^"]+)"$/.exec(path)?.[1] ?? path.split(/[.\[\]]/).filter(Boolean).pop() ?? "";
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (needle && lines[i].includes(`"${needle}"`)) return i + 1;
  }
  return 1;
}

export function FormCodeTab({
  form,
  onApply,
  className,
}: {
  form: FormDocument;
  /** Writes validated blocks through the draft-aware store path. */
  onApply: (blocks: FormBlock[]) => void;
  className?: string;
}) {
  const run = useActionRunner();
  const [code, setCode] = React.useState(() =>
    JSON.stringify(form.blocks ?? [], null, 2),
  );
  const [error, setError] = React.useState<string | null>(null);
  const [request, setRequest] = React.useState("");
  const dirty = code !== JSON.stringify(form.blocks ?? [], null, 2);

  // Keep the code in sync when the visual builder changes the form (the
  // code tab is a view of the same data).
  React.useEffect(() => {
    if (!dirty) setCode(JSON.stringify(form.blocks ?? [], null, 2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.blocks]);

  const validateAndApply = async () => {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(code);
    } catch (e) {
      const msg = (e as Error).message;
      const posMatch = /position (\d+)/.exec(msg);
      const line = posMatch
        ? code.slice(0, Number(posMatch[1])).split("\n").length
        : 1;
      setError(
        `Line ${line}: this is not valid JSON. ${msg.replace(/^Unexpected token.*?in JSON at position \d+/, "").trim() || "Fix the brackets, commas or quotes."}`,
      );
      return;
    }
    const parsed = codeSchema.safeParse(parsedJson);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const line = lineOfError(issue, code);
      setError(
        `Line ${line}: ${issue.message}${issue.path.length ? ` (at ${issue.path.join(".")})` : ""}. Nothing was saved — fix the code and apply again.`,
      );
      return;
    }
    const blocks = parsed.data as FormBlock[];
    const ok = await run({
      working: "Saving the form code...",
      success: "Form code applied.",
      errorHint: "The form was not changed. Check your connection, then try again.",
      action: () =>
        new Promise<void>((resolve, reject) => {
          try {
            onApply(blocks);
            resolve();
          } catch (e) {
            reject(e instanceof Error ? e : new Error("Could not apply."));
          }
        }),
    });
    if (ok) setError(null);
  };

  const copyText = async (text: string, success: string) => {
    await run({
      working: "Copying...",
      success,
      errorHint: "Use Ctrl/Cmd+C to copy manually from the box above.",
      action: async () => {
        if (!navigator.clipboard?.writeText)
          throw new Error("Your browser blocked clipboard access.");
        await navigator.clipboard.writeText(text);
      },
    });
  };

  const chatGptText = [
    "You are helping build a practicum form. Reply with ONLY the JSON array of blocks in this format:",
    "",
    FORMAT_RULES,
    "",
    "Example of the exact shape expected:",
    EXAMPLE,
    "",
    "Current form code (edit this):",
    code,
    "",
    "My request:",
    request.trim() || "(describe what you want)",
  ].join("\n");

  return (
    <div className={cn("space-y-3", className)}>
      <p className="text-[12.5px] text-muted-foreground">
        This JSON describes the form. It is validated before anything saves —
        invalid code never overwrites the form. It stays in sync with the
        visual builder.
      </p>
      <Textarea
        value={code}
        onChange={(e) => {
          setCode(e.target.value);
        }}
        spellCheck={false}
        rows={18}
        className="h-[60vh] max-h-[560px] min-h-[320px] resize-y overflow-y-auto font-mono text-[12.5px] leading-relaxed field-sizing-fixed"
        aria-label="Form code (JSON)"
      />
      {error && (
        <div className="space-y-2 rounded-md border border-destructive/40 bg-destructive/5 p-3">
          <p role="alert" className="text-[13px] text-destructive">{error}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11"
            onClick={() => void copyText(error, "Error copied.")}
          >
            Copy error
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          disabled={!dirty && !error}
          onClick={() => void validateAndApply()}
          className="min-h-11"
        >
          Apply code
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => setCode(JSON.stringify(form.blocks ?? [], null, 2))}
        >
          Revert to current form
        </Button>
        <span className="text-[12px] text-muted-foreground">
          {dirty ? "Unapplied changes" : "In sync with the builder"}
        </span>
      </div>

      <div className="space-y-2 rounded-xl border border-border p-4">
        <h3 className="text-[13px] font-semibold">Copy instructions for ChatGPT</h3>
        <p className="text-[12px] text-muted-foreground">
          Type what you want, then copy everything to ChatGPT. It contains the
          format rules, one example, the current form code and your request —
          never any student data.
        </p>
        <Label htmlFor="chatgpt-request">What do you want the form to do?</Label>
        <Input
          id="chatgpt-request"
          value={request}
          onChange={(e) => setRequest(e.target.value)}
          placeholder="e.g. Add a weekly journal with a week number and three rating questions"
        />
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => void copyText(chatGptText, "Instructions copied — paste them into ChatGPT.")}
        >
          Copy instructions for ChatGPT
        </Button>
      </div>
    </div>
  );
}
