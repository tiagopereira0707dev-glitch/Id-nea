import { createFileRoute } from "@tanstack/react-router";
import Profile, { type ProfileTab } from "@/features/Profile";

const TABS: ProfileTab[] = ["perfil", "notificacoes", "seguranca", "chatgpt"];

export const Route = createFileRoute("/perfil")({
  head: () => ({ meta: [{ title: "Meu perfil · Idônea Workspace" }] }),
  validateSearch: (search: Record<string, unknown>): { aba?: ProfileTab } => {
    const aba = search["aba"];
    return TABS.includes(aba as ProfileTab) ? { aba: aba as ProfileTab } : {};
  },
  component: ProfileRoute,
});

function ProfileRoute() {
  const { aba } = Route.useSearch();
  return <Profile tab={aba ?? "perfil"} />;
}
