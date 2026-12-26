/**
 * Registro delle metriche del Dashboard Studio.
 *
 * Il calcolo sta nel database (`get_metric`, catalogo `metric_catalog`): qui sta
 * la DEFINIZIONE che serve a chi guarda il numero e a chi lo confronta —
 * che cosa misura, con quale formula, su quale data, se segue il periodo,
 * se «in aumento» è una buona o una cattiva notizia, dove andare a vedere
 * le righe che lo compongono.
 *
 * Regole:
 * - una metrica attiva nel catalogo senza voce qui fa fallire
 *   `metricRegistry.test.ts`: un numero senza definizione non va a schermo;
 * - `nome` è il nome DA MOSTRARE: dove il catalogo ne usa uno che inganna
 *   («Fatturato totale» per il valore delle commesse) vince questo;
 * - se cambia la formula nel database si alza `versione` e si aggiorna il testo.
 */

/** Flusso: si somma nel periodo. Consistenza: è una fotografia a oggi, il periodo non la tocca. */
export type NaturaMetrica = "flusso" | "consistenza";

/** Che cosa vuol dire «in aumento»: buona notizia, cattiva notizia, né l'una né l'altra. */
export type DirezioneMetrica = "su_bene" | "su_male" | "neutra";

export type UnitaMetrica = "euro" | "numero" | "giorni";

export type TrattamentoIva = "inclusa" | "esclusa" | "come_in_commessa" | "non_applicabile";

export type FiltroSupportato = "period" | "status_id" | "customer_id";

export interface DefinizioneMetrica {
  id: string;
  /** Nome a schermo. */
  nome: string;
  natura: NaturaMetrica;
  direzione: DirezioneMetrica;
  unita: UnitaMetrica;
  /** Che cosa misura, in una frase. */
  significato: string;
  /** Formula a parole, con stati inclusi ed esclusi. */
  formula: string;
  /** Tabelle o funzioni da cui legge. */
  fonte: string;
  /** Data che decide in quale periodo cade una riga. `null` per le consistenze. */
  dataRiferimento: string | null;
  iva: TrattamentoIva;
  /** Filtri che la metrica rispetta DAVVERO. Gli altri non la toccano, e il widget lo dice. */
  filtri: FiltroSupportato[];
  /** Limiti noti: quello che il numero NON dice. */
  limiti?: string[];
  /** Dove vedere le righe che compongono il numero. */
  dettaglio?: { href: string; etichetta: string };
  versione: number;
}

const D = (d: DefinizioneMetrica) => d;

const REGISTRO_STORICO: Record<string, DefinizioneMetrica> = {
  // ── Commesse ────────────────────────────────────────────────────
  revenue_total: D({
    id: "revenue_total",
    nome: "Valore commesse acquisite",
    natura: "flusso",
    direzione: "su_bene",
    unita: "euro",
    significato:
      "Quanto valgono le commesse aperte nel periodo. Non è il fatturato: una commessa acquisita può non essere ancora fatturata né incassata.",
    formula:
      "Somma di importo commessa + lavori extra approvati, per le commesse non cestinate create nel periodo.",
    fonte: "Commesse (orders) e lavori extra approvati",
    dataRiferimento: "Data di creazione della commessa",
    iva: "come_in_commessa",
    filtri: ["period", "status_id", "customer_id"],
    limiti: [
      "Non è il fatturato: per le fatture emesse si guarda il Cruscotto Economico.",
      "I filtri stato e cliente valgono sul totale, non sulle scomposizioni.",
    ],
    dettaglio: { href: "/azienda/ordini", etichetta: "Apri le commesse" },
    versione: 2,
  }),
  order_avg_value: D({
    id: "order_avg_value",
    nome: "Valore medio commessa",
    natura: "flusso",
    direzione: "su_bene",
    unita: "euro",
    significato: "Importo medio delle commesse aperte nel periodo.",
    formula: "Media di importo commessa + lavori extra approvati, sulle commesse create nel periodo.",
    fonte: "Commesse (orders) e lavori extra approvati",
    dataRiferimento: "Data di creazione della commessa",
    iva: "come_in_commessa",
    filtri: ["period"],
    limiti: ["Con nessuna commessa nel periodo il database risponde 0: va letto come «nessun dato», non come valore medio zero."],
    dettaglio: { href: "/azienda/ordini", etichetta: "Apri le commesse" },
    versione: 1,
  }),
  order_avg_duration: D({
    id: "order_avg_duration",
    nome: "Tempo medio previsto di consegna",
    natura: "flusso",
    direzione: "su_male",
    unita: "giorni",
    significato:
      "Giorni che passano, in media, dalla creazione della commessa alla data di consegna prevista. È un tempo pianificato, non la durata effettiva del cantiere.",
    formula: "Media di (data prevista − data di creazione), sulle commesse create nel periodo che hanno una data prevista.",
    fonte: "Commesse (orders)",
    dataRiferimento: "Data di creazione della commessa",
    iva: "non_applicabile",
    filtri: ["period"],
    limiti: ["Le commesse senza data prevista restano fuori.", "Non misura i giorni lavorati davvero."],
    dettaglio: { href: "/azienda/ordini", etichetta: "Apri le commesse" },
    versione: 1,
  }),
  orders_count: D({
    id: "orders_count",
    nome: "Commesse aperte nel periodo",
    natura: "flusso",
    direzione: "su_bene",
    unita: "numero",
    significato: "Quante commesse sono state create nel periodo.",
    formula: "Conteggio delle commesse non cestinate create nel periodo.",
    fonte: "Commesse (orders)",
    dataRiferimento: "Data di creazione della commessa",
    iva: "non_applicabile",
    filtri: ["period", "status_id"],
    dettaglio: { href: "/azienda/ordini", etichetta: "Apri le commesse" },
    versione: 1,
  }),
  orders_open: D({
    id: "orders_open",
    nome: "Commesse in corso",
    natura: "consistenza",
    direzione: "neutra",
    unita: "numero",
    significato: "Quante commesse sono aperte adesso.",
    formula: "Conteggio delle commesse non cestinate che la regola «commessa aperta» considera ancora in lavorazione.",
    fonte: "Commesse (orders), regola commessa_aperta",
    dataRiferimento: null,
    iva: "non_applicabile",
    filtri: [],
    dettaglio: { href: "/azienda/ordini", etichetta: "Apri le commesse" },
    versione: 1,
  }),
  orders_by_status: D({
    id: "orders_by_status",
    nome: "Commesse per stato",
    natura: "consistenza",
    direzione: "neutra",
    unita: "numero",
    significato: "Come si distribuiscono oggi le commesse fra gli stati.",
    formula: "Conteggio di tutte le commesse non cestinate, raggruppate per stato attuale.",
    fonte: "Commesse (orders) e stati",
    dataRiferimento: null,
    iva: "non_applicabile",
    filtri: [],
    limiti: ["Conta anche le commesse chiuse da tempo: è la fotografia di tutto l'archivio."],
    dettaglio: { href: "/azienda/ordini", etichetta: "Apri le commesse" },
    versione: 1,
  }),

  // ── Clienti ─────────────────────────────────────────────────────
  customers_total: D({
    id: "customers_total",
    nome: "Clienti con almeno una commessa",
    natura: "consistenza",
    direzione: "su_bene",
    unita: "numero",
    significato: "Quanti clienti diversi hanno almeno una commessa.",
    formula: "Conteggio dei clienti distinti sulle commesse non cestinate.",
    fonte: "Commesse (orders)",
    dataRiferimento: null,
    iva: "non_applicabile",
    filtri: [],
    limiti: ["Chi è in anagrafica ma non ha mai avuto una commessa non è contato."],
    dettaglio: { href: "/azienda/clienti", etichetta: "Apri i clienti" },
    versione: 1,
  }),
  customers_new: D({
    id: "customers_new",
    nome: "Nuovi clienti",
    natura: "flusso",
    direzione: "su_bene",
    unita: "numero",
    significato: "Clienti la cui PRIMA commessa cade nel periodo.",
    formula: "Conteggio dei clienti la cui commessa più vecchia è stata creata nel periodo.",
    fonte: "Commesse (orders)",
    dataRiferimento: "Data della prima commessa del cliente",
    iva: "non_applicabile",
    filtri: ["period"],
    dettaglio: { href: "/azienda/clienti", etichetta: "Apri i clienti" },
    versione: 1,
  }),
  customers_top: D({
    id: "customers_top",
    nome: "Clienti per valore delle commesse",
    natura: "flusso",
    direzione: "neutra",
    unita: "euro",
    significato: "Classifica dei clienti per valore delle commesse aperte nel periodo.",
    formula: "Per cliente: somma di importo commessa + lavori extra approvati, sulle commesse create nel periodo. Primi 10.",
    fonte: "Commesse (orders) e lavori extra approvati",
    dataRiferimento: "Data di creazione della commessa",
    iva: "come_in_commessa",
    filtri: ["period"],
    limiti: ["È valore di commesse, non fatturato."],
    dettaglio: { href: "/azienda/clienti", etichetta: "Apri i clienti" },
    versione: 2,
  }),

  // ── Incassi, pagamenti, crediti ─────────────────────────────────
  revenue_real: D({
    id: "revenue_real",
    nome: "Incassato",
    natura: "flusso",
    direzione: "su_bene",
    unita: "euro",
    significato: "Soldi entrati dai clienti nel periodo. È cassa, non fatturato.",
    formula:
      "Somma degli incassi registrati sulle fatture emesse + rate segnate pagate senza fattura. Per chi fattura dall'app valgono gli incassi dell'app; le fatture importate contano solo se l'azienda non fattura dall'app.",
    fonte: "Incassi delle fatture, movimenti di cassa, rate delle commesse",
    dataRiferimento: "Data dell'incasso",
    iva: "inclusa",
    filtri: ["period"],
    dettaglio: { href: "/azienda/scadenzario", etichetta: "Apri lo scadenzario" },
    versione: 1,
  }),
  payments_real: D({
    id: "payments_real",
    nome: "Costi pagati",
    natura: "flusso",
    direzione: "su_male",
    unita: "euro",
    significato: "Costi segnati come pagati nel periodo.",
    formula: "Somma dell'importo dei costi con «pagato» attivo e data di pagamento nel periodo.",
    fonte: "Costi aziendali (company_costs)",
    dataRiferimento: "Data di pagamento del costo",
    iva: "esclusa",
    filtri: ["period"],
    limiti: [
      "È l'importo del costo senza IVA: l'uscita di cassa vera è più alta.",
      "Un costo senza data di pagamento non entra, anche se è segnato pagato.",
    ],
    dettaglio: { href: "/azienda/costi", etichetta: "Apri i costi" },
    versione: 1,
  }),
  overdue_receivables: D({
    id: "overdue_receivables",
    nome: "Crediti scaduti",
    natura: "consistenza",
    direzione: "su_male",
    unita: "euro",
    significato: "Quanto devono ancora pagare i clienti su rate già scadute.",
    formula:
      "Somma del residuo delle rate con data prevista prima di oggi. Fuori le rate a carico della finanziaria. Il residuo tiene conto dei pagamenti parziali e delle note di credito.",
    fonte: "Rate da incassare (stessa regola della scheda commessa)",
    dataRiferimento: null,
    iva: "inclusa",
    filtri: [],
    dettaglio: { href: "/azienda/scadenzario", etichetta: "Apri lo scadenzario" },
    versione: 1,
  }),
  installments_overdue: D({
    id: "installments_overdue",
    nome: "Crediti scaduti",
    natura: "consistenza",
    direzione: "su_male",
    unita: "euro",
    significato: "Stesso numero di «Crediti scaduti»: è un doppione del catalogo, tenuto per le dashboard già salvate.",
    formula:
      "Somma del residuo delle rate con data prevista prima di oggi. Fuori le rate a carico della finanziaria.",
    fonte: "Rate da incassare (stessa regola della scheda commessa)",
    dataRiferimento: null,
    iva: "inclusa",
    filtri: [],
    limiti: ["Doppione di «Crediti scaduti»: per i widget nuovi si usa quello."],
    dettaglio: { href: "/azienda/scadenzario", etichetta: "Apri lo scadenzario" },
    versione: 1,
  }),
  cashflow_forecast_30d: D({
    id: "cashflow_forecast_30d",
    nome: "Saldo previsto a 30 giorni",
    natura: "consistenza",
    direzione: "su_bene",
    unita: "euro",
    significato: "Differenza fra quello che dovrebbe entrare e quello che dovrebbe uscire nei prossimi 30 giorni. È una previsione, non un dato.",
    formula:
      "Rate da incassare con scadenza nei prossimi 30 giorni − costi non pagati con scadenza nei prossimi 30 giorni (IVA inclusa).",
    fonte: "Rate da incassare e costi aziendali",
    dataRiferimento: null,
    iva: "inclusa",
    filtri: [],
    limiti: [
      "Non parte dal saldo in banca: è il movimento atteso, non la liquidità.",
      "Lo scaduto non incassato e i costi già scaduti restano fuori.",
      "Stipendi, imposte e rate di finanziamenti non registrati fra i costi non ci sono.",
    ],
    dettaglio: { href: "/azienda/scadenzario", etichetta: "Apri lo scadenzario" },
    versione: 1,
  }),
  margin_total: D({
    id: "margin_total",
    nome: "Margine delle commesse",
    natura: "flusso",
    direzione: "su_bene",
    unita: "euro",
    significato: "Sulle commesse create nel periodo: contratto e lavori extra meno i costi registrati finora. A lavori in corso non è il guadagno.",
    formula: "Somma del margine (vista marginalità della commessa) per le commesse create nel periodo.",
    fonte: "Marginalità per commessa (v_ordine_marginalita)",
    dataRiferimento: "Data di creazione della commessa",
    iva: "esclusa",
    filtri: ["period"],
    limiti: [
      "Non è l'utile: mancano i costi generali non attribuiti alle commesse.",
      "Mancano i costi ancora da sostenere: una commessa senza costi registrati conta per il contratto intero.",
    ],
    dettaglio: { href: "/azienda/cruscotto/aziendale", etichetta: "Apri il Cruscotto Economico" },
    versione: 1,
  }),

  // ── Banca ───────────────────────────────────────────────────────
  cash_balance: D({
    id: "cash_balance",
    nome: "Saldo dei conti",
    natura: "consistenza",
    direzione: "su_bene",
    unita: "euro",
    significato: "Somma dei saldi dei conti attivi, all'ultimo aggiornamento di ciascun conto.",
    formula: "Somma del saldo corrente dei conti bancari e di cassa attivi.",
    fonte: "Conti (bank_accounts)",
    dataRiferimento: null,
    iva: "non_applicabile",
    filtri: [],
    limiti: ["Un conto non sincronizzato di recente porta un saldo vecchio.", "Non tiene conto di fidi e affidamenti."],
    dettaglio: { href: "/azienda/tesoreria", etichetta: "Apri la tesoreria" },
    versione: 1,
  }),
  bank_inflows: D({
    id: "bank_inflows",
    nome: "Entrate in banca",
    natura: "flusso",
    direzione: "su_bene",
    unita: "euro",
    significato: "Accrediti registrati sui conti nel periodo.",
    formula: "Somma dei movimenti bancari in entrata con data contabile nel periodo.",
    fonte: "Movimenti bancari (bank_transactions)",
    dataRiferimento: "Data contabile del movimento",
    iva: "non_applicabile",
    filtri: ["period"],
    limiti: ["Comprende i giroconti fra conti propri: non è tutto incasso da clienti."],
    dettaglio: { href: "/azienda/tesoreria", etichetta: "Apri la tesoreria" },
    versione: 1,
  }),
  bank_outflows: D({
    id: "bank_outflows",
    nome: "Uscite dalla banca",
    natura: "flusso",
    direzione: "su_male",
    unita: "euro",
    significato: "Addebiti registrati sui conti nel periodo.",
    formula: "Somma dei movimenti bancari in uscita con data contabile nel periodo.",
    fonte: "Movimenti bancari (bank_transactions)",
    dataRiferimento: "Data contabile del movimento",
    iva: "non_applicabile",
    filtri: ["period"],
    limiti: ["Comprende i giroconti fra conti propri."],
    dettaglio: { href: "/azienda/tesoreria", etichetta: "Apri la tesoreria" },
    versione: 1,
  }),

  // ── Marketing e vendite ─────────────────────────────────────────
  leads_new: D({
    id: "leads_new",
    nome: "Nuovi contatti",
    natura: "flusso",
    direzione: "su_bene",
    unita: "numero",
    significato: "Contatti entrati nel CRM nel periodo.",
    formula: "Conteggio dei contatti creati nel periodo.",
    fonte: "Contatti marketing (marketing_contacts)",
    dataRiferimento: "Data di creazione del contatto",
    iva: "non_applicabile",
    filtri: ["period"],
    limiti: ["Conta ogni contatto creato, anche importato o doppione: non distingue i lead validi."],
    dettaglio: { href: "/azienda/marketing/contatti", etichetta: "Apri i contatti" },
    versione: 2,
  }),
  opportunities_open: D({
    id: "opportunities_open",
    nome: "Opportunità aperte",
    natura: "consistenza",
    direzione: "neutra",
    unita: "numero",
    significato: "Trattative ancora aperte adesso.",
    formula: "Conteggio delle opportunità in stato «aperta».",
    fonte: "Opportunità (marketing_opportunities)",
    dataRiferimento: null,
    iva: "non_applicabile",
    filtri: [],
    dettaglio: { href: "/azienda/marketing/opportunita", etichetta: "Apri le opportunità" },
    versione: 1,
  }),
  pipeline_value: D({
    id: "pipeline_value",
    nome: "Valore delle trattative aperte",
    natura: "consistenza",
    direzione: "su_bene",
    unita: "euro",
    significato: "Somma del valore delle trattative ancora aperte. Non è ponderato per probabilità: è il massimo teorico.",
    formula: "Somma del valore delle opportunità in stato «aperta».",
    fonte: "Opportunità (marketing_opportunities)",
    dataRiferimento: null,
    iva: "come_in_commessa",
    filtri: [],
    limiti: ["Le opportunità senza valore contano zero.", "Non è una previsione di incasso."],
    dettaglio: { href: "/azienda/marketing/opportunita", etichetta: "Apri le opportunità" },
    versione: 1,
  }),
  opportunities_won: D({
    id: "opportunities_won",
    nome: "Opportunità vinte",
    natura: "flusso",
    direzione: "su_bene",
    unita: "numero",
    significato: "Trattative chiuse con un contratto nel periodo.",
    formula: "Conteggio delle opportunità in stato «vinta» con data di vittoria nel periodo.",
    fonte: "Opportunità (marketing_opportunities)",
    dataRiferimento: "Data di vittoria (won_at)",
    iva: "non_applicabile",
    filtri: ["period"],
    dettaglio: { href: "/azienda/marketing/opportunita", etichetta: "Apri le opportunità" },
    versione: 2,
  }),
  appointments_count: D({
    id: "appointments_count",
    nome: "Appuntamenti in calendario",
    natura: "flusso",
    direzione: "su_bene",
    unita: "numero",
    significato: "Appuntamenti con data nel periodo, qualunque sia l'esito.",
    formula: "Conteggio degli appuntamenti con data nel periodo. Fuori gli slot bloccati e gli annullati.",
    fonte: "Appuntamenti (appointments)",
    dataRiferimento: "Data dell'appuntamento",
    iva: "non_applicabile",
    filtri: ["period"],
    dettaglio: { href: "/azienda/calendario", etichetta: "Apri il calendario" },
    versione: 2,
  }),
  appointments_completed: D({
    id: "appointments_completed",
    nome: "Appuntamenti svolti",
    natura: "flusso",
    direzione: "su_bene",
    unita: "numero",
    significato: "Appuntamenti del periodo che si sono tenuti.",
    formula: "Conteggio degli appuntamenti con data nel periodo segnati come svolti (spunta o stato «completato»/«presentato»).",
    fonte: "Appuntamenti (appointments)",
    dataRiferimento: "Data dell'appuntamento",
    iva: "non_applicabile",
    filtri: ["period"],
    dettaglio: { href: "/azienda/calendario", etichetta: "Apri il calendario" },
    versione: 2,
  }),

  // ── Magazzino ───────────────────────────────────────────────────
  stock_low: D({
    id: "stock_low",
    nome: "Articoli sotto scorta",
    natura: "consistenza",
    direzione: "su_male",
    unita: "numero",
    significato: "Articoli la cui giacenza è scesa alla scorta minima o sotto.",
    formula: "Conteggio degli articoli con scorta minima impostata e quantità ≤ scorta minima.",
    fonte: "Giacenze di magazzino (warehouse_stock)",
    dataRiferimento: null,
    iva: "non_applicabile",
    filtri: [],
    limiti: ["Un articolo senza scorta minima impostata non viene mai segnalato."],
    dettaglio: { href: "/azienda/magazzino", etichetta: "Apri il magazzino" },
    versione: 1,
  }),
};

/**
 * Metriche commerciali della tappa 5, nel catalogo dal 18/12/2026
 * (`supabase/migrations/20291220213000_dashboard_metriche_commerciali.sql`).
 */
export const METRICHE_COMMERCIALI: Record<string, DefinizioneMetrica> = {
  ad_spend: D({
    id: "ad_spend",
    nome: "Spesa pubblicitaria",
    natura: "flusso",
    direzione: "su_male",
    unita: "euro",
    significato:
      "Quanto si è speso in pubblicità nel periodo, sommando i costi delle campagne registrati giorno per giorno.",
    formula:
      "Somma della spesa delle campagne con data nel periodo. Se nel periodo non c'è nessuna spesa registrata il risultato è «nessun dato», non zero.",
    fonte: "Costi delle campagne (campaign_costs), la stessa fonte della Dashboard Marketing",
    dataRiferimento: "Giorno della spesa",
    iva: "esclusa",
    filtri: ["period"],
    limiti: [
      "Conta solo la spesa registrata: quella sincronizzata da Meta e Google o inserita a mano. Un canale non collegato non compare.",
      "Agenzie, grafica e altri costi di marketing fuori dalle campagne non ci sono.",
    ],
    dettaglio: { href: "/azienda/marketing/pubblicita", etichetta: "Apri la pubblicità" },
    versione: 1,
  }),
  contracts_signed: D({
    id: "contracts_signed",
    nome: "Contratti firmati",
    natura: "flusso",
    direzione: "su_bene",
    unita: "numero",
    significato:
      "Vendite chiuse nel periodo: i preventivi accettati, più le trattative vinte che non hanno un preventivo.",
    formula:
      "Conteggio dei preventivi accettati o convertiti in commessa con data di firma nel periodo + opportunità vinte nel periodo il cui contatto non ha già un preventivo firmato.",
    fonte: "Preventivi e opportunità (marketing_vendite_periodo), la stessa regola della Dashboard Marketing",
    dataRiferimento: "Data di firma del preventivo, o data di vittoria dell'opportunità",
    iva: "non_applicabile",
    filtri: ["period"],
    limiti: [
      "Un preventivo senza data di firma conta per la sua data di creazione.",
      "Chi vede solo i contatti assegnati a sé vede solo i propri contratti; le pipeline nascoste restano fuori.",
      "Non coincide con «Opportunità vinte», che conta solo le trattative e non i preventivi.",
    ],
    dettaglio: { href: "/azienda/marketing/preventivi", etichetta: "Apri i preventivi" },
    versione: 1,
  }),
  contracts_value: D({
    id: "contracts_value",
    nome: "Valore dei contratti firmati",
    natura: "flusso",
    direzione: "su_bene",
    unita: "euro",
    significato: "Quanto valgono i contratti firmati nel periodo. È venduto, non fatturato né incassato.",
    formula:
      "Somma dell'imponibile dei preventivi accettati o convertiti con data di firma nel periodo + valore delle opportunità vinte nel periodo senza preventivo firmato.",
    fonte: "Preventivi e opportunità (marketing_vendite_periodo), la stessa regola della Dashboard Marketing",
    dataRiferimento: "Data di firma del preventivo, o data di vittoria dell'opportunità",
    iva: "esclusa",
    filtri: ["period"],
    limiti: [
      "I preventivi contano senza IVA; le opportunità senza preventivo contano per il valore scritto a mano nella trattativa.",
      "Chi vede solo i contatti assegnati a sé vede solo i propri contratti; le pipeline nascoste restano fuori.",
      "Non è il «Valore commesse acquisite», che guarda le commesse aperte e non le firme.",
    ],
    dettaglio: { href: "/azienda/marketing/preventivi", etichetta: "Apri i preventivi" },
    versione: 1,
  }),
  appointments_booked: D({
    id: "appointments_booked",
    nome: "Appuntamenti fissati",
    natura: "flusso",
    direzione: "su_bene",
    unita: "numero",
    significato:
      "Appuntamenti presi nel periodo, contati nel giorno in cui sono stati fissati e non nel giorno in cui si tengono.",
    formula:
      "Conteggio degli appuntamenti creati nel periodo. Fuori gli slot bloccati; gli annullati restano, perché erano stati fissati.",
    fonte: "Appuntamenti (appointments)",
    dataRiferimento: "Data in cui l'appuntamento è stato fissato",
    iva: "non_applicabile",
    filtri: ["period"],
    limiti: [
      "Non è «Appuntamenti in calendario», che conta per la data dell'appuntamento ed esclude gli annullati.",
      "Conta ogni tipo di appuntamento, anche quelli interni (consegne, riunioni), come le altre metriche del calendario.",
      "Un appuntamento fissato oggi per il mese prossimo conta oggi: confrontato con gli «svolti» dello stesso periodo guarda due gruppi diversi.",
    ],
    dettaglio: { href: "/azienda/calendario", etichetta: "Apri il calendario" },
    versione: 1,
  }),
};

/** Una definizione per ogni metrica attiva nel catalogo. */
export const REGISTRO_METRICHE: Record<string, DefinizioneMetrica> = { ...REGISTRO_STORICO, ...METRICHE_COMMERCIALI };

export function definizioneMetrica(id: string | null | undefined): DefinizioneMetrica | null {
  if (!id) return null;
  return REGISTRO_METRICHE[id] ?? null;
}

/** Il nome da mostrare: quello del registro, altrimenti quello del catalogo, altrimenti l'id. */
export function nomeMetrica(id: string | null | undefined, nomeCatalogo?: string | null): string {
  if (!id) return "";
  return definizioneMetrica(id)?.nome ?? nomeCatalogo ?? id;
}

/** Una consistenza non segue il periodo: il filtro va detto, non ignorato in silenzio. */
export function seguePeriodo(id: string | null | undefined): boolean {
  const d = definizioneMetrica(id);
  return d ? d.filtri.includes("period") : true;
}

/** Il confronto col periodo prima ha senso solo per i flussi. */
export function confrontabile(id: string | null | undefined): boolean {
  const d = definizioneMetrica(id);
  return !!d && d.natura === "flusso" && d.filtri.includes("period");
}

export type EsitoVariazione = "meglio" | "peggio" | "uguale" | "neutro";

/** Legge una variazione alla luce della direzione desiderata della metrica. */
export function esitoVariazione(id: string | null | undefined, deltaPct: number): EsitoVariazione {
  if (Math.abs(deltaPct) <= 0.5) return "uguale";
  const dir = definizioneMetrica(id)?.direzione ?? "neutra";
  if (dir === "neutra") return "neutro";
  const sale = deltaPct > 0;
  return (dir === "su_bene") === sale ? "meglio" : "peggio";
}

export const ETICHETTE_IVA: Record<TrattamentoIva, string> = {
  inclusa: "IVA inclusa",
  esclusa: "IVA esclusa",
  come_in_commessa: "Come inserito in commessa",
  non_applicabile: "Non riguarda l'IVA",
};
