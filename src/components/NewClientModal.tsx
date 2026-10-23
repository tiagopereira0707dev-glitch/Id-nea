import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useStore } from "@/store/useStore";
import type { Client } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Avatar, Modal } from "./common";

export const CLIENT_COLORS = [
  "#F06A6A",
  "#F1A33C",
  "#E8618C",
  "#9B6BF2",
  "#3B7BFF",
  "#00AEEF",
  "#2BB5A0",
  "#34C77B",
  "#C9A227",
  "#8A94A6",
];

/** Create a client, or edit one when `client` is given (admins). */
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
  const addClient = useStore((s) => s.addClient);
  const updateClient = useStore((s) => s.updateClient);
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [color, setColor] = useState(CLIENT_COLORS[4]!);
  const [memberIds, setMemberIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setName(client?.name ?? "");
    setColor(client?.color ?? CLIENT_COLORS[4]!);
    setMemberIds(client?.memberIds ?? users.map((u) => u.id));
  }, [open, client, users]);

  const submit = () => {
    if (!name.trim()) return;
    if (client) {
      updateClient(client.id, { name: name.trim(), color, memberIds });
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
            {CLIENT_COLORS.map((c) => (
              <button
                key={c}
                onClick={() => setColor(c)}
                className={cn(
                  "grid h-7 w-7 place-items-center rounded-lg",
                  color === c && "ring-2 ring-brand ring-offset-2 ring-offset-surface",
                )}
                style={{ background: c }}
                aria-label={c}
              >
                {color === c && <Check className="h-3.5 w-3.5 text-white" />}
              </button>
            ))}
          </div>
        </div>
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
