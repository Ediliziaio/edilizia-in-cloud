import {
  User, Users, Server, Mail, Bell,
  ScrollText, Zap, Plug, Landmark, Filter,
  Webhook, CalendarDays, Wrench, Variable,
  GitBranch, Shield, KeyRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface AdminSettingsItem {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  url: string;
  permission?: "can_manage_admins" | "can_manage_companies" | "can_manage_plans" | "can_view_platform_stats";
  badge?: string;
  /** Il nome nel menu, quando la voce raccoglie più pagine o il titolo è troppo lungo. */
  voce?: string;
  /** L'`id` della voce che la raccoglie: non sta nel menu, è una scheda in alto nella pagina. */
  sotto?: string;
  /** Il nome sulla scheda, quando è diverso da `label`. */
  scheda?: string;
  /** Che cosa raccoglie: compare al passaggio del mouse. */
  spiega?: string;
  /** Altri modi di chiamarla: servono solo alla ricerca. */
  parole?: string;
}

export interface AdminSettingsGroup {
  group: string;
  items: AdminSettingsItem[];
}

// «Prodotti & Servizi» e «Modelli di cantiere» stanno nel menu principale (Clienti servizi, Librerie comuni), come l'AI,
// «Funzionalità per azienda» e WhatsApp dal telefono: l'indirizzo resta quello, cambia solo da dove ci si arriva.
export const ADMIN_SETTINGS_NAV: AdminSettingsGroup[] = [
  {
    group: "Account",
    items: [
      {
        id: "mio-profilo",
        label: "Il mio profilo",
        description: "Dati personali, sicurezza, calendari, email OAuth, notifiche",
        icon: User,
        url: "/admin/impostazioni/mio-profilo",
      },
    ],
  },
  {
    group: "Piattaforma",
    items: [
      {
        id: "super-admin",
        label: "Gestione Team",
        description: "Gestisci gli amministratori della piattaforma",
        icon: Users,
        url: "/admin/impostazioni/super-admin",
        permission: "can_manage_admins",
        voce: "Team",
      },
      {
        id: "piattaforma",
        label: "Info Piattaforma",
        description: "Configurazione generale della piattaforma",
        icon: Server,
        url: "/admin/impostazioni/piattaforma",
        permission: "can_manage_admins",
        voce: "Piattaforma",
        parole: "info manutenzione marchio",
      },
      {
        id: "email",
        label: "Email",
        description: "Provider, mittente e aspetto, dominio, invii e consegna",
        icon: Mail,
        url: "/admin/impostazioni/email",
        permission: "can_manage_admins",
      },
      {
        id: "notifiche",
        label: "Notifiche",
        description: "Avvisi per gli amministratori",
        icon: Bell,
        url: "/admin/impostazioni/notifiche",
        permission: "can_manage_admins",
      },
      {
        id: "integrazioni",
        label: "Integrazioni",
        description: "Claude e ChatGPT, caselle email, WhatsApp, calendari, Facebook e Instagram, siti Google",
        icon: Plug,
        url: "/admin/impostazioni/integrazioni",
        permission: "can_manage_admins",
      },
      {
        id: "banking",
        label: "Banking",
        description: "Collegamento Open Banking (Salt Edge) e situazione delle connessioni per azienda",
        icon: Landmark,
        url: "/admin/impostazioni/banking",
        permission: "can_manage_admins",
        sotto: "integrazioni",
        scheda: "Banche",
      },
      {
        id: "calendari",
        label: "Calendari marketing",
        description: "Calendari CRM, disponibilità e sincronizzazione Google/Apple",
        icon: CalendarDays,
        url: "/admin/impostazioni/calendari",
        permission: "can_manage_admins",
        voce: "Vendite",
        scheda: "Calendari",
        spiega: "Calendari, pipeline di vendita e filtro dei contatti Meta",
      },
      {
        id: "sequenze",
        label: "Pipeline di vendita",
        description: "Pipeline e fasi delle opportunità del CRM interno",
        icon: GitBranch,
        url: "/admin/impostazioni/sequenze",
        permission: "can_manage_admins",
        sotto: "calendari",
        scheda: "Pipeline",
      },
      {
        id: "meta-lead-esclusioni",
        label: "Filtro Lead Meta",
        description: "Campagne Meta Lead Ads da non importare nel CRM (es. reclutamento venditori)",
        icon: Filter,
        url: "/admin/impostazioni/meta-lead-esclusioni",
        permission: "can_manage_admins",
        sotto: "calendari",
        scheda: "Filtro contatti Meta",
      },
      {
        id: "campi-personalizzati",
        label: "Campi personalizzati",
        description: "Catalogo campi di sistema, copertura per oggetto e campi creati dalle aziende",
        icon: Variable,
        url: "/admin/impostazioni/campi-personalizzati",
        permission: "can_manage_admins",
      },
    ],
  },
  {
    group: "Sistema",
    items: [
      {
        id: "api-mcp",
        label: "API e MCP",
        description: "Chiavi per collegare Claude, ChatGPT e altri sistemi",
        icon: KeyRound,
        url: "/admin/impostazioni/api-mcp",
        permission: "can_manage_admins",
        voce: "API e webhook",
        scheda: "Chiavi API",
        spiega: "Chiavi, webhook in uscita e registro di quelli ricevuti",
      },
      {
        id: "webhooks",
        label: "Webhook in uscita",
        description: "Avvisi verso sistemi esterni",
        icon: Zap,
        url: "/admin/impostazioni/webhooks",
        permission: "can_manage_admins",
        sotto: "api-mcp",
        scheda: "Webhook in uscita",
      },
      {
        id: "webhook-logs",
        label: "Registro webhook",
        description: "Webhook in entrata (GoCardless, Stripe, Telnyx)",
        icon: Webhook,
        url: "/admin/impostazioni/webhook-logs",
        permission: "can_manage_admins",
        sotto: "api-mcp",
        scheda: "Webhook ricevuti",
      },
      {
        id: "sicurezza",
        label: "Sicurezza",
        description: "Stato della sicurezza della piattaforma e IP autorizzati",
        icon: Shield,
        url: "/admin/impostazioni/sicurezza",
        permission: "can_manage_admins",
        voce: "Sicurezza e registro",
        scheda: "Sicurezza",
        spiega: "Sicurezza, IP autorizzati e registro delle attività",
      },
      {
        id: "audit",
        label: "Registro Attività",
        description: "Log di tutte le azioni degli amministratori",
        icon: ScrollText,
        url: "/admin/impostazioni/audit",
        permission: "can_manage_admins",
        sotto: "sicurezza",
        scheda: "Registro attività",
      },
      {
        id: "operazioni",
        label: "Dati e privacy",
        description: "Import CSV e richieste GDPR",
        icon: Wrench,
        // dentro le impostazioni: prima /admin/operazioni usciva dal menu delle impostazioni
        url: "/admin/impostazioni/operazioni",
        permission: "can_manage_companies",
        parole: "operazioni importare csv privacy",
      },
    ],
  },
];

/** Una voce del menu delle impostazioni con le pagine che raccoglie. */
export interface VoceImpostazioni extends AdminSettingsItem { pagine: AdminSettingsItem[] }

/** Le voci di un gruppo per chi guarda, ognuna con le pagine che può aprire. */
export function vociImpostazioni(items: AdminSettingsItem[], puo: (v: AdminSettingsItem) => boolean): VoceImpostazioni[] {
  return items.filter((v) => !v.sotto).flatMap((madre) => {
    const pagine = items.filter((v) => (v === madre || v.sotto === madre.id) && puo(v));
    return pagine.length ? [{ ...madre, url: pagine[0].url, pagine }] : [];
  });
}
