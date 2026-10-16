import { createFileRoute } from "@tanstack/react-router";
import Reports from "@/features/Reports";

export const Route = createFileRoute("/relatorios")({
  head: () => ({ meta: [{ title: "Relatórios · Idônea Workspace" }] }),
  component: Reports,
});
