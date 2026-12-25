/**
 * Il menu del superadmin, in un posto solo (25/12/2026): lo usano il menu a sinistra, «App» sul telefono e la ricerca.
 * Prima il telefono aveva una lista sua, ferma a metà delle pagine, e otto pagine non si raggiungevano da nessun menu.
 *
 * Il permesso di ogni voce è lo stesso della sua rotta (`adminRoutes.tsx`): lo controlla `teamPiattaformaCoerenza.test.ts`,
 * che legge questo file riga per riga; ogni voce con l'indirizzo resta quindi su una riga sola.
 */
import {
  Activity, AlertTriangle, BarChart3, Blocks, Bot, Boxes, Building, Calculator, CalendarClock, CalendarDays, CheckSquare,
  Factory, FileText, Gift, Globe, GraduationCap, HardHat, HeartHandshake, LayoutDashboard, Library, Mail, MailWarning, Megaphone,
  MessageCircle, MessageSquare, MessagesSquare, Percent, Plug, Receipt, Search, Sparkles, Sun, Target, Users, Wallet, Zap,
  Gauge, Newspaper, Handshake, FileSignature, MessageSquareText,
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
  subcategory?: string;
  /** Serve anche questo: la rotta si apre con `permission`, ma la voce riguarda solo chi ha pure l'altro. */
  anche?: PermessoAdmin;
  /** Altri modi di chiamarla: servono solo alla ricerca. */
  parole?: string;
}

export interface GruppoAdmin { id: string; label: string; icon: LucideIcon }

/** Le voci di tutti i giorni, sempre in cima e fuori dai gruppi. */
export const VOCI_QUOTIDIANE: VoceAdmin[] = [
  { title: "Dashboard", url: "/admin", icon: LayoutDashboard, permission: "can_view_platform_stats", parole: "home cruscotto inizio" },
  { title: "Attività", url: "/admin/attivita", icon: CheckSquare, permission: "can_manage_companies", parole: "task cose da fare promemoria" },
  { title: "Email", url: "/admin/email", icon: Mail, permission: "can_view_platform_stats", anche: "can_manage_companies", parole: "posta inbox" },
  { title: "Chat", url: "/admin/chat", icon: MessagesSquare, permission: "can_manage_companies", parole: "messaggi team" },
];

export const GRUPPI_ADMIN: GruppoAdmin[] = [
  { id: "sa_clienti", label: "Clienti", icon: Building },
  { id: "sa_revenue", label: "Fatturato", icon: Wallet },
  { id: "sa_sistema", label: "Salute e sistema", icon: Activity },
  { id: "sa_ai", label: "AI", icon: Sparkles },
  { id: "sa_prodotto", label: "Prodotto", icon: Blocks },
  { id: "sa_listini", label: "Listini e librerie", icon: Library },
  { id: "sa_growth", label: "Sito e partner", icon: Globe },
];

export const GRUPPI_MARKETING: GruppoAdmin[] = [
  { id: "sa_mkt_crm", label: "CRM", icon: Users },
  { id: "sa_mkt_comunicazione", label: "Comunicazione", icon: Mail },
  { id: "sa_mkt_automation", label: "Automazione & AI", icon: Zap },
];

/** Aperti la prima volta: i clienti e i soldi. Poi ognuno ritrova il menu come l'ha lasciato. */
export const GRUPPI_APERTI: Record<string, boolean> = Object.fromEntries(
  [...GRUPPI_ADMIN, ...GRUPPI_MARKETING].map(({ id }) => [id, id === "sa_clienti" || id === "sa_revenue"]),
);

export const VOCI_ADMIN: VoceAdmin[] = [
  { title: "Elenco clienti", url: "/admin/aziende", icon: Building, permission: "super_admin", subcategory: "sa_clienti", parole: "aziende imprese prove trial" },
  { title: "Utenti", url: "/admin/utenti", icon: Users, permission: "super_admin", subcategory: "sa_clienti", parole: "persone password sessioni dispositivi" },
  { title: "Assistenza", url: "/admin/cs", icon: HeartHandshake, permission: "can_manage_companies", subcategory: "sa_clienti", parole: "ticket supporto onboarding playbook customer success" },
  { title: "Portale Formazione", url: "/admin/portale-formazione", icon: GraduationCap, permission: "super_admin", subcategory: "sa_clienti", parole: "corsi lezioni video" },

  { title: "Fatturato", url: "/admin/fatturato", icon: Wallet, permission: "billing_read", subcategory: "sa_revenue", parole: "piani abbonamenti fatture promo mrr ricavi" },
  { title: "Insoluti", url: "/admin/insoluti", icon: AlertTriangle, permission: "billing_read", subcategory: "sa_revenue", parole: "crediti scaduti recupero pagamenti" },
  { title: "Clienti Servizi", url: "/admin/marketing/clienti-servizio", icon: Handshake, permission: "can_manage_marketing", subcategory: "sa_revenue", parole: "provvigioni consulenza agenzia" },
  { title: "Fatturazione Elettronica", url: "/admin/fatturazione-elettronica", icon: Receipt, permission: "super_admin", subcategory: "sa_revenue", parole: "sdi openapi" },
  { title: "Coorti di ricavo", url: "/admin/cohort", icon: BarChart3, permission: "can_view_platform_stats", subcategory: "sa_revenue", parole: "andamento cohort abbandono" },
  { title: "Modelli recupero pagamenti", url: "/admin/dunning-templates", icon: MailWarning, permission: "super_admin", subcategory: "sa_revenue", parole: "dunning solleciti email" },
  { title: "Prezzi e pacchetti SMS", url: "/admin/sms", icon: MessageSquareText, permission: "super_admin", subcategory: "sa_revenue", parole: "telnyx crediti messaggi" },

  { title: "Salute piattaforma", url: "/admin/salute", icon: Activity, permission: "can_view_platform_stats", subcategory: "sa_sistema", parole: "errori guasti cron job lavori automatici funzioni velocità" },
  { title: "Connessioni", url: "/admin/connessioni", icon: Plug, permission: "super_admin", subcategory: "sa_sistema", parole: "integrazioni chiavi api webhook caselle" },
  { title: "Consumi per azienda", url: "/admin/consumi", icon: Gauge, permission: "super_admin", subcategory: "sa_sistema", parole: "costi spesa ai spazio" },

  { title: "AI", url: "/admin/ai", icon: Sparkles, permission: "super_admin", subcategory: "sa_ai", parole: "agenti modelli prompt approvazioni memoria configurazione" },
  { title: "Silvio: riepilogo del giorno", url: "/admin/silvio", icon: Sun, permission: "super_admin", subcategory: "sa_ai", parole: "briefing assistente" },
  { title: "Messaggi programmati", url: "/admin/messaggi-programmati", icon: CalendarClock, permission: "super_admin", subcategory: "sa_ai", parole: "automazioni invii pianificati" },

  { title: "Funzionalità Azienda", url: "/admin/feature-flags", icon: Blocks, permission: "super_admin", subcategory: "sa_prodotto", parole: "funzioni attivabili interruttori feature flag moduli" },
  { title: "Gruppi di funzionalità", url: "/admin/feature-bundles", icon: Boxes, permission: "super_admin", subcategory: "sa_prodotto", parole: "bundle pacchetti moduli" },
  { title: "Annunci", url: "/admin/annunci", icon: Megaphone, permission: "can_view_platform_stats", subcategory: "sa_prodotto", parole: "avvisi comunicazioni manutenzione" },
  { title: "Novità", url: "/admin/changelog", icon: Newspaper, permission: "super_admin", subcategory: "sa_prodotto", parole: "changelog versioni aggiornamenti" },
  { title: "Modulo fotovoltaico", url: "/admin/fv-modulo", icon: Sun, permission: "super_admin", subcategory: "sa_prodotto", parole: "fv pannelli" },

  { title: "Libreria listino", url: "/admin/template-articoli", icon: Library, permission: "super_admin", subcategory: "sa_listini", parole: "aree articoli marche serie prodotti" },
  { title: "Prezzari regionali", url: "/admin/prezzari-regionali", icon: FileText, permission: "super_admin", subcategory: "sa_listini", parole: "regione computo" },
  { title: "Manodopera (costo orario)", url: "/admin/manodopera-tariffe", icon: HardHat, permission: "super_admin", subcategory: "sa_listini", parole: "tariffe operai" },
  { title: "Coefficienti TFR (ISTAT)", url: "/admin/coefficienti-tfr", icon: Percent, permission: "super_admin", subcategory: "sa_listini", parole: "rivalutazione liquidazione" },

  { title: "Traffico sito", url: "/admin/sito", icon: BarChart3, permission: "can_view_platform_stats", subcategory: "sa_growth", parole: "visite pagine" },
  { title: "Siti e Google", url: "/admin/siti", icon: Globe, permission: "can_view_platform_stats", subcategory: "sa_growth", parole: "search console analytics clic impressioni seo" },
  { title: "Referral", url: "/admin/referral", icon: Gift, permission: "super_admin", subcategory: "sa_growth", parole: "segnalatori partner provvigioni" },
  { title: "Produttori", url: "/admin/produttori", icon: Factory, permission: "super_admin", subcategory: "sa_growth", parole: "fornitori cataloghi" },
  { title: "Commercialisti", url: "/admin/commercialisti", icon: Calculator, permission: "super_admin", subcategory: "sa_growth", parole: "studi" },
];

export const VOCI_MARKETING: VoceAdmin[] = [
  { title: "Dashboard", url: "/admin/marketing/dashboard", icon: LayoutDashboard, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  { title: "Outreach", url: "/admin/marketing", icon: BarChart3, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  { title: "Contatti & Lead", url: "/admin/marketing/contatti", icon: Users, permission: "crm_operatore", subcategory: "sa_mkt_crm" },
  { title: "Form Builder", url: "/admin/marketing/form-builder", icon: FileText, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  // Solo super admin: funzione e tabelle lead_scraper_* rifiutano chiunque altro.
  { title: "Lead Scraper", url: "/admin/marketing/lead-scraper", icon: Search, permission: "super_admin", subcategory: "sa_mkt_crm" },
  { title: "Opportunità", url: "/admin/marketing/opportunita", icon: Target, permission: "crm_operatore", subcategory: "sa_mkt_crm" },
  { title: "Preventivi", url: "/admin/marketing/preventivi", icon: FileSignature, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  { title: "Calendario", url: "/admin/marketing/calendario", icon: CalendarDays, permission: "crm_operatore", subcategory: "sa_mkt_crm" },
  { title: "Sales OS", url: "/admin/marketing/sales-os", icon: Target, permission: "can_manage_marketing", subcategory: "sa_mkt_crm", parole: "vendite" },
  { title: "Simulatore ROI", url: "/admin/marketing/simulatore-roi", icon: Calculator, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  { title: "Report", url: "/admin/marketing/reportistica", icon: BarChart3, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  { title: "Email Marketing", url: "/admin/marketing/email", icon: Mail, permission: "can_manage_marketing", subcategory: "sa_mkt_comunicazione", parole: "campagne sequenze" },
  { title: "SMS Marketing", url: "/admin/marketing/sms", icon: MessageSquare, permission: "can_manage_marketing", subcategory: "sa_mkt_comunicazione" },
  // due WhatsApp diversi: quello ufficiale di Meta e quello dal telefono (gateway locale)
  { title: "WhatsApp (Meta)", url: "/admin/marketing/whatsapp", icon: MessageCircle, permission: "can_manage_marketing", subcategory: "sa_mkt_comunicazione" },
  { title: "WhatsApp dal telefono", url: "/admin/marketing/whatsapp-locale", icon: MessageCircle, permission: "can_manage_marketing", subcategory: "sa_mkt_comunicazione" },
  { title: "Automazioni", url: "/admin/marketing/automazioni", icon: Zap, permission: "can_manage_marketing", subcategory: "sa_mkt_automation" },
  { title: "Agenti AI", url: "/admin/marketing/agenti-ai", icon: Bot, permission: "can_manage_marketing", subcategory: "sa_mkt_automation" },
];

/** Le schede dentro le pagine: si trovano solo cercando, così il menu non si allunga. */
const SCHEDE: Array<VoceAdmin & { dove: string }> = [
  { title: "Piani", dove: "Fatturato", url: "/admin/fatturato?tab=piani", icon: Wallet, permission: "billing_read" },
  { title: "Fatture", dove: "Fatturato", url: "/admin/fatturato?tab=fatture", icon: Wallet, permission: "billing_read" },
  { title: "Codici promo", dove: "Fatturato", url: "/admin/fatturato?tab=promo", icon: Wallet, permission: "billing_read", parole: "sconti" },
  { title: "Solleciti", dove: "Fatturato", url: "/admin/fatturato?tab=dunning", icon: Wallet, permission: "billing_read", parole: "dunning" },
  { title: "Lavori automatici", dove: "Salute piattaforma", url: "/admin/salute?tab=job", icon: Activity, permission: "can_view_platform_stats", parole: "cron job pianificati" },
  { title: "Segnalazioni ed errori", dove: "Salute piattaforma", url: "/admin/salute?tab=segnalazioni", icon: Activity, permission: "can_view_platform_stats", parole: "guasti schermate" },
  { title: "Email non partite", dove: "Salute piattaforma", url: "/admin/salute?tab=email", icon: Activity, permission: "can_view_platform_stats", parole: "invii elastic resend" },
  { title: "Agenti e modelli", dove: "AI", url: "/admin/ai?section=config", icon: Sparkles, permission: "super_admin", parole: "prompt configurazione" },
  { title: "Consumo AI", dove: "AI", url: "/admin/ai?section=monitor&tab=usage", icon: Sparkles, permission: "super_admin", parole: "costi token spesa" },
  { title: "Approvazioni", dove: "AI", url: "/admin/ai?tab=approvals", icon: Sparkles, permission: "super_admin", parole: "silvio da approvare" },
  { title: "Import CSV", dove: "Operazioni", url: "/admin/impostazioni/operazioni?tab=import", icon: Boxes, permission: "can_view_platform_stats", parole: "importare aziende" },
  { title: "Richieste GDPR", dove: "Operazioni", url: "/admin/impostazioni/operazioni?tab=gdpr", icon: Boxes, permission: "can_view_platform_stats", parole: "privacy cancellazione dati esportazione" },
];

/** Tutte le voci che stanno nel menu. */
export const TUTTE_LE_VOCI: VoceAdmin[] = [...VOCI_QUOTIDIANE, ...VOCI_ADMIN, ...VOCI_MARKETING];

/** Una voce che ne contiene altre (es. /whatsapp-locale) si accende solo sul suo indirizzo esatto. */
export const haFigli = (url: string) => TUTTE_LE_VOCI.some((v) => v.url !== url && v.url.startsWith(url + "/"));

/** Si mostra solo a chi può aprirla: dove il permesso manca la rotta rifiuta comunque. */
export const permessa = (v: Pick<VoceAdmin, "permission" | "anche">, permessi: Permessi) =>
  permessi[v.permission] === true && (!v.anche || permessi[v.anche] === true);

export interface Trovata extends Omit<VoceAdmin, "permission" | "anche"> { dove?: string }

const PER_ID = new Map([...GRUPPI_ADMIN, ...GRUPPI_MARKETING].map((g) => [g.id, g.label]));

/** Quello che esce scrivendo nella ricerca: voci del menu, pagine delle impostazioni e schede interne, solo quelle permesse. */
export function cercaNelMenu(testo: string, permessi: Permessi, traduci: (s: string) => string = (s) => s): Trovata[] {
  if (!testo.trim()) return [];
  const puo = (p?: string) => !p || permessi[p as PermessoAdmin] === true;
  const trovate: Trovata[] = [];
  for (const v of TUTTE_LE_VOCI) {
    const gruppo = v.subcategory && PER_ID.get(v.subcategory);
    const dove = v.subcategory?.startsWith("sa_mkt") ? "Marketing" : gruppo;
    if (permessa(v, permessi) && matchesAdminSearch(testo, v.title, traduci(v.title), dove, gruppo, v.parole)) trovate.push({ ...v, dove });
  }
  for (const gruppo of ADMIN_SETTINGS_NAV) for (const v of gruppo.items) {
    if (puo(v.permission) && matchesAdminSearch(testo, v.label, traduci(v.label), v.description, "Impostazioni", gruppo.group)) {
      trovate.push({ title: v.label, url: v.url, icon: v.icon, dove: "Impostazioni" });
    }
  }
  for (const v of SCHEDE) if (puo(v.permission) && matchesAdminSearch(testo, v.title, v.dove, v.parole)) trovate.push(v);
  // Prima chi ha la parola nel nome: «email» deve dare la posta prima delle impostazioni.
  const nelNome = (v: Trovata) => matchesAdminSearch(testo, v.title, traduci(v.title));
  return [...trovate.filter(nelNome), ...trovate.filter((v) => !nelNome(v))];
}
