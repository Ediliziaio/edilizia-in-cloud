import type { PdfPaginaPosizionata, PdfPezzoTesto } from "./computoPrimusPdf.ts";
import { numeroComputo, type ComputoVoceStrutturata } from "./computoStrutturato.ts";

export const testoRigaPdf = (r: PdfPezzoTesto[]) => r.map(p => p.text.trim()).filter(Boolean).join(" ");
export function righePdf(items: PdfPezzoTesto[]): PdfPezzoTesto[][] {
  const out: PdfPezzoTesto[][] = [];
  for (const p of items.filter(p => p.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const r = out.at(-1);
    if (!r || Math.abs(r[0].y - p.y) > 1.8) out.push([p]); else r.push(p);
  }
  return out.map(r => r.sort((a, b) => a.x - b.x));
}

/** Context is inherited only within an explicitly printed tariff family. */
export function completaDescrizioniTariffarie(voci: ComputoVoceStrutturata[]): void {
  const famiglie = new Map<string, ComputoVoceStrutturata>();
  for (const v of voci) {
    const codice = v.codice_tariffa.replace(/\s+/g, "");
    const famiglia = codice.includes(".") ? codice.slice(0, codice.lastIndexOf(".")) : "";
    if (!famiglia || famiglia.split(".").length < 3) continue;
    const chiave = `${v.sezione ?? ""}\u0000${famiglia}`;
    const abbreviata = /^\(?\s*(?:delle dimensioni|dimensioni|sezione)\b/i.test(v.descrizione);
    const base = famiglie.get(chiave);
    if (abbreviata) {
      if (!base) {
        v.avvisi.push("Descrizione abbreviata senza definizione della stessa famiglia tariffaria: verificare il prodotto sul documento.");
        continue;
      }
      // Remove only the final dimensional variant, retaining the technical definition.
      const varianti = [...base.descrizione.matchAll(/\b(?:delle dimensioni|dimensioni|sezione)\b/gi)];
      const ultima = varianti.at(-1);
      const radice = ultima && /\d/.test(base.descrizione.slice(ultima.index))
        ? base.descrizione.slice(0, ultima.index).trim() : base.descrizione;
      v.descrizione = `${radice}; ${v.descrizione}`;
      v.provenienza_documentale = { pagina: v.pagina ?? undefined,
        posizione: `Voce ${v.numero_ordine}; definizione famiglia da voce ${base.numero_ordine}, codice ${base.codice_tariffa}, pagina ${base.pagina ?? "non indicata"}` };
    } else famiglie.set(chiave, v);
  }
}

/** An analysis appendix is not a second list of independent bill items. */
export function perimetroComputoPdf(pagine: PdfPaginaPosizionata[]): { pagine: PdfPaginaPosizionata[]; escluse: number; pagineSicurezza?: number[]; totaleAtteso?: number } {
  const inizio = pagine.findIndex(pg => righePdf(pg.items).some(r => /^ANALISI PREZZ[OI]\b/i.test(testoRigaPdf(r))));
  if (inizio < 0) return { pagine, escluse: 0 };
  const prima = pagine.slice(0, inizio);
  const testo = prima.map(p => testoRigaPdf(p.items)).join(" ");
  // Never strip arbitrary pages merely because they contain an analysis heading.
  if (!/computo metrico/i.test(testo) || !/Sommano\s+Vedi analisi\s*\d+/i.test(testo)) return { pagine, escluse: 0 };
  const dopo = pagine.slice(inizio);
  const secondo = dopo.findIndex(pg => righePdf(pg.items).some(r => /^COMPUTO METRICO\b/i.test(testoRigaPdf(r))));
  if (secondo >= 0) {
    const sicurezza = dopo.slice(secondo);
    const oneri = sicurezza.every(pg => righePdf(pg.items).some(r => /^ONERI (?:PER LA )?SICUREZZA$/i.test(testoRigaPdf(r))));
    const totali = prima.flatMap(pg => righePdf(pg.items)).filter(r => /\bImporto a base d.asta\b/i.test(testoRigaPdf(r)))
      .flatMap(r => r.flatMap(p => { const n = numeroComputo(p.text); return n == null ? [] : [n]; }));
    // Include a safety bill only against the explicit combined budget in the main bill.
    if (!oneri || totali.length !== 1) return { pagine, escluse: 0 };
    return { pagine: [...prima, ...sicurezza], escluse: secondo,
      pagineSicurezza: sicurezza.map(p => p.page), totaleAtteso: totali[0] };
  }
  return { pagine: prima, escluse: pagine.length - inizio };
}
