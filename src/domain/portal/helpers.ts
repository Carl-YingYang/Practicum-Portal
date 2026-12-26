import { type ActivityLog, type ActivityType } from "@/lib/types";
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
  return { logActivity, genTempPassword };
}
