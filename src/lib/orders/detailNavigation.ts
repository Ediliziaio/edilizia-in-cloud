/** One navigation contract for desktop, mobile, notifications and old links. */
import { siMisuraSulComputo } from "./modalitaLavoro";

export type OrderDetailTab = "panoramica" | "cantiere" | "articoli" | "costi" | "finanza";
export const CANTIERE_VIEWS = [
  { value: "lavorazioni", label: "Lavorazioni", description: "Fasi, responsabili, assegnazioni e mezzi del cantiere." },
  { value: "cronoprogramma", label: "Cronoprogramma", description: "Le fasi nel tempo: date previste e reali, ritardi e avanzamento." },
  { value: "sopralluoghi", label: "Rilievi e sopralluoghi", description: "Visite, misure e verifiche tecniche collegate a questa commessa." },
  // Dal 25/11 la vista tiene TUTTE le attività della commessa, non solo quelle
  // d'ufficio: chiamarla ancora «Ufficio» mandava a cercarle altrove.
  { value: "ufficio", label: "Attività", description: "Tutte le attività della commessa: contratto, ordini, pratiche, fatture e il resto, con chi le fa e quando scadono." },
  { value: "squadra", label: "Ore e persone", description: "Chi ha lavorato, quante ore, se tornano con le timbrature. L’ufficio inserisce le ore qui." },
  // «Diario» si chiama Rapportini (31/10/2026): è lì che si leggono, si approvano e si scrivono.
  { value: "diario", label: "Rapportini", description: "Rapportini di cantiere, rendiconti al committente e giornale lavori." },
  { value: "collaudo", label: "Consegna e assistenza", description: "Collaudi, verbali, riserve e interventi di assistenza." },
  { value: "sicurezza", label: "Sicurezza", description: "POS, PSC, notifica, PiMUS, DURC: cosa serve in questo cantiere e cosa manca." },
] as const;
export type CantiereView = typeof CANTIERE_VIEWS[number]["value"];
export const ECONOMIA_VIEWS = [
  // Solo sulle commesse in appalto: OrderDetail la toglie dalle altre, dove
  // non avrebbe niente da mostrare. È il rendiconto del PERIODO: somma i rendiconti
  // giornalieri confermati (Cantiere → Rapportini → Rendiconti) e le righe scritte a mano.
  { value: "rendiconto", label: "Rendiconto", description: "Quello che hai fatto per il committente, tradotto in quello che devi fatturare." },
  { value: "margini", label: "Margini e costi", description: "Risultato della commessa, scostamenti e costi da verificare." },
  { value: "pagamenti", label: "Fatture e Incassi", description: "Rate del cliente, fatture collegate, incassi e movimenti bancari della commessa." },
  { value: "varianti", label: "Lavori extra", description: "Modifiche del contratto e dei lavori concordati." },
  { value: "sal", label: "SAL al cliente", description: "Avanzamento riconosciuto al cliente e verbali." },
] as const;
export type EconomiaView = typeof ECONOMIA_VIEWS[number]["value"] | "documenti"; // Compatibilità con i collegamenti salvati.
export const MATERIALI_VIEWS = [
  { value: "articoli", label: "Articoli e misure", description: "Cosa serve alla commessa, fase per fase, e a che punto è." },
  { value: "offerte", label: "Richieste d’offerta", description: "Prezzi chiesti ai fornitori, prima dell’ordine." },
  { value: "acquisti", label: "Ordini d’acquisto", description: "Ordini ai fornitori collegati a questa commessa." },
  { value: "bolle", label: "Bolle / DDT", description: "Bolle dei fornitori, foto dal cantiere e bolle fatte al cliente." },
  { value: "magazzino", label: "Magazzino e seriali", description: "Movimenti dei materiali, matricole e garanzie." },
] as const;
export type MaterialiView = typeof MATERIALI_VIEWS[number]["value"];
/** Costi e Fatture Fornitori (02/11/2026): tutto quello che esce dalla commessa, diviso per chi lo riceve. */
export const COSTI_VIEWS = [
  { value: "tutte", label: "Tutte", description: "Ogni uscita della commessa: quanto è pagato, quanto resta e quando scade." },
  { value: "fornitori", label: "Fornitori", description: "Fatture dei fornitori: verifica, commesse e pagamento." },
  { value: "subappaltatori", label: "Subappaltatori", description: "Ditte e contratti: SAL, ritenute, fatture e pagamenti." },
  { value: "manodopera", label: "Manodopera", description: "Ore, tariffe, budget e costi dei dipendenti." },
  { value: "altri", label: "Altri costi", description: "Comune, bolli, F24, polizze: i costi senza una fattura." },
] as const;
export type CostiView = typeof COSTI_VIEWS[number]["value"];
export function resolveEconomiaView(search: string, section?: string): EconomiaView {
  if (section === "section-pagamenti") return "pagamenti";
  // IVA e ritenute di garanzia: riepilogo e dettaglio stanno insieme in Margini e costi (22/12/2026).
  if (section === "section-ritenute" || section === "section-iva-commessa") return "margini";
  // «Chi finanzia il cantiere» sta in Margini e costi dal 01/11/2026.
  if (section === "esposizione-commessa") return "margini";
  if (section === "section-rendiconto") return "rendiconto";
  if (section === "section-sal") return "sal";
  if (section === "section-varianti") return "varianti";
  if (section === "section-fatturazione") return "pagamenti";
  if (section === "section-conto-economico" || section === "section-provvigioni") return "margini";
  if (new URLSearchParams(search).get("vista_economia") === "documenti") return "pagamenti";
  return ECONOMIA_VIEWS.find(view => view.value === new URLSearchParams(search).get("vista_economia"))?.value ?? "margini";
}
export function resolveMaterialiView(search: string, section?: string): MaterialiView {
  if (section === "section-acquisti") return "acquisti";
  if (section === "section-offerte") return "offerte";
  if (section === "section-bolle") return "bolle";
  if (section === "section-magazzino") return "magazzino";
  if (section === "section-materiali") return "articoli";
  // Il computo non ha più una scheda (31/10/2026): si carica e si apre da «Genera dal computo».
  if (section === "section-computo") return "articoli";
  return MATERIALI_VIEWS.find(view => view.value === new URLSearchParams(search).get("vista_materiali"))?.value ?? "articoli";
}
const COSTI_SECTIONS: Partial<Record<string, CostiView>> = {
  "section-uscite": "tutte",
  "section-fatture-fornitori": "fornitori",
  "section-subappaltatori": "subappaltatori",
  "section-manodopera-costi": "manodopera",
  "section-altri-costi": "altri",
};
export function resolveCostiView(search: string, section?: string): CostiView {
  if (section && Object.hasOwn(COSTI_SECTIONS, section)) return COSTI_SECTIONS[section]!;
  return COSTI_VIEWS.find(view => view.value === new URLSearchParams(search).get("vista_costi"))?.value ?? "tutte";
}
const CANTIERE_SECTIONS: Partial<Record<string, CantiereView>> = {
  "section-lavorazioni": "lavorazioni",
  "section-cronoprogramma": "cronoprogramma", "section-squadra": "lavorazioni", "section-statistiche": "squadra",
  "section-mezzi": "lavorazioni", "section-viaggi": "lavorazioni", "section-rapportini": "diario",
  "section-foto": "diario", "section-diario": "diario", "section-collaudo": "collaudo",
  "section-assistenza": "collaudo", "section-sopralluoghi": "sopralluoghi",
  "section-figure-responsabilita": "lavorazioni",
  "section-ufficio": "ufficio",
  "section-sicurezza": "sicurezza",
};
export function resolveCantiereView(search: string, section?: string): CantiereView {
  if (section && Object.hasOwn(CANTIERE_SECTIONS, section)) return CANTIERE_SECTIONS[section]!;
  const view = new URLSearchParams(search).get("vista_cantiere");
  // I vecchi link alle due viste aprono la sezione corrispondente in Rapportini.
  if (view === "rendiconti" || view === "giornale") return "diario";
  return CANTIERE_VIEWS.find(item => item.value === view)?.value ?? "lavorazioni";
}

/** Dentro «Rapportini»: le sezioni della commessa (parametro `sezione`). */
export type SezioneDiario = "rapportini" | "rendiconti" | "giornale";
export function resolveSezioneDiario(search: string, section?: string): SezioneDiario {
  if (section === "section-rapportini" || section === "section-diario" || section === "section-foto") return "rapportini";
  const p = new URLSearchParams(search);
  const vista = p.get("vista_cantiere");
  if (vista === "giornale" || vista === "rendiconti") return vista;
  const sezione = p.get("sezione");
  return sezione === "rendiconti" || sezione === "giornale" ? sezione : "rapportini";
}

export const ORDER_DETAIL_TABS = [
  { value: "panoramica", label: "Panoramica", shortLabel: "Panoramica" },
  { value: "cantiere", label: "Cantiere", shortLabel: "Cantiere" },
  { value: "articoli", label: "Articoli e Materiali", shortLabel: "Materiali" },
  { value: "costi", label: "Costi e Fatture Fornitori", shortLabel: "Costi" },
  { value: "finanza", label: "Economia, Pagamenti e SAL", shortLabel: "Economia" },
] as const satisfies readonly {
  value: OrderDetailTab;
  label: string;
  shortLabel: string;
}[];

const SECTION_TABS = {
  "section-stato": "panoramica",
  "section-assistenza": "cantiere",
  "section-sopralluoghi": "cantiere",
  "section-note": "panoramica",
  "section-ufficio": "cantiere",
  "section-sicurezza": "cantiere",
  "section-documenti": "panoramica",
  "section-lavorazioni": "cantiere",
  "section-pianificazione": "panoramica",
  // Le attività operative non stanno più in Lavorazioni (31/10/2026): i vecchi link arrivano in Panoramica.
  "section-attivita": "panoramica",
  "section-cronoprogramma": "cantiere",

  "section-rapportini": "cantiere",
  "section-collaudo": "cantiere",
  "section-foto": "cantiere",
  "section-squadra": "cantiere",
  "section-figure-responsabilita": "cantiere",
  "section-statistiche": "cantiere",
  "section-mezzi": "cantiere",
  "section-viaggi": "cantiere",
  "section-diario": "cantiere",
  "section-sal": "finanza",
  "section-materiali": "articoli",
  "section-computo": "articoli",
  "section-bolle": "articoli",
  "section-uscite": "costi",
  "section-fatture-fornitori": "costi",
  "section-subappaltatori": "costi",
  "section-altri-costi": "costi",
  "section-acquisti": "articoli",
  "section-offerte": "articoli",
  "section-magazzino": "articoli",
  "section-varianti": "finanza",
  "section-fatturazione": "finanza",
  "section-pagamenti": "finanza",
  "section-conto-economico": "finanza",
  "section-provvigioni": "finanza",
  "section-iva-commessa": "finanza",
  "section-manodopera-costi": "costi",
  "esposizione-commessa": "finanza",
  "section-ritenute": "finanza",
} as const satisfies Record<string, OrderDetailTab>;

export type OrderDetailSection = keyof typeof SECTION_TABS;
export interface OrderDetailDestination {
  tab: OrderDetailTab;
  section?: OrderDetailSection;
  cantiereView?: CantiereView;
  /** Con la vista «diario»: quale sezione mostrare. */
  sezioneDiario?: SezioneDiario;
  economiaView?: EconomiaView;
  materialiView?: MaterialiView;
  costiView?: CostiView;
}

const LEGACY_TABS: Record<string, OrderDetailDestination> = {
  stato: { tab: "panoramica", section: "section-stato" },
  campo: { tab: "cantiere", section: "section-rapportini" },
  sal: { tab: "finanza", section: "section-sal" },
  assistenza: { tab: "cantiere", section: "section-assistenza" },
  altro: { tab: "panoramica", section: "section-note" },
  ritenute: { tab: "finanza", section: "section-ritenute" },
  materiali: { tab: "articoli" },
  economia: { tab: "finanza" },
  manodopera: { tab: "cantiere", section: "section-lavorazioni" },
  documenti: { tab: "panoramica", section: "section-documenti" },
};

export function isOrderDetailTab(value: string): value is OrderDetailTab {
  return ORDER_DETAIL_TABS.some((tab) => tab.value === value);
}

export function resolveOrderDetailDestination(
  search: string,
  hash = "",
): OrderDetailDestination {
  const params = new URLSearchParams(search);
  const hashSection = hash.replace(/^#/, "");
  const section = Object.hasOwn(SECTION_TABS, hashSection)
    ? hashSection
    : params.get("section") ?? "";
  if (Object.hasOwn(SECTION_TABS, section)) {
    return {
      tab: SECTION_TABS[section as OrderDetailSection],
      section: section as OrderDetailSection,
    };
  }
  const tab = params.get("tab") ?? "panoramica";
  // Viste spostate in Costi e Fatture Fornitori (02/11/2026): notifiche e segnalibri vecchi arrivano lì.
  if (tab === "articoli" && params.get("vista_materiali") === "fatture") return { tab: "costi", section: "section-fatture-fornitori" };
  if (tab === "finanza" && params.get("vista_economia") === "manodopera") return { tab: "costi", section: "section-manodopera-costi" };
  // I mezzi si gestiscono in Cantiere → Lavorazioni e si leggono in Margini e costi: una vista in più era un doppione.
  if (tab === "costi" && params.get("vista_costi") === "noleggi") return { tab: "cantiere", section: "section-mezzi" };
  if (isOrderDetailTab(tab)) return { tab };
  return Object.hasOwn(LEGACY_TABS, tab)
    ? LEGACY_TABS[tab]
    : { tab: "panoramica" };
}

/** Keep unrelated query parameters; discard the previous area's anchor. */
export function orderDetailLocation(
  search: string,
  destination: OrderDetailDestination,
) {
  const params = new URLSearchParams(search);
  params.delete("section");
  // Senza, tornando su Economia o Materiali il vecchio indirizzo riporterebbe a Costi e Fatture Fornitori.
  if (params.get("vista_materiali") === "fatture") params.delete("vista_materiali");
  if (params.get("vista_economia") === "manodopera") params.delete("vista_economia");
  if (params.get("vista_costi") === "noleggi") params.delete("vista_costi");
  params.set(
    "tab",
    destination.section ? SECTION_TABS[destination.section] : destination.tab,
  );
  if (destination.cantiereView) {
    params.set("vista_cantiere", destination.cantiereView);
    if (resolveSezioneDiario(search) === "giornale") params.delete("pagina");
    if (destination.cantiereView === "diario" && destination.sezioneDiario && destination.sezioneDiario !== "rapportini") {
      params.set("sezione", destination.sezioneDiario);
    } else params.delete("sezione");
  }
  if (destination.economiaView) params.set("vista_economia", destination.economiaView === "documenti" ? "pagamenti" : destination.economiaView);
  if (destination.materialiView) params.set("vista_materiali", destination.materialiView);
  if (destination.costiView) params.set("vista_costi", destination.costiView);
  return {
    search: `?${params.toString()}`,
    hash: destination.section ? `#${destination.section}` : "",
  };
}

/**
 * Quando la vista «SAL al cliente» serve (15/11/2026). Prima compariva su ogni commessa, anche a chi viene
 * pagato ad acconto e saldo (serramenti) e sui lavori in appalto, dove il documento al committente è il
 * Rendiconto: due «SAL» nella stessa commessa e il rischio di fatturare due volte.
 *  - SAL già fatti: sempre (non si nasconde niente che esiste);
 *  - lavoro in appalto o figlia di una commessa generale: no (Rendiconto, o SAL di contratto della generale);
 *  - rate legate a un SAL, o un'azienda che i SAL li usa già: sì;
 *  - altrimenti no: si paga a rate. Mettere nel piano una rata «al SAL» fa comparire la vista.
 */
export function mostraSalAlCliente(p: {
  salEsistenti: number;
  inAppalto: boolean;
  figliaDiGenerale: boolean;
  rate: ReadonlyArray<{ trigger_evento?: string | null }>;
  aziendaUsaSal: boolean;
  /** Il computo della commessa è un lavoro pubblico: la vista porta alla sua contabilità. */
  lavoroPubblico?: boolean;
  /** `orders.modalita_lavoro`: se la commessa si misura sul computo, il SAL è il suo documento. */
  modalita?: string | null;
}): boolean {
  if (p.salEsistenti > 0 || p.lavoroPubblico) return true;
  if (siMisuraSulComputo(p.modalita)) return true;
  if (p.inAppalto || p.figliaDiGenerale) return false;
  if (p.rate.some((r) => r.trigger_evento === "sal_numero" || r.trigger_evento === "sal_percentuale")) return true;
  return p.aziendaUsaSal;
}
