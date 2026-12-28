"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { flushChanges } from "@/client/portal-client";
import { downloadFile } from "@/client/download";
import { downloadFormPdf } from "@/lib/form-export";
import type { FormDocument, FormFieldValue } from "@/lib/types";
import { useActionRunner } from "@/components/portal/shared/action-feedback";

type DownloadMode = "blank" | "sample" | "answered" | "pdf";
type Format = "docx" | "pdf";

/** One clear Download action: pick the content (blank vs filled), then the
 * format. Only contextually valid options are offered. */
export function FormExportActions({
  form,
  values = {},
  submissionId,
  sample = false,
  beforeExport,
}: {
  form: FormDocument;
  values?: Record<string, FormFieldValue>;
  submissionId?: string;
  sample?: boolean;
  beforeExport?: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [status, setStatus] = useState("");
  const [content, setContent] = useState<DownloadMode>(
    submissionId ? "answered" : "blank",
  );
  const [format, setFormat] = useState<Format>("docx");

  const runAction = useActionRunner();
  async function run() {
    if (busy) return;
    setBusy(true);
    setError("");
    await runAction({
      working: "Preparing your download...",
      success: "Download started.",
      errorHint: "The file was not generated. Check your connection, then try again.",
      action: async () => {
        await beforeExport?.();
        await flushChanges();
        if (format === "pdf") await downloadFormPdf(form, values);
        else
          await downloadFile(
            `/api/forms/${encodeURIComponent(form.id)}/export?mode=${content}${submissionId ? `&submission=${encodeURIComponent(submissionId)}` : ""}`,
            `${form.title.replace(/[^\w.-]+/g, "_") || "form"}.docx`,
          );
      },
    });
    setStatus("");
    setBusy(false);
  }

  const contentOptions: { value: DownloadMode; label: string }[] = [];
  contentOptions.push({ value: "blank", label: "Blank form" });
  if (sample)
    contentOptions.push({ value: "sample", label: "Sample answers" });
  if (submissionId)
    contentOptions.push({ value: "answered", label: "Filled response" });

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <Select
        value={content}
        onValueChange={(v) => setContent(v as DownloadMode)}
      >
        <SelectTrigger className="h-9 w-full max-w-44 min-w-0 sm:w-44">
          <SelectValue aria-label="Download content" />
        </SelectTrigger>
        <SelectContent>
          {contentOptions.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={format} onValueChange={(v) => setFormat(v as Format)}>
        <SelectTrigger className="h-9 w-full max-w-28 min-w-0 sm:w-28" aria-label="Download format">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="docx">Word (.docx)</SelectItem>
          <SelectItem value="pdf">PDF</SelectItem>
        </SelectContent>
      </Select>
      <Button size="sm" disabled={busy} onClick={() => void run()}>
        {busy ? "Preparing…" : "Download"}
      </Button>
      {busy && (
        <span role="status" aria-live="polite" className="text-xs">
          {status}
        </span>
      )}
      {!busy && status && (
        <span role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {status}
        </span>
      )}
      {error && (
        <p role="alert" className="w-full text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
