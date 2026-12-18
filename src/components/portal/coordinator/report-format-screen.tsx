"use client";
import * as React from "react";
import { useAppStore } from "@/store/use-app-store";
import { flushChanges } from "@/client/portal-client";
import type {
  ReportFormat,
  ReportFormatSection,
  ReportSectionKind,
} from "@/lib/types";
import { defaultReportFormat } from "@/domain/reports/model";
import { PageHeader } from "@/components/portal/layout/page-header";
import { SectionCard } from "@/components/portal/shared/section-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

const SECTION_KINDS: { value: ReportSectionKind; label: string }[] = [
  { value: "narrative", label: "Written narrative" },
  { value: "evidence", label: "Uploaded evidence" },
  { value: "journals", label: "Practicum journals" },
  { value: "attendance", label: "Summary of attendance" },
  { value: "evaluations", label: "Evaluation forms" },
];

function LogoSlot({
  kind,
  label,
}: {
  kind: "header-left" | "header-right";
  label: string;
}) {
  const [preview, setPreview] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const stamp = React.useRef(0);
  const load = React.useCallback(() => {
    const marker = ++stamp.current;
    fetch(`/api/branding?kind=${kind}`)
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (stamp.current !== marker) return;
        setPreview(blob ? URL.createObjectURL(blob) : null);
      })
      .catch(() => setPreview(null));
  }, [kind]);
  React.useEffect(() => {
    load();
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);
  async function upload(file: File) {
    setBusy(true);
    try {
      const body = new FormData();
      body.set("kind", kind);
      body.set("file", file);
      const res = await fetch("/api/branding", { method: "POST", body });
      if (!res.ok) throw new Error((await res.json()).error ?? "Upload failed.");
      toast.success("Logo updated");
      load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed.");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      const res = await fetch(`/api/branding?kind=${kind}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Remove failed.");
      toast.success("Logo removed");
      setPreview(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Remove failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="rounded-lg border border-dashed border-border p-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-2 flex min-h-16 items-center gap-3">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={preview}
            alt={`${label} logo`}
            className="max-h-16 max-w-[45%] object-contain"
          />
        ) : (
          <p className="text-xs text-muted-foreground">No logo uploaded.</p>
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void upload(file);
          }}
        />
        <div className="ml-auto flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ImagePlus className="size-4" />
            )}
            {preview ? "Replace" : "Upload"}
          </Button>
          {preview && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void remove()}
            >
              <Trash2 className="size-4" />
              Remove
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

export function ReportFormatScreen() {
  const reportFormat = useAppStore((s) => s.reportFormat);
  const schoolIdentity = useAppStore((s) => s.schoolIdentity);
  const updateReportFormat = useAppStore((s) => s.updateReportFormat);
  const [draft, setDraft] = React.useState<ReportFormat>(reportFormat);
  const [saving, setSaving] = React.useState(false);
  const [sectionError, setSectionError] = React.useState("");
  React.useEffect(() => {
    setDraft(reportFormat);
  }, [reportFormat]);

  const patch = (next: Partial<ReportFormat>) =>
    setDraft((prev) => ({ ...prev, ...next }));
  const patchCover = (next: Partial<ReportFormat["cover"]>) =>
    setDraft((prev) => ({ ...prev, cover: { ...prev.cover, ...next } }));
  const patchLayout = (next: Partial<ReportFormat["layout"]>) =>
    setDraft((prev) => ({ ...prev, layout: { ...prev.layout, ...next } }));

  function moveSection(index: number, direction: -1 | 1) {
    setDraft((prev) => {
      const sections = [...prev.sections];
      const target = index + direction;
      if (target < 0 || target >= sections.length) return prev;
      [sections[index], sections[target]] = [sections[target], sections[index]];
      return { ...prev, sections: sections.map((s, i) => ({ ...s, order: i })) };
    });
  }
  function updateSection(index: number, next: Partial<ReportFormatSection>) {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.map((s, i) => (i === index ? { ...s, ...next } : s)),
    }));
    setSectionError("");
  }
  function addCustomSection(kind: "narrative" | "evidence") {
    setDraft((prev) => {
      const key = `custom_${Math.random().toString(36).slice(2, 8)}`;
      return {
        ...prev,
        sections: [
          ...prev.sections,
          {
            key,
            title: kind === "narrative" ? "New Section" : "New Attachment",
            kind,
            scope: "student",
            required: false,
            included: true,
            prompt:
              kind === "narrative"
                ? "Describe this section in your own words."
                : "Upload the required document with a caption.",
            order: prev.sections.length,
            custom: true,
          },
        ],
      };
    });
  }
  function deleteSection(index: number) {
    setDraft((prev) => ({
      ...prev,
      sections: prev.sections.filter((_, i) => i !== index),
    }));
  }

  const includedCount = draft.sections.filter((s) => s.included).length;

  async function save() {
    const titles = draft.sections.map((s) => s.title.trim().toLowerCase());
    if (titles.some((t) => !t)) {
      setSectionError("Every section needs a title.");
      toast.error("Every section needs a title.");
      return;
    }
    if (new Set(titles).size !== titles.length) {
      setSectionError("Section titles must be unique.");
      toast.error("Section titles must be unique.");
      return;
    }
    if (includedCount < 3) {
      setSectionError("Include at least three sections.");
      toast.error("Include at least three sections.");
      return;
    }
    setSectionError("");
    setSaving(true);
    try {
      updateReportFormat({
        sections: draft.sections,
        cover: draft.cover,
        layout: draft.layout,
        footerNote: draft.footerNote,
      });
      await flushChanges();
      toast.success("Report format saved", {
        description: "New exports and report drafts use this structure.",
      });
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save the format.",
      );
    } finally {
      setSaving(false);
    }
  }

  function resetToDefaults() {
    const fresh = defaultReportFormat();
    setDraft({
      ...fresh,
      cover: { ...fresh.cover, schoolName: schoolIdentity.name },
    });
    toast.info("Format reset to defaults — press Save to apply.");
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Report Format"
        description="Define the cover, layout and section order for every student's practicum report."
      />

      <SectionCard
        title="Preview"
        description="A live sketch of the Word document header and cover block."
      >
        <div className="overflow-hidden rounded-lg border border-border bg-white text-black dark:bg-slate-50">
          <div className="flex items-center gap-3 border-b-2 border-[#95B3D7] px-4 py-2">
            <HeaderPreviewLogo kind="header-left" />
            <div className="flex-1 text-center">
              <p className="text-xs font-bold">{draft.cover.schoolName || "School name"}</p>
              <p className="text-[11px] font-bold">
                {draft.cover.department || "Department"}
              </p>
            </div>
            <HeaderPreviewLogo kind="header-right" />
          </div>
          <div className="space-y-1 px-4 py-6 text-center">
            <p className="text-sm font-bold">PRACTICUM REPORT</p>
            <p className="text-xs">On</p>
            <p className="text-xs font-semibold">{schoolIdentity.name || "Company name"}</p>
            <p className="text-xs">{draft.cover.schoolAddress || "Company address"}</p>
            <p className="text-[11px]">In Partial Fulfillment of the Requirements for</p>
            <p className="text-xs">Practicum ({draft.cover.term || "required hours"} Hours)</p>
            <p className="text-xs">{draft.cover.degree || "Degree"}</p>
            <p className="text-xs">{draft.cover.schoolName || "School name"}</p>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Cover page"
        description="Printed on the cover of every generated Word report."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label className="mb-1.5 block">School name</Label>
            <Input
              value={draft.cover.schoolName}
              onChange={(e) => patchCover({ schoolName: e.target.value })}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Department line</Label>
            <Input
              value={draft.cover.department}
              onChange={(e) => patchCover({ department: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <Label className="mb-1.5 block">School address</Label>
            <Input
              value={draft.cover.schoolAddress}
              onChange={(e) => patchCover({ schoolAddress: e.target.value })}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Degree / program</Label>
            <Input
              value={draft.cover.degree}
              onChange={(e) => patchCover({ degree: e.target.value })}
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Required hours / term note</Label>
            <Input
              value={draft.cover.term}
              onChange={(e) => patchCover({ term: e.target.value })}
              placeholder="250"
            />
          </div>
          <label className="flex items-center gap-3 text-sm">
            <Switch
              checked={draft.cover.showTableOfContents}
              onCheckedChange={(v) => patchCover({ showTableOfContents: v })}
            />
            Include a Table of Contents
          </label>
          <label className="flex items-center gap-3 text-sm">
            <Switch
              checked={draft.cover.showPageNumbers}
              onCheckedChange={(v) => patchCover({ showPageNumbers: v })}
            />
            Print page numbers
          </label>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <LogoSlot kind="header-left" label="Header logo (left)" />
          <LogoSlot kind="header-right" label="Header logo (right)" />
        </div>
      </SectionCard>

      <SectionCard
        title="Layout"
        description="Paper, typeface and page margins used by the Word export."
      >
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <Label className="mb-1.5 block">Paper</Label>
            <Select
              value={draft.layout.paper}
              onValueChange={(v) => patchLayout({ paper: v as "letter" | "a4" })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="letter">Letter</SelectItem>
                <SelectItem value="a4">A4</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5 block">Font</Label>
            <Select
              value={draft.layout.font}
              onValueChange={(v) =>
                patchLayout({ font: v as "Times New Roman" | "Arial" })
              }
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Times New Roman">Times New Roman</SelectItem>
                <SelectItem value="Arial">Arial</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-1.5 block">Font size (pt)</Label>
            <Input
              type="number"
              min={10}
              max={14}
              value={draft.layout.fontSize}
              onChange={(e) =>
                patchLayout({ fontSize: Number(e.target.value) || 12 })
              }
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Left margin (inches)</Label>
            <Input
              type="number"
              min={0.5}
              max={3}
              step={0.25}
              value={draft.layout.marginLeftIn}
              onChange={(e) =>
                patchLayout({ marginLeftIn: Number(e.target.value) || 1.5 })
              }
            />
          </div>
          <div>
            <Label className="mb-1.5 block">Right margin (inches)</Label>
            <Input
              type="number"
              min={0.5}
              max={3}
              step={0.25}
              value={draft.layout.marginRightIn}
              onChange={(e) =>
                patchLayout({ marginRightIn: Number(e.target.value) || 1 })
              }
            />
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title={`Sections (${draft.sections.length})`}
        description={`Order and content rules per section. ${includedCount} included. Top/bottom margins follow 1 inch; top margin pages use the cover layout.`}
      >
        {sectionError && (
          <p role="alert" className="mb-3 text-sm text-destructive">
            {sectionError}
          </p>
        )}
        <ul className="space-y-3">
          {draft.sections.map((section, index) => (
            <li
              key={`${section.key}-${index}`}
              className="rounded-lg border border-border p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-col">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-1"
                    aria-label={`Move ${section.title} up`}
                    disabled={index === 0}
                    onClick={() => moveSection(index, -1)}
                  >
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-1"
                    aria-label={`Move ${section.title} down`}
                    disabled={index === draft.sections.length - 1}
                    onClick={() => moveSection(index, 1)}
                  >
                    <ArrowDown className="size-4" />
                  </Button>
                </div>
                <Input
                  value={section.title}
                  onChange={(e) => updateSection(index, { title: e.target.value })}
                  className="min-h-11 max-w-xs flex-1"
                  aria-label={`Title for ${section.title}`}
                />
                <Select
                  value={section.kind}
                  onValueChange={(v) =>
                    updateSection(index, { kind: v as ReportSectionKind })
                  }
                >
                  <SelectTrigger className="w-full sm:w-52">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SECTION_KINDS.map((k) => (
                      <SelectItem key={k.value} value={k.value}>
                        {k.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <label className="flex items-center gap-2 text-xs">
                  <Switch
                    checked={section.required}
                    onCheckedChange={(v) => updateSection(index, { required: v })}
                  />
                  Required
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <Switch
                    checked={section.included}
                    onCheckedChange={(v) => updateSection(index, { included: v })}
                  />
                  Included
                </label>
                {section.custom && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="ml-auto text-destructive"
                    onClick={() => deleteSection(index)}
                  >
                    <Trash2 className="size-4" />
                    Delete
                  </Button>
                )}
              </div>
              <Textarea
                value={section.prompt}
                onChange={(e) => updateSection(index, { prompt: e.target.value })}
                rows={2}
                className="mt-2 text-xs"
                placeholder="Instructions shown to the student for this section."
                aria-label={`Instructions for ${section.title}`}
              />
            </li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => addCustomSection("narrative")}
          >
            <Plus className="size-4" />
            Add custom narrative
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => addCustomSection("evidence")}
          >
            <Plus className="size-4" />
            Add custom attachment
          </Button>
        </div>
      </SectionCard>

      <div className="flex flex-wrap items-center gap-2 pb-6">
        <Button onClick={() => void save()} disabled={saving}>
          {saving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          Save format
        </Button>
        <Button variant="outline" onClick={resetToDefaults}>
          <RefreshCw className="size-4" />
          Reset to defaults
        </Button>
      </div>
    </div>
  );
}

function HeaderPreviewLogo({ kind }: { kind: "header-left" | "header-right" }) {
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => {
    let objectUrl: string | null = null;
    fetch(`/api/branding?kind=${kind}`)
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (blob) {
          objectUrl = URL.createObjectURL(blob);
          setUrl(objectUrl);
        }
      })
      .catch(() => setUrl(null));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [kind]);
  if (!url) return <div className="w-10" aria-hidden="true" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="max-h-12 max-w-[15%] object-contain" />
  );
}
