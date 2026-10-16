import { createFileRoute } from "@tanstack/react-router";
import Projects from "@/features/Projects";

export const Route = createFileRoute("/projetos/")({
  head: () => ({ meta: [{ title: "Projetos · Idônea Workspace" }] }),
  component: Projects,
});
