import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Idônea Workspace" },
      { name: "description", content: "Idônea Workspace starter project." },
      { property: "og:title", content: "Idônea Workspace" },
      { property: "og:description", content: "Idônea Workspace starter project." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background">
      <h1 className="text-2xl font-semibold text-foreground">Idônea Workspace</h1>
    </main>
  );
}
