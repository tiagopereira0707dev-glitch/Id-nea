import { useState, type FormEvent } from "react";
import { ArrowLeft, Clock3, KeyRound, LayoutGrid, LogIn, Mail, UserPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { BrandLogo, IdoneaMark } from "@/components/common";
import painelImg from "@/assets/login/painel.webp";
import horasImg from "@/assets/login/horas.webp";

type Mode = "entrar" | "cadastrar" | "esqueci";

const friendly = (message: string) => {
  if (/invalid login credentials/i.test(message)) return "E-mail ou senha incorretos.";
  if (/email not confirmed/i.test(message))
    return "Confirme seu e-mail pelo link que enviamos antes de entrar.";
  // the invite check runs in a database trigger; Supabase Auth reports it generically
  if (/database error saving new user|não foi convidado/i.test(message))
    return "Este e-mail ainda não foi convidado. Peça acesso a um administrador da Idônea.";
  if (/failed to fetch|networkerror|load failed/i.test(message))
    return "Sem conexão com o servidor. Verifique sua internet e tente novamente.";
  if (/already registered/i.test(message)) return "Este e-mail já tem acesso. Use “Entrar”.";
  if (/password should be at least/i.test(message))
    return "A senha precisa ter pelo menos 8 caracteres.";
  return message;
};

function BrandPanel() {
  return (
    <div className="relative hidden overflow-hidden bg-navy p-10 text-white lg:flex lg:flex-col">
      <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-[#1E5EEB]/40 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-[#00AEEF]/25 blur-3xl" />
      <div className="relative flex items-center gap-3">
        <IdoneaMark className="h-10 w-10 text-white" />
        <div className="leading-none">
          <div className="font-display text-[21px] font-bold">Idônea</div>
          <div className="mt-0.5 text-[11px] tracking-wide text-white/60">Workspace</div>
        </div>
      </div>
      <div className="relative mt-10 max-w-md space-y-5">
        <h2 className="font-display text-[30px] font-semibold leading-tight xl:text-[34px]">
          Projetos, prazos e horas da equipe em um só lugar.
        </h2>
        <ul className="space-y-3 text-[14px] text-white/80">
          <li className="flex items-center gap-3">
            <LayoutGrid className="h-4 w-4 text-[#00AEEF]" />
            Clientes, tarefas e etapas com responsáveis
          </li>
          <li className="flex items-center gap-3">
            <Clock3 className="h-4 w-4 text-[#00AEEF]" />
            Cronômetro nativo e relatórios por cliente
          </li>
        </ul>
      </div>
      {/* product screenshots: dashboard behind, time tracking in front */}
      <div
        className="relative -mr-10 mt-10 min-h-[220px] flex-1 [mask-image:linear-gradient(to_bottom,black_70%,transparent)]"
        aria-hidden="true"
      >
        <img
          src={painelImg}
          alt=""
          draggable={false}
          className="absolute left-0 top-0 w-[120%] max-w-none rounded-xl border border-white/15 shadow-2xl shadow-black/40"
        />
        <img
          src={horasImg}
          alt=""
          draggable={false}
          className="absolute left-[22%] top-[30%] w-[72%] max-w-none rounded-lg border border-white/20 shadow-2xl shadow-black/60"
        />
      </div>
      <p className="relative mt-6 text-[12px] text-white/40">
        Idônea Comunicação · acesso restrito à equipe
      </p>
    </div>
  );
}

export function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-[1.05fr_1fr]">
      <BrandPanel />
      <div className="flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-[380px]">
          <div className="mb-8 lg:hidden">
            <BrandLogo />
          </div>
          <h1 className="text-[26px] font-semibold">{title}</h1>
          <p className="mt-1 text-[13.5px] text-ink-2">{subtitle}</p>
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </div>
  );
}

export default function Login({ notice }: { notice?: string | null }) {
  const [mode, setMode] = useState<Mode>("entrar");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const switchTo = (m: Mode) => {
    setMode(m);
    setError(null);
    setInfo(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      if (mode === "entrar") {
        const { error: err } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (err) throw err;
      } else if (mode === "cadastrar") {
        const { data, error: err } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { name: name.trim() }, emailRedirectTo: window.location.origin },
        });
        if (err) throw err;
        if (!data.session) setInfo("Quase lá! Enviamos um link de confirmação para o seu e-mail.");
      } else {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin,
        });
        if (err) throw err;
        setInfo("Se este e-mail tiver acesso, você receberá um link para criar uma nova senha.");
      }
    } catch (err) {
      setError(friendly(err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<Mode, [string, string]> = {
    entrar: ["Entrar", "Use o e-mail e a senha da sua conta Idônea."],
    cadastrar: ["Primeiro acesso", "Crie sua senha com o e-mail em que você foi convidado."],
    esqueci: ["Recuperar senha", "Enviaremos um link para você criar uma nova senha."],
  };

  return (
    // rebuilt on each mode, so a translated page never keeps the previous screen's texts
    <AuthShell key={mode} title={titles[mode][0]} subtitle={titles[mode][1]}>
      {notice && mode === "entrar" && (
        <p className="mb-4 rounded-lg border border-brand/30 bg-brand/10 px-3 py-2.5 text-[13px] text-ink">
          {notice}
        </p>
      )}
      <form onSubmit={submit} className="space-y-4">
        {mode === "cadastrar" && (
          <label className="block space-y-1.5">
            <span className="label">Nome</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoComplete="name"
              className="input h-10"
            />
          </label>
        )}
        <label className="block space-y-1.5">
          <span className="label">E-mail</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            autoFocus
            placeholder="voce@idonea.com.br"
            className="input h-10"
          />
        </label>
        {mode !== "esqueci" && (
          <label className="block space-y-1.5">
            <span className="flex items-center justify-between">
              <span className="label">Senha</span>
              {mode === "entrar" && (
                <button
                  type="button"
                  onClick={() => switchTo("esqueci")}
                  className="text-[12px] text-brand hover:underline"
                >
                  Esqueci a senha
                </button>
              )}
            </span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={8}
              autoComplete={mode === "entrar" ? "current-password" : "new-password"}
              className="input h-10"
            />
          </label>
        )}

        {error && (
          <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-[13px] text-danger">
            {error}
          </p>
        )}
        {info && (
          <p className="rounded-lg border border-ok/30 bg-ok/10 px-3 py-2.5 text-[13px] text-ok">
            {info}
          </p>
        )}

        <button type="submit" disabled={busy} className="btn-primary h-10 w-full">
          {mode === "entrar" && (
            <>
              <LogIn className="h-4 w-4" />
              Entrar
            </>
          )}
          {mode === "cadastrar" && (
            <>
              <UserPlus className="h-4 w-4" />
              Criar acesso
            </>
          )}
          {mode === "esqueci" && (
            <>
              <Mail className="h-4 w-4" />
              Enviar link
            </>
          )}
        </button>
      </form>

      <div className="mt-6 border-t border-line pt-5 text-[13px] text-ink-2">
        {mode === "entrar" ? (
          <p>
            Recebeu um convite?{" "}
            <button
              onClick={() => switchTo("cadastrar")}
              className="font-medium text-brand hover:underline"
            >
              Criar meu acesso
            </button>
          </p>
        ) : (
          <button
            onClick={() => switchTo("entrar")}
            className={cn(
              "inline-flex items-center gap-1.5 font-medium text-brand hover:underline",
            )}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar para entrar
          </button>
        )}
      </div>
    </AuthShell>
  );
}

export function ResetPassword({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (password !== confirm) return setError("As senhas não conferem.");
    setBusy(true);
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) return setError(friendly(err.message));
    onDone();
  };

  return (
    <AuthShell title="Nova senha" subtitle="Escolha uma senha com pelo menos 8 caracteres.">
      <form onSubmit={submit} className="space-y-4">
        <label className="block space-y-1.5">
          <span className="label">Nova senha</span>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            autoFocus
            className="input h-10"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="label">Confirmar senha</span>
          <input
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
            minLength={8}
            autoComplete="new-password"
            className="input h-10"
          />
        </label>
        {error && (
          <p className="rounded-lg border border-danger/30 bg-danger/10 px-3 py-2.5 text-[13px] text-danger">
            {error}
          </p>
        )}
        <button type="submit" disabled={busy} className="btn-primary h-10 w-full">
          <KeyRound className="h-4 w-4" />
          Salvar nova senha
        </button>
      </form>
    </AuthShell>
  );
}
