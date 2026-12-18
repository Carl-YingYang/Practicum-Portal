export function currentAcademicTerm(date = new Date()): string {
  const year = date.getFullYear() - (date.getMonth() < 7 ? 1 : 0);
  return `${year}-${year + 1}`;
}
export function defaultTermDates(
  date = new Date(),
): { termStart: string; termEnd: string } {
  const year = Number(currentAcademicTerm(date).slice(0, 4));
  return { termStart: `${year}-08-01`, termEnd: `${year + 1}-07-31` };
}
/** Derived academic-year range label, e.g. "2025-08-01 — 2026-07-31". */
export function configuredTerm(date = new Date()): string {
  const { termStart, termEnd } = defaultTermDates(date);
  return `${termStart} — ${termEnd}`;
}
