import { createFileRoute } from "@tanstack/react-router";
import Timesheet from "@/features/Timesheet";

export const Route = createFileRoute("/horas")({
  head: () => ({ meta: [{ title: "Controle de horas · Idônea Workspace" }] }),
  component: Timesheet,
});
