// «Scarica PDF» del verbale SAL (23/12/2026). Il generatore rilegge l'HTML del verbale: quando il verbale è stato
// ridisegnato (09/12) ha smesso di trovare la testata e si fermava sempre, e nessuna prova lo vedeva perché quella
// della scheda finge il generatore. Qui si parte dal verbale VERO e si pretende che ogni parola arrivi nel PDF.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { definizioneVerbaleSal, generaVerbaleSalScaricabile } from "@/lib/orders/scaricaVerbaleSal";
import { buildSalHtml, chiaveVoce, type SalExtra, type SalRecord } from "../../../supabase/functions/generate-sal-pdf/render";

const azienda = { ragione_sociale: "Edil Prova S.r.l.", partita_iva: "00000000000", colore_primario: "#1E40AF", colore_secondario: null as string | null, logo_url: null as string | null, indirizzo: "Via dell'Esempio 12", citta: "Comune di Prova", telefono: "000 0000000" };
const ordine = { description: "Villetta bifamiliare", order_code: "COM-PROVA-01", total_amount: 20000, indirizzo_lavori: "Via del Cantiere 5", client_name: "Condominio di Prova" };
const sotto = (id: string, descrizione: string, unita: string, quanto: number, fatto: number, importo: number, pct: number) => ({ sottofase_id: id, posizione: 1, descrizione, unita, quantita_contratto: quanto, quantita_a_oggi: fatto, importo_contrattuale: importo, percentuale_avanzamento: pct, importo_sal: importo * pct / 100 });
const voci = [
  { id: "v1", fase_id: "f1", descrizione: "Copertura", importo_contrattuale: 12000, percentuale_avanzamento: 75, importo_sal: 9000, note: "Falda nord da finire", sal_voci_sottofasi: [sotto("s1", "Doppia guaina", "m²", 180, 135, 12000, 75)] },
  { id: "v2", fase_id: "f2", descrizione: "Intonaci", importo_contrattuale: 8000, percentuale_avanzamento: 0, importo_sal: 0, note: null as string | null },
];
const sal = (x: Partial<SalRecord> = {}): SalRecord => ({ id: "sal-2", numero_sal: 2, data_emissione: "2026-12-18", stato: "emesso", importo_totale: 9000, note: "Prima riga.\nSeconda riga.", order_id: "o", company_id: "c", sal_voci: voci, ...x });
// 9.000 di lavori: ritenuta 5% 450, recupero 1.800, certificati prima 2.250 → netto 4.500, con IVA 10% 4.950.
const certificato = { lavori_contrattuali: 9000, varianti: 0, ritenuta_pct: 5, ritenuta: 450, recupero_anticipazione: 1800, altre_detrazioni: 0, acconti_precedenti: 2250, rinviato: 0, netto: 4500 };
const extra: SalExtra = {
  aliquotaIva: 10, importoContratto: 20000, esisteSalPrecedente: true, certificato,
  certificatoPrecedente: { ritenuta_pct: 5, ritenuta: 150, recupero_anticipazione: 600, altre_detrazioni: 0, rinviato: 0, netto: 2250 },
  fasiPrecedenti: { f1: 3000, f2: 0 }, vociPrecedenti: { [chiaveVoce("Copertura")]: 3000, [chiaveVoce("Intonaci")]: 0 },
  sottofasiPrecedenti: { s1: 25 }, misurePrecedenti: { s1: { quantita: 45, unita: "m²", importo: 3000 } }, allegati: ["Libretto delle misure"],
};
const contratto = { periodo_dal: "2026-11-01", periodo_al: "2026-11-30", lordo: 9000, ritenuta_pct: 0.5, ritenuta: 45, recupero_pct: 20, recupero_anticipazione: 1800, netto: 7155, riferimento_contratto: "Contratto n. 14/2026", cig: "0000000000", cup: null as string | null, split_payment: true, reverse_charge: false, valore_contratto: 185000 };

const casi: Record<string, { html: string; formato: "completo" | "periodo" }> = {
  "completo con certificato": { formato: "completo", html: buildSalHtml(sal(), ordine, azienda, null, "Edilizia in Cloud", 3000, null, { ...extra, formato: "completo" }) },
  "solo periodo": { formato: "periodo", html: buildSalHtml(sal(), ordine, azienda, null, "Edilizia in Cloud", 3000, null, { ...extra, formato: "periodo" }) },
  "primo SAL, senza certificato né precedente": { formato: "completo", html: buildSalHtml(sal({ numero_sal: 1, note: null }), ordine, azienda, null, "Edilizia in Cloud", 0, null, { aliquotaIva: 10, importoContratto: 20000 }) },
  "bozza": { formato: "completo", html: buildSalHtml(sal({ stato: "bozza" }), ordine, azienda, null, "Edilizia in Cloud", 3000, null, extra) },
  "firmato dal committente": { formato: "completo", html: buildSalHtml(sal({ stato: "firmato" }), ordine, azienda, null, "Edilizia in Cloud", 3000, null, { ...extra, firma: { nome: "Persona di Prova", il: "2026-12-21T09:32:00Z" } }) },
  "note lunghe": { formato: "completo", html: buildSalHtml(sal({ note: Array.from({ length: 14 }, (_, i) => `Riga ${i + 1} delle note di prova, scritta apposta per non stare in poco spazio.`).join("\n") }), ordine, azienda, null, "Edilizia in Cloud", 3000, null, { ...extra, formato: "completo" }) },
  "molti allegati": { formato: "periodo", html: buildSalHtml(sal(), ordine, azienda, null, "Edilizia in Cloud", 3000, null, { ...extra, formato: "periodo", allegati: Array.from({ length: 12 }, (_, i) => `Allegato numero ${i + 1}`) }) },
  "SAL di contratto": { formato: "completo", html: buildSalHtml(sal(), ordine, azienda, null, "Edilizia in Cloud", 0, contratto, { aliquotaIva: 10 }) },
};

const piatto = (t: string) => t.replace(/[✓✔]/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
/** Tutto quello che il PDF scrive, nell'ordine in cui lo scrive. */
function scritto(n: unknown): string[] {
  if (typeof n === "string") return [n];
  if (Array.isArray(n)) return n.flatMap(scritto);
  return n && typeof n === "object" ? ["text", "stack", "columns", "table", "body", "ol"].flatMap((k) => scritto((n as Record<string, unknown>)[k])) : [];
}
/** I pezzi di testo del verbale, uno per nodo; il riferimento in fondo sta nel piè di pagina. */
function nelVerbale(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const giro = doc.createTreeWalker(doc.querySelector(".page")!, NodeFilter.SHOW_TEXT);
  const pezzi: string[] = [];
  while (giro.nextNode()) if (!giro.currentNode.parentElement?.closest(".riferimenti")) pezzi.push(piatto(giro.currentNode.textContent ?? ""));
  return pezzi.filter(Boolean);
}

describe("PDF scaricabile del verbale SAL", () => {
  for (const [nome, { html, formato }] of Object.entries(casi)) {
    it(`${nome}: ogni parola del verbale arriva nel PDF`, async () => {
      const definizione = definizioneVerbaleSal(html, formato);
      const pdf = piatto(scritto(definizione.content).join(" "));
      expect(nelVerbale(html).filter((pezzo) => !pdf.includes(pezzo))).toEqual([]);
      expect(definizione.footer(1, 2).text).toContain("SAL n. ");
      expect(definizione.footer(1, 2).text).toMatch(/Edil Prova S\.r\.l\. — P\.IVA 00000000000[\s\S]*Pag\. 1 \/ 2$/);
      const byte = await generaVerbaleSalScaricabile(html, formato);
      expect(new TextDecoder("latin1").decode(byte.slice(0, 5))).toBe("%PDF-");
      if (process.env.SAL_PDF_PROOF) { mkdirSync(process.env.SAL_PDF_PROOF, { recursive: true }); writeFileSync(`${process.env.SAL_PDF_PROOF}/${nome}.pdf`, byte); }
    }, 30_000);
  }

  it("il conto del certificato si legge in ordine, dai lavori a quanto si paga", () => {
    const conto = (nome: string) => { const t = piatto(scritto(definizioneVerbaleSal(casi[nome].html, casi[nome].formato).content).join(" ")); return t.slice(t.indexOf("certificato di pagamento")); };
    expect(conto("completo con certificato")).toMatch(/lavori eseguiti a tutto il presente sal 9\.000,00 €.*ritenuta di garanzia 5% −450,00 €.*recupero dell'acconto −1\.800,00 €.*certificati dei sal precedenti −2\.250,00 €.*netto di questo certificato 4\.500,00 €.*iva 10% 450,00 €.*4\.950,00 €/);
    // Solo periodo: 6.000 di lavori nuovi, ritenuta 300 e recupero 1.200 di questo SAL.
    expect(conto("solo periodo")).toMatch(/lavori di questo sal 6\.000,00 €.*ritenuta di garanzia 5% −300,00 €.*recupero dell'acconto −1\.200,00 €.*netto di questo certificato 4\.500,00 €/);
  });

  it("il conto e le firme restano tabelle e riquadri anche con note lunghe o molti allegati", () => {
    // Un contenitore che il generatore non riconosce diventava un testo unico: parole tutte presenti, conto illeggibile.
    const tabelle = (n: unknown): number => Array.isArray(n) ? n.reduce((t: number, x) => t + tabelle(x), 0)
      : n && typeof n === "object" ? ("table" in n ? 1 : 0) + ["stack", "columns", "table", "body"].reduce((t, k) => t + tabelle((n as Record<string, unknown>)[k]), 0) : 0;
    const quante = (nome: string) => tabelle(definizioneVerbaleSal(casi[nome].html, casi[nome].formato).content);
    expect(quante("note lunghe")).toBe(quante("completo con certificato"));
    expect(quante("molti allegati")).toBe(quante("solo periodo"));
  });

  it("nel PDF vero il conto e le firme sono sullo stesso foglio, per quanto è lunga la tabella", async () => {
    const fogli = async (html: string, formato: "completo" | "periodo") => {
      const pdf = await getDocument({ data: new Uint8Array(await generaVerbaleSalScaricabile(html, formato)), useSystemFonts: true }).promise;
      return Promise.all(Array.from({ length: pdf.numPages }, async (_, i) => (await (await pdf.getPage(i + 1)).getTextContent()).items.map((x) => "str" in x ? x.str : "").join("").replace(/\s/g, "")));
    };
    const dove = (pagine: string[], che: string) => pagine.findIndex((p) => p.includes(che));
    const conFasi = (quante: number) => buildSalHtml(sal({ note: null, importo_totale: quante * 100, sal_voci: Array.from({ length: quante }, (_, i) => ({ id: `v${i}`, fase_id: `f${i}`, descrizione: `Lavorazione ${i + 1}`, importo_contrattuale: 200, percentuale_avanzamento: 50, importo_sal: 100, note: null as string | null })) }), { ...ordine, total_amount: quante * 200 }, azienda, null, "Edilizia in Cloud", 0, null, { aliquotaIva: 10, importoContratto: quante * 200, formato: "completo" });
    const quanti: number[] = [];
    for (const quante of [2, 12, 18, 22, 26, 30, 36, 44]) {
      const pagine = await fogli(conFasi(quante), "completo");
      expect([quante, dove(pagine, "SOTTOSCRIZIONI")]).toEqual([quante, dove(pagine, "RIEPILOGOECONOMICO")]);
      expect(pagine.at(-1)).toContain("SOTTOSCRIZIONI");
      quanti.push(pagine.length);
    }
    // Il conto va al foglio dopo solo quando non ci sta: mai un foglio in più del necessario.
    expect(quanti).toEqual([1, 1, 2, 2, 2, 2, 2, 2]);
    for (const nome of ["completo con certificato", "note lunghe", "molti allegati"]) {
      const pagine = await fogli(casi[nome].html, casi[nome].formato);
      expect([nome, dove(pagine, "SOTTOSCRIZIONI")]).toEqual([nome, dove(pagine, "CERTIFICATODIPAGAMENTO")]);
    }
  }, 60_000);

  it("un importo che il PDF non saprebbe dove scrivere ferma lo scarico, non sparisce", () => {
    const { html, formato } = casi["completo con certificato"];
    // Il conto in un contenitore senza nome (il verbale di prima del 23/12/2026) si scrive lo stesso.
    const senzaNome = html.replace('<div class="sal-col-conto">', '<div style="flex:1.3;">');
    expect(senzaNome).not.toBe(html);
    expect(piatto(scritto(definizioneVerbaleSal(senzaNome, formato).content).join(" "))).toContain("da pagare con questo sal");
    // Una riga nuova dove il PDF non guarda: meglio fermarsi che consegnare un conto senza un importo.
    const conRigaNuova = html.replace('<div class="sal-legenda">', '<p>Penale 123,45 €</p><div class="sal-legenda">');
    expect(conRigaNuova).not.toBe(html);
    expect(() => definizioneVerbaleSal(conRigaNuova, formato)).toThrow("Il PDF non riporterebbe tutti gli importi del verbale.");
    // Il capitale sociale sta nel piè di pagina, che il PDF scrive a parte: non è un importo del verbale.
    const colCapitale = html.replace("</body>", '<div class="piede-proprio"><div class="riga">Cap. soc. € 10.000,00 i.v.</div></div></body>');
    expect(definizioneVerbaleSal(colCapitale, formato).footer(1, 1).text).toBe("Cap. soc. € 10.000,00 i.v.\nPag. 1 / 1");
  });

  it("gli avvisi che fermano lo scarico sono nelle otto lingue", () => {
    const avvisi = Array.from(readFileSync("src/lib/orders/scaricaVerbaleSal.ts", "utf8").matchAll(/new Error\("([^"]+)"\)/g), (m) => m[1]);
    expect(avvisi).toHaveLength(2);
    for (const lingua of ["arEG", "arMA", "de", "en", "es", "fr", "ro", "sq"]) {
      const dizionario = readFileSync(`src/lib/campo/lingua/dizionari/${lingua}.ts`, "utf8");
      expect([lingua, ...avvisi.filter((a) => !dizionario.includes(`"${a}": "`))]).toEqual([lingua]);
    }
  });

  it("le note tengono i loro a capo, e un documento che non è un verbale si rifiuta", async () => {
    expect(scritto(definizioneVerbaleSal(casi["completo con certificato"].html, "completo").content)).toContain("Prima riga.\nSeconda riga.");
    await expect(generaVerbaleSalScaricabile("<div class='page'><p>Altro</p></div>", "completo")).rejects.toThrow("Il verbale non contiene una tabella SAL valida.");
  });
});
