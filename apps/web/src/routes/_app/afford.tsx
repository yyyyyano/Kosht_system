import { createFileRoute } from "@tanstack/react-router";
import { requireFullEdition } from "../../lib/coursework.ts";
import { AffordSearch } from "../../features/afford/model/search.ts";

export const Route = createFileRoute("/_app/afford")({
  beforeLoad: requireFullEdition,
  staticData: { diplomaOnly: true },
  validateSearch: AffordSearch,
});
