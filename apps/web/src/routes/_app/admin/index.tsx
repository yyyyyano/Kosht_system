// «/admin» — первая вкладка раздела: «Законы».
import { coursework } from "../../../lib/coursework.ts";
import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/_app/admin/")({
  beforeLoad: () => {
    throw redirect({ to: coursework ? "/admin/ai-providers" : "/admin/laws", replace: true });
  },
});
