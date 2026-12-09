// Meu perfil: name, photo and job title; notification preferences; password, e-mail and sessions.
import { useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AtSign,
  Bell,
  CalendarClock,
  Camera,
  KeyRound,
  LogOut,
  Mail,
  MessageSquareDashed,
  Trash2,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";
import { useMe, useStore } from "@/store/useStore";
import { isCloud, supabase } from "@/integrations/supabase/client";
import { DEFAULT_PREFS, type NotificationPrefs } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Avatar, Modal, PageHeader } from "@/components/common";
import { ChatGptCard } from "./settings/ChatGpt";

export type ProfileTab = "perfil" | "notificacoes" | "seguranca" | "chatgpt";

function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={cn(
        "relative h-6 w-11 shrink-0 rounded-full transition-colors",
        on ? "bg-brand-strong" : "bg-line",
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all",
          on ? "left-[22px]" : "left-0.5",
        )}
      />
    </button>
  );
}

function ProfileCard() {
  const me = useMe();
  const updateProfile = useStore((s) => s.updateProfile);
  const uploadAvatar = useStore((s) => s.uploadAvatar);
  const [name, setName] = useState(me.name);
  const [title, setTitle] = useState(me.title ?? "");
  const [uploading, setUploading] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [changing, setChanging] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const dirty = name.trim() !== me.name || title.trim() !== (me.title ?? "");

  const changeEmail = async () => {
    const email = newEmail.trim().toLowerCase();
    if (!email.includes("@")) return;
    if (!supabase) {
      toast.info("Disponível com o sistema conectado ao banco de dados.");
      return;
    }
    const { error } = await supabase.auth.updateUser(
      { email },
      { emailRedirectTo: window.location.origin },
    );
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success(`Enviamos um link de confirmação para ${email}.`, {
      description: "O e-mail da conta só muda depois que você confirmar o novo endereço.",
    });
    setChanging(false);
    setNewEmail("");
  };

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-5 border-b border-line px-5 py-5">
        <Avatar user={me} size={72} />
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-outline h-8 text-[12.5px]"
              disabled={uploading}
              onClick={() => file.current?.click()}
            >
              <Camera className="h-3.5 w-3.5" />
              {uploading ? "Enviando…" : me.avatarUrl ? "Trocar foto" : "Adicionar foto"}
            </button>
            {me.avatarUrl && (
              <button
                className="btn-ghost h-8 text-[12.5px]"
                onClick={() => updateProfile({ avatarUrl: null })}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remover foto
              </button>
            )}
          </div>
          <p className="text-[12px] text-ink-3">PNG, JPG ou WebP, até 2 MB.</p>
          <input
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            aria-label="Foto do perfil"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setUploading(true);
              const ok = await uploadAvatar(f);
              setUploading(false);
              if (ok) toast.success("Foto atualizada.");
            }}
          />
        </div>
      </div>
      <div className="grid gap-4 px-5 py-5 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="label">Nome</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="input"
            aria-label="Nome"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="label">Cargo</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex.: Designer, Atendimento…"
            className="input"
            aria-label="Cargo"
          />
        </label>
        <div className="space-y-1.5 sm:col-span-2">
          <span className="label">E-mail</span>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="input flex h-9 max-w-sm items-center text-ink-2"
              aria-label="E-mail atual"
            >
              {me.email}
            </span>
            {!changing && (
              <button className="btn-ghost h-9 text-[12.5px]" onClick={() => setChanging(true)}>
                <Mail className="h-3.5 w-3.5" />
                Alterar e-mail
              </button>
            )}
          </div>
          {changing && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-raised/50 p-3">
              <input
                type="email"
                autoFocus
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="Novo e-mail"
                className="input h-8 max-w-xs"
                aria-label="Novo e-mail"
              />
              <button
                className="btn-primary h-8 text-[12.5px]"
                disabled={!newEmail.includes("@")}
                onClick={() => void changeEmail()}
              >
                Enviar confirmação
              </button>
              <button className="btn-ghost h-8 text-[12.5px]" onClick={() => setChanging(false)}>
                Cancelar
              </button>
              <p className="w-full text-[12px] text-ink-3">
                Enviamos um link para o novo endereço; a troca só vale depois da confirmação.
              </p>
            </div>
          )}
        </div>
      </div>
      <div className="flex justify-end border-t border-line bg-raised/40 px-5 py-3">
        <button
          className="btn-primary h-8"
          disabled={!dirty || !name.trim()}
          onClick={() => {
            updateProfile({ name: name.trim(), title: title.trim() });
            toast.success("Perfil salvo.");
          }}
        >
          Salvar alterações
        </button>
      </div>
    </div>
  );
}

const KINDS: {
  key: keyof NotificationPrefs;
  label: string;
  text: string;
  icon: typeof Bell;
}[] = [
  {
    key: "mentions",
    label: "Menções",
    text: "Quando alguém mencionar você com @ em um comentário publicado. Abre direto no comentário.",
    icon: AtSign,
  },
  {
    key: "assignments",
    label: "Atribuições",
    text: "Quando outra pessoa atribuir a você uma tarefa ou subtarefa.",
    icon: UserPlus,
  },
  {
    key: "updates",
    label: "Atualizações",
    text: "Quando outra pessoa mudar a Data de trabalho, o Prazo máx. ou o status de uma tarefa sua.",
    icon: CalendarClock,
  },
  {
    key: "drafts",
    label: "Rascunhos",
    text: "Lembrete de um comentário que ficou sem enviar por mais de 1 hora.",
    icon: MessageSquareDashed,
  },
];

function NotificationsCard() {
  const me = useMe();
  const prefs = useStore((s) => s.prefsByUser[me.id] ?? DEFAULT_PREFS);
  const setPrefs = useStore((s) => s.setPrefs);
  return (
    <div className="card overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h3 className="text-[15px] font-semibold">Notificações</h3>
        <p className="mt-1 text-[13px] text-ink-3">
          Escolha quais avisos chegam no sino. Comentários sem @ continuam na conversa sem gerar
          aviso, e as suas próprias ações nunca geram avisos para você.
        </p>
      </div>
      {KINDS.map(({ key, label, text, icon: Icon }) => (
        <div
          key={key}
          className="flex items-center gap-4 border-b border-line px-5 py-4 last:border-b-0"
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/10 text-brand">
            <Icon className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-medium">{label}</div>
            <div className="text-[12.5px] text-ink-3">{text}</div>
          </div>
          <Toggle on={prefs[key]} onChange={(v) => setPrefs({ [key]: v })} label={label} />
        </div>
      ))}
      <p className="border-t border-line bg-raised/40 px-5 py-3 text-[12px] text-ink-3">
        A aba do navegador mostra quantas menções e atribuições estão sem ler, por exemplo “(3)
        Idônea Workspace”.
      </p>
    </div>
  );
}

function SecurityCard() {
  const me = useMe();
  const revokeSessions = useStore((s) => s.revokeSessions);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const resetPassword = async () => {
    if (!supabase) {
      toast.info("Disponível com o sistema conectado ao banco de dados.");
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(me.email, {
      redirectTo: window.location.origin,
    });
    if (error) toast.error(error.message);
    else toast.success(`Enviamos para ${me.email} um link para definir uma nova senha.`);
  };
  const endAll = async () => {
    setBusy(true);
    const ok = await revokeSessions(null);
    setBusy(false);
    if (!ok) return;
    setConfirm(false);
    if (isCloud) await supabase?.auth.signOut({ scope: "global" }).catch(() => undefined);
    else
      toast.success(
        "Sessões encerradas (no sistema conectado, todos os navegadores pedem login de novo).",
      );
  };
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-4 border-b border-line px-5 py-4">
        <KeyRound className="h-5 w-5 text-ink-3" />
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-medium">Redefinir senha</div>
          <div className="text-[12.5px] text-ink-3">
            Enviamos para {me.email} um link para você definir uma nova senha.
          </div>
        </div>
        <button className="btn-outline h-8 text-[12.5px]" onClick={() => void resetPassword()}>
          Enviar link
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-4 px-5 py-4">
        <LogOut className="h-5 w-5 text-ink-3" />
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-medium">Encerrar todas as sessões</div>
          <div className="text-[12.5px] text-ink-3">
            Sai da conta em todos os navegadores e aparelhos, inclusive neste.
          </div>
        </div>
        <button
          className="btn h-8 border border-danger/40 text-[12.5px] text-danger hover:bg-danger/10"
          onClick={() => setConfirm(true)}
        >
          Encerrar sessões
        </button>
      </div>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Encerrar todas as sessões?">
        <p className="text-[13.5px] text-ink-2">
          Você sai da conta em todos os lugares, inclusive aqui. Para continuar usando o sistema,
          será preciso entrar de novo com e-mail e senha.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setConfirm(false)}>
            Cancelar
          </button>
          <button
            className="btn bg-danger text-white hover:brightness-110"
            disabled={busy}
            onClick={() => void endAll()}
          >
            <LogOut className="h-4 w-4" />
            Encerrar todas
          </button>
        </div>
      </Modal>
    </div>
  );
}

export default function Profile({ tab }: { tab: ProfileTab }) {
  const me = useMe();
  const navigate = useNavigate();
  const guest = me.role === "convidado";
  const tabs: [ProfileTab, string][] = [
    ["perfil", "Perfil"],
    ...(guest ? [] : ([["notificacoes", "Notificações"]] as [ProfileTab, string][])),
    ["seguranca", "Senha e sessões"],
    ...(guest ? [] : ([["chatgpt", "ChatGPT"]] as [ProfileTab, string][])),
  ];
  const current = guest && (tab === "notificacoes" || tab === "chatgpt") ? "perfil" : tab;
  return (
    <div className="mx-auto max-w-[820px] px-4 py-6 md:px-8 md:py-8">
      <PageHeader title="Meu perfil" subtitle="Suas informações, avisos e acesso" />
      <div className="mb-6 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {tabs.map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={current === k}
            onClick={() => void navigate({ to: "/perfil", search: { aba: k }, replace: true })}
            className={cn(
              "-mb-px h-10 whitespace-nowrap border-b-2 px-4 text-[13.5px] font-medium",
              current === k
                ? "border-brand text-ink"
                : "border-transparent text-ink-3 hover:text-ink",
            )}
          >
            {l}
          </button>
        ))}
      </div>
      {current === "perfil" && <ProfileCard />}
      {current === "notificacoes" && <NotificationsCard />}
      {current === "seguranca" && <SecurityCard />}
      {current === "chatgpt" && <ChatGptCard />}
    </div>
  );
}
