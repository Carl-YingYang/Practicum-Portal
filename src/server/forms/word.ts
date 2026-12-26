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
  type FileChild,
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
    if (block.type === "heading") children.push(heading(block.text ?? "", 2));
    else if (block.type === "rating-table")
      children.push(formRatingTable(block, value));
    else if (block.type === "signature")
      children.push(
        p(
          `${block.caption ?? "Signature over printed name"}: ____________________`,
        ),
      );
    else if (["fill-in", "info-field"].includes(block.type))
      children.push(
        p(
          `${block.label ?? "Field"}: ${typeof value === "string" ? value : ""}`,
        ),
      );
    else if (block.text) children.push(...narrative(block.text));
  }
  return children;
}

