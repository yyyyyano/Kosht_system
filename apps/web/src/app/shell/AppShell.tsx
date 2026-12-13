// Каркас раздела пользователя (DES-15, ARCHITECTURE §10.1): меню — из реестра маршрутов (staticData.nav) под роль
// текущей сессии, поток живых обновлений, выход с очисткой кэша, колокольчик уведомлений в углу (NOTIF-01).
// «Сканировать чек» — в углу каркаса рядом с колокольчиком (RCPT-01, T-028); плавающая кнопка ассистента — на любой
// странице раздела (CHAT-08, T-043): панель справа, на телефоне — страница чата.
import { coursework } from "../../lib/coursework.ts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ActionIcon } from "@mantine/core";
import { Link, Outlet, useRouter, useRouterState } from "@tanstack/react-router";
import { Camera } from "lucide-react";
import { useTranslation } from "react-i18next";
import { FloatingAssistant } from "../../features/assistant/index.ts";
import { NotificationBell } from "../../features/notifications/index.ts";
import { useEventStream } from "../../lib/events.ts";
import { buildNav, isNavActive, splitPhoneNav, type NavItem } from "../../lib/nav.ts";
import { sessionQuery, signOut, type SessionSource } from "../../lib/session.ts";
import {
  AppFrame,
  BottomNav,
  SideNav,
  type NavigateHandler,
  type ShellNavItem,
} from "../../ui/shell/index.ts";

export function useSessionUser(session: SessionSource) {
  return useQuery(sessionQuery(session));
}

export function AppShell() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { session } = router.options.context;
  const { t } = useTranslation("shell");
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { data: user } = useSessionUser(session);
  useEventStream();

  const groups = buildNav(Object.values(router.routesById), user?.role);
  const view = (item: NavItem): ShellNavItem => ({
    key: item.section,
    label: t(coursework && item.section === "budget" ? "nav.monthlyLimits" : `nav.${item.section}`),
    href: item.href,
    icon: item.icon,
    active: isNavActive(item.href, pathname),
  });
  const phone = splitPhoneNav(groups);
  const onNavigate: NavigateHandler = (href, event) => {
    event.preventDefault();
    router.history.push(href);
  };
  const onLogout = () => {
    void signOut(session, queryClient).finally(() => {
      void router.invalidate();
    });
  };

  return (
    <AppFrame
      {...(user
        ? {
            corner: (
              <>
                {!coursework && (
                  <ActionIcon
                    component={Link}
                    to="/documents"
                    variant="default"
                    size={44}
                    radius="xl"
                    aria-label={t("scan")}
                    title={t("scan")}
                  >
                    <Camera size={20} aria-hidden />
                  </ActionIcon>
                )}
                <NotificationBell admin={user.role === "admin"} />
              </>
            ),
          }
        : {})}
      side={
        <SideNav
          sticky
          homeHref="/"
          groups={groups.map((group) => ({
            key: group.group,
            ...(group.group === "main" ? {} : { label: t(`groups.${group.group}`) }),
            items: group.items.map(view),
          }))}
          {...(user ? { user: { name: user.name, email: user.email }, onLogout } : {})}
          onNavigate={onNavigate}
        />
      }
      bottom={
        phone.tabs.length + phone.more.length > 0 && (
          <BottomNav
            tabs={phone.tabs.map(view)}
            more={phone.more.map(view)}
            onNavigate={onNavigate}
          />
        )
      }
    >
      <Outlet />
      {user && <FloatingAssistant />}
    </AppFrame>
  );
}
