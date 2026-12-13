// «Настройки» (Settings.dc.html): пункт меню в группе «Профиль». Страница — features/settings.
import { coursework } from "../../lib/coursework.ts";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { SlidersHorizontal } from "lucide-react";
import { SettingsPage, SettingsSearch } from "../../features/settings/index.ts";

export const Route = createFileRoute("/_app/settings")({
  validateSearch: SettingsSearch,
  beforeLoad: ({ search }) => {
    if (coursework && (search.tab === "telegram" || search.tab === "my-data")) {
      throw redirect({
        to: "/settings",
        search: { tab: search.tab === "my-data" ? "privacy" : "profile" },
        replace: true,
      });
    }
  },
  staticData: {
    page: "settings",
    nav: { group: "profile", order: 20, section: "settings", icon: SlidersHorizontal },
  },
  component: () => <SettingsPage search={Route.useSearch()} />,
});
