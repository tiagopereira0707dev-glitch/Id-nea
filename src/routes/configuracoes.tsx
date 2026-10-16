import { createFileRoute } from "@tanstack/react-router";
import Settings from "@/features/Settings";

export const Route = createFileRoute("/configuracoes")({
  head: () => ({ meta: [{ title: "Configurações · Idônea Workspace" }] }),
  component: Settings,
});
