import type {
  EvaluationCriterion,
  EvaluationSheet,
} from "@/lib/types";

const weighted = (
  id: string,
  label: string,
  max: number,
  group?: string,
): EvaluationCriterion => ({ id, label, max, ...(group ? { group } : {}) });

/** Sheet 1: the weighted On-the-Job Training Performance Evaluation Sheet
 * (criterion weights must total exactly 100). */
export const OJT_PERFORMANCE_SHEET: EvaluationSheet = {
  id: "sheet-ojt-performance",
  title: "On-the-Job Training Performance Evaluation Sheet",
  mode: "weighted",
  freeTextPrompt: "Field training given",
  criteria: [
    weighted("quality", "Quality of Work (thoroughness, accuracy, neatness and effectiveness)", 20),
    weighted("quantity", "Quantity of Work (able to complete work in allotted time)", 20),
    weighted("dependability", "Dependability, Reliability and Resourcefulness (ability to work with minimum amount of supervision)", 15),
    weighted("attendance", "Attendance (regularity and punctuality in office attendance and proper observation of break time periods)", 15),
    weighted("cooperation", "Cooperation (works well with everyone; good team worker)", 10),
    weighted("judgment", "Judgment (sound decisions; ability to identify and evaluate factors)", 10),
    weighted("personality", "Personality (personal grooming and pleasant disposition)", 10),
  ],
};

const scaleItem = (id: string, label: string, group?: string): EvaluationCriterion => ({
  id,
  label,
  max: 5,
  ...(group ? { group } : {}),
});

/** Sheet 2: Performance Evaluation for Practicum Students (1 Poor ... 5 Excellent). */
export const PRACTICUM_STUDENTS_SHEET: EvaluationSheet = {
  id: "sheet-practicum-students",
  title: "Performance Evaluation for Practicum Students",
  mode: "scale",
  scaleLabels: ["1 Poor", "2 Fair", "3 Good", "4 Very Good", "5 Excellent"],
  freeTextPrompt: "Comments / recommendations",
  criteria: [
    scaleItem("quality_accurate", "Accurate and thorough in performing tasks", "1 Quality of Work"),
    scaleItem("quality_presentable", "Work output is presentable and acceptable", "1 Quality of Work"),
    scaleItem("quality_errors", "Detects and corrects errors", "1 Quality of Work"),
    scaleItem("quality_efficient", "Efficient in the use of time and materials", "1 Quality of Work"),
    scaleItem("knowledge_amount", "Shows how much was learned about the job", "2 Job Knowledge"),
    scaleItem("knowledge_function", "Knows the function, requirements and responsibilities of the position", "2 Job Knowledge"),
    scaleItem("quantity_rapidity", "Rapidity of performing assigned tasks", "3 Quantity of Work"),
    scaleItem("quantity_consistency", "Consistency of that rate of work", "3 Quantity of Work"),
    scaleItem("dependability_finish", "Can be depended upon to finish tasks on time and follow instructions", "4 Dependability"),
    scaleItem("dependability_responsibility", "Sense of responsibility", "4 Dependability"),
    scaleItem("dependability_others", "Ability to work with others", "4 Dependability"),
    scaleItem("diligence", "Works hard and concentrates on the work at hand", "5 Diligence"),
    scaleItem("judgment_situations", "Grasps situations and draws correct conclusions", "6 Judgment"),
    scaleItem("judgment_stress", "Judgment can be depended upon even under stress", "6 Judgment"),
    scaleItem("initiative_responsibility", "Assumes responsibilities willingly and voluntarily", "7 Initiative"),
    scaleItem("initiative_resourceful", "Enterprising and resourceful", "7 Initiative"),
    scaleItem("cooperation_harmony", "Willingness and capacity to work harmoniously with superiors and co-workers", "8 Cooperation"),
    scaleItem("relations_inside", "Maintains good public relations within the unit", "9 Human Relations"),
    scaleItem("relations_outside", "Maintains good public relations outside the unit; shows courtesy and respect for others", "9 Human Relations"),
    scaleItem("punctuality_regular", "Regular and punctual in reporting for work", "10 Punctuality and Attendance"),
    scaleItem("punctuality_trivial", "Does not take time out for trivial matters", "10 Punctuality and Attendance"),
    scaleItem("punctuality_breaks", "Observes break periods properly", "10 Punctuality and Attendance"),
    scaleItem("attitude_criticism", "Has a positive attitude toward constructive criticism", "11 Work Attitude"),
    scaleItem("attitude_learning", "Willing to learn", "11 Work Attitude"),
    scaleItem("attitude_stress", "Judgment can be depended upon under stress", "11 Work Attitude"),
    scaleItem("personality_grooming", "Proper grooming", "12 Personality"),
    scaleItem("personality_confidence", "Self-confidence", "12 Personality"),
    scaleItem("personality_stability", "Emotional stability", "12 Personality"),
    scaleItem("values_confidential", "Can be trusted with confidential matters", "13 Personal Values"),
    scaleItem("values_respect", "Respects others and company resources", "13 Personal Values"),
    scaleItem("values_property", "Uses company property judiciously", "13 Personal Values"),
    scaleItem("values_accountable", "Aware of duties and accountability", "13 Personal Values"),
    scaleItem("values_corrections", "Readily accepts corrections and advice", "13 Personal Values"),
  ],
};

export const DEFAULT_EVALUATION_SHEETS: EvaluationSheet[] = [
  OJT_PERFORMANCE_SHEET,
  PRACTICUM_STUDENTS_SHEET,
];

/** Weighted sheets must allocate exactly 100 points; scale items cap at 5. */
export function sheetErrors(sheet: EvaluationSheet): string[] {
  const errors: string[] = [];
  if (!sheet.title.trim()) errors.push("Give every sheet a title.");
  if (!sheet.criteria.length) errors.push("Add at least one criterion.");
  if (sheet.mode === "weighted") {
    const total = sheet.criteria.reduce((sum, c) => sum + c.max, 0);
    if (total !== 100)
      errors.push(
        `${sheet.title}: criterion weights must total exactly 100 points (currently ${total}).`,
      );
    if (sheet.criteria.some((c) => c.max <= 0 || c.max > 100))
      errors.push(`${sheet.title}: weights must be between 1 and 100.`);
  } else if (sheet.criteria.some((c) => c.max !== 5))
    errors.push(`${sheet.title}: scale items are rated 1 to 5.`);
  if (new Set(sheet.criteria.map((c) => c.id)).size !== sheet.criteria.length)
    errors.push(`${sheet.title}: criterion identifiers must be unique.`);
  return errors;
}

/** Total points (weighted) or sum/average (scale) for a filled sheet. */
export function evaluationTotal(
  sheet: EvaluationSheet,
  scores: Record<string, number>,
): { sum: number; average: number; complete: boolean } {
  const values = sheet.criteria.map((c) => {
    const raw = scores[c.id];
    const value = Number.isFinite(raw) ? Number(raw) : 0;
    return sheet.mode === "weighted" ? Math.min(Math.max(value, 0), c.max) : value;
  });
  const sum = values.reduce((a, b) => a + b, 0);
  const complete =
    sheet.criteria.length > 0 &&
    sheet.criteria.every(
      (c) =>
        Number.isFinite(scores[c.id]) &&
        scores[c.id] >= (sheet.mode === "weighted" ? 0 : 1),
    );
  return {
    sum: Math.round(sum * 100) / 100,
    average: sheet.criteria.length
      ? Math.round((sum / sheet.criteria.length) * 100) / 100
      : 0,
    complete,
  };
}
