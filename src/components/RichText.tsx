import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Mention from "@tiptap/extension-mention";
import type { SuggestionKeyDownProps, SuggestionProps } from "@tiptap/suggestion";
import DOMPurify from "dompurify";
import {
  Bold,
  ExternalLink,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
} from "lucide-react";
import { useStore } from "@/store/useStore";
import type { User } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Avatar } from "./common";

// Descriptions, comments and template instructions are stored as HTML produced by this editor.
// Older plain-text content is converted on the fly.

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const isHtml = (s: string) => /^\s*<(p|h[1-6]|ul|ol|blockquote|div|span)[\s>]/i.test(s);

/** plain text (legacy) → paragraphs */
export function toHtml(value: string) {
  if (!value) return "";
  if (isHtml(value)) return value;
  return value
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** HTML → one line of text (previews, search) */
export function htmlToText(value: string) {
  if (!value || !isHtml(value)) return value ?? "";
  const div = document.createElement("div");
  div.innerHTML = DOMPurify.sanitize(value);
  return (div.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** opens a stored link in a new tab (only web and e-mail addresses) */
export function openHref(href: string | undefined) {
  if (!href) return;
  const url = /^(https?:|mailto:)/i.test(href) ? href : `https://${href}`;
  window.open(url, "_blank", "noopener,noreferrer");
}

const isEmptyHtml = (html: string) => !html || html.replace(/<p><\/p>|<br\s*\/?>|\s/g, "") === "";

function Tool({
  on,
  label,
  onClick,
  children,
}: {
  on?: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={on}
      className={cn(
        "grid h-7 w-7 place-items-center rounded-md text-ink-2 hover:bg-hover hover:text-ink",
        on && "bg-brand/15 text-brand",
      )}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const [, force] = useState(0);
  useEffect(() => {
    const update = () => force((n) => n + 1);
    editor.on("selectionUpdate", update);
    editor.on("transaction", update);
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("transaction", update);
    };
  }, [editor]);
  // built on click only: a chain runs its focus step as soon as it is created
  const c = () => editor.chain().focus();
  const setLink = () => {
    const prev = editor.getAttributes("link")["href"] as string | undefined;
    const url = prompt("Endereço do link (deixe vazio para remover)", prev ?? "https://");
    if (url === null) return;
    if (!url.trim() || url.trim() === "https://") c().extendMarkRange("link").unsetLink().run();
    else c().extendMarkRange("link").setLink({ href: url.trim() }).run();
  };
  const href = editor.isActive("link")
    ? (editor.getAttributes("link")["href"] as string | undefined)
    : undefined;
  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-line px-1.5 py-1">
      <Tool
        label="Negrito (Ctrl+B)"
        on={editor.isActive("bold")}
        onClick={() => c().toggleBold().run()}
      >
        <Bold className="h-3.5 w-3.5" />
      </Tool>
      <Tool
        label="Itálico (Ctrl+I)"
        on={editor.isActive("italic")}
        onClick={() => c().toggleItalic().run()}
      >
        <Italic className="h-3.5 w-3.5" />
      </Tool>
      <Tool label="Link" on={editor.isActive("link")} onClick={setLink}>
        <Link2 className="h-3.5 w-3.5" />
      </Tool>
      <span className="mx-1 h-4 w-px bg-line" />
      <Tool
        label="Título 1"
        on={editor.isActive("heading", { level: 1 })}
        onClick={() => c().toggleHeading({ level: 1 }).run()}
      >
        <Heading1 className="h-3.5 w-3.5" />
      </Tool>
      <Tool
        label="Título 2"
        on={editor.isActive("heading", { level: 2 })}
        onClick={() => c().toggleHeading({ level: 2 }).run()}
      >
        <Heading2 className="h-3.5 w-3.5" />
      </Tool>
      <Tool
        label="Título 3"
        on={editor.isActive("heading", { level: 3 })}
        onClick={() => c().toggleHeading({ level: 3 }).run()}
      >
        <Heading3 className="h-3.5 w-3.5" />
      </Tool>
      <span className="mx-1 h-4 w-px bg-line" />
      <Tool
        label="Lista com marcadores"
        on={editor.isActive("bulletList")}
        onClick={() => c().toggleBulletList().run()}
      >
        <List className="h-3.5 w-3.5" />
      </Tool>
      <Tool
        label="Lista numerada"
        on={editor.isActive("orderedList")}
        onClick={() => c().toggleOrderedList().run()}
      >
        <ListOrdered className="h-3.5 w-3.5" />
      </Tool>
      {href && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => openHref(href)}
          className="ml-auto inline-flex h-7 max-w-[260px] items-center gap-1.5 rounded-md bg-brand/10 px-2 text-[12px] font-medium text-brand hover:bg-brand/20"
          title={`Abrir ${href} em uma nova aba (ou clique no próprio link)`}
        >
          <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Abrir link</span>
        </button>
      )}
    </div>
  );
}

interface MentionState {
  items: User[];
  index: number;
  rect: DOMRect | null;
  command: ((u: { id: string; label: string }) => void) | null;
}

/**
 * Asana-like editor: bold, italic, links, H1–H3, bullet and numbered lists.
 * With `mentions`, typing "@" opens the people list (filtered as you type, arrows + Enter).
 */
export function RichTextEditor({
  value,
  onChange,
  onBlur,
  placeholder,
  mentions = false,
  onSubmit,
  autoFocus,
  className,
  minHeight = 72,
  maxHeight,
  editorRef,
  onFiles,
}: {
  value: string;
  onChange?: (html: string) => void;
  /** called with the final HTML when the editor loses focus (use it to persist) */
  onBlur?: (html: string) => void;
  placeholder?: string;
  mentions?: boolean;
  /** Ctrl/Cmd+Enter */
  onSubmit?: () => void;
  autoFocus?: boolean;
  className?: string;
  minHeight?: number;
  /** long texts scroll inside the field instead of growing past it (CSS length) */
  maxHeight?: string;
  editorRef?: React.MutableRefObject<Editor | null>;
  /** files dropped or pasted into the text (comments attach them) */
  onFiles?: (files: File[]) => void;
}) {
  const users = useStore((s) => s.users);
  const usersRef = useRef(users);
  usersRef.current = users;
  const submitRef = useRef(onSubmit);
  submitRef.current = onSubmit;
  const filesRef = useRef(onFiles);
  filesRef.current = onFiles;
  const [mention, setMention] = useState<MentionState | null>(null);
  const mentionRef = useRef<MentionState | null>(null);
  mentionRef.current = mention;

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
        },
      }),
      ...(mentions
        ? [
            // the name travels with the mention (data-label), so a draft or a comment opened
            // again for editing shows "@Name"; older text without it takes the name it shows
            Mention.extend({
              addAttributes() {
                return {
                  ...this.parent?.(),
                  label: {
                    default: null,
                    parseHTML: (el: HTMLElement) =>
                      el.getAttribute("data-label") ||
                      (el.textContent ?? "").replace(/^@/, "").trim() ||
                      null,
                    renderHTML: (attrs: Record<string, unknown>) =>
                      attrs["label"] ? { "data-label": attrs["label"] } : {},
                  },
                };
              },
            }).configure({
              HTMLAttributes: { class: "mention" },
              renderText: ({ node }) => `@${node.attrs["label"] ?? node.attrs["id"]}`,
              renderHTML: ({ node }) => [
                "span",
                {
                  class: "mention",
                  "data-type": "mention",
                  "data-id": node.attrs["id"],
                  ...(node.attrs["label"] ? { "data-label": node.attrs["label"] } : {}),
                },
                `@${node.attrs["label"] ?? node.attrs["id"]}`,
              ],
              suggestion: {
                char: "@",
                // matches from the start of the first name: "@a" finds Alessandra, not "Bruno Jordão";
                // typing on ("@alessandra b") narrows down by the full name
                items: ({ query }) => {
                  const plain = (v: string) =>
                    v
                      .normalize("NFD")
                      .replace(/\p{Diacritic}/gu, "")
                      .toLowerCase()
                      .trim();
                  const q = plain(query);
                  return usersRef.current.filter((u) => plain(u.name).startsWith(q)).slice(0, 6);
                },
                render: () => ({
                  onStart: (p: SuggestionProps<User>) =>
                    setMention({
                      items: p.items,
                      index: 0,
                      rect: p.clientRect?.() ?? null,
                      command: (u) => p.command(u),
                    }),
                  onUpdate: (p: SuggestionProps<User>) =>
                    setMention((m) => ({
                      items: p.items,
                      index: Math.min(m?.index ?? 0, Math.max(0, p.items.length - 1)),
                      rect: p.clientRect?.() ?? null,
                      command: (u) => p.command(u),
                    })),
                  onKeyDown: ({ event }: SuggestionKeyDownProps) => {
                    const m = mentionRef.current;
                    if (!m || !m.items.length) return false;
                    if (event.key === "ArrowDown") {
                      setMention({ ...m, index: (m.index + 1) % m.items.length });
                      return true;
                    }
                    if (event.key === "ArrowUp") {
                      setMention({ ...m, index: (m.index - 1 + m.items.length) % m.items.length });
                      return true;
                    }
                    if (event.key === "Enter" || event.key === "Tab") {
                      const u = m.items[m.index];
                      if (u) m.command?.({ id: u.id, label: u.name });
                      return true;
                    }
                    if (event.key === "Escape") {
                      setMention(null);
                      return true;
                    }
                    return false;
                  },
                  onExit: () => setMention(null),
                }),
              },
            }),
          ]
        : []),
    ],
    [mentions],
  );

  const lastValue = useRef(value);
  // handlers are read through refs so the editor can be created once: re-applying options on
  // every parent render (the task panel re-renders each second) would drop keyboard focus
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onBlurRef = useRef(onBlur);
  onBlurRef.current = onBlur;
  // only what the person typed is saved on blur: an editor that was never edited (or showed
  // an outdated text) must not write over the stored description
  const edited = useRef(false);
  const editor = useEditor(
    {
      extensions,
      content: toHtml(value),
      immediatelyRender: false,
      autofocus: autoFocus ? "end" : false,
      editorProps: {
        attributes: {
          class: "rich outline-none px-3 py-2.5 text-[13.5px] leading-relaxed",
          style: `min-height:${minHeight}px${maxHeight ? `;max-height:${maxHeight};overflow-y:auto` : ""}`,
          "data-placeholder": placeholder ?? "",
        },
        // a click on a link opens it (in a new tab); to edit its text, select it or use the
        // keyboard. Dragging across it still selects text, since that is not a click.
        handleClick: (view, _pos, event) => {
          const a = (event.target as HTMLElement | null)?.closest?.("a");
          if (a && view.state.selection.empty && event.button === 0 && !event.shiftKey) {
            openHref(a.getAttribute("href") ?? undefined);
            return true;
          }
          return false;
        },
        handleDrop: (_view, event) => {
          const files = [...(event.dataTransfer?.files ?? [])];
          if (!files.length || !filesRef.current) return false;
          event.preventDefault();
          filesRef.current(files);
          return true;
        },
        handlePaste: (_view, event) => {
          const files = [...(event.clipboardData?.files ?? [])];
          if (!files.length || !filesRef.current) return false;
          filesRef.current(files);
          return true;
        },
        handleKeyDown: (_view, event) => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && submitRef.current) {
            submitRef.current();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: e }) => {
        edited.current = true;
        const html = isEmptyHtml(e.getHTML()) ? "" : e.getHTML();
        lastValue.current = html;
        onChangeRef.current?.(html);
      },
      onBlur: ({ editor: e }) => {
        if (!edited.current) return;
        edited.current = false;
        const html = e.getHTML();
        onBlurRef.current?.(isEmptyHtml(html) ? "" : html);
      },
    },
    [extensions],
  );

  // Sync only when the stored value really changes from outside (another person's edit, a
  // reset after sending a comment). Typing never round-trips through here, so nothing the
  // user is writing gets overwritten.
  // An editor that shows nothing while a text is stored (created before the text arrived) is
  // filled in as soon as it exists.
  useEffect(() => {
    if (!editor) return;
    const current = isEmptyHtml(editor.getHTML()) ? "" : editor.getHTML();
    const blankButStored = !current && !!value && !edited.current;
    if (value === lastValue.current && !blankButStored) return;
    lastValue.current = value;
    if (toHtml(value) !== current) {
      editor.commands.setContent(toHtml(value), { emitUpdate: false });
      edited.current = false;
    }
  }, [value, editor]);
  useEffect(() => {
    if (editorRef) editorRef.current = editor;
  }, [editor, editorRef]);

  return (
    <div
      className={cn("rounded-xl border border-line bg-raised focus-within:border-brand", className)}
    >
      {editor && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
      {mention &&
        mention.rect &&
        mention.items.length > 0 &&
        createPortal(
          <div
            data-popover=""
            onMouseDown={(e) => e.preventDefault()}
            style={{ position: "fixed", top: mention.rect.bottom + 6, left: mention.rect.left }}
            className="z-[90] w-60 rounded-xl border border-line bg-raised p-1 shadow-pop animate-fade-in"
            role="listbox"
            aria-label="Mencionar pessoa"
          >
            {mention.items.map((u, i) => (
              <button
                key={u.id}
                type="button"
                role="option"
                aria-selected={i === mention.index}
                onMouseEnter={() => setMention({ ...mention, index: i })}
                onClick={() => mention.command?.({ id: u.id, label: u.name })}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]",
                  i === mention.index && "bg-hover",
                )}
              >
                <Avatar user={u} size={20} />
                {u.name}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

/** Read-only rendering of stored rich text (sanitized). Legacy plain text gets @mentions highlighted. */
export function RichTextView({ html, className }: { html: string; className?: string }) {
  const users = useStore((s) => s.users);
  const safe = useMemo(() => {
    let source = toHtml(html);
    if (!isHtml(html ?? "")) {
      // legacy plain comments: mark "@Nome Sobrenome" as mentions
      users.forEach((u) => {
        source = source
          .split(`@${escapeHtml(u.name)}`)
          .join(`<span class="mention">@${escapeHtml(u.name)}</span>`);
      });
    }
    return DOMPurify.sanitize(source, { ADD_ATTR: ["target", "data-type", "data-id"] });
  }, [html, users]);
  // the panel re-renders every second (timer clock); a new { __html } object makes React rewrite
  // the text, which drops any selection the person is making to copy. Same text, same object.
  const inner = useMemo(() => ({ __html: safe }), [safe]);
  return (
    <div
      className={cn("rich text-[13.5px] leading-relaxed", className)}
      dangerouslySetInnerHTML={inner}
    />
  );
}
