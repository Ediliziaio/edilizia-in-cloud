/**
 * IntegrationsCatalog — manifest dichiarativo delle integrazioni
 *
 * Definisce TUTTE le integrazioni esposte nella griglia di
 * /azienda/impostazioni/integrazioni. Il file principale (SettingsIntegrations.tsx)
 * resta una shell: leggere/modificare integrazioni qui = aggiungere righe al
 * manifest, non riscrivere JSX.
 *
 * Dal 05/10/2026 ogni integrazione è una scheda, anche quelle che prima erano
 * pannelli aperti sopra la griglia (calendari e caselle del team, conti
 * bancari, incassi con carta): i dettagli stanno nel loro popup.
 *
 * Tipi di "gestisci":
 *  - "popup":           il click apre un Dialog con `popupComponent` dentro
 *  - "navigate":        il click naviga direttamente a `pageHref` (no popup)
 *  - "external-wizard": apre un componente che è già un Dialog (gestisce il
 *                       proprio open state via prop `open`/`onOpenChange`)
 */
import type React from "react";
import {
  BancaLogo,
  BrandIconShell,
  CalendariLogo,
  CartaLogo,
  ChatGptLogo,
  GeminiLogo,
  CarburanteLogo,
  FattureLogo,
  GoogleDriveLogo,
  GpsLogo,
  ScontriniLogo,
  TelepassLogo,
  ClaudeLogo,
  GoogleAdsLogo,
  GoogleBusinessProfileLogo,
  MetaAssetLogo,
  WhatsAppLogo,
  EmailLogo,
} from "./brand-logos";

/** Quattro gruppi: con uno per tipo di servizio metà dei filtri conteneva una scheda sola (22/12/2026). */
export type IntegrationCategory = "ai" | "messaggi" | "marketing" | "gestione";

export const CATEGORY_LABELS: Record<IntegrationCategory | "tutte", string> = {
  tutte: "Tutte",
  ai: "Assistenti AI",
  messaggi: "Messaggi e calendari",
  marketing: "Pubblicità e social",
  gestione: "Gestione aziendale",
};

export const CATEGORY_ORDER: Array<IntegrationCategory | "tutte"> = ["tutte", "ai", "messaggi", "marketing", "gestione"];

export type IntegrationGestisciMode = "popup" | "navigate" | "external-wizard";

/**
 * Renderizzato dentro un Dialog wrapper gestito da IntegrationsGrid.
 * Il componente riceve `onClose` per chiudere il dialog dall'interno e, se ha
 * più sezioni, `scheda` per aprirsi già su quella giusta (es. dal riquadro
 * «Da sistemare»).
 */
export type PopupComponentProps = { onClose: () => void; scheda?: string };

/**
 * Renderizzato direttamente come Dialog (il componente gestisce il proprio open).
 * Esempio: MetaIntegrationWizard.
 */
export type ExternalWizardProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export type IntegrationItem = {
  id: string;
  name: string;
  description: string;
  category: IntegrationCategory;
  /** Icona brand renderizzata dentro BrandIconShell 40x40 */
  Logo: React.FC<{ className?: string }> | (() => React.ReactElement);
  /** Comportamento del CTA "Gestisci" / click sulla card */
  gestisciMode: IntegrationGestisciMode;
  popupComponent?: React.FC<PopupComponentProps>;
  externalWizardComponent?: React.FC<ExternalWizardProps>;
  /** Pagina dedicata (kebab menu); senza, la voce di menu non c'è. */
  pageHref?: string;
  /** Voce di menu per la pagina dedicata (default: "Vai alla pagina"). */
  pageLabel?: string;
  /** Popup largo: per gli elenchi del team (persone, account, record DNS). */
  popupLargo?: boolean;
  /**
   * Niente «Disconnetti» nel menu della scheda: la voce c'è SOLO dove disconnette davvero. Oggi è Meta, che apre il
   * proprio wizard già sulla conferma. Per tutte le altre il collegamento si toglie altrove (nel popup della scheda,
   * dal profilo di ognuno): una voce che si limita a portare in un'altra pagina non va chiamata «Disconnetti».
   */
  senzaDisconnetti?: boolean;
  /** Si apre anche a chi non può modificare le integrazioni: il popup ha già la sua sola lettura. */
  apribileInLettura?: boolean;
  /** Nascondi dalla griglia il pulsante "Gestisci" se non è connesso (raro) */
  hideManageWhenDisconnected?: boolean;
  /** Override label CTA quando non connesso (default: "Collega") */
  connectCtaLabel?: string;
  /** Override label CTA quando connesso (default: "Gestisci") */
  manageCtaLabel?: string;
  /** Mostra "Risolvi problemi" nel kebab (richiede onTroubleshoot sulla grid) */
  troubleshoot?: boolean;
  /** Mostra "Moduli lead" nel kebab quando connesso (richiede onManageForms) */
  leadFormsMenu?: boolean;
  /** Voce del kebab che apre il popup della scheda anche quando il pulsante porta altrove (es. «Ricollega») */
  dettagliLabel?: string;
};

/**
 * Helper per renderizzare un logo "raw" (es: MetaAssetLogo che non è un SVG singolo)
 * dentro la BrandIconShell. Usato dalle card.
 */
export function renderLogo(
  Logo: IntegrationItem["Logo"],
  shellClassName?: string,
  logoClassName = "h-6 w-6",
): React.ReactElement {
  return (
    <BrandIconShell className={shellClassName}>
      <Logo className={logoClassName} />
    </BrandIconShell>
  );
}

/**
 * Catalogo statico delle integrazioni. L'ordine qui = l'ordine nella griglia
 * (per categoria, come le pillole del filtro).
 * Per aggiungerne una nuova: append + categoria + Logo + gestisciMode.
 *
 * NOTA: il popupComponent/externalWizardComponent NON è incluso qui per evitare
 * import circolari e per tenere il manifest leggero. Viene passato dalla
 * pagina alla grid (`popupRegistry`, `externalWizardRegistry`).
 *
 * Nomi corti (la scheda ne tiene due righe) e descrizioni di due o tre righe:
 * prima «WhatsApp Business + Bot AI» si tagliava e le descrizioni finivano
 * a metà frase.
 */
export const INTEGRATIONS_CATALOG: IntegrationItem[] = [
  // Claude e ChatGPT sono due card separate: si collegano in modo diverso
  // (Claude anche con chiave per Claude Code/Desktop, ChatGPT solo con accesso
  // OAuth) e ognuna mostra solo i propri collegamenti.
  {
    id: "claude",
    name: "Claude",
    description:
      "Chiedi a Claude i dati del gestionale e fagli creare contatti e attività.",
    category: "ai",
    Logo: ClaudeLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true, // si scollega dal popup: «Revoca» su ogni collegamento
    pageHref: "/azienda/impostazioni/api",
    pageLabel: "Chiavi API",
    connectCtaLabel: "Collega",
    manageCtaLabel: "Gestisci",
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    description:
      "Chiedi a ChatGPT i dati del gestionale e fagli creare contatti e attività.",
    category: "ai",
    Logo: ChatGptLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true, // si scollega dal popup: «Revoca» su ogni collegamento
    pageHref: "/azienda/impostazioni/api",
    pageLabel: "Chiavi API",
    connectCtaLabel: "Collega",
    manageCtaLabel: "Gestisci",
  },
  {
    // Visibile solo quando serve: vedi GEMINI_APERTO_IN_ITALIA in lib/aiConnector.
    id: "gemini",
    name: "Gemini",
    description:
      "I dati del gestionale in Gemini. Per ora Google lo apre solo negli Stati Uniti.",
    category: "ai",
    Logo: GeminiLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true, // si scollega dal popup: «Revoca» su ogni collegamento
    connectCtaLabel: "Collega",
    manageCtaLabel: "Gestisci",
  },
  {
    // Prima «Email Provider»: la scheda guardava solo le caselle di chi
    // apriva la pagina, mentre sopra c'era il pannello di tutto il team.
    // Ora è una sola scheda: caselle del team + controllo del dominio.
    id: "email",
    name: "Caselle email",
    description:
      "Gmail, Outlook e le altre caselle del team dentro Conversazioni.",
    category: "messaggi",
    Logo: EmailLogo,
    gestisciMode: "popup",
    popupLargo: true,
    senzaDisconnetti: true,
    pageHref: "/azienda/impostazioni/mio-profilo?tab=email",
    pageLabel: "Le mie caselle",
    connectCtaLabel: "Collega",
    manageCtaLabel: "Gestisci",
  },
  {
    id: "whatsapp",
    name: "WhatsApp Business",
    description:
      "Messaggi ai clienti e assistente di cantiere per rapportini, foto e presenze.",
    category: "messaggi",
    Logo: WhatsAppLogo,
    gestisciMode: "navigate",
    senzaDisconnetti: true, // i numeri si tolgono da WhatsApp: «Rimuovi numero»
    pageHref: "/azienda/whatsapp",
    pageLabel: "Apri WhatsApp",
    connectCtaLabel: "Configura",
    manageCtaLabel: "Apri",
  },
  {
    // Fino al 22/12/2026 era un pannello aperto sopra la griglia, alto mezza pagina.
    // La scheda c'è solo per le aziende a cui il servizio è abilitato (SettingsIntegrations).
    id: "whatsapp-locale",
    name: "WhatsApp Locale",
    description:
      "Il WhatsApp dei tuoi telefoni, collegato inquadrando un codice.",
    category: "messaggi",
    Logo: WhatsAppLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true, // ogni numero si scollega nel popup
    pageHref: "/azienda/whatsapp-locale",
    pageLabel: "Apri WhatsApp Locale",
    connectCtaLabel: "Collega",
    manageCtaLabel: "Apri",
  },
  {
    id: "calendari",
    name: "Calendari",
    description:
      "Gli appuntamenti del gestionale su Google, Apple e Outlook.",
    category: "messaggi",
    Logo: CalendariLogo,
    gestisciMode: "popup",
    popupLargo: true,
    senzaDisconnetti: true,
    pageHref: "/azienda/impostazioni/mio-profilo?tab=calendari",
    pageLabel: "I miei calendari",
    connectCtaLabel: "Collega",
    manageCtaLabel: "Gestisci",
  },
  {
    id: "meta",
    name: "Facebook e Instagram",
    description:
      "Pagine, recensioni e contatti che arrivano dai tuoi annunci.",
    category: "marketing",
    Logo: MetaAssetLogo,
    gestisciMode: "external-wizard",
    pageHref: "/azienda/marketing/social",
    pageLabel: "Apri Social",
    troubleshoot: true,
    leadFormsMenu: true,
  },
  {
    id: "google-ads",
    name: "Google Ads",
    description:
      "Le campagne su Google imparano da vendite e appuntamenti veri.",
    category: "marketing",
    Logo: GoogleAdsLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true, // si scollega dal popup: «Scollega»
    pageHref: "/azienda/marketing/pubblicita",
    pageLabel: "Apri Pubblicità",
  },
  {
    id: "google-business",
    name: "Google Business Profile",
    description:
      "Le recensioni della tua scheda Google, con risposte automatiche.",
    category: "marketing",
    Logo: GoogleBusinessProfileLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true, // si scollega dal popup: «Scollega»
    pageHref: "/azienda/marketing/reputazione",
    pageLabel: "Apri Reputazione",
  },
  // Banca e incassi: le schede compaiono solo col piano e il permesso
  // Tesoreria (filtro in SettingsIntegrations.tsx).
  {
    id: "banca",
    name: "Conti bancari",
    description:
      "Il conto dell'azienda in sola lettura: i movimenti arrivano da soli e si abbinano a fatture e costi.",
    category: "gestione",
    Logo: BancaLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true,
    pageHref: "/azienda/tesoreria",
    pageLabel: "Apri Tesoreria",
    connectCtaLabel: "Collega",
    manageCtaLabel: "Gestisci",
  },
  {
    id: "google-drive",
    name: "Google Drive",
    description:
      "Una copia dei documenti di ogni commessa, in cartelle già ordinate.",
    category: "gestione",
    Logo: GoogleDriveLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true,
  },
  {
    id: "stripe",
    name: "Pagamenti con carta",
    description:
      "Incassa con carta e manda il link di pagamento dalle fatture.",
    category: "gestione",
    Logo: CartaLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true,
    connectCtaLabel: "Attiva",
    manageCtaLabel: "Gestisci",
  },
  {
    id: "telepass",
    name: "Telepass",
    description:
      "Carichi il file e ogni pedaggio trova furgone e commessa.",
    category: "gestione",
    Logo: TelepassLogo,
    gestisciMode: "navigate",
    pageHref: "/azienda/mezzi/pedaggi",
    senzaDisconnetti: true,
    connectCtaLabel: "Apri",
    manageCtaLabel: "Apri",
  },
  {
    id: "carburante",
    name: "Carte carburante",
    description:
      "Carichi il file e ogni rifornimento trova furgone e commessa.",
    category: "gestione",
    Logo: CarburanteLogo,
    gestisciMode: "navigate",
    pageHref: "/azienda/mezzi/pedaggi?tipo=carburante",
    senzaDisconnetti: true,
    connectCtaLabel: "Apri",
    manageCtaLabel: "Apri",
  },
  {
    id: "gps",
    name: "GPS dei furgoni",
    description:
      "Dice in quale cantiere si è fermato ogni furgone. Con Geotab o Webfleet.",
    category: "gestione",
    Logo: GpsLogo,
    gestisciMode: "popup",
    senzaDisconnetti: true,
  },
  {
    id: "fatture",
    name: "Programma di fatturazione",
    description:
      "Le fatture fatte con Fatture in Cloud, Aruba o Fattura24 arrivano qui.",
    category: "gestione",
    Logo: FattureLogo,
    gestisciMode: "navigate",
    pageHref: "/azienda/impostazioni/fatturazione",
    senzaDisconnetti: true,
    connectCtaLabel: "Apri",
    manageCtaLabel: "Apri",
  },
  {
    id: "cassa-in-cloud",
    name: "Cassa in Cloud",
    description: "Gli scontrini del negozio arrivano qui, accanto alle fatture.",
    category: "gestione",
    Logo: ScontriniLogo,
    apribileInLettura: true,
    gestisciMode: "popup",
    senzaDisconnetti: true,
  },
];
