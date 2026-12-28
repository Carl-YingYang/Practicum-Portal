import {
  type ActivityLog,
  type ActivityType,
  type FormBlock,
  type FormBlockType,
} from "@/lib/types";
export function createHelpers(uuid: () => string) {
  function logActivity(
    list: ActivityLog[],
    type: ActivityType,
    message: string,
    actorId: string,
  ): ActivityLog[] {
    return [
      {
        id: uuid(),
        type,
        message,
        actorId,
        timestamp: new Date().toISOString(),
      },
      ...list,
    ].slice(0, 100);
  }
  function genTempPassword(): string {
    return "Tmp-" + uuid().replaceAll("-", "").slice(0, 12);
  }
  /** Default block factory for the form editor's "insert block" toolbar. */
  function buildDefaultBlock(type: FormBlockType, id: string): FormBlock {
    switch (type) {
      case "heading":
        return { id, type, level: 2, text: "New heading" };
      case "paragraph":
        return { id, type, text: "Write something..." };
      case "instruction":
        return { id, type, text: "Instruction text shown in muted italics." };
      case "divider":
        return { id, type };
      case "info-field":
        return { id, type, label: "Label", placeholder: "" };
      case "fill-in":
        return {
          id,
          type,
          label: "Question",
          placeholder: "",
          multiline: true,
        };
      case "rating-table":
        return {
          id,
          type,
          scaleLabels: [
            "Poor (1)",
            "Fair (2)",
            "Good (3)",
            "Very Good (4)",
            "Excellent (5)",
          ],
          criteria: [
            { id: uuid(), label: "Criterion 1" },
            { id: uuid(), label: "Criterion 2" },
          ],
        };
      case "signature":
        return { id, type, caption: "Signature over Printed Name" };
      case "short-answer":
        return { id, type, label: "Question", placeholder: "Short answer" };
      case "long-answer":
        return { id, type, label: "Question", placeholder: "Long answer", multiline: true };
      case "number":
        return { id, type, label: "Number question", placeholder: "0", numeric: true };
      case "date":
        return { id, type, label: "Date" };
      case "time":
        return { id, type, label: "Time" };
      case "multiple-choice":
        return { id, type, label: "Choose one", options: ["Option 1", "Option 2", "Option 3"] };
      case "checkboxes":
        return { id, type, label: "Choose all that apply", options: ["Option 1", "Option 2", "Option 3"] };
      case "dropdown":
        return { id, type, label: "Select from the list", options: ["Option 1", "Option 2", "Option 3"] };
      case "linear-scale":
        return { id, type, label: "Rate from min to max", min: 1, max: 5, step: 1, scaleLabels: ["1", "2", "3", "4", "5"] };
      case "table":
        return { id, type, label: "Table", rows: ["Row 1", "Row 2"], columns: ["Column 1", "Column 2"] };
      case "bulleted-list":
        return { id, type, text: "List title", items: ["First item", "Second item"] };
      case "numbered-list":
        return { id, type, text: "Steps", items: ["First step", "Second step"] };
      case "image":
        return { id, type, caption: "Image description" };
      case "page-break":
        return { id, type };
      case "header":
        return { id, type, text: "Header text" };
      case "footer":
        return { id, type, text: "Footer text" };
      default:
        return { id, type: "paragraph", text: "" };
    }
  }
  return { logActivity, genTempPassword, buildDefaultBlock };
}
