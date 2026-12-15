// Text exchanged with the ChatGPT integration <-> the HTML the Workspace editor stores.
// The text side is a small Markdown subset, so formatting survives both ways:
//   one line = one paragraph (as when pressing Enter in the editor), a blank line stays blank,
//   **negrito**, *itálico*, "- " or "• " lists, "# " / "## " / "### " titles, [texto](url),
//   and plain web addresses become links.

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const URL_RE = /\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g;

/** inline marks of one line (already split from the block structure) */
function inline(line: string) {
  const links: string[] = [];
  const keep = (html: string) => `\uE000${links.push(html) - 1}\uE000`;
  let s = esc(line);
  // [texto](https://...)
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, text: string, url: string) =>
    keep(`<a href="${url}" target="_blank" rel="noopener">${text}</a>`),
  );
  s = s.replace(URL_RE, (url) =>
    keep(`<a href="${url}" target="_blank" rel="noopener">${url}</a>`),
  );
  s = s.replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__(?=\S)(.+?)(?<=\S)__/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*\w])\*(?=\S)([^*]+?)(?<=\S)\*(?![*\w])/g, "$1<em>$2</em>");
  return s.replace(/\uE000(\d+)\uE000/g, (_m, i: string) => links[Number(i)]!);
}

/** text (Markdown subset) → editor HTML */
export function textToHtml(text: string) {
  const lines = (text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/^\n+|\s+$/g, "")
    .split("\n");
  if (lines.length === 1 && !lines[0]!.trim()) return "";
  const out: string[] = [];
  let list: { tag: "ul" | "ol"; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    out.push(
      `<${list.tag}>${list.items.map((i) => `<li><p>${i}</p></li>`).join("")}</${list.tag}>`,
    );
    list = null;
  };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    const bullet = /^\s*[-•*]\s+(.*)$/.exec(line);
    if (bullet && !/^\s*\*\*/.test(line)) {
      if (list?.tag !== "ul") flush();
      list ??= { tag: "ul", items: [] };
      list.items.push(inline(bullet[1]!));
      continue;
    }
    flush();
    const title = /^(#{1,3})\s+(.*)$/.exec(line);
    if (title) out.push(`<h${title[1]!.length}>${inline(title[2]!)}</h${title[1]!.length}>`);
    else out.push(line.trim() ? `<p>${inline(line)}</p>` : "<p></p>");
  }
  flush();
  return out.join("");
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&amp;/g, "&");

/** editor HTML → text (Markdown subset), keeping blank lines, bold, italics, lists and links */
export function htmlToText(html: string) {
  if (!html) return "";
  // legacy plain-text descriptions
  if (!/^\s*</.test(html)) return html.trim();
  let s = html.replace(/\r?\n/g, " ").replace(/<\/p>\s*<\/li>/gi, "</li>");
  s = s.replace(/<a\b[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, (_m, href: string, text: string) => {
    const t = text.replace(/<[^>]+>/g, "");
    return decode(t) === decode(href) ? href : `[${t}](${href})`;
  });
  s = s
    .replace(/<(strong|b)\b[^>]*>(.*?)<\/\1>/gi, "**$2**")
    .replace(/<(em|i)\b[^>]*>(.*?)<\/\1>/gi, "*$2*")
    .replace(/<h([1-3])\b[^>]*>/gi, (_m, n: string) => "#".repeat(Number(n)) + " ")
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return decode(s)
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}
