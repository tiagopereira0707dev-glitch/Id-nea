// Configurações → Equipe: who has access, as admin, member or guest of one client.
// Asana-style: tabs by situation, search by name or e-mail, filter by profile.
import { useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, LogOut, Mail, Plus, RotateCcw, Search, UserMinus, X } from "lucide-react";
import { toast } from "sonner";
import { useMe, useStore } from "@/store/useStore";
import { remote } from "@/lib/db";
import { isCloud } from "@/integrations/supabase/client";
import type { Invite, Role, User } from "@/lib/types";
import { cn } from "@/lib/utils";
import { norm } from "@/components/TimerBar";
import { Avatar, Modal } from "@/components/common";

type Tab = "tudo" | "membros" | "convidados" | "convites" | "removidos";
type Row =
  | { kind: "user"; key: string; name: string; email: string; role: Role; user: User }
  | { kind: "invite"; key: string; name: string; email: string; role: Role; invite: Invite };

const ROLE_LABEL: Record<Role, string> = {
  admin: "Administrador",
  membro: "Membro",
  convidado: "Convidado",
};

const situation = (r: Row) =>
  r.kind === "invite" ? "convite" : r.user.active === false ? "removido" : "ativo";

/** Admin: sign an account out of every browser; each use is recorded (who, for whom, when). */
function SessionsModal({ user, onClose }: { user: User | null; onClose: () => void }) {
  const people = useStore((s) => s.people);
  const revokeSessions = useStore((s) => s.revokeSessions);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<{ revoked_by: string | null; created_at: string }[]>([]);
  useEffect(() => {
    if (user && isCloud) void remote.revocations(user.id).then(setLog);
  }, [user]);
  if (!user) return null;
  const confirm = async () => {
    setBusy(true);
    const ok = await revokeSessions(user.id);
    setBusy(false);
    if (ok) {
      toast.success(`Sessões de ${user.name} encerradas.`);
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} title={`Encerrar as sessões de ${user.name}`} width={500}>
      <div className="space-y-4 text-[13.5px]">
        <p className="text-ink-2">
          {user.name.split(" ")[0]} sai da conta em todos os navegadores e aparelhos e precisa
          entrar de novo para continuar. O acesso não é removido. A ação fica registrada com o seu
          nome.
        </p>
        {log.length > 0 && (
          <div className="rounded-lg border border-line bg-raised/50 p-3 text-[12.5px]">
            <div className="label mb-1.5">Últimos encerramentos</div>
            {log.map((l) => (
              <div key={l.created_at} className="text-ink-2">
                {format(parseISO(l.created_at), "dd/MM/yyyy HH:mm")} ·{" "}
                {people.find((p) => p.id === l.revoked_by)?.name ?? "—"}
              </div>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn bg-danger text-white hover:brightness-110"
            disabled={busy}
            onClick={() => void confirm()}
          >
            <LogOut className="h-4 w-4" />
            Encerrar sessões
          </button>
        </div>
      </div>
    </Modal>
  );
}

function RemoveModal({ user, onClose }: { user: User | null; onClose: () => void }) {
  const s = useStore();
  const me = useMe();
  const doneIds = new Set(s.statuses.filter((x) => x.done).map((x) => x.id));
  const open = user
    ? s.tasks.filter((t) => t.assigneeId === user.id && !doneIds.has(t.statusId))
    : [];
  const running = user ? s.entries.some((e) => e.userId === user.id && !e.end) : false;
  const candidates = s.users.filter((u) => u.id !== user?.id);
  const [to, setTo] = useState<string>(() => (candidates.some((u) => u.id === me.id) ? me.id : ""));
  const [busy, setBusy] = useState(false);
  const lastAdmin = user?.role === "admin" && s.users.filter((u) => u.role === "admin").length <= 1;
  if (!user) return null;
  const confirm = async () => {
    setBusy(true);
    const ok = await s.removeUser(user.id, open.length ? to || null : null);
    setBusy(false);
    if (ok) {
      toast.success(`Acesso de ${user.name} removido.`);
      onClose();
    }
  };
  return (
    <Modal open onClose={onClose} title={`Remover o acesso de ${user.name}`} width={520}>
      <div className="space-y-4 text-[13.5px]">
        {lastAdmin ? (
          <p className="flex gap-2 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-danger">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            {user.name} é o único administrador ativo. Defina outro administrador antes de remover
            este acesso.
          </p>
        ) : (
          <>
            <p className="text-ink-2">
              {user.name} perde o acesso <b className="text-ink">na hora</b>, mesmo que esteja com o
              sistema aberto. Tarefas, comentários, anexos e horas registradas continuam disponíveis
              para a equipe.
            </p>
            {open.length > 0 && (
              <div className="space-y-2.5 rounded-lg border border-warn/30 bg-warn/10 p-3">
                <p className="flex gap-2 text-warn">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    {user.name.split(" ")[0]} tem <b>{open.length}</b>{" "}
                    {open.length === 1 ? "tarefa em aberto" : "tarefas em aberto"}.
                  </span>
                </p>
                <ul className="max-h-28 space-y-0.5 overflow-y-auto pl-6 text-[12.5px] text-ink-2">
                  {open.slice(0, 8).map((t) => (
                    <li key={t.id} className="list-disc truncate">
                      {t.name}
                    </li>
                  ))}
                  {open.length > 8 && <li className="text-ink-3">e mais {open.length - 8}…</li>}
                </ul>
                <label className="flex flex-wrap items-center gap-2">
                  <span>Transferir para</span>
                  <select
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    className="input h-8 w-56"
                    aria-label="Transferir tarefas para"
                  >
                    {candidates.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                    <option value="">Deixar sem responsável</option>
                  </select>
                </label>
              </div>
            )}
            {running && (
              <p className="text-[12.5px] text-ink-3">
                O cronômetro em andamento será encerrado agora.
              </p>
            )}
          </>
        )}
        <div className="flex justify-end gap-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            className="btn bg-danger text-white hover:brightness-110"
            disabled={lastAdmin || busy}
            onClick={() => void confirm()}
          >
            <UserMinus className="h-4 w-4" />
            Remover acesso
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function Team() {
  const people = useStore((s) => s.people);
  const invites = useStore((s) => s.invites);
  const clients = useStore((s) => s.clients);
  const me = useMe();
  const { upsertUser, revokeInvite, restoreUser } = useStore.getState();
  const [tab, setTab] = useState<Tab>("tudo");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "">("");
  const [removing, setRemoving] = useState<User | null>(null);
  const [ending, setEnding] = useState<User | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("membro");
  const [clientId, setClientId] = useState("");
  const activeClients = clients.filter((c) => !c.archived);
  const clientName = (id: string | null | undefined) =>
    clients.find((c) => c.id === id)?.name ?? "cliente removido";

  const rows: Row[] = useMemo(
    () => [
      ...people.map((u): Row => ({
        kind: "user",
        key: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        user: u,
      })),
      ...invites.map((i): Row => ({
        kind: "invite",
        key: `inv:${i.email}`,
        name: i.name,
        email: i.email,
        role: i.role,
        invite: i,
      })),
    ],
    [people, invites],
  );
  const inTab = (r: Row, t: Tab) => {
    const sit = situation(r);
    if (t === "tudo") return sit !== "removido";
    if (t === "membros") return sit === "ativo" && r.role !== "convidado";
    if (t === "convidados") return sit === "ativo" && r.role === "convidado";
    if (t === "convites") return sit === "convite";
    return sit === "removido";
  };
  const q = norm(query.trim());
  const visible = rows
    .filter((r) => inTab(r, tab))
    .filter((r) => !roleFilter || r.role === roleFilter)
    .filter((r) => !q || norm(`${r.name} ${r.email}`).includes(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const tabs: [Tab, string][] = [
    ["tudo", "Tudo"],
    ["membros", "Membros"],
    ["convidados", "Convidados"],
    ["convites", "Convite enviado"],
    ["removidos", "Removidos"],
  ];

  const invite = () => {
    const mail = email.trim().toLowerCase();
    if (people.some((u) => u.email.toLowerCase() === mail && u.active !== false)) {
      toast.error("Este e-mail já tem acesso.");
      return;
    }
    if (people.some((u) => u.email.toLowerCase() === mail)) {
      toast.error("Este e-mail foi removido. Use “Restaurar acesso” na aba Removidos.");
      return;
    }
    upsertUser({
      name: name.trim(),
      email: mail,
      role,
      clientId: role === "convidado" ? clientId : null,
    });
    toast.success(`Convite enviado para ${mail}.`);
    setName("");
    setEmail("");
  };

  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h3 className="text-[15px] font-semibold">Equipe e convidados</h3>
        <p className="mt-1 text-[13px] text-ink-3">
          <b>Administrador</b>: gerencia clientes, status, modelos, equipe e corrige horas de
          qualquer dia. <b>Membro</b>: vê todos os clientes, trabalha nas tarefas e edita as
          próprias horas no mesmo dia. <b>Convidado</b>: alguém do cliente que acompanha as entregas
          de um único cliente, sem editar nada.
        </p>
      </div>

      <div className="space-y-3 border-b border-line px-5 pb-3 pt-3">
        <div className="flex gap-1 overflow-x-auto" role="tablist">
          {tabs.map(([k, label]) => {
            const n = rows.filter((r) => inTab(r, k)).length;
            return (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                onClick={() => setTab(k)}
                className={cn(
                  "h-8 whitespace-nowrap rounded-lg px-3 text-[13px] font-medium",
                  tab === k ? "bg-brand/15 text-brand" : "text-ink-3 hover:bg-hover hover:text-ink",
                )}
              >
                {label}
                <span className="ml-1.5 text-[11.5px] opacity-70 tnum">{n}</span>
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Procurar por nome ou e-mail"
              className="input h-9 pl-9"
              aria-label="Procurar por nome ou e-mail"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                className="icon-btn absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2"
                aria-label="Limpar busca"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as Role | "")}
            className="input h-9 w-48"
            aria-label="Filtrar por perfil"
          >
            <option value="">Todos os perfis</option>
            <option value="admin">Administrador</option>
            <option value="membro">Membro</option>
            <option value="convidado">Convidado</option>
          </select>
        </div>
      </div>

      <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_170px_150px_170px] gap-3 border-b border-line bg-raised/50 px-5 py-2 text-[12px] font-medium text-ink-3 md:grid">
        <span>Nome</span>
        <span>E-mail</span>
        <span>Perfil</span>
        <span>Situação</span>
        <span />
      </div>
      {visible.map((r) => {
        const sit = situation(r);
        const isMe = r.kind === "user" && r.user.id === me.id;
        return (
          <div
            key={r.key}
            className="grid grid-cols-1 items-center gap-x-3 gap-y-1.5 border-b border-line px-5 py-3 md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.4fr)_170px_150px_170px]"
          >
            <div className="flex min-w-0 items-center gap-3">
              {r.kind === "user" ? (
                <Avatar user={r.user} size={32} />
              ) : (
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-dashed border-ink-3 text-ink-3">
                  <Mail className="h-4 w-4" />
                </span>
              )}
              <span
                className={cn(
                  "truncate text-[13.5px] font-medium",
                  sit === "removido" && "text-ink-3",
                )}
              >
                {r.name}
                {isMe && <span className="font-normal text-ink-3"> (você)</span>}
              </span>
            </div>
            <span className="truncate text-[13px] text-ink-2">{r.email}</span>
            <div className="min-w-0 text-[13px]">
              {r.kind === "user" && sit === "ativo" && r.role !== "convidado" ? (
                <select
                  value={r.role}
                  disabled={isMe}
                  onChange={(e) => upsertUser({ ...r.user, role: e.target.value as Role })}
                  className="input h-8 w-40"
                  aria-label={`Perfil de ${r.name}`}
                >
                  <option value="admin">Administrador</option>
                  <option value="membro">Membro</option>
                </select>
              ) : (
                <span className="block truncate">
                  {ROLE_LABEL[r.role]}
                  {r.role === "convidado" && (
                    <span className="block truncate text-[12px] text-ink-3">
                      {clientName(r.kind === "user" ? r.user.guestClientId : r.invite.clientId)}
                    </span>
                  )}
                </span>
              )}
            </div>
            <div>
              {sit === "ativo" && (
                <span className="chip h-6 bg-ok/15 text-[12px] text-ok">Ativo</span>
              )}
              {sit === "convite" && (
                <span className="chip h-6 bg-warn/15 text-[12px] text-warn">Convite pendente</span>
              )}
              {sit === "removido" && r.kind === "user" && (
                <span className="text-[12px] text-ink-3">
                  <span className="chip h-6 bg-raised text-[12px] text-ink-3 ring-1 ring-inset ring-line">
                    Removido
                  </span>
                  {r.user.removedAt && (
                    <span className="ml-1.5">
                      em {format(parseISO(r.user.removedAt), "dd/MM/yyyy")}
                    </span>
                  )}
                </span>
              )}
            </div>
            <div className="flex md:justify-end">
              {r.kind === "user" && sit === "ativo" && !isMe && (
                <button
                  className="icon-btn h-8 w-8"
                  onClick={() => setEnding(r.user)}
                  aria-label={`Encerrar as sessões de ${r.name}`}
                  title="Encerrar todas as sessões"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              )}
              {r.kind === "user" && sit === "ativo" && !isMe && (
                <button
                  className="btn-ghost h-8 text-[12.5px] hover:text-danger"
                  onClick={() => setRemoving(r.user)}
                >
                  <UserMinus className="h-3.5 w-3.5" />
                  Remover acesso
                </button>
              )}
              {r.kind === "invite" && (
                <button
                  className="btn-ghost h-8 text-[12.5px]"
                  onClick={() => revokeInvite(r.invite.email)}
                >
                  <X className="h-3.5 w-3.5" />
                  Cancelar convite
                </button>
              )}
              {r.kind === "user" && sit === "removido" && (
                <button
                  className="btn-ghost h-8 text-[12.5px]"
                  onClick={() => restoreUser(r.user.id)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restaurar acesso
                </button>
              )}
            </div>
          </div>
        );
      })}
      {!visible.length && (
        <p className="border-b border-line px-5 py-8 text-center text-[13px] text-ink-3">
          {q || roleFilter ? "Ninguém encontrado com esses filtros." : "Ninguém nesta aba."}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 bg-raised/50 px-5 py-4">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome"
          className="input h-8 max-w-[200px]"
          aria-label="Nome do convidado"
        />
        <input
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="E-mail"
          type="email"
          className="input h-8 max-w-[240px]"
          aria-label="E-mail do convidado"
        />
        <select
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
          className="input h-8 w-40"
          aria-label="Perfil do convite"
        >
          <option value="membro">Membro</option>
          <option value="admin">Administrador</option>
          <option value="convidado">Convidado</option>
        </select>
        {role === "convidado" && (
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className="input h-8 w-48"
            aria-label="Cliente do convidado"
          >
            <option value="">Escolha o cliente…</option>
            {activeClients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
        <button
          className="btn-primary ml-auto h-8"
          disabled={!name.trim() || !email.includes("@") || (role === "convidado" && !clientId)}
          onClick={invite}
        >
          <Plus className="h-4 w-4" />
          Convidar
        </button>
      </div>
      <p className="border-t border-line px-5 py-3 text-[12.5px] text-ink-3">
        A pessoa convidada acessa a plataforma, escolhe “Criar meu acesso” e usa este mesmo e-mail.
        Convidados veem só as tarefas, etapas e os arquivos liberados (ícone de olho no anexo) do
        cliente escolhido — sem horas, relatórios, comentários internos ou configurações.
      </p>
      <RemoveModal key={removing?.id ?? "none"} user={removing} onClose={() => setRemoving(null)} />
      <SessionsModal
        key={ending?.id ?? "no-session"}
        user={ending}
        onClose={() => setEnding(null)}
      />
    </div>
  );
}

export function Holidays() {
  const holidays = useStore((s) => s.holidays);
  const { addHoliday, deleteHoliday, addNationalHolidays } = useStore.getState();
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const year = new Date().getFullYear();
  const [shown, setShown] = useState(year);
  const list = holidays.filter((h) => h.date.startsWith(String(shown)));
  const years = [...new Set([year, year + 1, ...holidays.map((h) => Number(h.date.slice(0, 4)))])]
    .filter((y) => y >= year - 1)
    .sort();
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h3 className="text-[15px] font-semibold">Feriados</h3>
        <p className="mt-1 text-[13px] text-ink-3">
          Usados na contagem de dias úteis das tarefas recorrentes (ex.: “2º dia útil do mês”). Dias
          úteis são de segunda a sexta, sem as datas desta lista.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-3">
        {years.map((y) => (
          <button
            key={y}
            onClick={() => setShown(y)}
            className={cn(
              "h-8 rounded-lg px-3 text-[13px] font-medium",
              shown === y ? "bg-brand/15 text-brand" : "text-ink-3 hover:bg-hover hover:text-ink",
            )}
          >
            {y}
          </button>
        ))}
        <button
          className="btn-outline ml-auto h-8 text-[12.5px]"
          onClick={() => {
            const n = addNationalHolidays(shown);
            toast.success(
              n
                ? `${n} feriados nacionais de ${shown} adicionados.`
                : "Os feriados nacionais deste ano já estão na lista.",
            );
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          Feriados nacionais de {shown}
        </button>
      </div>
      {list.map((h) => (
        <div
          key={h.date}
          className="flex items-center gap-3 border-b border-line px-5 py-2.5 text-[13.5px]"
        >
          <span className="w-28 shrink-0 tnum text-ink-2">
            {format(parseISO(h.date), "dd/MM · EEE", { locale: ptBR })}
          </span>
          <span className="min-w-0 flex-1 truncate">{h.name}</span>
          <button
            className="icon-btn h-7 w-7 hover:text-danger"
            onClick={() => deleteHoliday(h.date)}
            aria-label={`Excluir ${h.name}`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      {!list.length && (
        <p className="border-b border-line px-5 py-6 text-center text-[13px] text-ink-3">
          Nenhum feriado cadastrado em {shown}.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3 bg-raised/50 px-5 py-4">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="input h-8 w-44"
          aria-label="Data do feriado"
        />
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Nome (ex.: Aniversário da cidade)"
          className="input h-8 max-w-[300px]"
          aria-label="Nome do feriado"
        />
        <button
          className="btn-primary ml-auto h-8"
          disabled={!date || !name.trim()}
          onClick={() => {
            addHoliday({ date, name: name.trim() });
            setShown(Number(date.slice(0, 4)));
            setDate("");
            setName("");
          }}
        >
          <Plus className="h-4 w-4" />
          Adicionar
        </button>
      </div>
    </div>
  );
}
