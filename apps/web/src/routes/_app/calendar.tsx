import { createFileRoute } from "@tanstack/react-router";
import { requireFullEdition } from "../../lib/coursework.ts";
import { CalendarSearch } from "../../features/calendar/model/search.ts";

export const Route = createFileRoute("/_app/calendar")({
  beforeLoad: requireFullEdition,
  staticData: { diplomaOnly: true },
  validateSearch: CalendarSearch,
});
