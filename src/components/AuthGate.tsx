import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Toaster } from "sonner";
import { LogOut, RefreshCw } from "lucide-react";
import { isCloud, supabase } from "@/integrations/supabase/client";
import { reloadAll, startSync } from "@/lib/sync";
import { useStore } from "@/store/useStore";
import Login, { AuthShell, ResetPassword } from "@/features/Login";
import { Layout } from "./Layout";
import { Splash } from "./common";

type Phase = "loading" | "ready" | "no-profile" | "error";

/** "iat" claim of the access token (seconds) */
function tokenIssuedAt(token: string): number | null {
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/")),
    ) as {
      iat?: number;
    };
    return payload.iat ?? null;
  } catch {
    return null;
  }
}

function CloudApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovering, setRecovering] = useState(false);
  const [phase, setPhase] = useState<Phase>("loading");
  const [attempt, setAttempt] = useState(0);
  const userId = session?.user.id;
  const [notice, setNotice] = useState<string | null>(null);
  // "encerrar todas as sessões" (here or by an admin) arrives in real time: sign this browser out
  const revokedAt = useStore((s) => s.people.find((u) => u.id === userId)?.sessionsRevokedAt);
  useEffect(() => {
    if (!session || !revokedAt) return;
    const iat = tokenIssuedAt(session.access_token);
    if (iat && iat < Math.floor(Date.parse(revokedAt) / 1000)) {
      setNotice("Sua sessão foi encerrada. Entre novamente para continuar.");
      void supabase?.auth.signOut({ scope: "local" });
    }
  }, [session, revokedAt]);
  // an admin can remove the access while the app is open: the profile change arrives in real time
  const removed = useStore((s) => {
    const me = s.people.find((u) => u.id === userId);
    return !!me && me.active === false;
  });

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === "PASSWORD_RECOVERY") setRecovering(true);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!userId) return;
    let stop: (() => void) | undefined;
    let cancelled = false;
    setPhase("loading");
    reloadAll(userId)
      .then(() => {
        if (cancelled) return;
        const hasProfile = useStore
          .getState()
          .people.some((u) => u.id === userId && u.active !== false);
        setPhase(hasProfile ? "ready" : "no-profile");
        if (hasProfile) stop = startSync(userId);
      })
      .catch((e: unknown) => {
        console.error(e);
        if (!cancelled) setPhase("error");
      });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [userId, attempt]);

  const signOut = () => void supabase?.auth.signOut();

  if (session === undefined) return <Splash />;
  if (recovering) return <ResetPassword onDone={() => setRecovering(false)} />;
  if (!session) return <Login notice={notice} />;
  if (phase === "loading") return <Splash />;
  if (phase === "ready" && removed) {
    return (
      <AuthShell
        title="Acesso removido"
        subtitle="Um administrador removeu o seu acesso a esta área de trabalho. Se foi um engano, fale com a equipe da Idônea."
      >
        <button className="btn-outline" onClick={signOut}>
          <LogOut className="h-4 w-4" />
          Sair
        </button>
      </AuthShell>
    );
  }
  if (phase !== "ready") {
    return (
      <AuthShell
        title={phase === "error" ? "Não foi possível carregar" : "Acesso desativado"}
        subtitle={
          phase === "error"
            ? "Verifique sua conexão e tente novamente."
            : "Sua conta não está ativa nesta área de trabalho. Fale com um administrador."
        }
      >
        <div className="flex gap-2">
          {phase === "error" && (
            <button className="btn-primary" onClick={() => setAttempt((n) => n + 1)}>
              <RefreshCw className="h-4 w-4" />
              Tentar de novo
            </button>
          )}
          <button className="btn-outline" onClick={signOut}>
            <LogOut className="h-4 w-4" />
            Sair
          </button>
        </div>
      </AuthShell>
    );
  }
  return <Layout />;
}

/** Demo mode renders the app directly; with Supabase configured, people sign in first. */
export function AuthGate() {
  const theme = useStore((s) => s.theme);
  return (
    <>
      {isCloud ? <CloudApp /> : <Layout />}
      <Toaster theme={theme} position="bottom-right" richColors closeButton />
    </>
  );
}
