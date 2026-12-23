/**
 * Le integrazioni del superadmin: stesso manifesto e stesse schede dell'azienda (IntegrationsCatalog.tsx), con le voci
 * che la piattaforma usa davvero. Una scheda sta qui solo se il suo stato si può leggere. Le chiavi dei servizi non si
 * vedono né si cambiano da qui: Stripe e Google Maps si leggono dai controlli automatici (useServiziPiattaforma.ts),
 * le banche dai conti che le aziende hanno collegato.
 */
import { MapPin, Smartphone } from "lucide-react";
import type { IntegrationItem } from "@/components/integrations/IntegrationsCatalog";
import {
  BancaLogo, CalendariLogo, CartaLogo, ChatGptLogo, ClaudeLogo, EmailLogo, GoogleLogo, MetaAssetLogo, WhatsAppLogo,
} from "@/components/integrations/brand-logos";

function TelefonoLogo({ className }: { className?: string }) {
  return <Smartphone className={`${className ?? ""} text-emerald-600`} aria-hidden="true" />;
}

function MappeLogo({ className }: { className?: string }) {
  return <MapPin className={`${className ?? ""} text-rose-600`} aria-hidden="true" />;
}

export const INTEGRAZIONI_ADMIN: IntegrationItem[] = [
  {
    id: "claude",
    name: "Claude",
    description: "Chiedi a Claude statistiche, aziende, piani e CRM della piattaforma. Anche da Claude Code.",
    category: "ai",
    Logo: ClaudeLogo,
    gestisciMode: "popup",
    popupLargo: true,
    senzaDisconnetti: true, // si scollega dal popup: «Revoca» su ogni collegamento
    pageHref: "/admin/impostazioni/api-mcp",
    pageLabel: "Chiavi per Claude Code",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    description: "Chiedi a ChatGPT statistiche, aziende, piani e CRM della piattaforma.",
    category: "ai",
    Logo: ChatGptLogo,
    gestisciMode: "popup",
    popupLargo: true,
    senzaDisconnetti: true,
  },
  {
    id: "email",
    name: "Caselle email",
    description: "Gmail, Outlook e IMAP del team: la posta arriva in Email. Con il controllo del dominio.",
    category: "comunicazione",
    Logo: EmailLogo,
    gestisciMode: "popup",
    popupLargo: true,
    senzaDisconnetti: true,
    pageHref: "/admin/email",
    pageLabel: "Apri Email",
  },
  {
    id: "whatsapp",
    name: "WhatsApp Business",
    description: "Il numero ufficiale di Meta: messaggi con modelli approvati e invii ai contatti del CRM.",
    category: "comunicazione",
    Logo: WhatsAppLogo,
    gestisciMode: "navigate",
    senzaDisconnetti: true, // i numeri si tolgono da WhatsApp: «Rimuovi numero»
    pageHref: "/admin/marketing/whatsapp",
    pageLabel: "Apri WhatsApp",
    connectCtaLabel: "Configura",
    manageCtaLabel: "Apri",
  },
  {
    id: "whatsapp-telefono",
    name: "WhatsApp dal telefono",
    description: "I numeri collegati col QR: chat, campagne a freddo e regole di risposta.",
    category: "comunicazione",
    Logo: TelefonoLogo,
    gestisciMode: "navigate",
    senzaDisconnetti: true,
    pageHref: "/admin/marketing/whatsapp-locale/numeri",
    pageLabel: "Numeri e regole",
    connectCtaLabel: "Collega",
    manageCtaLabel: "Apri",
  },
  {
    id: "calendari",
    name: "Calendari",
    description: "Google, Apple e Outlook: gli appuntamenti del CRM finiscono nei calendari di chi li ha collegati.",
    category: "calendari",
    Logo: CalendariLogo,
    gestisciMode: "popup",
    popupLargo: true,
    senzaDisconnetti: true,
    pageHref: "/admin/impostazioni/calendari",
    pageLabel: "Calendari marketing",
  },
  {
    id: "meta",
    name: "Facebook e Instagram",
    description: "Le pagine dei tuoi brand e i moduli degli annunci: i contatti entrano nel CRM della piattaforma.",
    category: "marketing",
    Logo: MetaAssetLogo,
    gestisciMode: "popup",
    popupLargo: true,
    pageHref: "/admin/marketing/contatti",
    pageLabel: "Apri i contatti",
    troubleshoot: true,
    dettagliLabel: "Moduli e contatti",
  },
  {
    id: "siti-google",
    name: "Analytics e Search Console",
    description: "Visite e ricerche Google dei tuoi siti, aggiornate ogni giorno.",
    category: "marketing",
    Logo: GoogleLogo,
    gestisciMode: "navigate",
    senzaDisconnetti: true,
    pageHref: "/admin/siti",
    pageLabel: "Apri Siti",
    connectCtaLabel: "Configura",
    manageCtaLabel: "Apri",
  },
  {
    id: "stripe",
    name: "Stripe",
    description: "I pagamenti con carta di piani e crediti. Il collegamento è provato due volte al giorno.",
    category: "pagamenti",
    Logo: CartaLogo,
    gestisciMode: "navigate",
    senzaDisconnetti: true,
    pageHref: "/admin/impostazioni/operazioni?tab=sync&registro=stripe",
    pageLabel: "Eventi ricevuti",
    connectCtaLabel: "Apri",
    manageCtaLabel: "Apri",
  },
  {
    id: "banche",
    name: "Conti bancari",
    description: "I conti che le aziende collegano alla Tesoreria con l'Open Banking.",
    category: "pagamenti",
    Logo: BancaLogo,
    gestisciMode: "navigate",
    senzaDisconnetti: true,
    pageHref: "/admin/impostazioni/banking",
    pageLabel: "Apri Banking",
    connectCtaLabel: "Apri",
    manageCtaLabel: "Apri",
  },
  {
    id: "google-maps",
    name: "Google Maps",
    description: "La vista dall'alto dei tetti e le mappe nei preventivi.",
    category: "mappe",
    Logo: MappeLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true,
    connectCtaLabel: "Apri",
    manageCtaLabel: "Apri",
  },
];
