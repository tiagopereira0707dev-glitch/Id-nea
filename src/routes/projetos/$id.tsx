import { createFileRoute } from "@tanstack/react-router";
import ProjectPage from "@/features/ProjectPage";

export const Route = createFileRoute("/projetos/$id")({
  head: () => ({ meta: [{ title: "Projeto · Idônea Workspace" }] }),
  component: ProjectRoute,
});

function ProjectRoute() {
  const { id } = Route.useParams();
  return <ProjectPage key={id} id={id} />;
}
