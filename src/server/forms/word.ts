import type { FormFieldValue, FormDocument, FormBlock } from "@/lib/types";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  VerticalAlign,
  AlignmentType,
  HeadingLevel,
  PageBreak,
  ImageRun,
  Header,
  Footer,
  BorderStyle,
  type FileChild,
  type ISectionOptions,
} from "docx";
import {
  formBlockVisible,
  isRatingHeading,
  ratingNumber,
  ratingSummary,
} from "@/domain/form-templates";

const p = (
  text: string,
  options: ConstructorParameters<typeof Paragraph>[0] = {},
) =>
  new Paragraph({
    children: [new TextRun(text)],
    ...(typeof options === "object" ? options : {}),
  });
const heading = (text: string, level: 1 | 2 = 1) =>
  p(text, {
    heading: level === 1 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2,
    keepNext: true,
    spacing: { before: 240, after: 120 },
  });




function narrative(body: string, compact = false): (Paragraph | Table)[] {
  const lines = body.split(/\r?\n/);
  const result: (Paragraph | Table)[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) {
      result.push(p("", { spacing: { after: 100 } }));
      continue;
    }
    if (
      line.trim().startsWith("|") &&
      lines[i + 1]?.match(/^\s*\|?\s*:?-{3}/)
    ) {
      const rows: string[][] = [];
      rows.push(
        line
          .split("|")
          .slice(1, -1)
          .map((s) => s.trim()),
      );
      i += 2;
      for (; i < lines.length && lines[i].trim().startsWith("|"); i++)
        rows.push(
          lines[i]
            .split("|")
            .slice(1, -1)
            .map((s) => s.trim()),
        );
      i--;
      result.push(table(rows));
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.+)/);
    if (h) {
      result.push(heading(h[2], 2));
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.+)/);
    const text = bullet?.[1] ?? line;
    result.push(
      new Paragraph({
        children: richRuns(text),
        ...(bullet ? { bullet: { level: 0 } } : {}),
        spacing: { after: 100, ...(compact ? { line: 276 } : {}) },
        keepLines: false,
        alignment: AlignmentType.JUSTIFIED,
      }),
    );
  }
  return result;
}
function richRuns(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map(
    (t) =>
      new TextRun({
        text: t.startsWith("**") ? t.slice(2, -2) : t,
        bold: t.startsWith("**"),
      }),
  );
}

function table(rows: string[][]) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: rows.map(
      (row, index) =>
        new TableRow({
          tableHeader: index === 0,
          children: row.map(
            (text) =>
              new TableCell({
                children: narrative(text),
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
              }),
          ),
        }),
    ),
  });
}
function formRatingTable(block: FormBlock, value: FormFieldValue | undefined) {
  const ratings = typeof value === "object" ? value : {};
  const labels = block.scoreMode
    ? ["Maximum", "Score"]
    : (block.scaleLabels ?? []);
  const columns = labels.length + 1,
    criterionWidth = block.scoreMode
      ? 5200
      : Math.min(5200, Math.max(3000, 8640 - labels.length * 1000)),
    widths = [
      criterionWidth,
      ...labels.map(() =>
        Math.floor((8640 - criterionWidth) / Math.max(1, labels.length)),
      ),
    ];
  const cell = (text: string, index: number, bold = false, span = 1) =>
    new TableCell({
      columnSpan: span,
      width: {
        size: widths.slice(index, index + span).reduce((a, b) => a + b, 0),
        type: WidthType.DXA,
      },
      verticalAlign: VerticalAlign.CENTER,
      margins: { top: 100, bottom: 100, left: 70, right: 70 },
      children: [
        new Paragraph({
          alignment: index === 0 ? AlignmentType.LEFT : AlignmentType.CENTER,
          spacing: { line: 240, after: 40 },
          children: text.split("\n").map(
            (line, i) =>
              new TextRun({
                text: line,
                bold,
                size: bold && index > 0 ? 20 : 24,
                ...(i ? { break: 1 } : {}),
              }),
          ),
        }),
      ],
    });
  const rows = [
    new TableRow({
      tableHeader: true,
      children: ["Criterion", ...labels].map((text, i) =>
        cell(
          i > 0 ? text.replace(/\s*(\(\d+(?:\.\d+)?\))$/, "\n$1") : text,
          i,
          true,
        ),
      ),
    }),
  ];
  for (const criterion of block.criteria ?? []) {
    if (isRatingHeading(criterion))
      rows.push(
        new TableRow({ children: [cell(criterion.label, 0, true, columns)] }),
      );
    else {
      const raw = ratings[criterion.id],
        n = ratingNumber(block, raw);
      const values = block.scoreMode
        ? [criterion.max ?? "", raw ?? ""]
        : labels.map((_, i) => (n === i + 1 ? "✓" : ""));
      rows.push(
        new TableRow({
          children: [criterion.label, ...values].map((text, i) =>
            cell(text, i),
          ),
        }),
      );
    }
  }
  const summary = ratingSummary(block, ratings);
  if (summary)
    rows.push(
      new TableRow({
        children: [
          cell(summary.label, 0, true, columns - 1),
          cell(summary.value, columns - 1, true),
        ],
      }),
    );
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: widths,
    rows,
  });
}
/** C2: one consistent font family for the whole document. */
export function formFont(form: FormDocument): string {
  return form.print?.font === "sans" ? "Arial" : "Times New Roman";
}
export function formFontSizeHalfPoints(form: FormDocument): number {
  const pt = form.print?.size;
  return pt && pt >= 8 && pt <= 18 ? Math.round(pt * 2) : 24;
}

const AL = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
} as const;

/** Question line "Label: answer" shared by all answer-style blocks. */
function qaLine(block: FormBlock, value: FormFieldValue | undefined): FileChild {
  const answer =
    typeof value === "string" ? value : value ? JSON.stringify(value) : "";
  return p(`${block.label ?? block.caption ?? "Field"}: ${answer}`, {
    alignment: AL[block.alignment ?? "left"],
    spacing: { after: 120 },
  });
}

/** Custom table block: header row from `columns`, one row per `rows` entry. */
function formTable(block: FormBlock, value: FormFieldValue | undefined): Table {
  const record = typeof value === "object" && value ? value : {};
  const columns = block.columns ?? [];
  const rows = block.rows ?? [];
  const header = new TableRow({
    tableHeader: true,
    children: [
      new TableCell({ children: [p("")], margins: { top: 80, bottom: 80, left: 100, right: 100 } }),
      ...columns.map(
        (c) =>
          new TableCell({
            children: [p(c, { alignment: AlignmentType.CENTER })],
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
          }),
      ),
    ],
  });
  const body = rows.map(
    (r) =>
      new TableRow({
        children: [
          new TableCell({
            children: [p(r)],
            margins: { top: 80, bottom: 80, left: 100, right: 100 },
          }),
          ...columns.map(
            (c) =>
              new TableCell({
                children: [p(String(record[`${r}|${c}`] ?? ""))],
                margins: { top: 80, bottom: 80, left: 100, right: 100 },
              }),
          ),
        ],
      }),
  );
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [header, ...body],
  });
}

function listParagraphs(block: FormBlock): FileChild[] {
  const items = block.items ?? [];
  const out: FileChild[] = [];
  if (block.text) out.push(heading(block.text, 2));
  for (const item of items) {
    out.push(
      new Paragraph({
        children: [new TextRun(item)],
        ...(block.type === "bulleted-list"
          ? { bullet: { level: 0 } }
          : { numbering: { reference: "fmtnum", level: 0 } }),
        spacing: { after: 80 },
        alignment: AL[block.alignment ?? "left"],
      }),
    );
  }
  return out;
}

function imageChildren(block: FormBlock): FileChild[] {
  const out: FileChild[] = [];
  const dataUrl = block.src ?? "";
  const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(dataUrl);
  if (match) {
    try {
      const buffer = Buffer.from(match[2], "base64");
      out.push(
        new Paragraph({
          alignment: AL[block.alignment ?? "left"],
          children: [
            new ImageRun({
              type: "png",
              data: buffer,
              transformation: { width: 420, height: 260 },
            }),
          ],
        }),
      );
    } catch {
      out.push(p("[Image could not be embedded]"));
    }
  } else {
    out.push(p("[Image placeholder]"));
  }
  if (block.caption) out.push(p(block.caption, { alignment: AL[block.alignment ?? "left"] }));
  return out;
}

/** Header/footer text for every page (C1 header/footer blocks). */
export function formHeaderFooter(form: FormDocument): {
  header?: Header;
  footer?: Footer;
} {
  const headerBlock = form.blocks.find((b) => b.type === "header");
  const footerBlock = form.blocks.find((b) => b.type === "footer");
  return {
    header: headerBlock
      ? new Header({ children: [p(headerBlock.text ?? "")] })
      : undefined,
    footer: footerBlock
      ? new Footer({ children: [p(footerBlock.text ?? "")] })
      : undefined,
  };
}

export function formWordBlocks(
  form: FormDocument,
  values: Record<string, FormFieldValue>,
) {
  const children: FileChild[] = [];
  for (const block of form.blocks) {
    if (!formBlockVisible(block, values)) continue;
    if (
      block.id === form.blocks[0]?.id &&
      block.type === "heading" &&
      block.text?.trim() === form.title.trim()
    )
      continue;
    const value = values[block.id];
    const align = AL[block.alignment ?? "left"];
    switch (block.type) {
      case "header":
      case "footer":
        // Page furniture: rendered in the section header/footer instead.
        continue;
      case "heading":
        children.push(
          p(block.text ?? "", {
            heading:
              (block.level ?? 2) === 1
                ? HeadingLevel.HEADING_1
                : (block.level ?? 2) === 2
                  ? HeadingLevel.HEADING_2
                  : HeadingLevel.HEADING_3,
            alignment: align,
            keepNext: true,
            spacing: { before: 240, after: 120 },
          }),
        );
        break;
      case "paragraph":
        children.push(
          ...narrative(block.text ?? "").map((x) => x),
        );
        break;
      case "instruction":
        children.push(
          new Paragraph({
            children: [new TextRun({ text: block.text ?? "", italics: true })],
            alignment: align,
            spacing: { after: 100 },
          }),
        );
        break;
      case "divider":
        children.push(
          new Paragraph({
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 6, color: "999999" },
            },
            spacing: { after: 160 },
          }),
        );
        break;
      case "rating-table":
        children.push(formRatingTable(block, value));
        break;
      case "signature":
        children.push(
          p(
            `${block.caption ?? "Signature over printed name"}: ____________________`,
            { alignment: align },
          ),
        );
        break;
      case "fill-in":
      case "info-field":
      case "short-answer":
      case "long-answer":
      case "number":
      case "date":
      case "time":
      case "multiple-choice":
      case "checkboxes":
      case "dropdown":
      case "linear-scale":
        children.push(qaLine(block, value));
        break;
      case "table":
        children.push(formTable(block, value));
        break;
      case "bulleted-list":
      case "numbered-list":
        children.push(...listParagraphs(block));
        break;
      case "image":
        children.push(...imageChildren(block));
        break;
      case "page-break":
        children.push(new Paragraph({ children: [new PageBreak()] }));
        break;
      default:
        // Never silently skip a block: unknown/legacy types stay visible.
        children.push(p(`[${block.type}] ${block.text ?? block.label ?? ""}`));
    }
  }
  return children;
}

