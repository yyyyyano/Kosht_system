import { createFileRoute } from "@tanstack/react-router";
import { requireFullEdition } from "../../lib/coursework.ts";
import { RecurringSearch } from "../../features/recurring/model/search.ts";

export const Route = createFileRoute("/_app/recurring")({
  beforeLoad: requireFullEdition,
  staticData: { diplomaOnly: true },
  validateSearch: RecurringSearch,
});
