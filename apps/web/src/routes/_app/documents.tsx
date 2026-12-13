import { createFileRoute } from "@tanstack/react-router";
import { requireFullEdition } from "../../lib/coursework.ts";
import { DocumentsSearch } from "../../features/documents/model/search.ts";

export const Route = createFileRoute("/_app/documents")({
  beforeLoad: requireFullEdition,
  staticData: { diplomaOnly: true },
  validateSearch: DocumentsSearch,
});
