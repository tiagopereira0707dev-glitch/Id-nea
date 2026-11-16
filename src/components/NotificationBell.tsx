// The bell: every notice of the account, newest first, 20 at a time.
// Opening it never marks anything as read; clicking a notice marks only that one.
import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { formatDistanceToNow, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  AtSign,
  Bell,
  CalendarClock,
  MessageSquareDashed,
  Settings2,
  UserPlus,
} from "lucide-react";
import { useMe, useStore } from "@/store/useStore";
import type { Notification, NotificationKind } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Popover } from "./common";

const PAGE = 20;
const BASE_TITLE = "Idônea Workspace";

const ICON: Record<NotificationKind, typeof Bell> = {
  mention: AtSign,
  assignment: UserPlus,
  update: CalendarClock,
  draft: MessageSquareDashed,
};

/** browser tab: "(3) Idônea Workspace" — unread mentions and assignments only */
export function useTabCounter() {
  const me = useMe();
  const count = useStore(
    (s) =>
      s.notifications.filter(
        (n) => n.userId === me?.id && !n.read && (n.kind === "mention" || n.kind === "assignment"),
      ).length,
  );
  useEffect(() => {
    const apply = () => {
      const base = document.title.replace(/^\(\d+\)\s+/, "") || BASE_TITLE;
      const next = count > 0 ? `(${count}) ${base}` : base;
      if (document.title !== next) document.title = next;
    };
    apply();
    // route changes rewrite the title; put the counter back
    const obs = new MutationObserver(apply);
    const el = document.querySelector("title");
    if (el) obs.observe(el, { childList: true, characterData: true, subtree: true });
    return () => obs.disconnect();
  }, [count]);
}

export function NotificationBell() {
  const me = useMe();
  const all = useStore((s) => s.notifications);
  const tasks = useStore((s) => s.tasks);
  const openTask = useStore((s) => s.openTask);
  const markRead = useStore((s) => s.markNotificationRead);
  const markAll = useStore((s) => s.markNotificationsRead);
  const [limit, setLimit] = useState(PAGE);
  const mine = useMemo(
    () =>
      all.filter((n) => n.userId === me.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [all, me.id],
  );
  const unread = mine.filter((n) => !n.read).length;
  const shown = mine.slice(0, limit);

  const go = (n: Notification, close: () => void) => {
    if (!n.read) markRead(n.id);
    close();
    if (!n.taskId || !tasks.some((t) => t.id === n.taskId)) return;
    if (n.kind === "mention") openTask(n.taskId, { commentId: n.commentId ?? undefined });
    else if (n.kind === "draft") openTask(n.taskId, { composer: true });
    else openTask(n.taskId);
  };

  return (
    <Popover
      align="right"
      trigger={
        <button
          className="icon-btn relative"
          aria-label={unread ? `Notificações (${unread} não lidas)` : "Notificações"}
          onClick={() => setLimit(PAGE)}
        >
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      }
    >
      {(close) => (
        <div className="w-[360px]">
          <div className="flex items-center gap-2 border-b border-line px-4 py-3">
            <span className="flex-1 text-[14px] font-semibold">Notificações</span>
            <button
              className="text-[12px] text-brand hover:underline disabled:text-ink-3 disabled:no-underline"
              onClick={markAll}
              disabled={!unread}
            >
              Marcar como lidas
            </button>
            <Link
              to="/perfil"
              search={{ aba: "notificacoes" }}
              onClick={close}
              className="icon-btn h-7 w-7"
              aria-label="Preferências de notificação"
              title="Preferências de notificação"
            >
              <Settings2 className="h-4 w-4" />
            </Link>
          </div>
          <div className="p-1" role="list">
            {!mine.length && <p className="p-4 text-[13px] text-ink-3">Nada por aqui.</p>}
            {shown.map((n) => {
              const Icon = ICON[n.kind] ?? Bell;
              return (
                <div
                  key={n.id}
                  role="listitem"
                  className={cn(
                    "flex w-full gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-hover",
                    !n.read && "bg-brand/[0.06]",
                  )}
                >
                  <button
                    onClick={() => go(n, close)}
                    className="flex min-w-0 flex-1 gap-3 text-left"
                    aria-label={`${n.read ? "" : "Não lida: "}${n.text}`}
                  >
                    <span
                      className={cn(
                        "mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full",
                        n.read ? "bg-raised text-ink-3" : "bg-brand/15 text-brand",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block text-[13px] leading-snug",
                          n.read ? "text-ink-2" : "font-medium text-ink",
                        )}
                      >
                        {n.text}
                      </span>
                      <span className="text-[11.5px] text-ink-3">
                        {formatDistanceToNow(parseISO(n.createdAt), {
                          locale: ptBR,
                          addSuffix: true,
                        })}
                      </span>
                      {n.kind === "draft" && (
                        <span className="mt-1 block text-[12px] font-medium text-brand">
                          Continuar comentário →
                        </span>
                      )}
                    </span>
                  </button>
                  {!n.read && (
                    <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-brand" aria-hidden />
                  )}
                </div>
              );
            })}
            {mine.length > limit && (
              <button
                onClick={() => setLimit((l) => l + PAGE)}
                className="mt-1 w-full rounded-lg py-2 text-[12.5px] font-medium text-brand hover:bg-hover"
              >
                Carregar mais
              </button>
            )}
          </div>
        </div>
      )}
    </Popover>
  );
}
