import { expect, it, vi } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { RipartoPDF } from "@/components/orders/generali/condominio/RipartoPDF";
import { leggiCondominio, ripartoCondominio } from "@/lib/orders/generali/condominio";
import { datiRipartoPdf, nomeFileRiparto } from "@/lib/orders/generali/condominioDocumento";

vi.setConfig({ testTimeout: 120_000 });

it("il foglio per l'amministratore porta lavori, quote e totale, non chi ha versato", async () => {
  const c = leggiCondominio({
    importi_visibili: true, versione: 1, quote_attive: true,
    proprieta: Array.from({ length: 60 }, (_, i) => ({ id: `p${i}`, nome: `Proprietario ${i + 1}`, unita: `Int. ${i + 1}` })),
    tabelle: [{ id: "g", nome: "Generale", valori: Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`p${i}`, i < 40 ? 20 : 10])) }],
    lavori: [{ id: "t", cliente: "c", pattuito: 12000, contratto: 12000, aliquota: 10, quote_iva: null, tabella: null }],
    versamenti: [{ id: "v", proprieta: "p0", importo: 77.77, data: "2026-12-01" }],
  })!;
  const d = datiRipartoPdf({
    azienda: { nome: "Edil Srl", partitaIva: "01234567890", indirizzo: "Via Po 1, Torino", email: null, telefono: null, logo: null },
    condominio: "Condominio Verdi", amministratore: "Studio Neri", data: "2026-12-22", riparto: ripartoCondominio(c, "c"),
    tabelle: ["Generale"], totaliMillesimi: [1000], nomi: new Map([["t", "Rifacimento tetto"]]),
  });
  const pdf = await getDocument({ data: new Uint8Array(await renderToBuffer(<RipartoPDF d={d} />)) }).promise;
  let t = "";
  for (let i = 1; i <= pdf.numPages; i++) t += (await (await pdf.getPage(i)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ");
  t = t.replace(/\s+/g, " ");
  for (const atteso of ["Edil Srl", "Studio Neri", "Rifacimento tetto", "1.200,00 €", "13.200,00 €", "Proprietario 60", "264,00 €", "132,00 €", "la stabilisce il condominio"]) expect(t).toContain(atteso);
  expect(d.avvisi).toEqual([]);
  const storto = datiRipartoPdf({ azienda: d.azienda, condominio: "V", amministratore: null, data: d.data, tabelle: ["Generale"], totaliMillesimi: [990], nomi: new Map([["x", "Scale"]]),
    riparto: { ...ripartoCondominio(c, "c"), nonDivisi: [{ ...c.lavori[0], id: "x" }] } });
  expect(storto.avvisi.join(" ").replace(/\s/g, " ")).toMatch(/«Generale» fa 990 millesimi.*Non ancora diviso: Scale, 13\.200,00 €/);
  expect(t).not.toContain("77,77");
  expect(pdf.numPages).toBeGreaterThan(1);
  expect(nomeFileRiparto("Verdi / Via: Roma")).toBe("Divisione spesa - Verdi Via Roma.pdf");
});
