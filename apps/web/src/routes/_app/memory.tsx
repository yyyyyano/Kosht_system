import { createFileRoute } from "@tanstack/react-router";
import { requireFullEdition } from "../../lib/coursework.ts";

export const Route = createFileRoute("/_app/memory")({
  beforeLoad: requireFullEdition,
  staticData: { diplomaOnly: true },
});
