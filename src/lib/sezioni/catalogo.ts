/**
 * Le sezioni che un'azienda può spegnere (26/12/2026): una scheda per ognuna, letta da menu, telefono, ricerca,
 * impostazioni e guardia degli indirizzi. Per aggiungerne una basta una riga qui.
 *
 * Spegnere nasconde e basta: i dati restano, e ciò che gira da solo continua (`resta` lo dice prima di spegnere).
 * Fuori apposta: Attività, Commesse, Clienti, Fatture e ciò su cui le altre pagine si appoggiano.
 */
import type { LucideIcon } from "lucide-react";
import {
  BarChart3, BookOpen, BookOpenCheck, Bot, Euro, FileSignature, GraduationCap, Image, Landmark, LayoutPanelTop, LifeBuoy, Mail,
  Megaphone, MessageCircle, MessageSquare, PhoneCall, PieChart, Share2, ShieldAlert, Star, TrendingUp, UserCheck, Warehouse, Workflow,
} from "lucide-react";
import { macroAreas } from "@/lib/sidebarConfig";
import { requisitoSoddisfatto, type StatoPiano } from "@/lib/impostazioni/pianoImpostazioni";

export interface Sezione {
  id: string;
  titolo: string;
  /** A cosa serve, in parole di chi ci lavora. */
  descrizione: string;
  icona: LucideIcon;
  /** Gli indirizzi della sezione: valgono anche per tutto ciò che sta sotto. */
  percorsi: string[];
  /** Le pagine delle Impostazioni che senza la sezione non servono. */
  impostazioni?: string[];
  /** Cosa continua anche da spenta: se c'è, prima di spegnere si chiede conferma. */
  resta?: string;
}
export interface GruppoSezioni { id: string; titolo: string; sezioni: Sezione[] }

const A = "/azienda";
export const GRUPPI_SEZIONI: GruppoSezioni[] = [
  { id: "progettazione", titolo: "Progettazione", sezioni: [
    { id: "render", titolo: "Render AI", descrizione: "Le immagini di come verrà il lavoro", icona: Image, percorsi: [`${A}/render`], impostazioni: ["catalogo-render"] },
    { id: "planimetrie", titolo: "Planimetrie", descrizione: "Piante disegnate, misure e versioni", icona: LayoutPanelTop, percorsi: [`${A}/planimetrie`, `${A}/render/planimetrie`] },
  ] },
  { id: "cantieri", titolo: "Cantieri e lavori", sezioni: [
    { id: "provvigioni", titolo: "Provvigioni", descrizione: "I compensi dei venditori sulle commesse", icona: Euro, percorsi: [], resta: "Le provvigioni già registrate restano nei costi, così i margini delle commesse non cambiano." },
    { id: "magazzino", titolo: "Magazzino", descrizione: "Giacenze, carichi e scarichi", icona: Warehouse, percorsi: [`${A}/magazzino`] },
    { id: "assistenza", titolo: "Assistenza", descrizione: "Richieste dei clienti e manutenzioni", icona: LifeBuoy, percorsi: [`${A}/assistenza`, `${A}/manutenzione`, `${A}/impianti`], resta: "I clienti con l’area privata possono ancora aprire richieste: nessuno le vedrebbe finché la sezione è spenta." },
    { id: "firma_elettronica", titolo: "Firma elettronica", descrizione: "Documenti da firmare a distanza", icona: FileSignature, percorsi: [`${A}/firma-elettronica`], resta: "I documenti già inviati si possono ancora firmare, e i preventivi si mandano in firma come prima." },
    { id: "sicurezza_cantiere", titolo: "Sicurezza cantiere", descrizione: "POS, documenti e controlli di sicurezza", icona: ShieldAlert, percorsi: [`${A}/sicurezza-cantiere`] },
  ] },
  { id: "amministrazione", titolo: "Amministrazione", sezioni: [
    { id: "controllo_gestione", titolo: "Controllo di gestione", descrizione: "Bilancio, margini e punto di pareggio", icona: PieChart, percorsi: [`${A}/controllo-gestione`] },
    { id: "prima_nota", titolo: "Prima nota", descrizione: "Entrate e uscite giorno per giorno", icona: BookOpen, percorsi: [`${A}/prima-nota`] },
    { id: "tesoreria", titolo: "Tesoreria", descrizione: "Conti correnti e movimenti di banca", icona: Landmark, percorsi: [`${A}/tesoreria`], resta: "I conti collegati continuano ad aggiornarsi." },
    { id: "contabilita_generale", titolo: "Contabilità generale", descrizione: "Partita doppia, mastrini e registri", icona: BookOpenCheck, percorsi: [`${A}/contabilita-generale`] },
    { id: "analisi_acquisti", titolo: "Analisi acquisti", descrizione: "Quanto e da chi si compra", icona: BarChart3, percorsi: [`${A}/analisi-acquisti`] },
    { id: "previsionale", titolo: "Previsionale", descrizione: "Incassi e spese dei prossimi mesi", icona: TrendingUp, percorsi: [`${A}/previsionale`] },
  ] },
  { id: "persone", titolo: "Persone", sezioni: [
    { id: "personale", titolo: "Gestione del personale", descrizione: "Dipendenti, presenze, ferie e cedolini", icona: UserCheck, percorsi: [`${A}/personale`] },
    { id: "formazione", titolo: "Formazione", descrizione: "Corsi da creare e da seguire", icona: GraduationCap, percorsi: [`${A}/corsi`, `${A}/formazione`] },
  ] },
  { id: "marketing", titolo: "Marketing", sezioni: [
    { id: "reportistica", titolo: "Reportistica", descrizione: "I numeri di vendite e marketing", icona: PieChart, percorsi: [`${A}/marketing/reportistica`, `${A}/marketing/sales-os`] },
    { id: "pubblicita", titolo: "Pubblicità", descrizione: "Campagne su Facebook, Instagram e Google", icona: Megaphone, percorsi: [`${A}/marketing/pubblicita`], resta: "Le campagne attive continuano a girare e a spendere: per fermarle mettile in pausa prima di spegnere." },
    { id: "social", titolo: "Gestione social", descrizione: "Post da preparare e pubblicare", icona: Share2, percorsi: [`${A}/marketing/social`], resta: "I post già programmati vengono pubblicati lo stesso." },
    { id: "reputazione", titolo: "Reputazione", descrizione: "Recensioni e risposte ai clienti", icona: Star, percorsi: [`${A}/marketing/reputazione`] },
  ] },
  { id: "comunicazione", titolo: "Automazioni e comunicazione", sezioni: [
    { id: "automazioni", titolo: "Automazioni", descrizione: "Messaggi e passaggi che partono da soli", icona: Workflow, percorsi: [`${A}/automazioni`, `${A}/automazioni-task`], resta: "Le automazioni attive continuano a partire: per fermarle disattivale prima di spegnere." },
    { id: "email_marketing", titolo: "Email marketing", descrizione: "Campagne email ai tuoi contatti", icona: Mail, percorsi: [`${A}/marketing/email`], resta: "Le campagne già programmate partono lo stesso." },
    { id: "sms", titolo: "SMS", descrizione: "Messaggi singoli e campagne", icona: MessageSquare, percorsi: [`${A}/sms`, `${A}/sms-marketing`], resta: "Gli SMS già programmati partono lo stesso." },
    { id: "whatsapp", titolo: "WhatsApp", descrizione: "Conversazioni e invii con i clienti", icona: MessageCircle, percorsi: [`${A}/whatsapp`, `${A}/whatsapp-locale`], resta: "I numeri collegati continuano a ricevere messaggi e il bot a rispondere." },
    { id: "centralino", titolo: "Centralino", descrizione: "Chiamate e numeri di telefono", icona: PhoneCall, percorsi: [`${A}/centralino`], resta: "I numeri collegati continuano a ricevere chiamate." },
    { id: "agenti_ai", titolo: "Agenti AI", descrizione: "Assistenti che parlano con i clienti", icona: Bot, percorsi: [`${A}/agenti-ai`], resta: "Gli agenti attivi continuano a rispondere: per fermarli disattivali prima di spegnere." },
  ] },
];

export const SEZIONI: Sezione[] = GRUPPI_SEZIONI.flatMap((g) => g.sezioni);

const percorso = (url: string) => url.split(/[?#]/)[0].replace(/\/+$/, "");
const sotto = (p: string, base: string) => p === base || p.startsWith(`${base}/`);

/** La sezione a cui appartiene un indirizzo, impostazioni comprese. */
export function sezioneDiIndirizzo(url: string): Sezione | undefined {
  const p = percorso(url);
  // Vince l'indirizzo più preciso: «render/planimetrie» è delle planimetrie, non dei render.
  let trovata: Sezione | undefined, lunghezza = 0;
  for (const s of SEZIONI) for (const b of [...s.percorsi, ...(s.impostazioni ?? []).map((i) => `${A}/impostazioni/${i}`)]) {
    if (b.length > lunghezza && sotto(p, b)) { trovata = s; lunghezza = b.length; }
  }
  return trovata;
}

export const indirizzoSpento = (url: string, spente: ReadonlySet<string>): boolean => {
  if (spente.size === 0) return false;
  const s = sezioneDiIndirizzo(url);
  return !!s && spente.has(s.id);
};

/** Il piano comanda: ciò che l'azienda non ha comprato non compare fra gli interruttori. */
export function sezioneNelPiano(s: Sezione, piano: StatoPiano): boolean {
  if (s.id === "provvigioni") return true;
  const voci = macroAreas.flatMap((a) => a.items).filter((v) => sezioneDiIndirizzo(v.url)?.id === s.id);
  return voci.some((v) => requisitoSoddisfatto(
    v.moduleKey || v.featureKey ? { moduli: v.moduleKey ? [v.moduleKey] : undefined, funzioni: v.featureKey ? [v.featureKey] : undefined } : undefined, piano));
}
