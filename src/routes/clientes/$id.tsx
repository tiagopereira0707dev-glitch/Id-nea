import { createFileRoute } from "@tanstack/react-router";
import ClientPage from "@/features/ClientPage";

export const Route = createFileRoute("/clientes/$id")({
  head: () => ({ meta: [{ title: "Cliente · Idônea Workspace" }] }),
  component: ClientRoute,
});

function ClientRoute() {
  const { id } = Route.useParams();
  return <ClientPage key={id} id={id} />;
}
