// Keeps the store in step with Supabase: initial load, realtime refreshes, error recovery.
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { loadSnapshot, loaders, TABLE_TO_SLICE, type TableName } from "./db";
import { setRemoteErrorHandler, useStore } from "@/store/useStore";

const message = (e: unknown) => {
  if (e && typeof e === "object" && "message" in e)
    return String((e as { message: unknown }).message);
  return "Erro inesperado ao salvar.";
};

async function reloadSlice(slice: TableName) {
  const store = useStore.getState();
  if (slice === "settings") {
    const { logo, logoLight } = await loaders.settings();
    store.replaceSlice("logo", logo);
    return store.replaceSlice("logoLight", logoLight);
  }
  store.replaceSlice(slice, await loaders[slice]());
}

export async function reloadAll(userId: string) {
  useStore.getState().hydrate(await loadSnapshot(), userId);
}

/**
 * Starts realtime sync for a signed-in user. Changes are coalesced per slice
 * (a burst of updates triggers one reload). Returns a cleanup function.
 */
export function startSync(userId: string) {
  if (!supabase) return () => {};
  const client = supabase;

  setRemoteErrorHandler((e) => {
    toast.error(message(e));
    void reloadAll(userId); // undo the optimistic change
  });

  const pending = new Set<TableName>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    const slices = [...pending];
    pending.clear();
    slices.forEach((s) => void reloadSlice(s).catch((e: unknown) => console.error(e)));
  };

  const channel = client
    .channel("workspace")
    .on("postgres_changes", { event: "*", schema: "public" }, (payload) => {
      const slice = TABLE_TO_SLICE[payload.table];
      if (!slice) return;
      pending.add(slice);
      clearTimeout(timer);
      timer = setTimeout(flush, 250);
    })
    .subscribe();

  // catch up after the tab was in the background / offline (at most once a minute)
  let lastCatchUp = Date.now();
  const onFocus = () => {
    if (Date.now() - lastCatchUp < 60_000) return;
    lastCatchUp = Date.now();
    void reloadAll(userId).catch(() => {});
  };
  window.addEventListener("focus", onFocus);

  return () => {
    clearTimeout(timer);
    window.removeEventListener("focus", onFocus);
    void client.removeChannel(channel);
  };
}
