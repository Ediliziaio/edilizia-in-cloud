/**
 * Cosa si scrive sul progetto, fase per fase, in un posto solo.
 *
 * Fino al 23/12/2026 ogni pulsante («Avanti», «Salva bozza», «Genera ed emetti») aveva il suo elenco di campi, e
 * chi tornava indietro dalla barra, correggeva il cliente o i consumi e poi emetteva, emetteva coi dati di prima.
 * Qui c'è anche da quale fase viene ogni campo: il wizard ricorda le fasi toccate e le salva prima di andare oltre.
 */
import type { FvRigaFinanziamento, FvTabellaFinanziamento } from "@/lib/fotovoltaico/queries";
import { clienteDelProgetto } from "@/lib/fotovoltaico/clienteProgetto";
import { aliquotaIvaFv } from "@/lib/fotovoltaico/importoPreventivo";
import { calcolaFvNoleggioOperativo } from "@/lib/fotovoltaico/preventivatore";
import { finanziamentoSelezionatoFv } from "@/lib/fotovoltaico/finanziamentoSelezionato";
import { stimaProduzioneFv } from "@/lib/fotovoltaico/anteprima";
import { tipoServizioFv } from "@/lib/fotovoltaico/configurazioneValidation";
import {
  creaSnapshotEconomia, riferimentoClienteEconomia, snapshotEconomiaValido,
} from "../../../../../supabase/functions/_shared/fvEconomiaAzienda";
import type { WizardData } from "./types";

// ─── Chi è il cliente ────────────────────────────────────────────────────

/** Il nome del cliente sul preventivo: per un'azienda o un ente la ragione sociale, il referente solo se manca. */
export const nomeClienteFv = (d: Pick<WizardData, "cliente_tipo" | "cliente_ragione_sociale" | "cliente_nome" | "cliente_cognome">): string =>
  clienteDelProgetto(d) ?? "";

/** Il titolo del progetto: il database ne chiede uno di almeno tre lettere («3M» da solo non basta). */
export function titoloProgettoFv(d: Parameters<typeof nomeClienteFv>[0]): string {
  const nome = nomeClienteFv(d);
  return nome.length >= 3 ? nome : `Cliente ${nome}`.trim();
}

/** Cosa manca al cliente per andare avanti, `null` se c'è tutto. Nome e cognome servono solo al privato. */
export function problemaClienteFv(d: WizardData): string | null {
  if (d.cliente_tipo === "privato") {
    if (!d.cliente_nome.trim()) return "Nome obbligatorio";
    if (!d.cliente_cognome.trim()) return "Cognome obbligatorio";
  } else if (!d.cliente_ragione_sociale?.trim()) return "Ragione sociale obbligatoria";
  if (!d.cliente_telefono.trim() && !d.cliente_email.trim()) return "Inserisci almeno cellulare o email";
  return null;
}

// ─── Le colonne di ogni fase ─────────────────────────────────────────────

/** I dati del tetto come colonne di fv_progetti (l'ombreggiamento a parte). */
export function campiTetto(d: WizardData) {
  return {
    riferimento_tetto: d.riferimento_tetto ?? null,
    layout_overlay: d.layout_overlay,
    fonte_dati_tetto: d.fonte_dati_tetto,
    qualita_dati_tetto: d.qualita_dati_tetto,
    ore_sole_annue: d.ore_sole_annue,
    superficie_tetto_disponibile_mq: d.superficie_tetto_disponibile_mq,
    numero_pannelli_max: d.numero_pannelli_max,
    potenza_max_kwp: d.potenza_max_kwp,
  };
}

/** Recapiti e dati fiscali: gli stessi campi alla creazione e a ogni salvataggio. */
export function anagraficaFv(d: WizardData) {
  return {
    cliente_id: d.cliente_id ?? null,
    cliente_nome: d.cliente_nome || null,
    cliente_cognome: d.cliente_cognome || null,
    cliente_telefono: d.cliente_telefono || null,
    cliente_email: d.cliente_email || null,
    cliente_tipo: d.cliente_tipo,
    cliente_ragione_sociale: d.cliente_ragione_sociale || null,
    cliente_codice_fiscale: d.cliente_codice_fiscale || null,
    cliente_partita_iva: d.cliente_partita_iva || null,
    cliente_codice_univoco: d.cliente_codice_univoco || null,
    cointestatario_nome: d.cointestatario_nome || null,
    cointestatario_cognome: d.cointestatario_cognome || null,
    cointestatario_codice_fiscale: d.cointestatario_codice_fiscale || null,
    cointestatario_email: d.cointestatario_email || null,
    cointestatario_telefono: d.cointestatario_telefono || null,
    ...(d.cliente_tipo === "azienda"
      ? { scenario_finanziamento: d.economia_azienda?.parametri.modo ?? d.finanziamento_modalita }
      : {}),
  };
}

/** Fasi 1 e 2: cliente e immobile. */
export function patchCliente(d: WizardData) {
  return {
    ...anagraficaFv(d),
    titolo: nomeClienteFv(d) ? titoloProgettoFv(d) : undefined,
    archetipo: d.archetipo,
    indirizzo: d.indirizzo,
    comune: d.comune,
    provincia: d.provincia,
    cap: d.cap,
    regione: d.regione,
    popolazione_comune: d.popolazione_comune,
    latitudine: d.latitudine,
    longitudine: d.longitudine,
    tipologia_immobile: d.tipologia_immobile,
    superficie_immobile_mq: d.superficie_immobile_mq,
    prima_casa: d.prima_casa,
    isee: d.isee,
    numero_figli: d.numero_figli,
  };
}

/** Fase 3: consumi. */
export function patchConsumi(d: WizardData) {
  return {
    analisi_consumi: d.analisi_consumi ?? null,
    consumo_annuo_kwh: d.consumo_annuo_kwh,
    costo_kwh_attuale: d.costo_kwh_attuale,
    tariffa_tipo: d.tariffa_tipo,
    profilo_consumo: d.profilo_consumo,
    isee: d.isee,
    numero_figli: d.numero_figli,
    reddito_annuo_dichiarato: d.reddito_annuo_dichiarato,
  };
}

/** Fase Impianto: quantità, opzioni, prezzo e tetto. Le righe (modelli, posa, pratiche) stanno in tabelle loro. */
export function patchImpianto(d: WizardData) {
  return {
    numero_pannelli_scelti: d.numero_pannelli_scelti,
    potenza_kwp: d.potenza_kwp,
    con_accumulo: d.con_accumulo,
    capacita_accumulo_kwh: d.capacita_accumulo_kwh,
    con_wallbox: d.con_wallbox,
    con_ottimizzatori: d.con_ottimizzatori,
    kit_bundle_id: d.kit_bundle_id,
    kit_nome: d.kit_nome,
    kit_prezzo: d.kit_prezzo,
    prezzo_vendita_manuale: d.prezzo_vendita_manuale,
    iva_aliquota: aliquotaIvaFv(d.iva_aliquota),
    ...campiTetto(d),
    perdita_ombreggiamento_pct: d.perdita_ombreggiamento_pct ?? 0,
  };
}

export function patchSconto(d: WizardData) {
  const attivo = d.sconto_valore != null && d.sconto_valore > 0;
  return { sconto_tipo: attivo ? d.sconto_tipo : null, sconto_valore: attivo ? d.sconto_valore : null };
}

export function patchCondizioni(d: WizardData) {
  return {
    condizioni_nel_pdf: d.condizioni_nel_pdf,
    condizioni_testo: d.condizioni_testo,
    contratto_valori: d.contratto_valori,
    ...(d.condizioni_origine ? { condizioni_origine: d.condizioni_origine } : {}),
  };
}

export const righeManodopera = (d: WizardData) => d.manodopera_righe.map((r, i) => {
  const vendita = Number(r.tariffa_oraria_vendita) || 0;
  const netto = Number(r.tariffa_oraria_netta) || 0;
  return {
    tariffa_id: r.tariffa_id,
    descrizione: r.descrizione || "Manodopera",
    ore: Number(r.ore) || 0,
    tariffa_oraria_netta: netto,
    tariffa_oraria_vendita: vendita,
    margine_pct: vendita > 0 ? (vendita - netto) / vendita : 0,
    ordinamento: i + 1,
  };
});

export const righeServizi = (d: WizardData) => d.servizi_righe.map((r, i) => ({
  tipo: tipoServizioFv(r.tipo),
  descrizione: r.descrizione || "Servizio",
  quantita: Number(r.quantita) || 1,
  prezzo_netto: Number(r.prezzo_netto) || 0,
  prezzo_vendita: Number(r.prezzo_vendita) || 0,
  ordinamento: i + 1,
  note_operative: r.note_operative ?? null,
}));

// ─── Pagamento ───────────────────────────────────────────────────────────

/** Somma delle percentuali di acconto, avanzamento e saldo. */
export const totaleTranche = (d: WizardData) =>
  (d.modalita_pagamento?.tranche ?? []).reduce((s, t) => s + (Number(t.pct) || 0), 0);

/** Le percentuali devono fare 100 quando il cliente paga direttamente: altrimenti PDF e commessa non tornano. */
export function problemaTranche(d: WizardData): string | null {
  const diretto = d.cliente_tipo !== "azienda" && (d.finanziamento_modalita === "cash" || d.finanziamento_modalita === "leasing");
  if (!diretto || !d.modalita_pagamento) return null;
  return Math.abs(totaleTranche(d) - 100) < 0.01 ? null : "Gli acconti e il saldo devono fare 100%";
}

export type ContestoFinanziamento = {
  companyId: string | null;
  /** Il calcolo su cui si basa il prezzo. */
  scenario: Record<string, unknown> | null;
  /** Prezzo di vendita IVA inclusa. */
  investimento: number | null;
  topFinanziamenti: Array<FvTabellaFinanziamento & { rata: FvRigaFinanziamento }>;
  template: Record<string, unknown> | null | undefined;
};

/** Le colonne del pagamento scelto. Lancia, con la frase da mostrare, se la scelta non sta in piedi. */
export function patchFinanziamento(d: WizardData, ctx: ContestoFinanziamento): Record<string, unknown> {
  const investimento = Number(ctx.investimento) || 0;
  const iva = aliquotaIvaFv(d.iva_aliquota);

  if (d.cliente_tipo === "azienda") {
    const e = d.economia_azienda;
    if (!e?.snapshot || !ctx.companyId || ctx.investimento == null) throw new Error("Conferma il calcolo azienda prima di proseguire.");
    const input = {
      companyId: ctx.companyId, clienteRiferimento: riferimentoClienteEconomia(d),
      imponibile: Math.round(investimento / (1 + iva) * 100) / 100, iva,
      produzioneAnnua: Math.round(Number(ctx.scenario?.produzione_annua_kwh ?? stimaProduzioneFv(d)) * 100) / 100,
      parametri: e.parametri,
    };
    if (!snapshotEconomiaValido(e.snapshot, input)) throw new Error("Prezzo, produzione o condizioni sono cambiati: conferma di nuovo il calcolo azienda.");
    const snapshot = creaSnapshotEconomia(input, e.snapshot.creato);
    const { modo } = e.parametri;
    return {
      economia_azienda: { parametri: e.parametri, snapshot },
      scenario_finanziamento: modo,
      finanziamento_rata_eur: modo === "noleggio" || modo === "leasing" ? snapshot.risultato.canoneMensileEquivalente : modo === "rate" ? e.parametri.rataFinanziamento : null,
      finanziamento_durata_mesi: modo === "leasing" ? e.parametri.leasing?.durataMesi ?? null : modo === "noleggio" ? e.parametri.durataNoleggioMesi : modo === "rate" ? e.parametri.durataFinanziamentoMesi : null,
      finanziamento_totale_dovuto_eur: snapshot.risultato.totalePagamenti,
      finanziamento_tabella_id: null, finanziamento_tan: null, finanziamento_taeg: null,
      ...patchSconto(d),
    };
  }

  const tranche = problemaTranche(d);
  if (tranche) throw new Error(tranche);
  // Il leasing è solo per le aziende: se il cliente è tornato privato vale il pagamento diretto.
  const modalita = d.finanziamento_modalita === "leasing" ? "cash" : d.finanziamento_modalita;
  let tabella: string | null = null, rata: number | null = null, taeg: number | null = null, tan: number | null = null, totale: number | null = null;
  // La durata che si salva è quella su cui è fatta la rata (il noleggio la porta fra 36 e 144 mesi).
  let durata: number | null = modalita === "cash" ? null : d.durata_mesi_scelta;
  if (modalita === "rate") {
    const scelta = finanziamentoSelezionatoFv(d.tabella_finanziamento_id, ctx.topFinanziamenti, d.durata_mesi_scelta);
    tabella = scelta.id;
    rata = scelta.rata.importo_rata;
    taeg = scelta.rata.taeg;
    tan = scelta.rata.tan;
    totale = scelta.rata.importo_totale_dovuto;
    if (taeg > 25) throw new Error(`Il TAEG del finanziamento (${taeg.toFixed(2)}%) è troppo alto: controlla la tabella della finanziaria.`);
  } else if (modalita === "zero" && d.durata_mesi_scelta) {
    // Al centesimo: a tasso zero «rata × rate = prezzo».
    rata = Math.round((investimento / d.durata_mesi_scelta) * 100) / 100;
    taeg = 0;
    tan = 0;
    totale = investimento;
  } else if (modalita === "noleggio") {
    const costi = ctx.scenario?.costi as { prezzo_vendita_netto?: number } | undefined;
    const noleggio = calcolaFvNoleggioOperativo({
      archetipo: d.archetipo,
      investimentoNetto: Number(costi?.prezzo_vendita_netto) || Math.round(investimento / (1 + iva)),
      risparmioAnno1: Number(ctx.scenario?.risparmio_bolletta_eur ?? 0) + Number(ctx.scenario?.ricavi_rid_eur ?? 0),
      durataMesi: d.durata_mesi_scelta ?? Number(ctx.template?.noleggio_durata_default_mesi ?? 84),
      manutenzioneAnnua: Number(ctx.template?.manutenzione_annua_eur ?? 0),
      aliquotaRisparmioFiscale: Number(ctx.template?.noleggio_aliquota_fiscale_pct ?? 0.24),
      fattoreCanone: ctx.template?.noleggio_fattore_default == null ? null : Number(ctx.template.noleggio_fattore_default),
    });
    if (!noleggio.eligible) throw new Error("Il noleggio operativo è disponibile solo per aziende, condomini o comunità energetiche.");
    rata = noleggio.canone_mensile;
    taeg = 0;
    tan = 0;
    totale = Math.round(noleggio.canone_mensile * noleggio.durata_mesi * 100) / 100;
    durata = noleggio.durata_mesi;
  }
  return {
    scenario_finanziamento: modalita,
    finanziamento_tabella_id: tabella,
    finanziamento_durata_mesi: durata,
    finanziamento_rata_eur: rata,
    finanziamento_taeg: taeg,
    finanziamento_tan: tan,
    finanziamento_totale_dovuto_eur: totale,
    modalita_pagamento: d.modalita_pagamento,
    ...patchSconto(d),
  };
}

/** Le tabelle che finanziano quel prezzo. */
export const tabellePerImporto = <T extends Pick<FvTabellaFinanziamento, "importo_min" | "importo_max">>(tabelle: T[], prezzo: number): T[] =>
  prezzo > 0 ? tabelle.filter((t) => prezzo >= t.importo_min && prezzo <= t.importo_max) : [];

/** La durata chiesta se una tabella la offre, altrimenti la più vicina: con 84 mesi fissi la rata non si trovava. */
export function durataDisponibile(tabelle: Array<Pick<FvTabellaFinanziamento, "durate_disponibili">>, durata: number | null): number | null {
  const durate = [...new Set(tabelle.flatMap((t) => t.durate_disponibili))];
  if (!durate.length || (durata != null && durate.includes(durata))) return durata;
  const voluta = durata ?? 84;
  return durate.reduce((a, b) => (Math.abs(b - voluta) < Math.abs(a - voluta) ? b : a));
}

// ─── Da quale fase viene ogni campo ──────────────────────────────────────

export type FaseDaSalvare = 2 | 3 | 5 | 6;

const FASE_CONSUMI = new Set<string>(["analisi_consumi", "consumo_annuo_kwh", "costo_kwh_attuale", "tariffa_tipo", "profilo_consumo", "reddito_annuo_dichiarato"]);
const FASE_IMMOBILE = new Set<string>(["archetipo", "indirizzo", "comune", "provincia", "cap", "regione", "popolazione_comune", "latitudine", "longitudine", "tipologia_immobile", "superficie_immobile_mq", "prima_casa", "isee", "numero_figli"]);
const FASE_PAGAMENTO = new Set<string>(["economia_azienda", "finanziamento_modalita", "tabella_finanziamento_id", "durata_mesi_scelta", "modalita_pagamento", "sconto_tipo", "sconto_valore"]);
const SENZA_FASE = new Set<string>(["condizioni_nel_pdf", "condizioni_testo", "contratto_valori", "condizioni_origine"]);

export function fasiDelCampo(campo: keyof WizardData): FaseDaSalvare[] {
  if (SENZA_FASE.has(campo)) return []; // si scrivono sempre emettendo e con «Salva bozza»
  if (FASE_PAGAMENTO.has(campo)) return [6];
  if (FASE_CONSUMI.has(campo)) return [3];
  // Un altro indirizzo azzera anche tetto e resa, che si salvano con l'impianto.
  if (campo === "latitudine" || campo === "longitudine") return [2, 5];
  if (FASE_IMMOBILE.has(campo) || campo.startsWith("cliente_") || campo.startsWith("cointestatario_")) return [2];
  return [5];
}

const NON_CAMBIA_IL_CONTO = new Set<string>(["indirizzo", "comune", "provincia", "cap", "regione", "superficie_immobile_mq", "tariffa_tipo"]);

/** Il campo cambia prezzo, energia o incentivi: il calcolo fatto prima non vale più. */
export function cambiaIlConto(campo: keyof WizardData): boolean {
  if (campo === "cliente_tipo") return true;
  if (campo.startsWith("cliente_") || campo.startsWith("cointestatario_") || NON_CAMBIA_IL_CONTO.has(campo) || SENZA_FASE.has(campo)) return false;
  return !FASE_PAGAMENTO.has(campo) || campo === "sconto_tipo" || campo === "sconto_valore";
}
