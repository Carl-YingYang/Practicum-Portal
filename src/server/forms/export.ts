import type { PortalAccount } from "@prisma/client";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  LevelFormat,
} from "docx";
import { formFont, formFontSizeHalfPoints, formHeaderFooter } from "./word";
import { formWordBlocks } from "@/server/forms/word";
import { db } from "@/server/database";
import { decodeSchoolState } from "@/server/persistence/school-state";
import { accountUsers } from "@/lib/prototype";
import { responseForm } from "@/domain/forms/response-form";
import { sampleFormValues } from "@/domain/forms/sample";
import { assignmentAppliesTo } from "@/lib/selectors";
import { HttpError } from "@/server/security";
import { buildFormAutoFillContext, resolveAutoFillForBlock } from "@/lib/selectors";
import type { PortalData } from "@/domain/portal/snapshot";
import { getCompany, getSupervisor } from "@/lib/selectors";
import { canReadSupervisorResponse } from "@/domain/forms/response-access";
/**
 * Match the signed-in account to its profile record the way actorFor does:
 * by profileId AND role (an account's own UUID is random and never a
 * profile id). Returns undefined when there is no matching profile.
 */
export function profileForAccount(
  data: PortalData,
  account: { profileId: string; role: string },
) {
  return accountUsers(data).find(
    (u) =>
      (u.studentId ?? u.supervisorId ?? u.coordinatorId) ===
        account.profileId && u.role === account.role,
  );
}

export async function exportFormWord(
  account: PortalAccount,
  formId: string,
  mode: string,
  submissionId?: string,
) {
  if (!["blank", "sample", "answered"].includes(mode))
    throw new HttpError(400, "Choose blank, sample or answered Word.");
  const accountRow = await db.portalAccount.findUnique({
    where: { id: account.id },
  });
  if (!accountRow || accountRow.status === "disabled")
    throw new HttpError(403, "This account cannot export forms right now.");
  const school = await db.portalSchool.findUnique({
    where: { id: account.schoolId },
  });
  if (!school) throw new HttpError(404, "School not found.");
  const data = decodeSchoolState(school.stateJson);
  // Match the profile the way actorFor does — by profileId AND role. A
  // coordinator who signed up themselves (and every invited account) has a
  // random account UUID that no profile record's own id uses, so matching
  // u.id === accountRow.id used to throw 403 here.
  const profile = profileForAccount(data, accountRow);
  if (!profile)
    throw new HttpError(403, "This account has no profile record.");
  // Submission ownership compares against the ACCOUNT id (that is what the
  // portal service stores as userId), so keep actorFor's id override.
  const actor = { ...profile, id: accountRow.id };
  const sub = submissionId
    ? data.formSubmissions.find(
        (s) => s.id === submissionId && s.formId === formId,
      )
    : undefined;
  if (
    submissionId &&
    (!sub ||
      (actor.role !== "coordinator" &&
        sub.userId !== actor.id &&
        !canReadSupervisorResponse(data, actor, sub)))
  )
    throw new HttpError(404, "Response not available.");
  const live = data.formDocuments.find((f) => f.id === formId);
  const form = sub ? responseForm(live, sub) : live;
  if (!form || form.trashedAt) throw new HttpError(404, "Form not available.");
  // B2: unpublished forms are not downloadable (coordinator review excepted).
  if (live && live.status !== "published" && actor.role !== "coordinator")
    throw new HttpError(403, "This form is not published right now.");
  if (
    actor.role !== "coordinator" &&
    !sub &&
    !(
      form.status === "published" &&
      data.formAssignments.some(
        (a) => a.formId === formId && assignmentAppliesTo(a, actor),
      )
    )
  )
    throw new HttpError(403, "This form is not assigned to you.");
  if (mode === "sample" && actor.role !== "coordinator")
    throw new HttpError(403, "Only coordinators generate format samples.");
  if (mode === "answered" && !sub)
    throw new HttpError(
      400,
      "Save your answers before exporting this response.",
    );
  // Identity the system already knows — blank downloads are pre-filled so
  // only real answers are left blank.
  const identityCtx = buildFormAutoFillContext(identityFor(data, actor));
  const values =
    mode === "sample"
      ? sampleFormValues(form)
      : mode === "answered"
        ? sub!.values
        : Object.fromEntries(
            (form.blocks ?? [])
              .filter(
                (b) =>
                  b.type === "info-field" ||
                  b.type === "fill-in",
              )
              .map((b) => [b.id, resolveAutoFillForBlock(b, identityCtx)])
              .filter(([, v]) => v),
          );
  const bytes = await Packer.toBuffer(
    new Document({
      styles: {
        default: {
          document: {
            run: {
            font: formFont(form),
            size: formFontSizeHalfPoints(form),
            color: "000000",
          },
            paragraph: { spacing: { after: 140 } },
          },
        },
        paragraphStyles: [1, 2].map((level) => ({
          id: `Heading${level}`,
          name: `heading ${level}`,
          basedOn: "Normal",
          next: "Normal",
          run: { font: formFont(form), color: "000000", bold: true },
          paragraph: { keepNext: true },
        })),
      },
      numbering: {
        config: [
          {
            reference: "fmtnum",
            levels: [
              {
                level: 0,
                format: LevelFormat.DECIMAL,
                text: "%1.",
                alignment: "start",
              },
            ],
          },
        ],
      },
      sections: [
        {
          properties: {
            page: {
              size: form.print?.paper === "a4"
                ? { width: 11906, height: 16838 }
                : form.print?.paper === "legal"
                  ? { width: 12240, height: 20160 }
                  : { width: 12240, height: 15840 },
              margin: form.print?.margins === "narrow"
                ? { top: 720, bottom: 720, left: 720, right: 720 }
                : form.print?.margins === "wide"
                  ? { top: 2160, bottom: 2160, left: 2160, right: 2160 }
                  : { top: 1440, bottom: 1440, left: 1440, right: 1440 },
            },
          },
          ...(formHeaderFooter(form).header
            ? { headers: { default: formHeaderFooter(form).header } }
            : {}),
          ...(formHeaderFooter(form).footer
            ? { footers: { default: formHeaderFooter(form).footer } }
            : {}),
          children: [
            new Paragraph({
              children: [
                new TextRun({
                text: form.title,
                bold: true,
                size: formFontSizeHalfPoints(form) + 4,
                font: formFont(form),
              }),
              ],
            }),
            new Paragraph(
              `Version ${form.version} · ${mode === "sample" ? "FICTIONAL SAMPLE — not a submitted response" : mode === "blank" ? "Blank form" : `Response: ${sub!.status}`}`,
            ),
            ...formWordBlocks(form, values),
          ],
        },
      ],
    }),
  );
  return {
    bytes,
    name: `${form.title.replace(/[^\p{L}\p{N} _-]/gu, "_").slice(0, 90)}-v${form.version}-${mode}.docx`,
  };
}

/** The identity fields the signed-in person already gave the school. */
function identityFor(
  data: PortalData,
  actor: { role: string; studentId?: string; supervisorId?: string },
): Parameters<typeof buildFormAutoFillContext>[0] {
  const companies = (data.companies ?? []) as {
    id: string; name: string; address?: string; addressLine?: string;
    barangay?: string; city?: string; province?: string;
  }[];
  const addressOf = (c?: (typeof companies)[number]) =>
    c
      ? [c.address, [c.addressLine, c.barangay, c.city, c.province].filter((p) => p && String(p).trim()).join(", ")]
          .filter(Boolean)
          .join(" · ")
      : undefined;
  if (actor.role === "student" && actor.studentId) {
    const student = (data.students as unknown as Record<string, unknown>[]).find(
      (st) => st.id === actor.studentId,
    ) as
      | {
          name: string; studentNumber: string; course: string; section?: string;
          schoolYear?: string; companyId: string; supervisorId?: string | null;
          requiredHours: number; loggedHours: number;
        }
      | undefined;
    if (!student) return { };
    const company = getCompany(companies as never, student.companyId) as never as
      | { name: string }
      | undefined;
    const supervisor = student.supervisorId
      ? (getSupervisor((data.supervisors ?? []) as never, student.supervisorId) as never as {
          name: string; title?: string;
        } | undefined)
      : undefined;
    return {
      studentName: student.name,
      studentNumber: student.studentNumber,
      course: student.course,
      section: student.section,
      schoolYear: student.schoolYear,
      companyName: company?.name,
      companyAddress: addressOf(company as never),
      supervisorName: supervisor?.name,
      supervisorTitle: supervisor?.title,
      requiredHours: student.requiredHours,
      cumulativeHours: student.loggedHours,
    };
  }
  if (actor.role === "supervisor" && actor.supervisorId) {
    const supervisor = (data.supervisors as unknown as Record<string, unknown>[]).find(
      (sp) => sp.id === actor.supervisorId,
    ) as { name: string; title?: string; companyId: string } | undefined;
    if (!supervisor) return { };
    const company = getCompany(companies as never, supervisor.companyId) as never as
      | { name: string }
      | undefined;
    return {
      supervisorName: supervisor.name,
      supervisorTitle: supervisor.title,
      companyName: company?.name,
      companyAddress: addressOf(company as never),
    };
  }
  return { };
}
