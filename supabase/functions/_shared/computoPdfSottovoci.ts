import type { PdfPaginaPosizionata, PdfPezzoTesto } from "./computoPrimusPdf.ts";
import { numeroComputo, type ComputoStrutturato, type ComputoVoceStrutturata } from "./computoStrutturato.ts";
import { completaFasiComputo } from "./computoFasiOperative.ts";
import { righePdf, testoRigaPdf } from "./computoPdfContesto.ts";

const normalizza = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const codice = (s: string) => /^(?=[A-Z0-9._/-]*\d)[A-Z0-9]+(?:[._/-][A-Z0-9]+)+$/i.test(s.trim());
const centro = (p: PdfPezzoTesto) => (p.x + (p.right ?? p.x)) / 2;
const unitaTotale = /^Totale\s+(m[²³23]|m[qcl]?|kg|t|tonn|q|l|cad\.?|n\.?|pz|h|ore|corpo|a corpo|%)$/i;
interface Definizione { codice: string; descrizioni: string[]; pagina: number }
interface Aperta { numero: string; codice: string; descrizioni: string[]; pagina: number; inMisure: boolean; capitolo: string | null; sicurezza: boolean }

/**
 * Printed tables with a general tariff definition, numbered variants, and «Totale U.M.».
 * Detail measurements remain in the original: no formula is inferred from prose.
 * A missing item total, duplicate ordinal, or unbalanced document rejects the entire reading.
 */
export function leggiPdfSottovoci(pagine: PdfPaginaPosizionata[], diagnostica?: (d: { voci: ComputoVoceStrutturata[]; totale: number | null; somma: number; nonCompleto: boolean; aperta: Aperta | null }) => void): ComputoStrutturato | null {
  if (!pagine.some(pg => pg.items.some(p => /^INDICAZIONE DEI LAVORI E DELLE PROVVISTE$/i.test(p.text.trim()))
    && pg.items.some(p => p.text.trim() === "ARTICOLO"))) return null;
  const voci: ComputoVoceStrutturata[] = [], numeri = new Set<string>();
  let aperta: Aperta | null = null, definizione: Definizione | null = null;
  let totale: number | null = null, nonCompleto = false;
  for (const pg of pagine) {
    const righe = righePdf(pg.items);
    const q = pg.items.find(p => /^quantita['’]?$/i.test(normalizza(p.text.trim())));
    const prezzo = q && pg.items.find(p => p.x > q.x && Math.abs(p.y - q.y) < 10 && /^prezzo$/i.test(p.text.trim()));
    const importo = prezzo && pg.items.find(p => p.x > prezzo.x && Math.abs(p.y - prezzo.y) < 10 && /^importo$/i.test(p.text.trim()));
    const articolo = pg.items.find(p => p.text.trim() === "ARTICOLO");
    if (!q || !prezzo || !importo || !articolo) continue;
    const limiteCodice = (articolo.right ?? articolo.x + 40) + 10;
    const qMin = q.x - 15, pMin = (centro(q) + centro(prezzo)) / 2, iMin = (centro(prezzo) + centro(importo)) / 2;
    const fineHeader = Math.min(q.y, articolo.y) - 2;
    const titoli = righe.filter(r => r[0].y > q.y && r[0].y < q.y + 55).map(testoRigaPdf)
      .filter(s => !/computo|botta|lavori a misura|\d{2}\/\d{2}\/\d{4}/i.test(s));
    const capitolo = titoli.at(-1) ?? null;
    const sicurezza = titoli.some(t => /ONERI PER LA SICUREZZA/.test(t));
    for (const r of righe) {
      if (r[0].y > fineHeader || r[0].y < 42) continue;
      const tutto = testoRigaPdf(r);
      const cifre = r.flatMap(p => { const n = numeroComputo(p.text); return n == null ? [] : [{ x: p.x, n }]; });
      if (/^(?:Totale Lavori a misura Euro|Importo Lavori Euro)\b/i.test(tutto)) {
        if (cifre.length === 1) totale = cifre[0].n;
        continue;
      }
      if (/^(?:RIPORTO|A RIPORTARE)\b/i.test(tutto)) continue;
      const ordine = r.find(p => p.x < limiteCodice && /^\d{1,5}$/.test(p.text.trim()));
      const c = r.find(p => p.x < limiteCodice && codice(p.text));
      const destra = testoRigaPdf(r.filter(p => p.x >= limiteCodice && p.x < qMin));
      if (ordine) {
        if (aperta) nonCompleto = true;
        const n = ordine.text.trim();
        if (numeri.has(n)) nonCompleto = true;
        numeri.add(n);
        aperta = { numero: n, codice: "", descrizioni: [], pagina: pg.page, inMisure: false, capitolo, sicurezza };
      }
      if (c) {
        if (aperta && !aperta.codice) aperta.codice = c.text.trim();
        else {
          if (aperta) nonCompleto = true;
          definizione = { codice: c.text.trim(), descrizioni: [], pagina: pg.page };
        }
      }
      const chiude = r.find(p => unitaTotale.test(p.text.trim()));
      if (chiude) {
        const qs = cifre.filter(n => n.x >= qMin && n.x < pMin);
        const ps = cifre.filter(n => n.x >= pMin && n.x < iMin);
        const is = cifre.filter(n => n.x >= iMin);
        if (!aperta?.codice || qs.length !== 1 || ps.length !== 1 || is.length !== 1) { nonCompleto = true; continue; }
        const comune = definizione && aperta.codice.startsWith(definizione.codice + ".") ? definizione : null;
        const descrizione = [...(comune?.descrizioni ?? []), ...aperta.descrizioni].join(" ").replace(/\s+/g, " ").trim();
        if (!descrizione) nonCompleto = true;
        const unita = chiude.text.trim().replace(/^Totale\s+/i, "");
        const quantita = qs[0].n, pu = ps[0].n, importo = is[0].n;
        voci.push({ numero_ordine: aperta.numero, codici: [aperta.codice], codice_tariffa: aperta.codice,
          descrizione, descrizione_troncata: /\.{3}|…/.test(descrizione),
          quantita, unita_misura: unita, prezzo_unitario: pu, importo,
          pagina: aperta.pagina, provenienza_documentale: { pagina: aperta.pagina,
            posizione: `Voce ${aperta.numero}; totale pagina ${pg.page}${comune ? `; definizione ${comune.codice} pagina ${comune.pagina}` : ""}` },
          avvisi: Math.abs(Math.round(quantita * pu * 100) / 100 - importo) > .05
            ? ["Quantità × prezzo non coincide con l'importo stampato: valori originali conservati."] : [],
          sezione: aperta.capitolo, categoria: aperta.capitolo ? { numero: 0, nome: aperta.capitolo } : null,
          super_categoria: null, sotto_categoria: null, is_sicurezza: aperta.sicurezza,
          is_detrazione: quantita < 0 || importo < 0, a_corpo: /corpo/i.test(unita), misure: [] });
        aperta = null;
        continue;
      }
      if (aperta) {
        if (cifre.some(n => n.x >= qMin)) aperta.inMisure = true;
        if (!aperta.inMisure && destra) aperta.descrizioni.push(destra);
      } else if (definizione && destra && !/^-+$/.test(destra)) definizione.descrizioni.push(destra);
    }
  }
  const somma = Math.round(voci.reduce((s, v) => s + (v.importo ?? 0), 0) * 100) / 100;
  diagnostica?.({ voci, totale, somma, nonCompleto, aperta });
  if (nonCompleto || aperta || !voci.length || totale == null || Math.abs(somma - totale) > .05) return null;
  const avvisi = ["Sottovoci e definizioni tariffarie lette sul dispositivo senza AI, con controllo del totale. Le misure di dettaglio restano nel PDF originale."];
  const premessa = pagine.slice(0, 3).map(p => testoRigaPdf(p.items)).join(" ");
  if (/PREMESSA/i.test(premessa) && /appalto.{0,50}a corpo/i.test(premessa)) {
    avvisi.push("Perimetro contrattuale: la premessa dichiara l'appalto a corpo. Le quantità tecniche delle singole voci sono conservate come stampate e non trasformate in pezzi.");
  }
  return completaFasiComputo({ formato: "tabellare_pdf", metadata: {}, voci, totale_dichiarato: totale, avvisi, riepiloghi: [], prezzari: [] });
}
