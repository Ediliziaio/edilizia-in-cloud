/** Un'unica base per storico importato e documenti nativi. Nessun incasso dedotto dall'XML. */
export interface RigaVendite {
  id: string;
  origine: "nativa" | "importata";
  numero: string;
  data_emissione: string;
  tipo: string;
  stato: string;
  sdi_stato?: string | null;
  anagrafica_id?: string | null;
  cliente_snapshot: { ragione_sociale?: string; nome?: string; cognome?: string; partita_iva?: string; codice_fiscale?: string };
  imponibile_totale: number | null;
  iva_totale: number | null;
  totale_documento: number | null;
  importo_pagato: number | null;
  data_scadenza?: string | null;
}

const CREDITI = new Set(["TD04", "TD08", "nota_credito", "credit_note"]);
/** I tipi di documento nativo che fanno fatturato. Autofatture, integrazioni e reverse charge no: non sono ricavi. */
export const TIPI_FATTURATO = ["fattura", "fattura_pa", "parcella", "fattura_accompagnatoria", "acconto_fattura", "acconto_parcella", "fattura_riepilogativa", "fattura_differita_b", "nota_debito"] as const;
const VENDITE = new Set<string>([...TIPI_FATTURATO, "invoice", "debit_note", "TD01", "TD02", "TD03", "TD05", "TD06", "TD07", "TD09", "TD24", "TD25"]);
const TIPI_EQUIVALENTI: Record<string, string> = {
  fattura: 'TD01', fattura_pa: 'TD01', invoice: 'TD01',
  acconto_fattura: 'TD02', acconto_parcella: 'TD03',
  nota_credito: 'TD04', credit_note: 'TD04', nota_debito: 'TD05', debit_note: 'TD05',
  parcella: 'TD06', fattura_riepilogativa: 'TD24', fattura_accompagnatoria: 'TD24',
  fattura_differita_b: 'TD25',
};
/** Raggruppa solo nomi che identificano lo stesso tipo fiscale. */
export const identitaTipoDocumento = (tipo: string): string => TIPI_EQUIVALENTI[tipo] ?? tipo;
export const isNotaCredito = (tipo: string | null | undefined) => CREDITI.has(tipo ?? "");
export const isTipoVendita = (tipo: string | null | undefined) => VENDITE.has(tipo ?? "") || isNotaCredito(tipo);
const STATI_NON_EMESSI = new Set(["bozza", "draft", "annullata", "annullato", "cancelled", "canceled", "void", "deleted", "rifiutata", "in_invio", "errore"]);
export const isDocumentoScartatoSdi = (sdiStato?: string | null) => sdiStato?.trim().toUpperCase() === "NS";
/** Lo scarto SDI può coesistere con uno stato di incasso pagata o parzialmente_pagata. */
export const isDocumentoEmesso = (stato: string | null | undefined, sdiStato?: string | null) =>
  !!stato && !STATI_NON_EMESSI.has(stato) && !isDocumentoScartatoSdi(sdiStato);
/** Lo scarto può cambiare lo stato fiscale dopo la registrazione di un incasso. */
export const statoConIncassiRilevabili = (stato: string | null | undefined, sdiStato?: string | null) =>
  isDocumentoEmesso(stato) || (stato === "rifiutata" && isDocumentoScartatoSdi(sdiStato));
export const valoreNumerico = (value: unknown): number => Number.isFinite(Number(value)) ? Number(value) : 0;
export const importoConSegno = (tipo: string | null | undefined, value: unknown) => isNotaCredito(tipo) ? -Math.abs(valoreNumerico(value)) : valoreNumerico(value);
export const nomeIntestatario = (s: RigaVendite["cliente_snapshot"]) => s.ragione_sociale?.trim() || [s.nome, s.cognome].filter(Boolean).join(" ").trim() || "Sconosciuto";
export function documentoNelRegistro(d: RigaVendite): boolean {
  if (!isTipoVendita(d.tipo) || !isDocumentoEmesso(d.stato, d.sdi_stato)) return false;
  if (d.imponibile_totale === null || d.iva_totale === null || d.totale_documento === null || d.importo_pagato === null) {
    throw new Error("Importi del registro vendite da verificare.");
  }
  return true;
}
const normalizza = (value?: string | null) => value?.replace(/\s/g, "").toUpperCase() || "";
export const chiaveClienteVendite = (d: RigaVendite) => {
  const s = d.cliente_snapshot;
  return normalizza(s.codice_fiscale) || normalizza(s.partita_iva) || d.anagrafica_id || `${d.origine}:${d.id}`;
};

/** Stabile anche quando molte righe hanno la stessa data; nessun limite silenzioso a 1000. */
export async function tutteLePagine<T>(carica: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>, size = 1000): Promise<T[]> {
  const result: T[] = [];
  for (let from = 0; ; from += size) {
    const { data, error } = await carica(from, from + size - 1);
    if (error) throw error;
    const rows = data ?? [];
    result.push(...rows);
    if (rows.length < size) return result;
  }
}

export function totaliVendite(docs: readonly RigaVendite[]) {
  return docs.filter(documentoNelRegistro).reduce((s, d) => ({
    imponibile: s.imponibile + Math.round(d.imponibile_totale * 100),
    iva: s.iva + Math.round(d.iva_totale * 100),
    totale: s.totale + Math.round(d.totale_documento * 100),
  }), { imponibile: 0, iva: 0, totale: 0 });
}
