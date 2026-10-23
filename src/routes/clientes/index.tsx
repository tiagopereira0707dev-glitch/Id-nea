import { createFileRoute } from "@tanstack/react-router";
import Clients from "@/features/Clients";

export const Route = createFileRoute("/clientes/")({
  head: () => ({ meta: [{ title: "Clientes · Idônea Workspace" }] }),
  component: Clients,
});
