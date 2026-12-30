/**
 * Il menu del superadmin, in un posto solo (25/12/2026): lo usano il menu a sinistra, «App» sul telefono e la ricerca.
 * Prima il telefono aveva una lista sua, ferma a metà delle pagine, e otto pagine non si raggiungevano da nessun menu.
 *
 * Il permesso di ogni voce è lo stesso della sua rotta (`adminRoutes.tsx`): lo controlla `teamPiattaformaCoerenza.test.ts`,
 * che legge questo file riga per riga; ogni voce con l'indirizzo resta quindi su una riga sola.
 */
import {
  Activity, AlertTriangle, BarChart3, BellRing, Blocks, Bot, Boxes, Building, Calculator, CalendarClock, CalendarDays, CheckSquare,
  ClipboardList, Contact, Euro, Factory, FileSignature, FileText, Gauge, Gift, Globe, GraduationCap, Handshake, HardHat, HeartHandshake,
  LayoutDashboard, Library, LineChart, Mail, Mails, MailWarning, Megaphone, MessageCircle, MessageSquare, MessageSquareText,
  MessagesSquare, Newspaper, Package, Percent, Plug, Receipt, Search, Send, Server, Sparkles, Sun, Tags, Target, TrendingUp, Users,
  Wallet, Zap,
  type LucideIcon,
} from "lucide-react";
import { ADMIN_SETTINGS_NAV } from "@/config/adminSettingsNav";
import type { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { matchesAdminSearch } from "@/lib/admin/navigationSearch";

type Permessi = ReturnType<typeof useSuperAdminPermissions>["permissions"];
export type PermessoAdmin = Exclude<keyof Permessi, "allowed_company_ids">;

export interface VoceAdmin {
  title: string;
  url: string;
  icon: LucideIcon;
  permission: PermessoAdmin;
  /** Il gruppo: solo per le voci del menu. */
  subcategory?: string;
  /** L'indirizzo della voce che la raccoglie: non sta nel menu, è una scheda in alto nella pagina. */
  sotto?: string;
  /** Il nome sulla scheda, quando è diverso dal titolo. */
  scheda?: string;
  /** Altri indirizzi che stanno sotto questa pagina (dettagli con un percorso diverso). */
  dentro?: string[];
  /** Che cosa raccoglie: compare al passaggio del mouse. */
  spiega?: string;
  /** Serve anche questo: la rotta si apre con `permission`, ma la voce riguarda solo chi ha pure l'altro. */
  anche?: PermessoAdmin;
  /** Altri modi di chiamarla: servono solo alla ricerca. */
  parole?: string;
}

export interface GruppoAdmin { id: string; label: string; icon: LucideIcon }

/** Le voci di tutti i giorni, sempre in cima e fuori dai gruppi. */
export const VOCI_QUOTIDIANE: VoceAdmin[] = [
  { title: "Oggi", url: "/admin", icon: LayoutDashboard, permission: "can_view_platform_stats", parole: "dashboard home cruscotto inizio" },
  { title: "Attività", url: "/admin/attivita", icon: CheckSquare, permission: "can_manage_companies", parole: "task cose da fare promemoria" },
  { title: "Posta", url: "/admin/email", icon: Mail, permission: "can_view_platform_stats", anche: "can_manage_companies", parole: "email inbox" },
  { title: "Chat", url: "/admin/chat", icon: MessagesSquare, permission: "can_manage_companies", parole: "messaggi team" },
];

/** Cinque gruppi, uno per lavoro (26/12/2026): prima erano dieci, divisi per tecnica, e i soldi stavano in cinque posti. */
export const GRUPPI_ADMIN: GruppoAdmin[] = [
  { id: "sa_clienti", label: "Clienti", icon: Contact },
  { id: "sa_soldi", label: "Soldi", icon: Euro },
  { id: "sa_vendite", label: "Vendite", icon: TrendingUp },
  { id: "sa_marketing", label: "Marketing", icon: Megaphone },
  { id: "sa_piattaforma", label: "Piattaforma", icon: Server },
];

/** Aperti la prima volta: i clienti e i soldi. Poi ognuno ritrova il menu come l'ha lasciato. */
export const GRUPPI_APERTI: Record<string, boolean> = Object.fromEntries(
  GRUPPI_ADMIN.map(({ id }) => [id, id === "sa_clienti" || id === "sa_soldi"]),
);

/**
 * Le pagine, nell'ordine del menu. Senza `sotto` è una voce del menu; con `sotto` è una scheda in alto della voce che la
 * raccoglie. In `parole` ci sono anche i nomi di prima: chi cerca «opportunità» o «outreach» trova la pagina.
 */
export const VOCI_ADMIN: VoceAdmin[] = [
  { title: "Aziende", url: "/admin/aziende", icon: Building, permission: "super_admin", subcategory: "sa_clienti", dentro: ["/admin/companies"], parole: "elenco clienti imprese prove trial" },
  ...(import.meta.env.DEV ? [{ title: "Servizi per le imprese", url: "/admin/servizi-imprese", icon: Package, permission: "super_admin", subcategory: "sa_clienti", parole: "partner richieste prezzi" } satisfies VoceAdmin] : []),
  { title: "Assistenza", url: "/admin/cs", icon: HeartHandshake, permission: "can_manage_companies", subcategory: "sa_clienti", parole: "ticket supporto onboarding playbook customer success" },
  { title: "Utenti", url: "/admin/utenti", icon: Users, permission: "super_admin", subcategory: "sa_clienti", parole: "persone password sessioni dispositivi" },
  { title: "Avvisi ai clienti", scheda: "Annunci", url: "/admin/annunci", icon: BellRing, permission: "can_view_platform_stats", subcategory: "sa_clienti", parole: "annunci comunicazioni manutenzione", spiega: "Annunci, novità e messaggi programmati" },
  { title: "Novità", url: "/admin/changelog", icon: Newspaper, permission: "super_admin", sotto: "/admin/annunci", parole: "changelog versioni aggiornamenti" },
  { title: "Messaggi programmati", url: "/admin/messaggi-programmati", icon: CalendarClock, permission: "super_admin", sotto: "/admin/annunci", parole: "automazioni invii pianificati" },
  { title: "Formazione", url: "/admin/portale-formazione", icon: GraduationCap, permission: "super_admin", subcategory: "sa_clienti", parole: "portale corsi lezioni video" },

  { title: "Fatturato", scheda: "Ricavi e fatture", url: "/admin/fatturato", icon: Wallet, permission: "billing_read", subcategory: "sa_soldi", parole: "abbonamenti fatture mrr ricavi", spiega: "Ricavi, servizi, fatture e chi resta nel tempo" },
  { title: "Chi resta nel tempo", url: "/admin/cohort", icon: BarChart3, permission: "can_view_platform_stats", sotto: "/admin/fatturato", parole: "coorti di ricavo andamento cohort abbandono" },
  { title: "Insoluti", scheda: "Da incassare", url: "/admin/insoluti", icon: AlertTriangle, permission: "billing_read", subcategory: "sa_soldi", parole: "crediti scaduti recupero pagamenti", spiega: "Chi non paga, solleciti e modelli" },
  { title: "Solleciti", url: "/admin/fatturato?tab=dunning", icon: MailWarning, permission: "billing_read", anche: "billing_write", sotto: "/admin/insoluti", parole: "dunning recupero pagamenti" },
  { title: "Modelli di sollecito", url: "/admin/dunning-templates", icon: MailWarning, permission: "super_admin", sotto: "/admin/insoluti", parole: "dunning modelli recupero pagamenti email" },
  { title: "Piani e prezzi", scheda: "Piani", url: "/admin/fatturato?tab=piani", icon: Tags, permission: "billing_read", anche: "can_manage_plans", subcategory: "sa_soldi", dentro: ["/admin/piani"], parole: "abbonamenti listino", spiega: "Piani, codici promo, funzionalità, pacchetti e SMS" },
  { title: "Codici promo", url: "/admin/fatturato?tab=promo", icon: Tags, permission: "billing_read", anche: "billing_write", sotto: "/admin/fatturato?tab=piani", parole: "sconti" },
  { title: "Funzionalità per azienda", scheda: "Funzionalità", url: "/admin/feature-flags", icon: Blocks, permission: "super_admin", sotto: "/admin/fatturato?tab=piani", parole: "funzioni attivabili interruttori feature flag moduli" },
  { title: "Pacchetti di funzioni", scheda: "Pacchetti", url: "/admin/feature-bundles", icon: Boxes, permission: "super_admin", sotto: "/admin/fatturato?tab=piani", parole: "gruppi di funzionalità bundle moduli" },
  { title: "Prezzi SMS", scheda: "SMS", url: "/admin/sms", icon: MessageSquareText, permission: "super_admin", sotto: "/admin/fatturato?tab=piani", parole: "pacchetti telnyx crediti messaggi" },
  { title: "Costi e consumi", scheda: "Per azienda", url: "/admin/consumi", icon: Gauge, permission: "super_admin", subcategory: "sa_soldi", parole: "consumi per azienda costi spesa ai spazio", spiega: "Quanto costa ogni azienda e la fatturazione elettronica" },
  { title: "Fatturazione elettronica", url: "/admin/fatturazione-elettronica", icon: Receipt, permission: "super_admin", sotto: "/admin/consumi", parole: "sdi openapi" },
  { title: "Clienti servizi", scheda: "Clienti", url: "/admin/marketing/clienti-servizio", icon: Handshake, permission: "can_manage_marketing", subcategory: "sa_soldi", parole: "provvigioni consulenza agenzia", spiega: "Clienti di consulenza e agenzia, e il catalogo dei servizi" },
  { title: "Catalogo servizi", url: "/admin/impostazioni/prodotti-servizi", icon: Package, permission: "super_admin", sotto: "/admin/marketing/clienti-servizio", parole: "prodotti & servizi" },

  { title: "Andamento", url: "/admin/marketing/dashboard", icon: LineChart, permission: "can_manage_marketing", subcategory: "sa_vendite", parole: "dashboard crm report reportistica sales os vendite numeri", spiega: "Contatti, trattative, previsioni, demo, abbonamenti, team e partner" },
  { title: "Contatti", url: "/admin/marketing/contatti", icon: Users, permission: "crm_operatore", subcategory: "sa_vendite", parole: "lead rubrica" },
  { title: "Trattative", url: "/admin/marketing/opportunita", icon: Target, permission: "crm_operatore", subcategory: "sa_vendite", parole: "opportunità pipeline" },
  { title: "Preventivi", url: "/admin/marketing/preventivi", icon: FileSignature, permission: "can_manage_marketing", subcategory: "sa_vendite", spiega: "Preventivi e simulatore ROI" },
  { title: "Simulatore ROI", url: "/admin/marketing/simulatore-roi", icon: Calculator, permission: "can_manage_marketing", sotto: "/admin/marketing/preventivi", parole: "calcolo guadagno" },
  { title: "Calendario", url: "/admin/marketing/calendario", icon: CalendarDays, permission: "crm_operatore", subcategory: "sa_vendite", parole: "appuntamenti demo" },
  { title: "Partner", scheda: "Segnalatori", url: "/admin/referral", icon: Gift, permission: "super_admin", subcategory: "sa_vendite", parole: "referral segnalatori provvigioni", spiega: "Segnalatori, produttori e commercialisti" },
  { title: "Produttori", url: "/admin/produttori", icon: Factory, permission: "super_admin", sotto: "/admin/referral", parole: "fornitori cataloghi" },
  { title: "Commercialisti", url: "/admin/commercialisti", icon: Calculator, permission: "super_admin", sotto: "/admin/referral", parole: "studi" },

  { title: "Contatto a freddo", scheda: "Invii e risposte", url: "/admin/marketing", icon: Send, permission: "can_manage_marketing", subcategory: "sa_marketing", parole: "outreach sequenze liste", spiega: "Email a freddo e ricerca di nuove imprese" },
  // Solo super admin: funzione e tabelle lead_scraper_* rifiutano chiunque altro.
  { title: "Trova imprese", url: "/admin/marketing/lead-scraper", icon: Search, permission: "super_admin", sotto: "/admin/marketing", parole: "lead scraper" },
  { title: "Campagne", scheda: "Email", url: "/admin/marketing/email", icon: Mails, permission: "can_manage_marketing", subcategory: "sa_marketing", dentro: ["/admin/campagne"], parole: "email marketing sequenze", spiega: "Email, SMS e WhatsApp ufficiale" },
  { title: "SMS Marketing", scheda: "SMS", url: "/admin/marketing/sms", icon: MessageSquare, permission: "can_manage_marketing", sotto: "/admin/marketing/email", parole: "campagne" },
  // due WhatsApp diversi: quello ufficiale di Meta e quello dal telefono (gateway locale)
  { title: "WhatsApp (Meta)", url: "/admin/marketing/whatsapp", icon: MessageCircle, permission: "can_manage_marketing", sotto: "/admin/marketing/email", parole: "campagne broadcast" },
  { title: "WhatsApp dal telefono", url: "/admin/marketing/whatsapp-locale", icon: MessageCircle, permission: "can_manage_marketing", subcategory: "sa_marketing" },
  { title: "Automazioni", url: "/admin/marketing/automazioni", icon: Zap, permission: "can_manage_marketing", subcategory: "sa_marketing", parole: "flussi" },
  { title: "Agenti vocali e chat", url: "/admin/marketing/agenti-ai", icon: Bot, permission: "can_manage_marketing", subcategory: "sa_marketing", parole: "agenti ai telefonici" },
  { title: "Sito e moduli", scheda: "Traffico", url: "/admin/sito", icon: Globe, permission: "can_view_platform_stats", subcategory: "sa_marketing", parole: "traffico sito visite pagine", spiega: "Traffico, dati di Google e moduli di contatto" },
  { title: "Moduli di contatto", scheda: "Moduli", url: "/admin/marketing/form-builder", icon: FileText, permission: "can_manage_marketing", sotto: "/admin/sito", parole: "form builder" },

  { title: "Salute", url: "/admin/salute", icon: Activity, permission: "can_view_platform_stats", subcategory: "sa_piattaforma", parole: "salute piattaforma errori guasti cron job lavori automatici funzioni velocità", spiega: "Guasti, lavori automatici, AI, connessioni e sincronizzazioni" },
  { title: "AI", url: "/admin/ai", icon: Sparkles, permission: "super_admin", subcategory: "sa_piattaforma", parole: "agenti modelli prompt approvazioni memoria configurazione" },
  { title: "Librerie comuni", scheda: "Listino", url: "/admin/template-articoli", icon: Library, permission: "super_admin", subcategory: "sa_piattaforma", parole: "libreria listino aree articoli marche serie prodotti", spiega: "Listino, prezzari, manodopera, TFR, fotovoltaico e modelli di cantiere" },
  { title: "Prezzari regionali", scheda: "Prezzari", url: "/admin/prezzari-regionali", icon: FileText, permission: "super_admin", sotto: "/admin/template-articoli", parole: "regione computo" },
  { title: "Manodopera (costo orario)", scheda: "Manodopera", url: "/admin/manodopera-tariffe", icon: HardHat, permission: "super_admin", sotto: "/admin/template-articoli", parole: "tariffe operai" },
  { title: "Coefficienti TFR (ISTAT)", scheda: "TFR", url: "/admin/coefficienti-tfr", icon: Percent, permission: "super_admin", sotto: "/admin/template-articoli", parole: "rivalutazione liquidazione" },
  { title: "Fotovoltaico", url: "/admin/fv-modulo", icon: Sun, permission: "super_admin", sotto: "/admin/template-articoli", parole: "modulo fv pannelli incentivi" },
  { title: "Modelli di cantiere", url: "/admin/impostazioni/modelli-cantiere", icon: ClipboardList, permission: "super_admin", sotto: "/admin/template-articoli", parole: "rapportino verbale moduli" },
];

/** Le schede dentro le pagine: si trovano solo cercando, così il menu non si allunga. */
const SCHEDE: Array<VoceAdmin & { dove: string }> = [
  { title: "Riepilogo di Silvio", dove: "Oggi", url: "/admin?vista=Silvio", icon: Sun, permission: "super_admin", parole: "briefing assistente giorno" },
  { title: "Previsioni di vendita", dove: "Andamento", url: "/admin/marketing/dashboard?sezione=previsioni", icon: Target, permission: "can_manage_marketing", parole: "sales os ritmo forecast punteggio" },
  { title: "Report di vendita e pubblicità", dove: "Andamento", url: "/admin/marketing/dashboard?sezione=vendite", icon: BarChart3, permission: "can_manage_marketing", parole: "report reportistica call center meta google ads" },
  { title: "Siti e Google", dove: "Sito e moduli", url: "/admin/sito?scheda=google", icon: Globe, permission: "can_view_platform_stats", parole: "search console analytics clic impressioni seo" },
  { title: "Fatture", dove: "Fatturato", url: "/admin/fatturato?tab=fatture", icon: Wallet, permission: "billing_read" },
  { title: "Lavori automatici", dove: "Salute", url: "/admin/salute?tab=job", icon: Activity, permission: "can_view_platform_stats", parole: "cron job pianificati" },
  { title: "Segnalazioni ed errori", dove: "Salute", url: "/admin/salute?tab=segnalazioni", icon: Activity, permission: "can_view_platform_stats", parole: "guasti schermate" },
  { title: "Email non partite", dove: "Salute", url: "/admin/salute?tab=email", icon: Activity, permission: "can_view_platform_stats", parole: "invii elastic resend" },
  { title: "Connessioni", dove: "Salute", url: "/admin/salute?tab=connessioni", icon: Plug, permission: "super_admin", parole: "integrazioni chiavi api webhook caselle" },
  { title: "Sincronizzazioni", dove: "Salute", url: "/admin/salute?tab=sync", icon: Activity, permission: "can_view_platform_stats", parole: "registro stripe calendario google recupero pagamenti operazioni" },
  { title: "Salute dell’AI", dove: "Salute", url: "/admin/salute?tab=diagnostica", icon: Activity, permission: "can_view_platform_stats", parole: "credito chiavi render agenti strumenti" },
  { title: "Agenti e modelli", dove: "AI", url: "/admin/ai?section=config", icon: Sparkles, permission: "super_admin", parole: "prompt configurazione" },
  { title: "Consumo AI", dove: "AI", url: "/admin/ai?section=monitor&tab=usage", icon: Sparkles, permission: "super_admin", parole: "costi token spesa" },
  { title: "Approvazioni", dove: "AI", url: "/admin/ai?tab=approvals", icon: Sparkles, permission: "super_admin", parole: "silvio da approvare" },
  { title: "Import CSV", dove: "Dati e privacy", url: "/admin/impostazioni/operazioni?tab=import", icon: Boxes, permission: "can_manage_companies", parole: "importare aziende" },
  { title: "Richieste GDPR", dove: "Dati e privacy", url: "/admin/impostazioni/operazioni?tab=gdpr", icon: Boxes, permission: "can_manage_companies", parole: "privacy cancellazione dati esportazione" },
];

/** Tutte le pagine che si raggiungono dal menu: le voci e le schede che raccolgono. */
export const TUTTE_LE_VOCI: VoceAdmin[] = [...VOCI_QUOTIDIANE, ...VOCI_ADMIN];

/** Si mostra solo a chi può aprirla: dove il permesso manca la rotta rifiuta comunque. */
export const permessa = (v: Pick<VoceAdmin, "permission" | "anche">, permessi: Permessi) =>
  permessi[v.permission] === true && (!v.anche || permessi[v.anche] === true);

/** Una voce del menu con le pagine che chi guarda può aprire. */
export interface VoceMenuAdmin extends VoceAdmin { pagine: VoceAdmin[] }

/** Le voci del menu per chi guarda: porta alla prima pagina che può aprire, e sparisce se non può aprirne nessuna. */
export function vociDelMenu(voci: VoceAdmin[], permessi: Permessi): VoceMenuAdmin[] {
  return voci.filter((v) => !v.sotto).flatMap((madre) => {
    const pagine = voci.filter((v) => v === madre || v.sotto === madre.url).filter((v) => permessa(v, permessi));
    return pagine.length ? [{ ...madre, url: pagine[0].url, pagine }] : [];
  });
}

/** La pagina del menu a cui appartiene un indirizzo: il percorso più lungo, e a pari percorso quella con la sua `?tab=`. */
export function paginaDi(pathname: string, search = ""): VoceAdmin | undefined {
  const via = pathname.replace(/\/+$/, "") || "/";
  const cercati = new URLSearchParams(search);
  let migliore: VoceAdmin | undefined;
  let punti = -1;
  for (const v of TUTTE_LE_VOCI) {
    const [percorso, query] = v.url.split("?");
    if (query && ![...new URLSearchParams(query)].every(([k, x]) => cercati.get(k) === x) && via === percorso) continue;
    for (const p of [percorso, ...(v.dentro ?? [])]) {
      if (via !== p && (p === "/admin" || !via.startsWith(p + "/"))) continue;
      const valore = p.length * 2 + (query && via === percorso ? 1 : 0);
      if (valore > punti) { punti = valore; migliore = v; }
    }
  }
  return migliore;
}

/** La voce del menu che raccoglie una pagina (lei stessa, se è già una voce). */
export const madreDi = (pagina: VoceAdmin): VoceAdmin => TUTTE_LE_VOCI.find((v) => v.url === pagina.sotto) ?? pagina;

export const gruppoDi = (pagina: VoceAdmin) => GRUPPI_ADMIN.find((g) => g.id === madreDi(pagina).subcategory);

/** Il percorso delle impostazioni si apre col loro menu, tranne le pagine che stanno nel menu principale. */
export const eImpostazione = (pathname: string) =>
  pathname.startsWith("/admin/impostazioni") && !paginaDi(pathname);

export interface Trovata extends Omit<VoceAdmin, "permission" | "anche"> { dove?: string }

/** Quello che esce scrivendo nella ricerca: voci del menu, pagine delle impostazioni e schede interne, solo quelle permesse. */
export function cercaNelMenu(testo: string, permessi: Permessi, traduci: (s: string) => string = (s) => s): Trovata[] {
  if (!testo.trim()) return [];
  const puo = (p?: string) => !p || permessi[p as PermessoAdmin] === true;
  const trovate: Trovata[] = [];
  for (const v of TUTTE_LE_VOCI) {
    const dove = v.sotto ? madreDi(v).title : gruppoDi(v)?.label;
    if (permessa(v, permessi) && matchesAdminSearch(testo, v.title, traduci(v.title), dove, gruppoDi(v)?.label, v.parole)) trovate.push({ ...v, dove });
  }
  for (const gruppo of ADMIN_SETTINGS_NAV) for (const v of gruppo.items) {
    if (puo(v.permission) && matchesAdminSearch(testo, v.label, traduci(v.label), v.description, "Impostazioni", gruppo.group, v.parole)) {
      trovate.push({ title: v.label, url: v.url, icon: v.icon, dove: "Impostazioni" });
    }
  }
  for (const v of SCHEDE) if (puo(v.permission) && matchesAdminSearch(testo, v.title, v.dove, v.parole)) trovate.push(v);
  // Prima chi ha la parola nel nome: «sicurezza» deve dare la sua pagina prima di chi la nomina soltanto.
  const nelNome = (v: Trovata) => matchesAdminSearch(testo, v.title, traduci(v.title));
  return [...trovate.filter(nelNome), ...trovate.filter((v) => !nelNome(v))];
}
