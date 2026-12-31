"use client";

import * as React from "react";
import { useActionRunner } from "@/components/portal/shared/action-feedback";
import { SectionCard } from "@/components/portal/shared/section-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FileText, Download, Upload, Trash2 } from "lucide-react";

export interface SchoolReferenceFile {
  name: string;
  size: number;
  mime: string;
  uploadedAt: string;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * ONE school reference file (a Word/PDF document the coordinator uploads).
 * Students and supervisors can view the name and download it; only the
 * coordinator can upload, replace or remove it. Deliberately simple —
 * a single file, no folders, no versions.
 */
export function ReferenceFileCard({
  canManage = false,
  className,
}: {
  canManage?: boolean;
  className?: string;
}) {
  const [file, setFile] = React.useState<SchoolReferenceFile | null>(null);
  const [loaded, setLoaded] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const runAction = useActionRunner();

  const load = React.useCallback(async () => {
    try {
      const response = await fetch("/api/school-reference", {
        cache: "no-store",
      });
      if (!response.ok) return;
      const payload = (await response.json()) as {
        file: SchoolReferenceFile | null;
      };
      setFile(payload.file ?? null);
      setLoaded(true);
    } catch {
      /* keep whatever was last shown */
    }
  }, []);

  React.useEffect(() => {
    // Deferred one tick so the first paint is never blocked and the setState
    // never runs synchronously inside the effect.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  async function upload(file: File) {
    const ok = await runAction({
      working: "Uploading the reference file...",
      success: "Reference file saved. Students can now download it.",
      errorHint:
        "The file was not uploaded. Check the size (max 10 MB) and your connection, then try again.",
      action: async () => {
        const body = new FormData();
        body.append("file", file);
        const response = await fetch("/api/school-reference", {
          method: "POST",
          body,
        });
        if (!response.ok) {
          const payload = (await response.json().catch(() => ({}))) as {
            error?: string;
          };
          throw new Error(payload.error ?? "Upload failed.");
        }
        await load();
      },
    });
    if (ok && inputRef.current) inputRef.current.value = "";
  }

  async function remove() {
    const ok = await runAction({
      confirm: {
        title: "Remove the reference file?",
        description:
          "Students will no longer see or download it. You can upload a new one anytime.",
        confirmLabel: "Remove file",
      },
      working: "Removing the reference file...",
      success: "Reference file removed.",
      errorHint:
        "The file was not removed. Check your connection, then try again.",
      action: async () => {
        const response = await fetch("/api/school-reference", {
          method: "DELETE",
        });
        if (!response.ok) throw new Error("Remove failed.");
        await load();
      },
    });
    if (ok) setFile(null);
  }

  return (
    <SectionCard
      title="Reference file"
      description="One shared document (Word or PDF) — e.g. the official practicum handbook. Students can download it."
      contentClassName="p-4"
      className={className}
    >
      {file ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 p-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted">
              <FileText className="h-5 w-5 text-muted-foreground" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {file.name}
              </p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(file.size)} · uploaded{" "}
                {new Date(file.uploadedAt).toLocaleDateString()}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href="/api/school-reference/file" download={file.name}>
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            </Button>
            {canManage && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => inputRef.current?.click()}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Replace
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => void remove()}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remove
                </Button>
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border p-3">
          <p className="text-sm text-muted-foreground">
            {loaded
              ? "No reference file yet."
              : "Checking for a reference file..."}
          </p>
          {canManage && (
            <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()}>
              <Upload className="h-3.5 w-3.5" />
              Upload file
            </Button>
          )}
        </div>
      )}
      {canManage && (
        <Input
          ref={inputRef}
          type="file"
          accept=".doc,.docx,.pdf"
          className="hidden"
          onChange={(event) => {
            const picked = event.target.files?.[0];
            if (picked) void upload(picked);
          }}
        />
      )}
    </SectionCard>
  );
}
