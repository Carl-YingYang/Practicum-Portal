import { totalMinutes } from "@/domain/attendance/hours";
import type { PortalData } from "@/domain/portal/snapshot";

/** Exact completed minutes; overlapping intervals count once. The one source
 * of truth is domain/attendance/hours.ts. */
export function attendanceMinutes(
  data: PortalData,
  studentId: string,
  endMs = Infinity,
) {
  return totalMinutes(
    data.timeLogs.filter((t) => t.role === "student" && t.userId === studentId),
    { until: endMs },
  );
}
export function durationLabel(minutes: number) {
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
