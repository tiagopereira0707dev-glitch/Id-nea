import { createFileRoute } from "@tanstack/react-router";
import SavedViewPage from "@/features/SavedViewPage";

export const Route = createFileRoute("/visoes/$id")({
  head: () => ({ meta: [{ title: "Visão · Idônea Workspace" }] }),
  component: ViewRoute,
});

function ViewRoute() {
  const { id } = Route.useParams();
  return <SavedViewPage key={id} id={id} />;
}
