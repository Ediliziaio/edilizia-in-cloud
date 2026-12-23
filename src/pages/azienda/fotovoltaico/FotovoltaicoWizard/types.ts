import type {ParametriEconomiaAzienda,SnapshotEconomiaAzienda} from "../../../../../supabase/functions/_shared/fvEconomiaAzienda";
/**
 * FotovoltaicoWizard — types
 * Estratto da FotovoltaicoWizard.tsx (MP-MKT-001).
 *
 * Definisce shape del wizard (WizardData) + persistenza locale (PersistedDraft).
 * I tipi fotovoltaici-specific (FvArchetipo, FvTariffaTipo, FvProfiloAutoconsumoCodice)
 * sono in `@/lib/fotovoltaico/tipi`, FvTabDef in `@/lib/fotovoltaico/wizardUI` —
 * qui solo lo state wizard.
 */
import type {
  FvArchetipo, FvProfiloAutoconsumoCodice, FvTariffaTipo,
} from "@/lib/fotovoltaico/tipi";
import type { DettagliComponentiFv } from "@/lib/fotovoltaico/componentiConfigurazione";
import type { LayoutPosaFv } from "../../../../../supabase/functions/_shared/fvModalitaProgettazione";

export interface WizardData {
  analisi_consumi?: import("../../../../../supabase/functions/_shared/fvBollette").AnalisiConsumiFv | null;
  riferimento_tetto?: import("@/components/fotovoltaico/FvMappaTetto").RiferimentoTettoFv | null;
  // Step 1: Cliente
  cliente_nome: string;
  cliente_cognome: string;
  cliente_telefono: string;
  cliente_email: string;
  cliente_id: string | null;
  /** Preventivo cointestato: il secondo intestatario (vuoto se non c'è). */
  cointestatario_nome: string;
  cointestatario_cognome: string;
  cointestatario_codice_fiscale: string;
  /** Privato o azienda, coi dati fiscali (30/10/2026). */
  cliente_tipo: "privato" | "azienda" | "pa";
  cliente_codice_univoco: string;
  cliente_ragione_sociale: string;
  cliente_codice_fiscale: string;
  cliente_partita_iva: string;
  cointestatario_email: string;
  cointestatario_telefono: string;
  archetipo: FvArchetipo;
  // Step 2: Immobile
  indirizzo: string;
  comune: string;
  provincia: string;
  cap: string;
  regione: string;
  popolazione_comune: number | null;
  latitudine: number | null;
  longitudine: number | null;
  tipologia_immobile: string;
  superficie_immobile_mq: number | null;
  prima_casa: boolean;
  // Step 3: Consumi
  consumo_annuo_kwh: number | null;
  // F12: nullable — il campo può essere svuotato dall'utente (era forzato a 0).
  costo_kwh_attuale: number | null;
  tariffa_tipo: FvTariffaTipo;
  profilo_consumo: FvProfiloAutoconsumoCodice;
  isee: number | null;
  numero_figli: number;
  reddito_annuo_dichiarato: number | null;
  // Step 4: Tetto
  fonte_dati_tetto: "solar_api" | "pvgis" | "manuale";
  ore_sole_annue: number | null;
  superficie_tetto_disponibile_mq: number | null;
  numero_pannelli_max: number | null;
  potenza_max_kwp: number | null;
  qualita_dati_tetto: string | null;
  imagery_date: string | null;
  /** True se i dati tetto provengono dal mock dev (no GOOGLE_SOLAR_API_KEY). */
  tetto_mock: boolean;
  /** Layout reale pannelli (coordinate Google Solar API) — transitorio, per la vista in app. */
  layout_tetto: Array<{
    centro_lat: number;
    centro_lng: number;
    orientamento?: "LANDSCAPE" | "PORTRAIT";
    segment_index?: number;
  }> | null;
  /** Orientamento prevalente reale del tetto (etichetta "SE 152°") da Solar API. */
  azimut_tetto: string | null;
  /** Inclinazione (pendenza) reale della falda prevalente, in gradi. */
  inclinazione_tetto: number | null;
  /**
   * Ombreggiamento da ostacoli VICINI (alberi, edifici adiacenti) come FRAZIONE 0..1
   * (es. 0.10 = 10%). Default 0 = nessuno. L'orizzonte lontano è già in PVGIS H(i)_y.
   */
  perdita_ombreggiamento_pct: number;
  // Step 5: Configurazione
  numero_pannelli_scelti: number;
  potenza_kwp: number;
  con_accumulo: boolean;
  capacita_accumulo_kwh: number;
  con_wallbox: boolean;
  con_ottimizzatori: boolean;
  pannello_id: string | null;
  inverter_id: string | null;
  accumulo_id: string | null;
  /** Quantità di inverter e batterie, prezzi e dati scritti sul preventivo, per id dell'articolo. */
  dettagli_componenti?: DettagliComponentiFv;
  /** Kit/bundle scelto dal listino (Fase 5): alternativa alla configurazione manuale.
   *  Se valorizzato, kWp/accumulo/prezzo arrivano dal kit e il salvataggio crea
   *  un'unica voce-kit col prezzo offerta (niente pannello/inverter separati). */
  kit_bundle_id: string | null;
  kit_nome: string | null;
  kit_prezzo: number | null;
  /** Prezzo di vendita LIBERO a corpo (imponibile, IVA esclusa) impostato dal
   *  commerciale in configurazione manuale (stile Reonic). Se > 0 diventa il
   *  prezzo di vendita finale: sostituisce la somma delle righe e bypassa lo
   *  sconto commerciale; le righe restano per scheda tecnica e costo/margine.
   *  null = calcolo automatico dal listino. Persistito su fv_progetti. */
  prezzo_vendita_manuale: number | null;
  /** Aliquota IVA del preventivo, frazione (0,10 = 10%): la sceglie chi prepara il
   *  preventivo (Fase 5). Persistita su fv_progetti.iva_aliquota. */
  iva_aliquota: number;
  /** Piano di posa dei moduli sulla vista satellitare (Fase 5): x/y in METRI dal centro della vista
   *  (`unita: "m"`), rotazione in gradi, colonne, orientamento dei moduli. null = piano non disegnato:
   *  il PDF non ha la pagina del piano. I vecchi piani, in percentuale e senza `unita`, non sono in scala. */
  layout_overlay: LayoutPosaFv | null;
  /** Tariffa di manodopera scelta (FK a tariffe_aziendali). Se null usa default 30/40. */
  tariffa_installazione_id: string | null;
  /** Prodotti extra dal listino generale (caldaia, clima, colonnina, …):
   *  salvati in fv_componenti_progetto con categoria='altro' insieme ai
   *  componenti principali (stesso flusso delete+insert dello Step 5). */
  prodotti_extra: Array<{
    /** Chiave stabile della riga in pagina, non va nel database: con l'indice,
     *  dopo una rimozione la riga seguente mostrava i prezzi di quella tolta. */
    uid?: string;
    listino_id: string | null;
    descrizione: string;
    quantita: number;
    prezzo_vendita: number;
    unita_misura?: string;
    prezzo_acquisto: number | null;
  }>;
  /** Righe MANODOPERA editabili dal commerciale (Fase 5). Salvate in
   *  fv_manodopera_progetto. Vuote per un kit chiavi-in-mano. */
  manodopera_righe: Array<{
    uid?: string;
    tariffa_id: string | null;
    descrizione: string;
    ore: number;
    tariffa_oraria_netta: number;
    tariffa_oraria_vendita: number;
  }>;
  /** Righe SERVIZI/PRATICHE editabili dal commerciale (Fase 5). Salvate in
   *  fv_servizi_progetto. Vuote per un kit chiavi-in-mano. */
  servizi_righe: Array<{
    uid?: string;
    catalogue_id?: string | null;
    tipo: string;
    descrizione: string;
    quantita: number;
    prezzo_netto: number;
    prezzo_vendita: number;
    note_operative: string | null;
  }>;
  // Step 6: Finanziamento
  economia_azienda?: {parametri:ParametriEconomiaAzienda;snapshot:SnapshotEconomiaAzienda|null};
  finanziamento_modalita: "cash" | "rate" | "zero" | "noleggio" | "leasing";
  /** Sconto commerciale (fv_progetti.sconto_tipo/sconto_valore): 'pct' = %
   *  sul prezzo netto, 'importo' = € fissi. L'edge fa il clamp server-side
   *  sulle discount_rules e scrive sconto_eur_applicato. */
  sconto_tipo: "pct" | "importo";
  sconto_valore: number | null;
  tabella_finanziamento_id: string | null;
  durata_mesi_scelta: number | null;
  /** Step 6: Modalità di pagamento diretto (acconto / SAL / saldo) — come negli
   *  altri preventivi. Le % delle tranche sommano a 100; gli importi € si
   *  calcolano sul prezzo di vendita IVA inclusa al momento del render/PDF.
   *  null = usa lo schema di default (30/40/30). */
  modalita_pagamento: {
    tranche: Array<{ label: string; pct: number }>;
    note: string | null;
    /** Modalità finanziata (rate/zero): % di anticipo in contanti alla firma;
     *  il resto è il capitale finanziato. Ignorato in modalità cash/noleggio. */
    anticipo_pct?: number;
  } | null;
  /**
   * Le condizioni contrattuali di QUESTO preventivo (27/10/2026).
   * `condizioni_nel_pdf = false` emette il documento senza la parte contrattuale (il primo invio, quello in cui
   * si mostra il prezzo); `condizioni_testo` sono le condizioni riscritte per questo cliente, al posto di quelle
   * del modello. Il documento che va in firma le ha sempre: il preventivo firmato è il contratto.
   */
  condizioni_nel_pdf: boolean | null;
  condizioni_testo: string | null;
  /** I valori dei campi {{contratto.…}}, e la versione fissata quando il preventivo è partito. */
  contratto_valori: unknown;
  condizioni_origine: unknown;
}

export interface PersistedDraft {
  step: number;
  data: WizardData;
  completedSteps: number[];
  savedAt: number;
}
