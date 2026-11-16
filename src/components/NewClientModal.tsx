import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useStore } from "@/store/useStore";
import type { Client } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Avatar, Modal, onColor } from "./common";

/** client colors: the original ten plus six new ones (checked on #0F131C and #F4F6FA) */
export const CLIENT_COLORS: { hex: string; name: string }[] = [
  { hex: "#F06A6A", name: "Coral" },
  { hex: "#F1A33C", name: "Laranja" },
  { hex: "#E8618C", name: "Rosa" },
  { hex: "#9B6BF2", name: "Roxo" },
  { hex: "#3B7BFF", name: "Azul" },
  { hex: "#00AEEF", name: "Ciano" },
  { hex: "#2BB5A0", name: "Turquesa" },
  { hex: "#34C77B", name: "Verde" },
  { hex: "#C9A227", name: "Mostarda" },
  { hex: "#8A94A6", name: "Cinza" },
  { hex: "#FFD721", name: "Amarelo solar" },
  { hex: "#C3E684", name: "Verde lima" },
  { hex: "#16834F", name: "Verde esmeralda" },
  { hex: "#3A63BC", name: "Azul profundo" },
  { hex: "#E52C3F", name: "Vermelho vivo" },
  { hex: "#F76A22", name: "Laranja intenso" },
];

const OUTLINED = new Set(["#FFD721", "#C3E684"]);
/** very light colors get a thin outline on the light background */
export const swatchRing = (hex: string) =>
  OUTLINED.has(hex.toUpperCase())
    ? "shadow-[inset_0_0_0_1px_rgba(17,22,38,0.28)] dark:shadow-none"
    : "";

/** Create a client (admins) or edit one: everyone renames / recolors, admins also set the team. */
export function NewClientModal({
  open,
  onClose,
  client,
}: {
  open: boolean;
  onClose: () => void;
  client?: Client | undefined;
}) {
  const users = useStore((s) => s.users);
  const isAdmin = useStore((s) => s.people.find((u) => u.id === s.currentUserId)?.role === "admin");
  const addClient = useStore((s) => s.addClient);
  const updateClient = useStore((s) => s.updateClient);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [color, setColor] = useState(CLIENT_COLORS[4]!.hex);
  const [memberIds, setMemberIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setName(client?.name ?? "");
    setColor(client?.color ?? CLIENT_COLORS[4]!.hex);
    setMemberIds(client?.memberIds ?? users.map((u) => u.id));
  }, [open, client, users]);

  const submit = () => {
    if (!name.trim()) return;
    if (client) {
      updateClient(
        client.id,
        isAdmin ? { name: name.trim(), color, memberIds } : { name: name.trim(), color },
      );
      onClose();
      return;
    }
    const id = addClient({ name: name.trim(), color, memberIds });
    onClose();
    void navigate({ to: "/clientes/$id", params: { id } });
  };

  return (
    <Modal open={open} onClose={onClose} title={client ? "Editar cliente" : "Novo cliente"}>
      <div className="space-y-4">
        <label className="block space-y-1.5">
          <span className="label">Nome do cliente</span>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            className="input"
            placeholder="Ex.: Vitta Saúde"
          />
        </label>
        <div className="space-y-1.5">
          <span className="label">Cor</span>
          <div className="flex flex-wrap gap-2">
            {CLIENT_COLORS.map(({ hex, name: label }) => (
              <button
                key={hex}
                onClick={() => setColor(hex)}
                className={cn(
                  "grid h-7 w-7 place-items-center rounded-lg",
                  swatchRing(hex),
                  color.toUpperCase() === hex &&
                    "ring-2 ring-brand ring-offset-2 ring-offset-surface",
                )}
                style={{ background: hex }}
                aria-label={label}
                title={label}
                aria-pressed={color.toUpperCase() === hex}
              >
                {color.toUpperCase() === hex && (
                  <Check className="h-3.5 w-3.5" style={{ color: onColor(hex) }} />
                )}
              </button>
            ))}
          </div>
        </div>
        {isAdmin && (
          <div className="space-y-1.5">
            <span className="label">Equipe do cliente</span>
            <div className="flex flex-wrap gap-2">
              {users.map((u) => {
                const on = memberIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    onClick={() =>
                      setMemberIds(on ? memberIds.filter((x) => x !== u.id) : [...memberIds, u.id])
                    }
                    className={cn(
                      "flex h-8 items-center gap-2 rounded-full border pl-1 pr-3 text-[12.5px]",
                      on ? "border-brand bg-brand/10" : "border-line text-ink-3",
                    )}
                  >
                    <Avatar user={u} size={22} />
                    {u.name.split(" ")[0]}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <button className="btn-primary" onClick={submit} disabled={!name.trim()}>
            {client ? "Salvar" : "Criar cliente"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
