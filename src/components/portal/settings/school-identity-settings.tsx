"use client";
import * as React from "react";
import { flushChanges } from "@/client/portal-client";
import { useAppStore } from "@/store/use-app-store";
import { PageHeader } from "@/components/portal/layout/page-header";
import { registerNavigationGuard } from "@/client/navigation-guard";
import { SectionCard } from "@/components/portal/shared/section-card";
import { ReferenceFileCard } from "@/components/portal/shared/reference-file-card";
import { ActionBar } from "@/components/portal/shared/action-bar";
import {
  runQueuedAction,
  useActionRunner,
} from "@/components/portal/shared/action-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import {
  School,
  Upload,
  Palette,
  Check,
  RotateCcw,
  Trash2,
  GraduationCap,
  MapPin,
  AlertCircle,
  Loader2,
  Image as ImageIcon,
  Clock,
  FileText,
  CalendarRange,
  ClipboardCheck,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  SCHOOL_THEME_PRESETS,
  resolveSchoolTheme,
  schoolThemeCssVars,
  isHexColor,
  contrastingText,
} from "@/lib/school-themes";
import { resizeAndCompress, formatBytes } from "@/lib/image-utils";
import {
  ACCENT_HEX,
  type SchoolIdentity,
  type SchoolThemePreset,
} from "@/lib/types";
const LOGO_MAX = 128; // px
const LOGO_MAX_BYTES = 30 * 1024; // 30 KB
// Hero image — wider, larger byte budget (≤ 200KB data URL).
const HERO_MAX_DIM = 1600; // px — wide hero, kept under 1600px on the long edge
const HERO_MAX_BYTES = 200 * 1024; // 200 KB
// Accent color swatches — Facebook-page style warm editorial palette.
const ACCENT_SWATCHES = Object.entries(ACCENT_HEX).map(([value, colors]) => ({
  value,
  label: value[0].toUpperCase() + value.slice(1),
  hex: colors.base,
}));
export function SchoolIdentitySettings() {
  const runAction = useActionRunner();
  const schoolIdentity = useAppStore((s) => s.schoolIdentity);
  const updateSchoolIdentity = useAppStore((s) => s.updateSchoolIdentity);
  const resetSchoolIdentity = useAppStore((s) => s.resetSchoolIdentity);
  // Local draft so changes can be saved/cancelled as a unit.
  const [draft, setDraft] = React.useState<SchoolIdentity>(schoolIdentity);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState<"logo" | "hero" | null>(null);
  const dirty = JSON.stringify(draft) !== JSON.stringify(schoolIdentity);
  React.useEffect(() => {
    setDraft(schoolIdentity);
  }, [schoolIdentity]);
  // Latest draft for the leave-page guard without re-registering it.
  const draftRef = React.useRef(draft);
  draftRef.current = draft;
  const dirtyRef = React.useRef(dirty);
  dirtyRef.current = dirty;
  const set = <K extends keyof SchoolIdentity>(k: K, v: SchoolIdentity[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    setErrors((p) => ({ ...p, [k]: "" }));
  };
  const validate = (source: SchoolIdentity = draft) => {
    const next: Record<string, string> = {};
    if (!source.name.trim()) next.name = "School name is required.";
    if (!source.shortName.trim()) next.shortName = "Short name is required.";
    if (!source.tagline.trim()) next.tagline = "Tagline is required.";
    if (source.themePreset === "custom") {
      const c = source.customColors;
      if (!c || ![c.primary, c.deep, c.light].every(isHexColor)) {
        next.themePreset = "Enter three valid hex colors, for example #003a70.";
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };
  const saveDraft = async (source: SchoolIdentity) => {
    await runQueuedAction(
      runAction,
      {
        working: "Saving the school settings...",
        success: "School identity saved. Students and supervisors will see the new branding.",
        errorHint:
          "The settings were not saved. Check your connection, then try again.",
      },
      () =>
        updateSchoolIdentity({
      name: source.name.trim(),
      shortName: source.shortName.trim(),
      tagline: source.tagline.trim(),
      address: source.address.trim(),
      logoDataUrl: source.logoDataUrl,
      bannerDataUrl: source.bannerDataUrl,
      themePreset: source.themePreset,
      customColors: source.customColors,
      accentColor: source.accentColor,
      heroImage: source.heroImage,
      visibleCards: source.visibleCards,
      journalCadence: source.journalCadence ?? "weekly",
      courses: (source.courses ?? []).map((c) => c.trim()).filter(Boolean),
      sections: (source.sections ?? []).map((c) => c.trim()).filter(Boolean),
      defaultSchoolYear: source.defaultSchoolYear?.trim() ?? "",
      defaultRequiredHours: source.defaultRequiredHours ?? 500,
        }),
    );
  };
  const handleSave = async () => {
    if (!validate()) {
      toast.error("Please fix the highlighted fields.");
      return;
    }
    await saveDraft(draft);
  };
  // Leaving the page never loses complete edits: valid drafts save
  // themselves on navigation, and closing the tab asks for confirmation.
  React.useEffect(() => {
    const unregister = registerNavigationGuard(async () => {
      const source = draftRef.current;
      if (!dirtyRef.current || !validate(source)) return;
      await saveDraft(source);
    });
    const unload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", unload);
    return () => {
      unregister();
      window.removeEventListener("beforeunload", unload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const handleReset = async () => {
    // The open AlertDialog already asked; this is the save step.
    await runQueuedAction(
      runAction,
      {
        working: "Resetting to the Practo default...",
        success: "Reset to Practo default.",
        errorHint:
          "Nothing was reset. Check your connection, then try again.",
      },
      () => resetSchoolIdentity(),
    );
  };
  const handleLogoUpload = async (file: File) => {
    setBusy("logo");
    const out = await runAction({
      working: "Processing your logo...",
      success: "Logo ready.",
      errorHint: "The logo was not changed. Use a smaller image and try again.",
      action: async () => {
        const processed = await resizeAndCompress(file, {
          maxDim: LOGO_MAX,
          quality: 0.92,
          mime: "image/png",
          maxBytes: LOGO_MAX_BYTES,
          square: true,
        });
        set("logoDataUrl", processed.dataUrl);
      },
    });
    if (!out) toast.error("Logo upload failed");
    setBusy(null);
  };
  const handleHeroUpload = async (file: File) => {
    setBusy("hero");
    const out = await runAction({
      working: "Processing your banner image...",
      success: "Banner image ready.",
      errorHint: "The banner was not changed. Use a smaller image and try again.",
      action: async () => {
        const processed = await resizeAndCompress(file, {
          maxDim: HERO_MAX_DIM,
          quality: 0.82,
          mime: "image/jpeg",
          maxBytes: HERO_MAX_BYTES,
        });
        set("heroImage", processed.dataUrl);
      },
    });
    if (!out) toast.error("Hero image upload failed");
    setBusy(null);
  };
  const themeColors = resolveSchoolTheme(draft);
  return (
    <div>
      <PageHeader
        title="School Settings"
        description="Brand every student and supervisor's view with your school's identity and colors."
        breadcrumb="School Settings"
        showBack
      />

      <div className="flex flex-col gap-3 pb-8 lg:grid lg:grid-cols-[1fr_320px] lg:gap-4">
        {/* ============ LIVE PREVIEW (first on mobile, right on desktop) ============ */}
        <div className="order-1 mb-1 lg:order-2 lg:sticky lg:top-4 lg:self-start lg:mb-0">
          <SectionCard
            title="Live Preview"
            description="Unsaved colors preview here. Save to apply across the portal."
            contentClassName="p-3.5"
          >
            <LivePreview identity={draft} />
          </SectionCard>
        </div>

        {/* ============ FORM (second on mobile, left on desktop) ============ */}
        <div className="order-2 space-y-3 lg:order-1">
          {/* ---- Section 1: School profile (identity + logo + banner) ---- */}
          <SectionCard
            title="School profile"
            description="The name, logo and banner every student and supervisor sees."
            contentClassName="p-4"
          >
            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="School Name" required error={errors.name}>
                  <Input
                    value={draft.name}
                    onChange={(e) => set("name", e.target.value)}
                    placeholder="Your institution name"
                    aria-invalid={!!errors.name}
                  />
                </Field>
                <Field
                  label="Short Name"
                  required
                  error={errors.shortName}
                  hint="Abbreviation for the collapsed sidebar."
                >
                  <Input
                    value={draft.shortName}
                    onChange={(e) => set("shortName", e.target.value)}
                    placeholder="ABC"
                    maxLength={8}
                    aria-invalid={!!errors.shortName}
                  />
                </Field>
              </div>
              <Field label="Tagline" required error={errors.tagline}>
                <Input
                  value={draft.tagline}
                  onChange={(e) => set("tagline", e.target.value)}
                  placeholder="Center of Academic Excellence"
                  aria-invalid={!!errors.tagline}
                />
              </Field>
              <Field label="Address" error={errors.address}>
                <Textarea
                  value={draft.address}
                  onChange={(e) => set("address", e.target.value)}
                  placeholder="Your institution address"
                  rows={2}
                />
              </Field>

              {/* Logo — same card so branding lives in one place. */}
              <div className="border-t border-border pt-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Logo
                </p>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted/30">
                    {draft.logoDataUrl ? (
                      <img
                        src={draft.logoDataUrl}
                        alt="School logo preview"
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <GraduationCap className="h-8 w-8 text-muted-foreground/50" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <UploadButton
                      accept="image/png,image/jpeg"
                      onFile={handleLogoUpload}
                      busy={busy === "logo"}
                      label="Upload logo"
                      hint="PNG or JPG, square preferred. Max 5 MB source."
                    />
                    {draft.logoDataUrl && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => set("logoDataUrl", undefined)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove logo
                      </Button>
                    )}
                  </div>
                </div>
              </div>

              {/* Cover banner — the coordinator-assigned image that shows on
                  every student's dashboard cover and profile. */}
              <div className="border-t border-border pt-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Cover banner
                </p>
                <div className="space-y-3">
                  <div className="relative aspect-[21/9] w-full overflow-hidden rounded-lg border border-border bg-muted/30">
                    {draft.heroImage ? (
                      <>
                        <img
                          src={draft.heroImage}
                          alt="Cover banner preview"
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 bg-slate-950/35" />
                        <div className="absolute inset-x-0 bottom-0 p-3 text-white">
                          <p className="text-sm font-bold leading-tight">
                            {draft.name || "School Name"}
                          </p>
                          <p className="text-[11px] text-white/80">
                            {draft.tagline || "Tagline"}
                          </p>
                        </div>
                      </>
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-muted-foreground">
                        <ImageIcon className="h-8 w-8 opacity-40" />
                        <p className="text-xs">
                          No banner yet — a plain brand-color cover is used
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <UploadButton
                      accept="image/png,image/jpeg"
                      onFile={handleHeroUpload}
                      busy={busy === "hero"}
                      label={
                        draft.heroImage ? "Replace banner" : "Upload banner"
                      }
                      hint="PNG or JPG, 21:9 or wider preferred. Compressed to ≤ 200KB."
                    />
                    {draft.heroImage && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => set("heroImage", undefined)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </SectionCard>

          {/* ---- Section 2: Theme ---- */}
          <SectionCard
            title="Theme"
            description="Secondary school colors for actions, navigation and charts. Main surfaces stay white or charcoal."
            contentClassName="p-4"
          >
            <div
              className="school-theme-scope space-y-3"
              style={schoolThemeCssVars(draft) as React.CSSProperties}
            >
              {/* Preset grid — responsive: 1 col on mobile, 2 on sm, 3 on lg.
            Descriptions wrap with line-clamp-2 so they never overflow. */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {SCHOOL_THEME_PRESETS.map((preset) => {
                  const active = draft.themePreset === preset.key;
                  return (
                    <button
                      key={preset.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        set("themePreset", preset.key as SchoolThemePreset)
                      }
                      className={cn(
                        "group relative flex flex-col items-start gap-1.5 rounded-lg border p-2.5 text-left transition-all",
                        active
                          ? "border-primary ring-1 ring-primary/30 bg-primary/5"
                          : "border-border hover:border-border/80 hover:bg-muted/30",
                      )}
                    >
                      {/* Color swatches */}
                      <div className="flex w-full items-center gap-1">
                        <span
                          className="h-5 w-5 rounded ring-1 ring-black/5"
                          style={{ backgroundColor: preset.colors.primary }}
                        />
                        <span
                          className="h-5 w-5 rounded ring-1 ring-black/5"
                          style={{ backgroundColor: preset.colors.deep }}
                        />
                        <span
                          className="h-5 w-5 rounded ring-1 ring-black/5"
                          style={{ backgroundColor: preset.colors.light }}
                        />
                        {active && (
                          <span className="ml-auto flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 w-full">
                        <p className="text-[13px] font-semibold leading-tight text-foreground">
                          {preset.label}
                        </p>
                        <p className="line-clamp-2 break-words text-[11px] leading-snug text-muted-foreground">
                          {preset.description}
                        </p>
                      </div>
                    </button>
                  );
                })}

                {/* Custom option */}
                <button
                  type="button"
                  aria-pressed={draft.themePreset === "custom"}
                  onClick={() => set("themePreset", "custom")}
                  className={cn(
                    "group relative flex flex-col items-start gap-1.5 rounded-lg border p-2.5 text-left transition-all",
                    draft.themePreset === "custom"
                      ? "border-primary ring-1 ring-primary/30 bg-primary/5"
                      : "border-border hover:border-border/80 hover:bg-muted/30",
                  )}
                >
                  <div className="flex w-full items-center gap-1">
                    <Palette className="h-5 w-5 text-muted-foreground" />
                    {draft.themePreset === "custom" && (
                      <span className="ml-auto flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                        <Check className="h-2.5 w-2.5" strokeWidth={3} />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 w-full">
                    <p className="text-[13px] font-semibold leading-tight text-foreground">
                      Custom
                    </p>
                    <p className="line-clamp-2 break-words text-[11px] leading-snug text-muted-foreground">
                      Pick your own colors
                    </p>
                  </div>
                </button>
              </div>

              {errors.themePreset && (
                <p className="flex items-center gap-1 text-xs text-destructive">
                  <AlertCircle className="h-3 w-3" />
                  {errors.themePreset}
                </p>
              )}

              {/* Custom color pickers */}
              {draft.themePreset === "custom" && (
                <div className="grid gap-2.5 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-3">
                  <ColorPicker
                    label="Primary"
                    hint="Actions + active navigation"
                    value={draft.customColors?.primary ?? themeColors.primary}
                    onChange={(v) =>
                      set("customColors", {
                        ...(draft.customColors ?? themeColors),
                        primary: v,
                      })
                    }
                  />
                  <ColorPicker
                    label="Deep"
                    hint="Deep chart color"
                    value={draft.customColors?.deep ?? themeColors.deep}
                    onChange={(v) =>
                      set("customColors", {
                        ...(draft.customColors ?? themeColors),
                        deep: v,
                      })
                    }
                  />
                  <ColorPicker
                    label="Light"
                    hint="Soft selection fills"
                    value={draft.customColors?.light ?? themeColors.light}
                    onChange={(v) =>
                      set("customColors", {
                        ...(draft.customColors ?? themeColors),
                        light: v,
                      })
                    }
                  />
                </div>
              )}
              {/* Accent highlight — same card, one theme decision in one place. */}
              <div className="border-t border-border pt-3">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Accent color
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  {ACCENT_SWATCHES.map((sw) => {
                    const active =
                      (draft.accentColor ?? "terracotta") === sw.value;
                    return (
                      <button
                        key={sw.value}
                        type="button"
                        onClick={() => set("accentColor", sw.value)}
                        aria-pressed={active}
                        aria-label={`${sw.label} accent`}
                        className={cn(
                          "group flex flex-col items-center gap-1.5 rounded-lg border p-2 transition-all",
                          active
                            ? "border-primary ring-1 ring-primary/30 bg-primary/5"
                            : "border-border hover:border-border/80 hover:bg-muted/30",
                        )}
                      >
                        <span
                          className="relative flex h-9 w-9 items-center justify-center rounded-full ring-1 ring-black/5"
                          style={{ backgroundColor: sw.hex }}
                        >
                          {active && (
                            <span className="absolute inset-0 flex items-center justify-center">
                              <Check
                                className="h-4 w-4"
                                style={{ color: contrastingText(sw.hex) }}
                                strokeWidth={3}
                              />
                            </span>
                          )}
                        </span>
                        <span className="text-[11px] font-medium text-foreground">
                          {sw.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  Current:{" "}
                  <span className="font-semibold text-foreground capitalize">
                    {draft.accentColor ?? "terracotta"}
                  </span>
                </p>
              </div>
            </div>
          </SectionCard>

          {/* ---- Section 3: Academic setup ---- */}
          <SectionCard
            title="Academic setup"
            description="Journal reporting, registration lists and the defaults for new students."
            contentClassName="p-4"
          >
            <div className="space-y-5">
              <div>
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Journal frequency
                </p>
                <select
                  id="journal-cadence"
                  aria-label="Journal frequency"
                  className="min-h-11 w-full rounded-lg border border-input bg-background px-3 text-sm sm:max-w-sm"
                  value={draft.journalCadence ?? "weekly"}
                  onChange={(event) =>
                    set(
                      "journalCadence",
                      event.target.value as SchoolIdentity["journalCadence"],
                    )
                  }
                >
                  <option value="weekly">Weekly — Monday to Sunday</option>
                  <option value="twice-weekly">
                    Twice a week — Monday to Wednesday / Thursday to Sunday
                  </option>
                  <option value="daily">Daily</option>
                </select>
                <p className="mt-2 text-xs text-muted-foreground">
                  Periods use Philippine time. Journal hours come from completed
                  attendance.
                </p>
              </div>

              <div className="border-t border-border pt-4">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Registration lists
                </p>
                <div className="space-y-4">
                  <div>
                    <Label htmlFor="courses-list">Courses</Label>
                    <ListEditor
                      id="courses-list"
                      items={draft.courses ?? []}
                      placeholder="e.g. BS Information Technology"
                      onChange={(items) => set("courses", items)}
                      addLabel="Add course"
                    />
                  </div>
                  <div>
                    <Label htmlFor="sections-list">Sections</Label>
                    <ListEditor
                      id="sections-list"
                      items={draft.sections ?? []}
                      placeholder="e.g. BSIT 3-1"
                      onChange={(items) => set("sections", items)}
                      addLabel="Add section"
                    />
                  </div>
                </div>
              </div>

              <div className="border-t border-border pt-4">
                <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                  Defaults for new students
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="default-school-year">
                      School year
                    </Label>
                    <Input
                      id="default-school-year"
                      value={draft.defaultSchoolYear ?? ""}
                      onChange={(event) =>
                        set("defaultSchoolYear", event.target.value)
                      }
                      placeholder="e.g. 2026-2027, 1st Semester"
                      className="mt-2"
                    />
                  </div>
                  <div>
                    <Label htmlFor="default-required-hours">
                      Required practicum hours
                    </Label>
                    <Input
                      id="default-required-hours"
                      type="number"
                      min={1}
                      max={10000}
                      value={draft.defaultRequiredHours ?? 500}
                      onChange={(event) =>
                        set(
                          "defaultRequiredHours",
                          Math.max(1, Number(event.target.value) || 1),
                        )
                      }
                      className="mt-2"
                    />
                  </div>
                </div>
              </div>
            </div>
          </SectionCard>

          {/* ---- Section 4: Student dashboard ---- */}
          <SectionCard
            title="Student dashboard"
            description="Choose which cards students see on their bento dashboard."
            contentClassName="p-4"
          >
            <div className="grid gap-2 sm:grid-cols-2">
              <VisibleCardsToggle
                icon={<Clock className="h-4 w-4 text-primary" />}
                label="Time Clock"
                description="Clock in / out + live timer"
                checked={draft.visibleCards?.timeClock ?? true}
                onChange={(v) =>
                  set("visibleCards", {
                    ...(draft.visibleCards ?? {
                      timeClock: true,
                      draftingRoom: true,
                      timesheet: true,
                      evaluations: true,
                    }),
                    timeClock: v,
                  })
                }
              />
              <VisibleCardsToggle
                icon={<FileText className="h-4 w-4 text-primary" />}
                label="Drafting Room"
                description="Weekly journal drafting"
                checked={draft.visibleCards?.draftingRoom ?? true}
                onChange={(v) =>
                  set("visibleCards", {
                    ...(draft.visibleCards ?? {
                      timeClock: true,
                      draftingRoom: true,
                      timesheet: true,
                      evaluations: true,
                    }),
                    draftingRoom: v,
                  })
                }
              />
              <VisibleCardsToggle
                icon={<CalendarRange className="h-4 w-4 text-primary" />}
                label="Timesheet"
                description="Logged hours breakdown"
                checked={draft.visibleCards?.timesheet ?? true}
                onChange={(v) =>
                  set("visibleCards", {
                    ...(draft.visibleCards ?? {
                      timeClock: true,
                      draftingRoom: true,
                      timesheet: true,
                      evaluations: true,
                    }),
                    timesheet: v,
                  })
                }
              />
              <VisibleCardsToggle
                icon={<ClipboardCheck className="h-4 w-4 text-primary" />}
                label="Evaluations"
                description="Latest supervisor evaluation"
                checked={draft.visibleCards?.evaluations ?? true}
                onChange={(v) =>
                  set("visibleCards", {
                    ...(draft.visibleCards ?? {
                      timeClock: true,
                      draftingRoom: true,
                      timesheet: true,
                      evaluations: true,
                    }),
                    evaluations: v,
                  })
                }
              />
            </div>
          </SectionCard>

          {/* ---- Section 5: Time clock ---- */}
          <SectionCard
            title="Time clock"
            description="Sessions left open are closed automatically at this time (Philippine time). Students can pick a different time when they clock in."
            contentClassName="p-4"
          >
            <div className="max-w-xs">
              <Label htmlFor="auto-out-time">
                Automatic time out (default)
              </Label>
              <Input
                id="auto-out-time"
                type="time"
                value={draft.autoOutTime ?? "20:00"}
                onChange={(event) =>
                  set("autoOutTime", event.target.value || undefined)
                }
                className="mt-2"
              />
              <p className="mt-2 text-xs text-muted-foreground">
                Never later than 16 hours after clock-in. Forgotten sessions
                are closed at the scheduled time, never at &quot;now&quot;.
              </p>
            </div>
          </SectionCard>

          {/* ---- Section 6: Reference file ---- */}
          <ReferenceFileCard canManage />
        </div>
      </div>

      <ActionBar>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="outline"
              className="mr-auto text-destructive hover:text-destructive"
            >
              <RotateCcw className="h-4 w-4" />
              Reset to Practo default
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Reset all branding?</AlertDialogTitle>
              <AlertDialogDescription>
                This clears the school name, logo, and color theme, returning to
                the default look. This cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleReset}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                Reset everything
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <Button
          variant="outline"
          onClick={() => {
            setDraft(schoolIdentity);
            setErrors({});
          }}
          disabled={!dirty}
        >
          Discard changes
        </Button>
        <Button onClick={handleSave} disabled={!dirty}>
          Save changes
        </Button>
      </ActionBar>
    </div>
  );
}
// ============================================================
// Upload button — drag-drop + click, single file
// ============================================================
function UploadButton({
  accept,
  onFile,
  busy,
  label,
  hint,
}: {
  accept: string;
  onFile: (file: File) => void;
  busy: boolean;
  label: string;
  hint?: string;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = React.useState(false);
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  };
  return (
    <div>
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className={cn(
          "flex cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm transition-colors",
          dragOver
            ? "border-primary bg-primary/5"
            : "border-border hover:border-primary/50 hover:bg-muted/30",
        )}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
        ) : (
          <Upload className="h-4 w-4 text-muted-foreground" />
        )}
        <span className="font-medium text-foreground">
          {busy ? "Processing…" : label}
        </span>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onFile(f);
            e.target.value = "";
          }}
        />
      </div>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
// ============================================================
// Color picker — hex input + native color swatch
// ============================================================
function ColorPicker({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
}) {
  return (
    <div>
      <Label className="mb-1.5 text-xs font-semibold">{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-9 shrink-0 cursor-pointer rounded-md border border-border bg-transparent p-0.5"
          aria-label={label}
        />
        <Input
          aria-label={`${label} hex`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="font-mono text-xs"
          maxLength={7}
        />
      </div>
      {hint && <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}
// ============================================================
// Visible cards toggle — icon + label + description + switch
// ============================================================
function VisibleCardsToggle({
  icon,
  label,
  description,
  checked,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border/60 bg-card p-3">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{label}</p>
        <p className="truncate text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
// ============================================================
// Field wrapper
// ============================================================
function Field({
  label,
  required,
  error,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <Label className="mb-1.5">
        {label}
        {required && <span className="text-destructive">*</span>}
      </Label>
      {children}
      {hint && !error && (
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      )}
      {error && (
        <p className="mt-1 flex items-center gap-1 text-xs text-destructive">
          <AlertCircle className="h-3 w-3" />
          {error}
        </p>
      )}
    </div>
  );
}
// ============================================================
// Live preview — brand panel + sidebar mockup
// ============================================================
function LivePreview({ identity }: { identity: SchoolIdentity }) {
  return (
    <div
      data-testid="school-theme-preview"
      className="school-theme-scope space-y-3"
      style={schoolThemeCssVars(identity) as React.CSSProperties}
    >
      <div className="rounded-md border border-border bg-card p-3 text-card-foreground">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
            {identity.logoDataUrl ? (
              <img
                src={identity.logoDataUrl}
                alt=""
                className="h-full w-full object-contain p-0.5"
              />
            ) : (
              <School className="h-4 w-4" />
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-xs font-bold">
              {identity.name || "School Name"}
            </p>
            <p className="truncate text-[10px] text-muted-foreground">
              {identity.tagline || "Tagline"}
            </p>
          </div>
        </div>
        {identity.address && (
          <p className="mt-2 flex items-center gap-1 text-[10px] text-muted-foreground">
            <MapPin className="h-3 w-3" />
            {identity.address}
          </p>
        )}
      </div>
      <div
        data-testid="preview-sidebar"
        className="overflow-hidden rounded-md border border-sidebar-border bg-sidebar text-sidebar-foreground"
      >
        <div className="flex items-center gap-2 border-b border-sidebar-border px-3 py-2 text-xs font-bold">
          <GraduationCap className="h-4 w-4 text-sidebar-primary" />
          {identity.shortName || "School"}
        </div>
        <div className="space-y-1 p-2">
          {["Dashboard", "Students", "Reports"].map((item, i) => (
            <div
              key={item}
              className={cn(
                "flex items-center gap-2 rounded px-2 py-2 text-xs",
                i === 0
                  ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground"
                  : "text-sidebar-foreground/80",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  i === 0 ? "bg-sidebar-primary" : "bg-current",
                )}
              />
              {item}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          tabIndex={-1}
          aria-disabled="true"
          data-testid="preview-primary"
        >
          Primary action
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          tabIndex={-1}
          aria-disabled="true"
        >
          Secondary
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          tabIndex={-1}
          aria-disabled="true"
        >
          Outline
        </Button>
      </div>
      <div className="rounded-md border border-border bg-card p-3">
        <div className="flex items-center justify-between text-xs">
          <span>Practicum progress</span>
          <span className="font-semibold">65%</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
          <div
            data-testid="preview-accent"
            className="h-full w-[65%] rounded-full bg-[var(--brand-accent)]"
          />
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">
          School color: actions and selection. Accent: dashboard highlights.
        </p>
      </div>
    </div>
  );
}

function ListEditor({
  id,
  items,
  placeholder,
  onChange,
  addLabel,
}: {
  id: string;
  items: string[];
  placeholder: string;
  onChange: (items: string[]) => void;
  addLabel: string;
}) {
  const [value, setValue] = React.useState("");
  const add = () => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (items.some((item) => item.toLowerCase() === trimmed.toLowerCase())) {
      setValue("");
      return;
    }
    onChange([...items, trimmed]);
    setValue("");
  };
  return (
    <div className="mt-2">
      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
          placeholder={placeholder}
          className="h-11"
        />
        <Button type="button" variant="outline" className="h-11" onClick={add}>
          {addLabel}
        </Button>
      </div>
      {items.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {items.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 py-1 pl-3 pr-1.5 text-sm"
            >
              {item}
              <button
                type="button"
                aria-label={`Remove ${item}`}
                className="rounded-full p-0.5 hover:bg-destructive/10 hover:text-destructive"
                onClick={() => onChange(items.filter((i) => i !== item))}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {items.length === 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          Nothing added yet — students will see this list as a dropdown.
        </p>
      )}
    </div>
  );
}
