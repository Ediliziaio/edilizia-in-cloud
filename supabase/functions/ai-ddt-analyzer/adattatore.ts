import { numeroDocumento } from "../../../shared/documenti/numeri.ts";
import { normalizzaEvidenze } from "../../../shared/documenti/evidenze.ts";
import { normalizzaQuantitaAlternativeDdt } from "../../../shared/documenti/integritaDdt.ts";
import { ISTRUZIONI_INTEGRITA_DDT } from "../_shared/estrazioneDdt.ts";

type Dati = Record<string, unknown>;
const obj = (v: unknown): Dati => v && typeof v === "object" && !Array.isArray(v) ? v as Dati : {};
const lista = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const testo = (v: unknown) => typeof v === "string" ? v.trim() || null : null;
const campiRiga: Record<string, string> = { description: "descrizione", quantity: "quantita", unit: "unita_misura", unit_price: "prezzo_unitario_eur", code: "codice_articolo", amount: "importo_eur", quantita_alternative: "quantita_alternative", codice_incompleto: "codice_incompleto" };
const campiTestata: Record<string, string> = { ddt_number: "intestazione.numero_ddt", ddt_date: "intestazione.data_ddt", supplier_name: "mittente.ragione_sociale", supplier_vat: "mittente.partita_iva", total_amount: "totali.totale_documento_eur" };

export function campoStrutturato(campo: string): string {
  if (Object.hasOwn(campiTestata, campo)) return campiTestata[campo];
  const m = /^items\.(\d+)\.([a-z_]+)((?:\.(?:[a-z_]+|\d+))*)$/.exec(campo);
  return m && Object.hasOwn(campiRiga, m[2]) ? `righe_merce.${m[1]}.${campiRiga[m[2]]}${m[3]}` : campo;
}
const campoFlat = (campo: string): string => {
  const testata = Object.entries(campiTestata).find(([, v]) => v === campo);
  if (testata) return testata[0];
  const m = /^righe_merce\.(\d+)\.([a-z_]+)((?:\.(?:[a-z_]+|\d+))*)$/.exec(campo);
  const nome = m && Object.entries(campiRiga).find(([, v]) => v === m[2]);
  return nome ? `items.${m![1]}.${nome[0]}${m![3]}` : campo;
};
const fonte = (v: unknown, converti: (s: string) => string): Dati => {
  const r = obj(v);
  return { ...r, ...(typeof r.campo === "string" ? { campo: converti(r.campo) } : {}) };
};

/** Adatta solo i nomi: il core vede quantità/documento/evidenze, senza perdere barcode o righe. */
export function perVerificaDdt(raw: Dati): Dati {
  if (Array.isArray(raw.correzioni)) return { ...raw, correzioni: raw.correzioni.map(v => ({ ...fonte(v, campoStrutturato), fonte: fonte(obj(v).fonte, campoStrutturato) })) };
  if (!Array.isArray(raw.items) && Array.isArray(raw.righe_merce)) return raw;
  const { items, ddt_number, ddt_date, supplier_name, supplier_vat, total_amount, ...resto } = raw;
  return {
    ...resto,
    intestazione: { numero_ddt: ddt_number ?? null, data_ddt: ddt_date ?? null },
    mittente: { ragione_sociale: supplier_name ?? null, partita_iva: supplier_vat ?? null },
    righe_merce: lista(items).map(v => { const r = obj(v); return {
      descrizione: r.description ?? "", quantita: r.quantity ?? null, unita_misura: r.unit ?? null,
      prezzo_unitario_eur: r.unit_price ?? null, codice_articolo: r.code ?? null, importo_eur: r.amount ?? null, barcode: r.barcode ?? null,
      ...(Array.isArray(r.quantita_alternative) ? { quantita_alternative: normalizzaQuantitaAlternativeDdt(r.quantita_alternative) } : {}),
      ...(r.codice_incompleto === true ? { codice_incompleto: true } : {}),
    }; }),
    totali: { totale_documento_eur: total_amount ?? null },
    evidenze: normalizzaEvidenze(lista(raw.evidenze).map(v => fonte(v, campoStrutturato))),
  };
}

export function daVerificaDdt(d: Dati): Dati {
  const { intestazione, mittente, righe_merce, totali, ...resto } = d;
  const revisione = obj(d.revisione);
  return {
    ...resto,
    supplier_name: testo(obj(mittente).ragione_sociale), supplier_vat: testo(obj(mittente).partita_iva),
    ddt_number: obj(intestazione).numero_ddt ?? null, ddt_date: obj(intestazione).data_ddt ?? null,
    total_amount: numeroDocumento(obj(totali).totale_documento_eur, true),
    items: lista(righe_merce).map(v => { const r = obj(v); return {
      description: typeof r.descrizione === "string" ? r.descrizione.trim() : "", quantity: numeroDocumento(r.quantita),
      unit: testo(r.unita_misura), unit_price: numeroDocumento(r.prezzo_unitario_eur, true), code: testo(r.codice_articolo), barcode: testo(r.barcode),
      ...(Array.isArray(r.quantita_alternative) ? { quantita_alternative: normalizzaQuantitaAlternativeDdt(r.quantita_alternative) } : {}),
      ...(r.codice_incompleto === true ? { codice_incompleto: true } : {}),
    }; }),
    evidenze: normalizzaEvidenze(lista(d.evidenze).map(v => fonte(v, campoFlat))),
    revisione: { ...revisione, problemi: lista(revisione.problemi).map(v => fonte(v, campoFlat)),
      proposte: lista(revisione.proposte).map(v => ({ ...fonte(v, campoFlat), fonte: fonte(obj(v).fonte, campoFlat) })) },
  };
}

export const ISTRUZIONI_VERIFICA_MAGAZZINO = `
${ISTRUZIONI_INTEGRITA_DDT}
Mantieni lo schema magazzino items/quantity/unit/code. Aggiungi classificazione_documento:{tipo:"ddt|cmr|consegna_noleggio|reso_noleggio|contratto_noleggio|fattura|altro",motivazione:"riscontro nell'originale"}, documenti_rilevati:[{numero_documento:null,data_documento:null,pagine:[1]}]. Per ogni item conserva quantita_alternative:[{quantita:null,unita_misura:null,testo:null}] solo se davvero presenti e codice_incompleto:true solo se il codice è tagliato. Mantieni lettura.versioni_conflittuali e lettura.pagine_stampate_lette separatamente dalle posizioni nel file.
La quantità è il valore nella colonna quantità, mai un peso, una misura o una confezione nella descrizione. Conserva i decimali e metti null se manca.
Leggi tutte le pagine e le continuazioni. Aggiungi "lettura":{"completa":true/false,"pagine_lette":[1],"righe_rilevate":numero delle righe viste,"problemi":[]}. Non inventare righe né dichiarare completa una pagina illeggibile. Se sul foglio è stampato un totale pagine (es.1di2), riporta anche lettura.pagine_totali_dichiarate=2; null se non indicato.
Aggiungi "evidenze":[{"campo":"ddt_number oppure items.0.quantity (indici da zero)","pagina":1,"testo":"citazione ESATTA dell'originale"}]. Usa i numeri di pagina originali; coordinate riquadro [x,y,larghezza,altezza] 0..1 solo se localizzabili. Non inventare citazioni. La rilettura può chiedere percorsi strutturati equivalenti: righe_merce.N.quantita=items.N.quantity, unita_misura=unit, descrizione=description e intestazione.numero_ddt=ddt_number. Se viene richiesto un JSON correzioni usa i percorsi richiesti.`;
