import { createFileRoute } from "@tanstack/react-router";
import SearchResults from "@/features/SearchResults";
import { parseFilters, type SearchParams } from "@/lib/search";

export const Route = createFileRoute("/busca")({
  head: () => ({ meta: [{ title: "Busca · Idônea Workspace" }] }),
  validateSearch: (search: Record<string, unknown>): SearchParams => {
    const out: SearchParams = {};
    const q = search["q"];
    // "?q=2026" arrives as a number
    if ((typeof q === "string" || typeof q === "number") && String(q)) out.q = String(q);
    if (search["f"] !== undefined) out.f = parseFilters(search["f"]);
    return out;
  },
  component: SearchRoute,
});

const NO_FILTERS = parseFilters(null);

function SearchRoute() {
  const { q, f } = Route.useSearch();
  return <SearchResults q={q ?? ""} filters={f ?? NO_FILTERS} />;
}
