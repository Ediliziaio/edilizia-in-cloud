/**
 * Abbinamento prezzi per il computo Ristrutturazione — stessa logica di
 * `src/lib/computo/abbinaPrezzi.ts` (Computo metrico), riscritta per lavorare
 * su `RstComputoVoce[]` (righe DB numeriche) invece che su `VoceEditor[]`
 * (bozza JSON del Computo marketing): i due modelli dati sono incompatibili,
 * quindi la logica si duplica qui invece di generalizzare il file condiviso
 * (rischio di regressione sui 46 test del Computo marketing).
 */
import type { QuoteChatProposal, QuoteChatReference } from "../../../supabase/functions/_shared/quoteConversation";
import { assessCatalogueMatch } from "../../../supabase/functions/_shared/quoteCatalogue";
import { aggiornaProgressioneDaValore, progressioneIniziale } from "@/lib/preventivi/progressioneVoce";
import type { RstComputoVoce } from "@/types/ristrutturazione";

export const propostaAbbinamentoRst = (v: RstComputoVoce): QuoteChatProposal => ({
  id: v.id,
  title: v.descrizione.split("\n")[0].replace(/\((?:cadauno|cad\.?|mt|ml|mq|mc|ml\/cm)\)/gi, "").trim().slice(0, 200),
  description: v.descrizione,
  unit: v.unita_misura,
  quantity: null,
  quantityBasis: "Quantità originale conservata",
  referenceId: null,
});

export function problemiAbbinamentoRst(v: RstComputoVoce, r: QuoteChatReference) {
  return assessCatalogueMatch(propostaAbbinamentoRst(v), r);
}

export function guidaAbbinamentoRst(v: RstComputoVoce, refs: QuoteChatReference[]) {
  const issues = refs.flatMap((r) => problemiAbbinamentoRst(v, r));
  if (!v.unita_misura.trim())
    return { titolo: "Conferma l'unità di misura", testo: "La voce non indica l'unità. Verifica se il prezzo è per pezzo, metro o altra base prima di scegliere una tariffa." };
  if (issues.some((s) => /fornitura|posa/.test(s)))
    return { titolo: "Verifica cosa comprende la lavorazione", testo: "La descrizione richiede la posa, mentre le tariffe trovate comprendono anche la fornitura. Chiarisci il perimetro prima di sostituire il prezzo." };
  return {
    titolo: refs.length ? "Le proposte richiedono un chiarimento" : "Nessuna corrispondenza trovata",
    testo: refs.length ? "Controlla i motivi indicati nelle schede." : "Prova una descrizione più precisa oppure cerca nel listino. Il prezzo attuale resta invariato.",
  };
}

export function applicaAbbinamentiPrezziRst(
  current: RstComputoVoce[],
  snapshot: RstComputoVoce[],
  selected: Map<string, QuoteChatReference>,
  company = false,
): RstComputoVoce[] {
  if (JSON.stringify(current) !== JSON.stringify(snapshot)) throw new Error("Il computo è cambiato: ripeti gli abbinamenti.");
  const acquiredAt = new Date().toISOString();
  return current.map((v) => {
    const r = selected.get(v.id);
    if (!r) return v;
    if (problemiAbbinamentoRst(v, r).length || r.price == null || !Number.isFinite(r.price) || r.price <= 0)
      throw new Error("Abbinamento incompatibile: controlla unità e caratteristiche.");
    const costo = (v.costo_materiali ?? 0) + (v.costo_manodopera ?? 0);
    const progressioneBase = v.progressione_dati ?? progressioneIniziale({ quantita: v.quantita, vendita: v.prezzo_unitario, costo: costo > 0 ? costo : null });
    return {
      ...v,
      prezzo_unitario: r.price,
      fonte: `${r.sourceName} · ${r.edition ?? ""} · ${r.code}`.slice(0, 500),
      progressione_dati: aggiornaProgressioneDaValore(progressioneBase, "vendita", String(r.price)),
      provenienza_prezzo: {
        version: 1 as const,
        origin: company ? ("company" as const) : ("catalogue" as const),
        reference: { id: r.id, sourceId: r.sourceId, sourceName: r.sourceName, code: r.code, description: r.description, unit: r.unit, price: r.price, edition: r.edition ?? null },
        acquiredAt,
        manualOverride: false,
        basis: "Abbinamento scelto e confermato nel computo.",
      },
    };
  });
}
