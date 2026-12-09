import { createFileRoute } from "@tanstack/react-router";
import { handleGpt } from "@/server/gpt";

// ChatGPT Actions → Workspace API (see src/server/gpt.ts). Server only.
const handler = ({ request, params }: { request: Request; params: { _splat?: string } }) =>
  handleGpt(request, params._splat ?? "");

export const Route = createFileRoute("/api/gpt/$")({
  server: { handlers: { GET: handler, POST: handler, PATCH: handler } },
});
