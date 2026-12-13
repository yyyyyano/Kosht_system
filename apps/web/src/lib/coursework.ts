import type { CalendarEntry, UserNotificationKind } from "@kosht/contract";
import { redirect } from "@tanstack/react-router";

export const coursework =
  import.meta.env.MODE !== "test" || import.meta.env["VITE_KOSHT_COURSEWORK"] === "1";

export function requireFullEdition(): void {
  if (coursework) throw redirect({ to: "/home" });
}

export function visibleCalendarEntry(entry: CalendarEntry): boolean {
  return !coursework || entry.origin.kind === "user" || entry.origin.kind === "chat";
}

export function visibleNotification(kind: UserNotificationKind): boolean {
  return !coursework || kind === "limit" || kind === "data-export-ready";
}
