import { createFileRoute } from "@tanstack/react-router";
import { requireFullEdition } from "../../lib/coursework.ts";
import { DeductionsSearch } from "../../features/deductions/model/search.ts";

export const Route = createFileRoute("/_app/deductions")({
  beforeLoad: requireFullEdition,
  staticData: { diplomaOnly: true },
  validateSearch: DeductionsSearch,
});
