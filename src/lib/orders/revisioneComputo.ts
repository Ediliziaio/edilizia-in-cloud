import { arrotondaDecimale, ePercentuale, voceVuota } from "@/lib/computo/editorNativo";
import { conservaMisure, correggi, type VoceImportata } from "@/lib/computo/importaVoci";
import { contractSommaVoci, fasiComputo, type ContractExtract, type ContractExtractItem } from "./contractExtract";

export function aggiornaComputo(e: ContractExtract, voci: ContractExtractItem[]): ContractExtract {
  const prima = contractSommaVoci(e);
  const totale = contractSommaVoci({ ...e, voci });
  const automatiche = e.voci.some(v => v.indice_computo != null) || voci.some(v => v.indice_computo != null);
  return {
    ...e, voci,
    ...(automatiche ? { fasi_lavoro: fasiComputo(voci, e.fasi_lavoro) } : {}),
    // Conserva l'eventuale importo concordato modificato separatamente.
    ...(e.importo_totale_eur == null || e.importo_totale_eur === prima ? { importo_totale_eur: totale } : {}),
    ...(e.dati_appalto && (e.dati_appalto.stima_eur == null || e.dati_appalto.stima_eur === prima)
      ? { dati_appalto: { ...e.dati_appalto, stima_eur: totale } } : {}),
  };
}

export function modificaRiga(v: ContractExtractItem, patch: Partial<ContractExtractItem>): ContractExtractItem {
  const r = { ...v, ...patch };
  if ("quantita" in patch || "prezzo_unitario_eur" in patch || ("unita" in patch && ePercentuale(v.unita ?? "") !== ePercentuale(r.unita ?? ""))) {
    r.importo_eur = arrotondaDecimale(r.quantita * r.prezzo_unitario_eur / (ePercentuale(r.unita ?? "") ? 100 : 1));
  }
  return r;
}

/** Applica solo le differenze rispetto alla lettura. Non associare mai per tariffa o descrizione. */
export function vociRevisionate(originali: VoceImportata[], prima: ContractExtractItem[], dopo: ContractExtractItem[]) {
  const base = new Map(prima.map(v => [v.indice_computo, v]));
  const scelte = new Map(dopo.map(v => [v.indice_computo, v]));
  if (dopo.some(v => v.indice_computo !== -1 && !base.has(v.indice_computo))) {
    throw new Error("Le righe del documento non corrispondono alla revisione.");
  }
  if (scelte.size - Number(scelte.has(-1)) !== dopo.filter(v => v.indice_computo !== -1).length) {
    throw new Error("Due voci puntano alla stessa riga del documento.");
  }
  const risultato = originali.flatMap((v, i) => {
    const iniziale = base.get(i);
    if (!iniziale) return [v]; // onorari e IVA conservati nel documento
    const r = scelte.get(i);
    if (!r) return [];
    const quantita = r.quantita !== iniziale.quantita || !!r.quantita_da_confermare !== !!iniziale.quantita_da_confermare;
    const prezzo = (!v.prezzo && !r.prezzo_da_confermare) || r.prezzo_unitario_eur !== iniziale.prezzo_unitario_eur || !!r.prezzo_da_confermare !== !!iniziale.prezzo_da_confermare;
    const patch = {
      ...(r.capitolo !== iniziale.capitolo ? { capitolo: r.capitolo ?? "", categoria: "", sottocategoria: "" } : {}),
      ...(r.descrizione !== iniziale.descrizione ? { descrizione: r.descrizione } : {}),
      ...(r.codice !== iniziale.codice ? { tariffa: r.codice ?? "" } : {}),
      ...(r.unita !== iniziale.unita ? { unita: r.unita ?? "" } : {}),
      ...(quantita ? { quantita: String(Math.abs(r.quantita)), misure: [], daQuantificare: false } : {}),
      ...(prezzo ? { prezzo: String(Math.abs(r.prezzo_unitario_eur)) } : {}),
      ...(quantita || prezzo ? { detrazione: r.quantita * r.prezzo_unitario_eur < 0 } : {}),
    };
    return [Object.keys(patch).length ? conservaMisure(correggi(v, patch), v.misure) : v];
  });
  for (const r of dopo) {
    if (r.indice_computo !== -1) continue;
    risultato.push(correggi({ ...voceVuota(), origine: "manuale", avvisi: [] }, {
      descrizione: r.descrizione, tariffa: r.codice ?? "", unita: r.unita ?? "",
      quantita: String(Math.abs(r.quantita)), prezzo: String(Math.abs(r.prezzo_unitario_eur)),
      detrazione: r.quantita * r.prezzo_unitario_eur < 0, capitolo: r.capitolo ?? "",
    }));
  }
  return risultato;
}
