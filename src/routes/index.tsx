import { createFileRoute } from "@tanstack/react-router";
import Dashboard from "@/features/Dashboard";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [{ title: "Painel · Idônea Workspace" }] }),
  component: Dashboard,
});
