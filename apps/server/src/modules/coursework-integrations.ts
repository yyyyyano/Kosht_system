import type { CalendarEntry, CalendarRange } from "@kosht/contract";
import { LocalDate } from "@kosht/kernel";
import type { ScopedDb } from "../platform/db/scoped-db.ts";
import { AppError } from "../platform/errors/app-error.ts";
import { defineModule, type Platform } from "../platform/module/define-module.ts";

// Shared dashboard and admin contracts keep their existing shapes in the coursework edition.
export function createCalendarCompatibility(clock: Platform["clock"]) {
  const homeEvents = async (
    _scope: ScopedDb,
    _days: number,
    _limit: number,
  ): Promise<CalendarEntry[]> => [];
  const range = async (
    _scope: ScopedDb,
    input: { from?: LocalDate | undefined; to?: LocalDate | undefined },
  ): Promise<CalendarRange> => {
    const today = clock.today();
    const from = input.from ?? today;
    const to = input.to ?? LocalDate.addDays(from, 30);
    return { today, from, to, entries: [], totals: { payments: null, income: null } };
  };
  return defineModule({ id: "calendar", facade: { homeEvents, range } });
}

export type CalendarFacade = ReturnType<typeof createCalendarCompatibility>["facade"];

export function createTelegramCompatibility() {
  const admin = {
    linkedUsers: async () => new Set<string>(),
    sendResetLink: async (_userId: string, _link: string, _minutes: number) => false,
    tokenStatus: async () => "unset" as const,
    setToken: async (_token: string | null): Promise<void> => {
      throw new AppError("NOT_FOUND");
    },
  };
  return defineModule({ id: "telegram", facade: { admin } });
}

export type TelegramFacade = ReturnType<typeof createTelegramCompatibility>["facade"];
