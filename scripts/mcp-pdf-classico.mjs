import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";

export async function provaPdfClassico(quote, items) {
  const originale = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Accesso remoto disattivato");
  };
  try {
    const { renderGenericoConClausole } = await import(
      "../supabase/functions/_shared/preventivoRenderer.mjs"
    );
    const { pdf } = await renderGenericoConClausole({
      quote: {
        ...quote,
        created_at: "2026-12-20T12:00:00Z",
        title: "Serramenti · Prova T03",
        pdf_mostra_sconti: true,
      },
      company: {
        name: "Impresa dimostrativa",
        ragione_sociale: "Impresa dimostrativa",
      },
      template: { show_cover_image: false },
      items,
      righePerIva: items,
    });
    assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), "%PDF-");
    const testo = execFileSync("pdftotext", ["-layout", "-", "-"], {
      input: pdf,
      encoding: "utf8",
    }).replace(/\s+/g, " ");
    if (process.env.MCP_PDF_T03) writeFileSync(process.env.MCP_PDF_T03, pdf);
    for (
      const voce of [
        "Rossi demo",
        "Finestra",
        "Portafinestra",
        "Posa",
        "5.200,00",
        "260,00",
        "4.940,00",
        "1.086,80",
        "6.026,80",
      ]
    ) {
      assert.ok(
        testo.toLowerCase().includes(voce.toLowerCase()),
        "Dato mancante nel documento T03: " + voce,
      );
    }
    console.log(
      "OK · T03 PDF classico da PostgreSQL, cliente, tre voci, sconto, imponibile, IVA e totale",
    );
  } finally {
    globalThis.fetch = originale;
  }
}
