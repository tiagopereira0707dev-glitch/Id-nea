import { createFileRoute } from "@tanstack/react-router";
import MyTasks from "@/features/MyTasks";

export const Route = createFileRoute("/minhas-tarefas")({
  head: () => ({ meta: [{ title: "Minhas tarefas · Idônea Workspace" }] }),
  component: MyTasks,
});
