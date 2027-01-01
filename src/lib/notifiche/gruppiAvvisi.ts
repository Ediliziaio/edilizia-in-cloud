/**
 * Il catalogo degli avvisi: di che cosa parla ogni avviso e su quali canali si può spegnere (01/01/2027).
 *
 * Una settantina di funzioni crea avvisi, ognuna col suo `type`; gli interruttori erano cinque e tutto il resto non
 * si poteva spegnere. Qui ogni `type` sta in un gruppo, e la persona sceglie per gruppo:
 * - «Nell'app» = la campanella. Spenta, l'avviso nasce già archiviato (non si vede e non si conta) e non suona;
 * - «Telefono» = suona anche ad app chiusa, sui dispositivi in cui la persona ha acceso le notifiche;
 * - «Email» = il riepilogo del mattino, dove esiste.
 *
 * Chi decide davvero è il database (private.gruppo_avviso e private.avviso_scelto, migrazione 20300216090000): questo
 * elenco serve alle schermate. `gruppiAvvisi.test.ts` li confronta tipo per tipo: si cambiano insieme.
 * Un `type` che non sta in nessun gruppo (guasti, account, sicurezza dell'accesso, approvazioni) arriva sempre.
 */
import type { NotifPrefs } from "@/hooks/useUserNotificationPrefs";
import type { Permissions } from "@/hooks/usePermissions";

export type AreaAvvisi = "ufficio" | "campo" | "persona" | "piattaforma";
export type CanaleAvviso = "app" | "push";
/** Solo ciò che la persona ha cambiato: una voce che manca vale il valore di serie. */
export type ScelteAvvisi = Record<string, { app?: boolean; push?: boolean }>;

type ColonnaApp = Extract<keyof NotifPrefs, `${string}_in_app`>;
type ColonnaEmail = Extract<keyof NotifPrefs, `${string}_email`>;

export interface GruppoAvvisi {
  id: string;
  sezione: string;
  etichetta: string;
  dettaglio: string;
  aree: readonly ("ufficio" | "campo" | "piattaforma")[];
  /** «Telefono» acceso di serie. */
  push: boolean;
  /** I gruppi nati prima tengono la campanella nella loro colonna, che leggono anche le funzioni che creano l'avviso. */
  colonnaApp?: ColonnaApp;
  colonnaEmail?: ColonnaEmail;
  /** La campanella non si spegne: è il lavoro della persona. Il telefono sì. */
  appFissa?: boolean;
  /** Solo il telefono: la campanella non c'entra (la chat ha il suo contatore). */
  soloPush?: boolean;
  /** Nelle proprie preferenze si vede solo con almeno uno di questi permessi: a chi non riceve quegli avvisi non serve. */
  permessi?: readonly (keyof Permissions)[];
  /** Arrivano a decine: nella campanella stanno in una riga che si apre. */
  aMucchi?: boolean;
  tipi: readonly string[];
}

export const GRUPPI_AVVISI: readonly GruppoAvvisi[] = [
  { id: "messaggi", sezione: "Messaggi", etichetta: "Messaggi dai contatti", dettaglio: "WhatsApp, SMS, Messenger e Instagram in Conversazioni",
    aree: ["ufficio"], push: true, colonnaApp: "message_whatsapp_in_app", tipi: ["conversazione_messaggio", "whatsapp_risposta"] },
  { id: "email", sezione: "Messaggi", etichetta: "Email dai contatti", dettaglio: "Email di contatti e clienti in Conversazioni",
    aree: ["ufficio"], push: true, colonnaApp: "message_email_received_in_app", tipi: [] },
  { id: "chat", sezione: "Messaggi", etichetta: "Chat tra colleghi", dettaglio: "I messaggi della chat interna e dei cantieri",
    aree: ["ufficio", "campo", "piattaforma"], push: true, soloPush: true, tipi: [] },
  { id: "ticket", sezione: "Messaggi", etichetta: "Ticket di assistenza", dettaglio: "Ticket nuovi e risposte",
    aree: ["ufficio", "piattaforma"], push: true, tipi: ["ticket", "ticket_new", "ticket_reply"] },

  { id: "attivita", sezione: "Attività", etichetta: "Attività assegnate a te", dettaglio: "Quando qualcuno ti assegna un'attività o un sopralluogo",
    aree: ["ufficio", "campo", "piattaforma"], push: true, colonnaApp: "task_assigned_in_app", colonnaEmail: "task_assigned_email",
    tipi: ["task_assigned", "task_sbloccata", "task_area", "generic"] },
  { id: "menzioni", sezione: "Attività", etichetta: "Menzioni e note", dettaglio: "Quando un collega ti cita in un'attività o in una commessa",
    aree: ["ufficio", "campo", "piattaforma"], push: true, tipi: ["task_mention", "order_note"] },
  { id: "attivita_scadenza", sezione: "Attività", etichetta: "Attività in scadenza", dettaglio: "Quelle che scadono oggi",
    aree: ["ufficio", "campo", "piattaforma"], push: true, colonnaApp: "task_due_soon_in_app", colonnaEmail: "task_due_soon_email", tipi: ["task_due"] },
  { id: "attivita_ritardo", sezione: "Attività", etichetta: "Attività in ritardo", dettaglio: "Quelle già scadute",
    aree: ["ufficio", "campo", "piattaforma"], push: true, colonnaApp: "task_overdue_in_app", colonnaEmail: "task_overdue_email", tipi: ["task_overdue"] },

  { id: "contatti", sezione: "Clienti e vendite", etichetta: "Nuovi contatti e appuntamenti", dettaglio: "Richieste da Facebook e dal sito, prenotazioni, chi aspetta una chiamata",
    aree: ["ufficio", "piattaforma"], push: true,
    permessi: ["canViewMarketing", "canViewPreventivi"], tipi: ["meta_lead_assigned", "lead_ripresentato", "lead_whatsapp_agente", "attesa_operatore", "prenotazione_pubblica", "prenotazione_pubblica_modificata", "prenotazione_pubblica_annullata"] },
  { id: "preventivi", sezione: "Clienti e vendite", etichetta: "Preventivi e firme", dettaglio: "Firmati, rifiutati, in scadenza, sconti da approvare",
    aree: ["ufficio"], push: true,
    permessi: ["canViewPreventivi", "canViewOrders"], tipi: ["quote_signed", "quote_refused", "quote_expiring", "quote_approval_requested", "quote_approval_approved", "quote_approval_rejected", "quote_approval_counter_proposed",
      "documento_firmato", "documento_rifiutato", "odv_approvato", "odv_rifiutato", "sal_firmato", "verbale_firmato_cantiere"] },

  { id: "lavoro", sezione: "Cantiere", etichetta: "Il tuo lavoro", dettaglio: "Cantieri assegnati, programma, esito dei rapportini. Nell'app restano sempre",
    aree: ["ufficio", "campo"], push: true, appFissa: true,
    tipi: ["programmazione", "campo_assegnazione", "campo_domani", "campo_nota", "campo_materiale", "campo_rapportino_esito", "campo_correzione_timbratura_esito", "campo_spesa_esito"] },
  { id: "promemoria", sezione: "Cantiere", etichetta: "Promemoria di cantiere", dettaglio: "Rapportino che manca, uscita non timbrata, riepilogo del giorno",
    aree: ["ufficio", "campo"], push: true, tipi: ["campo_promemoria", "campo_digest"] },
  { id: "cantiere", sezione: "Cantiere", etichetta: "Dal cantiere all'ufficio", dettaglio: "Rapportini e spese da approvare, merce arrivata male, guasti, infortuni",
    aree: ["ufficio"], push: true,
    permessi: ["canViewOrders", "canViewGiornaleLavori", "canViewOperai", "canViewMezzi"], tipi: ["campo_rapportino_da_approvare", "rapportino_inviato", "campo_correzione_timbratura", "campo_autoassegnazione", "campo_spesa", "campo_acquisto", "mezzo_segnalazione", "mezzo_al_volo", "sicurezza_evento", "intervento_finito"] },
  { id: "timbrature", sezione: "Cantiere", etichetta: "Timbrature lontane", dettaglio: "Chi timbra a più di 500 metri dal cantiere",
    aree: ["ufficio"], push: true, aMucchi: true, permessi: ["canViewOrders", "canViewGiornaleLavori", "canViewOperai", "canViewPersone"], tipi: ["campo_geofence", "geofence_breach"] },
  { id: "commesse", sezione: "Cantiere", etichetta: "Andamento delle commesse", dettaglio: "Cambi di stato, margini, lavorazioni in ritardo",
    aree: ["ufficio"], push: false, aMucchi: true, permessi: ["canViewOrders"], tipi: ["order", "order_status_changed", "margine_commessa", "sottofase_in_ritardo"] },
  { id: "generali", sezione: "Cantiere", etichetta: "Commesse generali", dettaglio: "Garanzie e documenti in scadenza, acconti senza fideiussione, commesse in perdita. Per email il lunedì, subito se è urgente",
    aree: ["ufficio"], push: true, colonnaApp: "commesse_generali_in_app", colonnaEmail: "commesse_generali_email", tipi: ["commessa_generale_avviso"] },

  { id: "pagamenti", sezione: "Soldi", etichetta: "Pagamenti e incassi", dettaglio: "Scadenze da pagare, rate non incassate, Ri.Ba. in arrivo",
    aree: ["ufficio"], push: false, aMucchi: true,
    permessi: ["canViewScadenzario", "canViewBilling", "canViewPrevisionale"], tipi: ["uscita_scaduta", "uscita_preavviso", "rata_scaduta", "rata_preavviso", "riba_in_arrivo", "installment_due", "due_date_approaching", "ritenuta_garanzia_matura", "cashflow_alert"] },
  { id: "fatture", sezione: "Soldi", etichetta: "Fatture ricevute", dettaglio: "Fatture nuove, da verificare o senza bolla",
    aree: ["ufficio"], push: false, aMucchi: true, permessi: ["canViewBilling", "canViewScadenzario", "canViewCosts"], tipi: ["fattura_ricevuta", "warning"] },

  { id: "mezzi", sezione: "Scadenze", etichetta: "Mezzi e attrezzature", dettaglio: "Assicurazione, revisione, bollo, manutenzioni",
    aree: ["ufficio"], push: false, aMucchi: true, permessi: ["canViewMezzi"], tipi: ["mezzo_scadenza"] },
  { id: "personale", sezione: "Scadenze", etichetta: "Personale", dettaglio: "Contratti, visite, attestati in scadenza",
    aree: ["ufficio"], push: false, aMucchi: true, permessi: ["canViewPersone", "canViewOperai", "canViewEmployees"], tipi: ["hr_scadenza", "hr_contratto_scadenza", "hr_documento_operaio"] },
  { id: "documenti", sezione: "Scadenze", etichetta: "Documenti e sicurezza", dettaglio: "DURC, SOA, polizze, documenti di cantiere",
    aree: ["ufficio"], push: false, aMucchi: true, permessi: ["canViewSicurezzaCantiere", "canViewPersone", "canViewOperai", "canViewSettingsProfile"], tipi: ["documento_azienda", "sicurezza_scadenza", "durc_expiry"] },

  { id: "richieste", sezione: "Ferie e permessi", etichetta: "Richieste da approvare", dettaglio: "Le richieste di chi lavora con te",
    aree: ["ufficio", "campo"], push: true, tipi: ["hr_richiesta", "hr_richiesta_promemoria"] },
  { id: "mie_carte", sezione: "Ferie e permessi", etichetta: "Buste paga e documenti tuoi", dettaglio: "Busta paga, risposta alle tue richieste, tuoi documenti in scadenza",
    aree: ["ufficio", "campo"], push: true, tipi: ["busta_paga", "hr_richiesta_esito", "hr_scadenza_mia"] },

  { id: "tecnici", sezione: "Piattaforma", etichetta: "Controlli tecnici", dettaglio: "Lavori automatici falliti e caselle di invio. Guasti, credito AI e backup arrivano sempre",
    aree: ["piattaforma"], push: false, aMucchi: true,
    tipi: ["cron_failure", "cron_effetto_mancante", "outreach_poll_errore", "outreach_risposta_email", "outreach_riepilogo_giornaliero", "outreach_casella_errore", "outreach_casella_in_pausa", "outreach_casella_reputazione", "outreach_freno_rimbalzi"] },
];

const PER_TIPO = new Map(GRUPPI_AVVISI.flatMap((g) => g.tipi.map((tipo) => [tipo, g] as const)));
const PER_ID = new Map(GRUPPI_AVVISI.map((g) => [g.id, g]));

/** Il gruppo di un avviso. Le email dei contatti hanno lo stesso `type` dei messaggi: le distingue il testo. */
export function gruppoDellAvviso(tipo: string, testo?: string | null): GruppoAvvisi | undefined {
  if (tipo === "conversazione_messaggio" && testo?.startsWith("Email: ")) return PER_ID.get("email");
  return PER_TIPO.get(tipo);
}

/**
 * I gruppi da mostrare. «persona» è la scheda di un collega: tutti, perché i suoi permessi li decide la scheda accanto.
 * `permessi` mancante = ancora da leggere: si mostrano solo i gruppi che non ne chiedono.
 */
export function gruppiVisibili(area: AreaAvvisi, permessi?: Partial<Permissions>): GruppoAvvisi[] {
  return GRUPPI_AVVISI.filter((g) => {
    if (area === "persona") return g.aree.some((a) => a !== "piattaforma");
    if (!g.aree.includes(area)) return false;
    return area !== "ufficio" || !g.permessi || g.permessi.some((chiave) => Boolean(permessi?.[chiave]));
  });
}

/** «pagamenti:app»: un interruttore. */
export type ChiaveInterruttore = `${string}:${CanaleAvviso | "email"}`;

export function valoreInterruttore(prefs: NotifPrefs, gruppo: GruppoAvvisi, canale: CanaleAvviso | "email"): boolean {
  if (canale === "email") return gruppo.colonnaEmail ? Boolean(prefs[gruppo.colonnaEmail]) : false;
  const app = gruppo.appFissa || gruppo.soloPush
    || (gruppo.colonnaApp ? Boolean(prefs[gruppo.colonnaApp]) : prefs.avvisi_gruppi?.[gruppo.id]?.app ?? true);
  if (canale === "app") return app;
  // Senza campanella non suona: la stessa regola del database.
  return app && (prefs.avvisi_gruppi?.[gruppo.id]?.push ?? gruppo.push);
}

/** Le preferenze con gli interruttori cambiati: una riga sola da salvare. */
export function applicaInterruttori(prefs: NotifPrefs, modifiche: Partial<Record<ChiaveInterruttore, boolean>>): NotifPrefs {
  const scelte: ScelteAvvisi = { ...prefs.avvisi_gruppi };
  const prossime: NotifPrefs = { ...prefs, avvisi_gruppi: scelte };
  for (const [chiave, acceso] of Object.entries(modifiche) as [ChiaveInterruttore, boolean][]) {
    const [id, canale] = chiave.split(":") as [string, CanaleAvviso | "email"];
    const gruppo = PER_ID.get(id);
    if (!gruppo) continue;
    if (canale === "email") {
      if (gruppo.colonnaEmail) prossime[gruppo.colonnaEmail] = acceso;
    } else if (canale === "app" && gruppo.colonnaApp) {
      prossime[gruppo.colonnaApp] = acceso;
    } else {
      scelte[id] = { ...scelte[id], [canale]: acceso };
    }
  }
  return prossime;
}
