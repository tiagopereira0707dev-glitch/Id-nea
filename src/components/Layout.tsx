import { useEffect, useRef, useState } from "react";
import { Link, Navigate, Outlet, useLocation, useNavigate } from "@tanstack/react-router";
import {
  BarChart3,
  Bell,
  CheckSquare,
  ChevronDown,
  LogOut,
  Clock3,
  Building2,
  LayoutDashboard,
  Menu,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import { useIsGuest, useMe, useStore } from "@/store/useStore";
import { isCloud, supabase } from "@/integrations/supabase/client";
import { emptyFilters } from "@/lib/seed";
import { taskPath } from "@/lib/tasks";
import { norm } from "./TimerBar";
import { cn } from "@/lib/utils";
import { Avatar, BrandLogo, Popover } from "@/components/common";
import { TimerChip } from "./TimerBar";
import { TaskDrawer } from "./TaskDrawer";
import { TimerFlowDialogs } from "./TimerFlow";
import { NewClientModal } from "./NewClientModal";
import { formatDistanceToNow, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";

const nav = [
  { to: "/", label: "Painel", icon: LayoutDashboard, end: true },
  { to: "/minhas-tarefas", label: "Minhas tarefas", icon: CheckSquare, end: false },
  { to: "/horas", label: "Controle de horas", icon: Clock3, end: false },
  { to: "/relatorios", label: "Relatórios", icon: BarChart3, end: false },
  { to: "/clientes", label: "Clientes", icon: Building2, end: true },
] as const;

function useIsActive() {
  const { pathname } = useLocation();
  return (to: string, end = false) =>
    end ? pathname === to : pathname === to || pathname.startsWith(`${to}/`);
}

/** Saved views (own + shared), like Asana's favourites. */
function Favorites({
  onNavigate,
  isActive,
}: {
  onNavigate?: (() => void) | undefined;
  isActive: (to: string, end?: boolean) => boolean;
}) {
  const me = useMe();
  const views = useStore((s) => s.savedViews);
  const saveView = useStore((s) => s.saveView);
  const navigate = useNavigate();
  const visible = views
    .filter((v) => v.ownerId === me.id || v.shared)
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  const create = () => {
    const id = saveView({
      name: "Nova visão",
      shared: false,
      filters: emptyFilters(),
      groupBy: "none",
      sortBy: "workDate",
    });
    onNavigate?.();
    void navigate({ to: "/visoes/$id", params: { id } });
  };
  return (
    <>
      <div className="mt-6 flex items-center justify-between px-5">
        <span className="label">Favoritos</span>
        <button
          className="icon-btn h-6 w-6"
          onClick={create}
          aria-label="Nova visão filtrada"
          title="Nova visão filtrada"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-1.5 space-y-0.5 px-3">
        {visible.map((v) => (
          <Link
            key={v.id}
            to="/visoes/$id"
            params={{ id: v.id }}
            onClick={onNavigate}
            className={cn(
              "flex h-8 items-center gap-2.5 rounded-lg px-3 text-[13px] transition-colors",
              isActive(`/visoes/${v.id}`)
                ? "bg-hover font-medium text-ink"
                : "text-ink-2 hover:bg-hover hover:text-ink",
            )}
          >
            <Search className="h-3.5 w-3.5 shrink-0 text-ink-3" />
            <span className="truncate">{v.name}</span>
          </Link>
        ))}
        {!visible.length && (
          <p className="px-3 py-1 text-[12px] text-ink-3">Salve filtros como visões.</p>
        )}
      </div>
    </>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const me = useMe();
  const guest = me.role === "convidado";
  // the whole internal team sees every client; a guest sees only the one they were invited to
  const clients = useStore((s) =>
    s.clients
      .filter((c) => !c.archived && (!guest || c.id === me.guestClientId))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  const [newOpen, setNewOpen] = useState(false);
  const isActive = useIsActive();

  const linkCls = (active: boolean) =>
    cn(
      "group flex items-center gap-3 rounded-lg px-3 h-9 text-[13.5px] font-medium transition-colors",
      active
        ? "bg-brand-strong text-white shadow-glow"
        : "text-ink-2 hover:bg-hover hover:text-ink",
    );

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pt-5 pb-4">
        <Link
          to="/"
          onClick={onNavigate}
          aria-label="Ir para o painel"
          className="inline-block rounded-lg"
        >
          <BrandLogo />
        </Link>
      </div>

      {!guest && (
        <nav className="px-3 space-y-0.5">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <Link key={to} to={to} className={linkCls(isActive(to, end))} onClick={onNavigate}>
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </Link>
          ))}
        </nav>
      )}

      {!guest && <Favorites onNavigate={onNavigate} isActive={isActive} />}

      <div className={cn("flex items-center justify-between px-5", guest ? "mt-2" : "mt-6")}>
        <span className="label">{guest ? "Acompanhamento" : "Clientes"}</span>
        {me.role === "admin" && (
          <button
            className="icon-btn h-6 w-6"
            onClick={() => setNewOpen(true)}
            aria-label="Novo cliente"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
      <div className="mt-1.5 flex-1 space-y-0.5 overflow-y-auto px-3 pb-3">
        {clients.map((c) => (
          <Link
            key={c.id}
            to="/clientes/$id"
            params={{ id: c.id }}
            onClick={onNavigate}
            className={cn(
              "flex h-8 items-center gap-2.5 rounded-lg px-3 text-[13px] transition-colors",
              isActive(`/clientes/${c.id}`)
                ? "bg-hover font-medium text-ink"
                : "text-ink-2 hover:bg-hover hover:text-ink",
            )}
          >
            <span className="h-2.5 w-2.5 shrink-0 rounded-[4px]" style={{ background: c.color }} />
            <span className="truncate">{c.name}</span>
          </Link>
        ))}
      </div>

      <div className="border-t border-line p-3 space-y-0.5">
        {me.role === "admin" && (
          <Link
            to="/configuracoes"
            className={linkCls(isActive("/configuracoes"))}
            onClick={onNavigate}
          >
            <Settings className="h-[18px] w-[18px]" />
            Configurações
          </Link>
        )}
        <ThemeToggle />
      </div>
      <NewClientModal open={newOpen} onClose={() => setNewOpen(false)} />
    </div>
  );
}

function ThemeToggle() {
  const theme = useStore((s) => s.theme);
  const setTheme = useStore((s) => s.setTheme);
  const dark = theme === "dark";
  return (
    <button
      onClick={() => setTheme(dark ? "light" : "dark")}
      className="flex w-full items-center gap-3 rounded-lg px-3 h-9 text-[13.5px] font-medium text-ink-2 hover:bg-hover hover:text-ink"
    >
      {dark ? <Moon className="h-[18px] w-[18px]" /> : <Sun className="h-[18px] w-[18px]" />}
      <span className="flex-1 text-left">Modo escuro</span>
      <span
        className={cn(
          "relative h-5 w-9 rounded-full transition-colors",
          dark ? "bg-brand-strong" : "bg-line",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all",
            dark ? "left-[18px]" : "left-0.5",
          )}
        />
      </span>
    </button>
  );
}

function Notifications() {
  const me = useMe();
  const all = useStore((s) => s.notifications);
  const openTask = useStore((s) => s.openTask);
  const markRead = useStore((s) => s.markNotificationsRead);
  const mine = all.filter((n) => n.userId === me.id);
  const unread = mine.filter((n) => !n.read).length;
  return (
    <Popover
      align="right"
      trigger={
        <button className="icon-btn relative" aria-label="Notificações">
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 min-w-4 h-4 px-1 rounded-full bg-danger text-[10px] font-bold text-white grid place-items-center">
              {unread}
            </span>
          )}
        </button>
      }
    >
      {(close) => (
        <div className="w-80">
          <div className="flex items-center justify-between px-4 py-3 border-b border-line">
            <span className="font-semibold text-[14px]">Notificações</span>
            <button className="text-[12px] text-brand hover:underline" onClick={markRead}>
              Marcar como lidas
            </button>
          </div>
          <div className="max-h-80 overflow-y-auto p-1">
            {mine.length === 0 && <p className="p-4 text-ink-3 text-[13px]">Nada por aqui.</p>}
            {mine.map((n) => (
              <button
                key={n.id}
                onClick={() => {
                  if (n.taskId) openTask(n.taskId);
                  close();
                }}
                className="flex w-full gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-hover"
              >
                <span
                  className={cn(
                    "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                    n.read ? "bg-transparent" : "bg-brand",
                  )}
                />
                <span>
                  <span className="block text-[13px] leading-snug">{n.text}</span>
                  <span className="text-[11.5px] text-ink-3">
                    {formatDistanceToNow(parseISO(n.createdAt), { locale: ptBR, addSuffix: true })}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Popover>
  );
}

/** Demo user switcher — lets the client test "administrador" vs "membro" before auth is wired. */
function UserMenu() {
  const me = useMe();
  const users = useStore((s) => s.people.filter((u) => u.active !== false));
  const setCurrentUser = useStore((s) => s.setCurrentUser);
  const navigate = useNavigate();
  return (
    <Popover
      align="right"
      trigger={
        <button className="flex items-center gap-2 rounded-lg pl-1 pr-2 h-9 hover:bg-hover">
          <Avatar user={me} size={28} />
          <span className="hidden lg:block text-left leading-tight">
            <span className="block text-[13px] font-medium">{me.name}</span>
            <span className="block text-[11px] text-ink-3 capitalize">
              {me.role === "admin"
                ? "Administrador"
                : me.role === "convidado"
                  ? "Convidado"
                  : "Membro"}
            </span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-ink-3" />
        </button>
      }
    >
      {(close) =>
        isCloud ? (
          <div className="w-60 p-1">
            <div className="px-3 py-2">
              <div className="truncate text-[13px] font-medium">{me.name}</div>
              <div className="truncate text-[12px] text-ink-3">{me.email}</div>
            </div>
            <button
              onClick={() => {
                close();
                void supabase?.auth.signOut();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] hover:bg-hover"
            >
              <LogOut className="h-4 w-4 text-ink-3" />
              Sair
            </button>
          </div>
        ) : (
          <div className="w-60 p-1">
            <div className="px-3 pt-2 pb-1 label">Entrar como (demo)</div>
            {users.map((u) => (
              <button
                key={u.id}
                onClick={() => {
                  setCurrentUser(u.id);
                  close();
                  if (u.role === "convidado" && u.guestClientId)
                    navigate({ to: "/clientes/$id", params: { id: u.guestClientId } });
                  else navigate({ to: "/" });
                }}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-hover",
                  u.id === me.id && "bg-hover",
                )}
              >
                <Avatar user={u} size={24} />
                <span className="flex-1 text-left text-[13px]">{u.name}</span>
                <span className="text-[11px] text-ink-3">
                  {u.role === "admin" ? "Admin" : u.role === "convidado" ? "Convidado" : "Membro"}
                </span>
              </button>
            ))}
          </div>
        )
      }
    </Popover>
  );
}

type Hit =
  | { kind: "client"; id: string; name: string; color: string }
  | { kind: "task"; id: string; name: string; path: string };

/**
 * Global search. Ctrl+K (⌘K on Mac) focuses it from any screen; ↑/↓ move through the results,
 * Enter opens, Esc closes. Matches part of the name, with or without accents.
 */
function SearchBox() {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const me = useMe();
  const allTasks = useStore((s) => s.tasks);
  const allClients = useStore((s) => s.clients);
  // a guest only ever searches their own client (the database already sends nothing else)
  const scope = me.role === "convidado" ? me.guestClientId : null;
  const tasks = scope ? allTasks.filter((t) => t.clientId === scope) : allTasks;
  const clients = scope ? allClients.filter((c) => c.id === scope) : allClients;
  const openTask = useStore((s) => s.openTask);
  const navigate = useNavigate();
  const term = norm(q.trim());
  const hits: Hit[] = term
    ? [
        ...clients
          .filter((c) => !c.archived && norm(c.name).includes(term))
          .slice(0, 3)
          .map((c): Hit => ({ kind: "client", id: c.id, name: c.name, color: c.color })),
        ...tasks
          .filter((t) => norm(`${taskPath(t, tasks, clients)} ${t.tema}`).includes(term))
          .slice(0, 7)
          .map((t): Hit => ({
            kind: "task",
            id: t.id,
            name: t.name,
            path:
              taskPath(t, tasks, clients).split(" · ").slice(1).join(" · ") +
              (t.tema ? ` · ${t.tema}` : ""),
          })),
      ]
    : [];
  const clientOf = (h: Hit) =>
    h.kind === "task"
      ? clients.find((c) => c.id === tasks.find((t) => t.id === h.id)?.clientId)
      : undefined;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => setActive(0), [term]);
  useEffect(() => {
    list.current?.querySelector(`[data-hit="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (h: Hit | undefined) => {
    if (!h) return;
    if (h.kind === "client") void navigate({ to: "/clientes/$id", params: { id: h.id } });
    else openTask(h.id);
    setQ("");
    setOpen(false);
    input.current?.blur();
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      setQ("");
      setOpen(false);
      input.current?.blur();
    } else if (e.key === "ArrowDown" && hits.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % hits.length);
    } else if (e.key === "ArrowUp" && hits.length) {
      e.preventDefault();
      setActive((i) => (i - 1 + hits.length) % hits.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(hits[active]);
    }
  };
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

  return (
    <div className="relative w-full max-w-md">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
      <input
        ref={input}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder="Buscar tarefas, etapas, clientes…"
        className="input bg-surface pl-9 pr-16"
        role="combobox"
        aria-expanded={open && !!term}
        aria-controls="search-results"
        aria-activedescendant={open && hits[active] ? `search-hit-${active}` : undefined}
        aria-label="Buscar (Ctrl+K)"
      />
      {!q && (
        <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-line bg-raised px-1.5 py-0.5 font-sans text-[11px] text-ink-3">
          {isMac ? "⌘K" : "Ctrl K"}
        </kbd>
      )}
      {open && term && (
        <div
          ref={list}
          id="search-results"
          role="listbox"
          onMouseDown={(e) => e.preventDefault()}
          className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-[60vh] overflow-y-auto rounded-xl border border-line bg-raised p-1 shadow-pop"
        >
          {hits.map((h, i) => (
            <button
              key={`${h.kind}-${h.id}`}
              id={`search-hit-${i}`}
              data-hit={i}
              role="option"
              aria-selected={i === active}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(h)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left",
                i === active ? "bg-hover" : "hover:bg-hover",
              )}
            >
              {h.kind === "client" ? (
                <>
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-[4px]"
                    style={{ background: h.color }}
                  />
                  <span className="text-[13px]">{h.name}</span>
                  <span className="ml-auto text-[11px] text-ink-3">Cliente</span>
                </>
              ) : (
                <>
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: clientOf(h)?.color }}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[13px]">{h.name}</span>
                    <span className="truncate text-[11.5px] text-ink-3">{h.path}</span>
                  </span>
                </>
              )}
            </button>
          ))}
          {!hits.length && <p className="px-3 py-2 text-[13px] text-ink-3">Nenhum resultado.</p>}
          {hits.length > 0 && (
            <p className="flex gap-3 border-t border-line px-3 pb-1 pt-2 text-[11px] text-ink-3">
              <span>↑↓ navegar</span>
              <span>Enter abrir</span>
              <span>Esc fechar</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

const SIDEBAR_KEY = "idonea-sidebar-collapsed";

export function Layout() {
  const [mobileNav, setMobileNav] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggleSidebar = () => {
    if (window.matchMedia("(max-width: 767px)").matches) return setMobileNav(true);
    setCollapsed((c) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, c ? "0" : "1");
      } catch {
        /* private mode */
      }
      return !c;
    });
  };
  const { pathname } = useLocation();
  const me = useMe();
  const guest = useIsGuest();
  useEffect(() => useStore.getState().openTask(null), [pathname]);
  if (guest) {
    const home = me.guestClientId ? `/clientes/${me.guestClientId}` : null;
    if (!home) return <GuestWithoutClient />;
    if (pathname !== home)
      return <Navigate to="/clientes/$id" params={{ id: me.guestClientId! }} replace />;
  }
  return (
    <div className="flex h-full">
      <aside
        className={cn(
          "hidden shrink-0 overflow-hidden border-line bg-rail transition-[width] duration-200 md:block",
          collapsed ? "w-0 border-r-0" : "w-[248px] border-r",
        )}
      >
        <div className="h-full w-[248px]">
          <Sidebar />
        </div>
      </aside>
      {mobileNav && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobileNav(false)} />
          <aside className="absolute inset-y-0 left-0 w-[264px] bg-rail border-r border-line animate-slide-in">
            <button
              className="icon-btn absolute right-2 top-4"
              onClick={() => setMobileNav(false)}
              aria-label="Fechar menu"
            >
              <X className="h-4 w-4" />
            </button>
            <Sidebar onNavigate={() => setMobileNav(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative z-30 flex h-16 shrink-0 items-center gap-3 border-b border-line bg-bg/80 backdrop-blur px-4 md:px-6">
          <button
            className="icon-btn"
            onClick={toggleSidebar}
            aria-label={collapsed ? "Mostrar barra lateral" : "Ocultar barra lateral"}
            title={collapsed ? "Mostrar barra lateral" : "Ocultar barra lateral"}
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="hidden sm:block flex-1">
            <SearchBox />
          </div>
          <div className="flex-1 sm:hidden" />
          {pathname !== "/horas" && !guest && <TimerChip />}
          <Notifications />
          <UserMenu />
        </header>
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
      <TaskDrawer />
      <TimerFlowDialogs />
    </div>
  );
}

/** a guest whose client was deleted: nothing to show */
function GuestWithoutClient() {
  return (
    <div className="grid h-full place-items-center p-8 text-center">
      <div className="max-w-sm space-y-3">
        <h1 className="text-[20px] font-semibold">Nenhum cliente disponível</h1>
        <p className="text-[13.5px] text-ink-2">
          Seu acesso de convidado não está ligado a nenhum cliente no momento. Fale com a equipe da
          Idônea.
        </p>
        {isCloud && (
          <button className="btn-outline" onClick={() => void supabase?.auth.signOut()}>
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        )}
      </div>
    </div>
  );
}
