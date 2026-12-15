import { describe, expect, it } from "vitest";
import { htmlToText, textToHtml } from "@/lib/plainText";

describe("texto do ChatGPT <-> descrição do Workspace", () => {
  it("mantém a linha em branco entre parágrafos e o negrito", () => {
    const text = "**Briefing**\nLinha editorial: DC4A\n\nMensagem principal: *vendas técnicas*";
    const html = textToHtml(text);
    expect(html).toBe(
      "<p><strong>Briefing</strong></p><p>Linha editorial: DC4A</p><p></p><p>Mensagem principal: <em>vendas técnicas</em></p>",
    );
    expect(htmlToText(html)).toBe(text);
  });

  it("converte listas, títulos e links", () => {
    const text =
      "## Soft skills\n- Comunicação\n- Negociação\n\nReferência: https://datacenter4all.com.br/ e [site](https://idonea.com.br)";
    const html = textToHtml(text);
    expect(html).toContain("<h2>Soft skills</h2>");
    expect(html).toContain("<ul><li><p>Comunicação</p></li><li><p>Negociação</p></li></ul>");
    expect(html).toContain(
      '<a href="https://datacenter4all.com.br/" target="_blank" rel="noopener">https://datacenter4all.com.br/</a>',
    );
    expect(html).toContain(
      '<a href="https://idonea.com.br" target="_blank" rel="noopener">site</a>',
    );
    expect(htmlToText(html)).toBe(text);
  });

  it("escapa HTML enviado como texto e não confunde caminhos com formatação", () => {
    const html = textToHtml("Y:\\hd\\01 - Clientes <b>x</b> 2*3*4 nome_do_arquivo_final");
    expect(html).toBe(
      "<p>Y:\\hd\\01 - Clientes &lt;b&gt;x&lt;/b&gt; 2*3*4 nome_do_arquivo_final</p>",
    );
  });

  it("lê as descrições feitas no editor", () => {
    expect(
      htmlToText(
        '<p>Linha editorial: DC4A Careers</p><p>Referência: <a href="https://x.com/a" target="_blank" rel="noopener">https://x.com/a</a></p>',
      ),
    ).toBe("Linha editorial: DC4A Careers\nReferência: https://x.com/a");
    expect(htmlToText("texto antigo sem html")).toBe("texto antigo sem html");
    expect(textToHtml("   ")).toBe("");
  });
});
