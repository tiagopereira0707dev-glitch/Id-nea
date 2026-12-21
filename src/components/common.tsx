import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Check, Flame, X } from "lucide-react";
import { useStore } from "@/store/useStore";
import type { Status, User } from "@/lib/types";
import { cn, initials } from "@/lib/utils";

/* ---------- hooks ---------- */

/** Re-renders every `ms` — drives live timers. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function useClickOutside(
  ref: React.RefObject<HTMLElement | null>,
  cb: () => void,
  active = true,
) {
  useEffect(() => {
    if (!active) return;
    const h = (e: MouseEvent) =>
      ref.current &&
      !ref.current.contains(e.target as Node) &&
      !(e.target as Element).closest?.("[data-popover]") &&
      cb();
    const k = (e: KeyboardEvent) => e.key === "Escape" && cb();
    document.addEventListener("mousedown", h);
    document.addEventListener("keydown", k);
    return () => {
      document.removeEventListener("mousedown", h);
      document.removeEventListener("keydown", k);
    };
  }, [ref, cb, active]);
}

/* ---------- brand ---------- */

/** Idônea globe mark, redrawn as SVG from the brand PDF. */
export function IdoneaMark({ className }: { className?: string }) {
  // unique ids per instance: a gradient defined inside a hidden copy would not paint
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden>
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0" stopColor="#00AEEF" />
          <stop offset="0.55" stopColor="#1E5EEB" />
          <stop offset="1" stopColor="#0B4294" />
        </linearGradient>
        <clipPath id={`${id}-c`}>
          <circle cx="27" cy="31" r="19" />
        </clipPath>
      </defs>
      <circle cx="27" cy="31" r="19" fill={`url(#${id}-g)`} />
      <g
        clipPath={`url(#${id}-c)`}
        stroke="#000F45"
        strokeOpacity=".55"
        strokeWidth="1.6"
        fill="none"
      >
        {[18, 25, 32, 39, 46].map((y) => (
          <path key={y} d={`M4 ${y - 4} Q27 ${y + 4} 50 ${y - 4}`} />
        ))}
      </g>
      <path
        d="M38 6.5a26 26 0 0 1 -6 49"
        fill="none"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <circle cx="13" cy="54" r="3" fill="currentColor" />
    </svg>
  );
}

export function Splash() {
  return (
    <div className="grid h-full min-h-screen place-items-center bg-bg text-[#2A2A4A] dark:text-white">
      <IdoneaMark className="h-12 w-12 animate-pulse" />
    </div>
  );
}

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  const logo = useStore((s) => s.logo);
  const logoLight = useStore((s) => s.logoLight);
  const size = cn("object-contain", compact ? "h-8 w-8" : "h-9 max-w-[150px]");
  if (logo && logoLight)
    return (
      <>
        <img src={logoLight} alt="Logo" className={cn(size, "dark:hidden")} />
        <img src={logo} alt="Logo" className={cn(size, "hidden dark:block")} />
      </>
    );
  if (logo)
    // without a light-theme version, a light logo would vanish on the light background
    return (
      <span className="inline-flex rounded-lg bg-[#2A2A4A] p-1.5 dark:bg-transparent dark:p-0">
        <img src={logo} alt="Logo" className={size} />
      </span>
    );
  return (
    <div className="flex items-center gap-2.5 text-[#2A2A4A] dark:text-white">
      <IdoneaMark className="h-9 w-9 shrink-0" />
      {!compact && (
        <div className="leading-none">
          <div className="font-display text-[19px] font-bold tracking-tight">Idônea</div>
          <div className="text-[10.5px] text-ink-3 mt-0.5 tracking-wide">Workspace</div>
        </div>
      )}
    </div>
  );
}

/* ---------- people ---------- */

export function Avatar({
  user,
  size = 24,
  ring,
}: {
  user?: User | null | undefined;
  size?: number;
  ring?: boolean;
}) {
  if (!user)
    return (
      <span
        className="inline-block rounded-full border border-dashed border-ink-3"
        style={{ width: size, height: size }}
      />
    );
  if (user.avatarUrl)
    return (
      <img
        src={user.avatarUrl}
        alt=""
        title={user.name}
        className={cn("shrink-0 rounded-full object-cover", ring && "ring-2 ring-surface")}
        style={{ width: size, height: size }}
      />
    );
  return (
    <span
      title={user.name}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white",
        ring && "ring-2 ring-surface",
      )}
      style={{ width: size, height: size, background: user.color, fontSize: size * 0.4 }}
    >
      {initials(user.name)}
    </span>
  );
}

export function AvatarStack({
  users,
  size = 24,
  max = 4,
}: {
  users: User[];
  size?: number;
  max?: number;
}) {
  const shown = users.slice(0, max);
  return (
    <div className="flex -space-x-1.5">
      {shown.map((u) => (
        <Avatar key={u.id} user={u} size={size} ring />
      ))}
      {users.length > max && (
        <span
          className="inline-flex items-center justify-center rounded-full bg-raised text-ink-2 ring-2 ring-surface text-[10px] font-semibold"
          style={{ width: size, height: size }}
        >
          +{users.length - max}
        </span>
      )}
    </div>
  );
}

/* ---------- status & urgency ---------- */

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
/** pick black or white text for a solid chip */
export const onColor = (hex: string) => (lum(hex) > 0.36 ? "#111626" : "#fff");

export function StatusPill({
  status,
  className,
}: {
  status?: Status | undefined;
  className?: string | undefined;
}) {
  if (!status) return null;
  return (
    <span
      className={cn("chip", className)}
      style={{ background: status.color, color: onColor(status.color) }}
    >
      {status.done && <Check className="h-3 w-3" />}
      {status.name}
    </span>
  );
}

export function StatusSelect({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (id: string) => void;
  className?: string | undefined;
}) {
  const statuses = useStore((s) => s.statuses);
  const guest = useStore(
    (s) => s.people.find((u) => u.id === s.currentUserId)?.role === "convidado",
  );
  const sorted = [...statuses].sort((a, b) => a.order - b.order);
  if (guest)
    return <StatusPill status={statuses.find((s) => s.id === value)} className={className} />;
  return (
    <Popover
      className={className}
      trigger={
        <StatusPill
          status={statuses.find((s) => s.id === value)}
          className="cursor-pointer hover:brightness-110"
        />
      }
    >
      {(close) => (
        <div className="p-1 w-56">
          {sorted.map((s) => (
            <button
              key={s.id}
              onClick={() => {
                onChange(s.id);
                close();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-hover"
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
              <span className="flex-1">{s.name}</span>
              {s.id === value && <Check className="h-3.5 w-3.5 text-brand" />}
            </button>
          ))}
        </div>
      )}
    </Popover>
  );
}

/** URGENTE is a priority flag (not a status), so a task can be urgent AND "Em revisão". */
export function UrgentTag({ small }: { small?: boolean }) {
  return (
    <span
      className={cn(
        "chip bg-danger/15 text-danger ring-1 ring-inset ring-danger/30 font-semibold uppercase tracking-wide",
        small ? "h-5 px-1.5 text-[10px]" : "text-[11px]",
      )}
    >
      <Flame className={small ? "h-3 w-3" : "h-3.5 w-3.5"} />
      Urgente
    </span>
  );
}

/* ---------- overlays ---------- */

/**
 * Dropdown rendered in a portal with fixed positioning, so it is never clipped by
 * cards or scroll containers. Opens below the trigger, or above when there is no room,
 * and stays inside the viewport horizontally.
 */
export function Popover({
  trigger,
  children,
  align = "left",
  className,
  fill = false,
}: {
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  className?: string | undefined;
  /** the trigger fills its container (e.g. a whole table cell is clickable) */
  fill?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const close = useCallback(() => setOpen(false), []);

  const place = useCallback(() => {
    const a = anchor.current?.getBoundingClientRect();
    const p = panel.current;
    if (!a || !p) return;
    const gap = 6;
    const margin = 8;
    const w = p.offsetWidth;
    const h = p.scrollHeight;
    const below = window.innerHeight - a.bottom - gap - margin;
    const above = a.top - gap - margin;
    const up = h > below && above > below;
    const maxHeight = Math.max(160, up ? above : below);
    const top = up ? Math.max(margin, a.top - gap - Math.min(h, maxHeight)) : a.bottom + gap;
    let left = align === "right" ? a.right - w : a.left;
    left = Math.min(Math.max(margin, left), window.innerWidth - w - margin);
    setPos({ top, left, maxHeight });
  }, [align]);

  useLayoutEffect(() => {
    if (!open) return setPos(null);
    place();
    const onMove = () => place();
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      // clicks inside this panel (or a popover nested in it) stop at the panel's onMouseDown
      if (anchor.current?.contains(t) || panel.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div
      ref={anchor}
      className={cn("relative inline-flex min-w-0 max-w-full", fill && "h-full w-full", className)}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        className={cn("inline-flex min-w-0 max-w-full", fill && "h-full w-full")}
      >
        {trigger}
      </div>
      {open &&
        createPortal(
          <div
            ref={panel}
            data-popover=""
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: pos?.top ?? -9999,
              left: pos?.left ?? -9999,
              maxHeight: pos?.maxHeight,
              visibility: pos ? "visible" : "hidden",
            }}
            className="z-[80] overflow-y-auto rounded-xl border border-line bg-raised text-ink shadow-pop animate-fade-in"
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  width = 480,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useClickOutside(ref, onClose, open);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/50 backdrop-blur-[2px] p-4 pt-[6vh] sm:pt-[10vh] animate-fade-in">
      {/* never taller than the screen: the content scrolls inside */}
      <div
        ref={ref}
        className="card flex max-h-[calc(100dvh-8vh)] w-full flex-col shadow-pop sm:max-h-[calc(100dvh-14vh)]"
        style={{ maxWidth: width }}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-line px-5 py-3.5">
          <h3 className="text-[15px] font-semibold">{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Fechar">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  children,
  icon,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="flex items-center gap-3">
        {icon}
        <div>
          <h1 className="text-[22px] font-semibold">{title}</h1>
          {subtitle && <p className="text-ink-2 text-[13px] mt-0.5">{subtitle}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; icon?: ReactNode }[];
}) {
  return (
    <div className="inline-flex rounded-lg bg-raised border border-line p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "inline-flex items-center gap-1.5 h-8 px-3 rounded-md text-[13px] font-medium transition-colors",
            value === o.value
              ? "bg-surface text-ink shadow-sm ring-1 ring-line"
              : "text-ink-2 hover:text-ink",
          )}
        >
          {o.icon}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Text field for a saved value (task name, tema…). What is typed stays in the field and is
 * saved after a short pause or when leaving it; changes from the server only show up while the
 * field is not being edited, so the cursor never jumps and no letter is lost.
 */
export function SavedInput({
  value,
  onSave,
  delay = 700,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: string;
  onSave: (v: string) => void;
  delay?: number;
}) {
  const [text, setText] = useState(value);
  const editing = useRef(false);
  const last = useRef(value);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  useEffect(() => {
    if (!editing.current) setText(value);
  }, [value]);
  const commit = useCallback((v: string) => {
    if (v === last.current) return;
    last.current = v;
    saveRef.current(v);
  }, []);
  useEffect(() => {
    if (text === last.current || !editing.current) return;
    const t = setTimeout(() => commit(text), delay);
    return () => clearTimeout(t);
  }, [text, delay, commit]);
  // closing the task right after typing still saves
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => () => commit(latest.current), [commit]);
  useEffect(() => {
    if (!editing.current) last.current = value;
  }, [value]);
  return (
    <input
      {...props}
      value={text}
      onFocus={(e) => {
        editing.current = true;
        props.onFocus?.(e);
      }}
      onChange={(e) => {
        editing.current = true;
        setText(e.target.value);
      }}
      onBlur={(e) => {
        commit(text);
        editing.current = false;
        props.onBlur?.(e);
      }}
    />
  );
}
