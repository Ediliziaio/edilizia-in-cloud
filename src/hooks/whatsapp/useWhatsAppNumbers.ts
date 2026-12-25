// MP04 — Hook React Query per gestione multi-numero WhatsApp.

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { withClientTimeout } from "@/lib/query-timeout";
import { readInvokeErrorConDettagli } from "@/lib/readInvokeError";
import { toast } from "sonner";
import type { Database, Json } from "@/integrations/supabase/types";

// Il token di Meta e il PIN della verifica in due passaggi non arrivano mai al
// browser: il database non li dà al ruolo authenticated (GRANT per colonna,
// migrazione whatsapp_numeri_segreti_e_permessi) e il PIN sta nel Vault.
export type WANumber = Omit<
  Database["public"]["Tables"]["ai_whatsapp_numbers"]["Row"],
  "access_token_encrypted" | "cloud_api_pin"
>;

// Le colonne che il browser legge. Una colonna nuova va aggiunta qui E al GRANT
// SELECT della migrazione: senza, la lettura fallisce con «permission denied».
export const WA_NUMBER_COLUMNS =
  "id, company_id, purpose, display_name, nome_account, numero, phone_number_id, waba_id, agent_id, stato, webhook_verified, quality_rating, messaging_limit_tier, messaggio_benvenuto, messaggio_fuori_orario, orario_attivo, operational_settings, daily_budget_eur, current_day_spend_eur, creato_il, updated_at" as const;

// Modificare o togliere un numero spetta a chi amministra l'azienda. Per gli
// altri il database non aggiorna niente e non dà errore: zero righe.
export const SOLO_AMMINISTRATORI_WA =
  "Solo gli amministratori dell'azienda possono modificare i numeri WhatsApp.";

/**
 * Come si chiama lo stato di un numero, per chi non è tecnico. «Attivo» solo se il numero è attivo E Meta ha
 * verificato il collegamento: la scheda del numero e la scheda WhatsApp in Integrazioni usano le stesse parole.
 */
export function etichettaStatoNumero(
  stato: string | null | undefined,
  webhookVerificato: boolean | null | undefined,
): string {
  if (stato === "active") return webhookVerificato ? "Attivo" : "Webhook da verificare";
  const nomi: Record<string, string> = {
    pending_verification: "In verifica",
    suspended: "Sospeso",
    removed: "Rimosso",
    pending: "In attesa",
  };
  return nomi[stato ?? "pending"] ?? stato ?? "In attesa";
}

/**
 * Cosa non va in un numero e cosa fare, una frase alla volta; vuoto se è tutto a posto.
 * «Webhook», «tier» e i colori di Meta non dicono niente a chi deve decidere cosa toccare.
 */
export function problemiNumero(numero: { stato?: string | null; webhook_verified?: boolean | null; quality_rating?: string | null }): { testo: string; grave: boolean }[] {
  const problemi: { testo: string; grave: boolean }[] = [];
  if (numero.stato === "suspended") problemi.push({ grave: true, testo: "È sospeso: non manda e non riceve messaggi. Ricollegalo, oppure rimuovilo se non lo usi più." });
  else if (numero.stato === "pending" || numero.stato === "pending_verification") problemi.push({ grave: false, testo: "Meta lo sta ancora controllando: di solito basta aspettare. Se dura più di un giorno, ricollegalo." });
  else if (numero.stato === "active" && !numero.webhook_verified) problemi.push({ grave: true, testo: "I messaggi dei clienti potrebbero non arrivare qui: il collegamento con Meta va verificato. Ricollegalo per sistemarlo." });
  if (numero.quality_rating === "RED") problemi.push({ grave: true, testo: "Troppe persone hanno bloccato o segnalato i messaggi: Meta può limitare il numero. Ferma gli invii di massa e scrivi solo a chi se lo aspetta." });
  else if (numero.quality_rating === "YELLOW") problemi.push({ grave: false, testo: "Alcune persone hanno bloccato o segnalato i messaggi: riduci gli invii di massa finché non torna a posto." });
  return problemi;
}

export type WAPurpose =
  | "bot_operativo"
  | "assistenza"
  | "lead"
  | "marketing"
  | "notifiche";

export type WAPurposeGroup =
  | "commerciale_marketing"
  | "operativo_cantieri"
  | "amministrazione_assistenza";

export const PURPOSE_LABELS: Record<WAPurpose, string> = {
  bot_operativo: "Operativo / Cantieri",
  assistenza: "Assistenza / Amministrazione",
  lead: "Contatti da annunci e sito",
  marketing: "Marketing e invii di massa",
  notifiche: "Notifiche automatiche",
};

export const PURPOSE_DESCRIPTIONS: Record<WAPurpose, string> = {
  bot_operativo: "Silvio legge audio, foto, bolle e documenti; aggiorna commesse, rapportini, diario e materiali.",
  assistenza: "Clienti e amministrazione aprono richieste, chiedono documenti, pagamenti, stato lavori o supporto.",
  lead: "Numero a cui scrivono i contatti che toccano «Scrivi su WhatsApp» in un annuncio o dal sito, per il primo contatto.",
  marketing: "Posta in arrivo dell'ufficio commerciale e campagne di invii di massa con modelli approvati, richiami e richieste di recensione.",
  notifiche: "Avvisi automatici su scadenze, SAL, fatture, pagamenti e promemoria di cantiere.",
};

export const PURPOSE_ORDER: WAPurpose[] = [
  "bot_operativo",
  "marketing",
  "lead",
  "assistenza",
  "notifiche",
];

export const PURPOSE_GROUP_BY_PURPOSE: Record<WAPurpose, WAPurposeGroup> = {
  bot_operativo: "operativo_cantieri",
  marketing: "commerciale_marketing",
  lead: "commerciale_marketing",
  assistenza: "amministrazione_assistenza",
  notifiche: "amministrazione_assistenza",
};

export const PURPOSE_GROUPS: Record<
  WAPurposeGroup,
  {
    label: string;
    shortLabel: string;
    description: string;
    recommendedNumber: string;
    mode: string;
    purposes: WAPurpose[];
  }
> = {
  commerciale_marketing: {
    label: "WhatsApp Commerciale / Marketing",
    shortLabel: "Marketing",
    description: "Contatti, campagne, richiami, recensioni e risposte gestite dall'ufficio commerciale.",
    recommendedNumber: "Numero commerciale",
    mode: "Silvio aiuta, risponde una persona",
    purposes: ["marketing", "lead"],
  },
  operativo_cantieri: {
    label: "WhatsApp Operativo / Cantieri",
    shortLabel: "Cantieri",
    description: "Operai, magazzino e subappaltatori mandano audio, foto, bolle e rapportini a Silvio.",
    recommendedNumber: "Numero cantieri",
    mode: "Silvio autonomo con conferme",
    purposes: ["bot_operativo"],
  },
  amministrazione_assistenza: {
    label: "WhatsApp Amministrazione / Assistenza",
    shortLabel: "Amm. / Assistenza",
    description: "Documenti, pagamenti, scadenze, richieste dei clienti e avvisi automatici.",
    recommendedNumber: "Numero amministrazione",
    mode: "Risposte automatiche, poi passa a una persona",
    purposes: ["assistenza", "notifiche"],
  },
};

export const PURPOSE_AUTONOMY: Record<WAPurpose, string> = {
  bot_operativo: "Silvio lavora in autonomia e chiede conferma prima di scrivere dati critici.",
  marketing: "L'ufficio vede le risposte e Silvio prepara bozze, richiami e priorità.",
  lead: "Silvio capisce di cosa ha bisogno il contatto e passa al commerciale quando serve una persona.",
  assistenza: "Se attiva, l’assistenza raccoglie le richieste e usa risposte predefinite.",
  notifiche: "Invio automatico, secondo le regole e solo a chi ha dato il consenso.",
};

export const PURPOSE_EXAMPLES: Record<WAPurpose, string[]> = {
  bot_operativo: [
    "Operaio invia audio di fine giornata -> bozza rapportino",
    "Magazziniere fotografa la bolla -> proposta carico materiale",
    "Subappaltatore manda foto -> allegati su commessa",
  ],
  marketing: [
    "Un contatto risponde a una campagna -> arriva all'ufficio commerciale",
    "Richiamo sul preventivo e richiesta di recensione",
    "Operatore risponde dalla chat WhatsApp",
  ],
  lead: [
    "Chi tocca «Scrivi su WhatsApp» in un annuncio",
    "Qualifica bisogno, zona e budget",
    "Crea contatto e opportunità nel CRM",
  ],
  assistenza: [
    "Cliente chiede stato cantiere o documento",
    "Apre una richiesta collegata al contatto",
    "Passa all'ufficio quando serve",
  ],
  notifiche: [
    "Promemoria pagamento o appuntamento",
    "Avviso su SAL, fattura o scadenza",
    "Messaggi di servizio con modelli approvati",
  ],
};

export type WAOperationalAiMode = "draft_only" | "confirm_critical" | "auto_with_review";

export interface WAOperationalSettings {
  ai_mode: WAOperationalAiMode;
  daily_rapportino_enabled: boolean;
  daily_rapportino_time: string;
  daily_rapportino_target: "assigned_workers" | "all_field_workers";
  ddt_requires_confirmation: boolean;
  ddt_notify_admin: boolean;
  media_auto_classify: boolean;
  media_save_to_diary: boolean;
  attendance_enabled: boolean;
  safety_escalation_enabled: boolean;
  unknown_worker_mode: "block" | "create_review_ticket";
  handoff_note: string;
}

export const DEFAULT_OPERATIONAL_SETTINGS: WAOperationalSettings = {
  ai_mode: "confirm_critical",
  daily_rapportino_enabled: false,
  daily_rapportino_time: "17:00",
  daily_rapportino_target: "assigned_workers",
  ddt_requires_confirmation: true,
  ddt_notify_admin: true,
  media_auto_classify: true,
  media_save_to_diary: true,
  attendance_enabled: true,
  safety_escalation_enabled: true,
  unknown_worker_mode: "block",
  handoff_note: "Se il messaggio è ambiguo o riguarda sicurezza, costi, contenziosi o dati non certi, fermati e chiedi conferma al responsabile.",
};

function isRecord(value: Json | null | undefined): value is Record<string, Json> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function asBoolean(value: Json | undefined, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asString<T extends string>(value: Json | undefined, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && allowed.includes(value as T) ? (value as T) : fallback;
}

export function normalizeWAOperationalSettings(value: Json | null | undefined): WAOperationalSettings {
  const raw = isRecord(value) ? value : {};
  return {
    ai_mode: asString(
      raw.ai_mode,
      ["draft_only", "confirm_critical", "auto_with_review"] as const,
      DEFAULT_OPERATIONAL_SETTINGS.ai_mode,
    ),
    daily_rapportino_enabled: asBoolean(
      raw.daily_rapportino_enabled,
      DEFAULT_OPERATIONAL_SETTINGS.daily_rapportino_enabled,
    ),
    daily_rapportino_time:
      typeof raw.daily_rapportino_time === "string" && /^\d{2}:\d{2}$/.test(raw.daily_rapportino_time)
        ? raw.daily_rapportino_time
        : DEFAULT_OPERATIONAL_SETTINGS.daily_rapportino_time,
    daily_rapportino_target: asString(
      raw.daily_rapportino_target,
      ["assigned_workers", "all_field_workers"] as const,
      DEFAULT_OPERATIONAL_SETTINGS.daily_rapportino_target,
    ),
    ddt_requires_confirmation: asBoolean(
      raw.ddt_requires_confirmation,
      DEFAULT_OPERATIONAL_SETTINGS.ddt_requires_confirmation,
    ),
    ddt_notify_admin: asBoolean(raw.ddt_notify_admin, DEFAULT_OPERATIONAL_SETTINGS.ddt_notify_admin),
    media_auto_classify: asBoolean(raw.media_auto_classify, DEFAULT_OPERATIONAL_SETTINGS.media_auto_classify),
    media_save_to_diary: asBoolean(raw.media_save_to_diary, DEFAULT_OPERATIONAL_SETTINGS.media_save_to_diary),
    attendance_enabled: asBoolean(raw.attendance_enabled, DEFAULT_OPERATIONAL_SETTINGS.attendance_enabled),
    safety_escalation_enabled: asBoolean(
      raw.safety_escalation_enabled,
      DEFAULT_OPERATIONAL_SETTINGS.safety_escalation_enabled,
    ),
    unknown_worker_mode: asString(
      raw.unknown_worker_mode,
      ["block", "create_review_ticket"] as const,
      DEFAULT_OPERATIONAL_SETTINGS.unknown_worker_mode,
    ),
    handoff_note: typeof raw.handoff_note === "string"
      ? raw.handoff_note
      : DEFAULT_OPERATIONAL_SETTINGS.handoff_note,
  };
}

/**
 * Unisce quello che la pagina del numero mostra a quello che nel database c'è già.
 *
 * Nello stesso JSON stanno anche chiavi che la pagina non conosce e che il bot legge (`bot_enabled`,
 * `ai_auto_process`, `classifica_risposte`…). Salvando solo le dodici chiavi della pagina quelle sparirebbero in
 * silenzio: un bot spento a mano nel database si riaccenderebbe al primo «Salva impostazioni». Le chiavi della
 * pagina vincono (sono quelle appena modificate), tutte le altre restano come sono.
 */
export function unisciImpostazioniOperative(
  esistenti: Json | null | undefined,
  dellaPagina: WAOperationalSettings,
): Json {
  const rimaste = isRecord(esistenti) ? esistenti : {};
  return { ...rimaste, ...dellaPagina };
}

export const WA_NUMBERS_KEY = ["whatsapp", "numbers"] as const;

/**
 * «meta»: i numeri WhatsApp Business (pagina WhatsApp). «openwa»: i gemelli
 * dei numeri WhatsApp Locale operativi (07/12/2026), per Regia e Automazioni
 * della pagina WhatsApp Locale.
 */
export type CanaleWhatsApp = "meta" | "openwa";

export function useWhatsAppNumbers(canale: CanaleWhatsApp = "meta") {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: [...WA_NUMBERS_KEY, companyId, canale],
    enabled: !!companyId,
    queryFn: async () => {
      let query = supabase
        .from("ai_whatsapp_numbers")
        .select(WA_NUMBER_COLUMNS)
        .eq("company_id", companyId!)
        .is("deleted_at", null);
      // Il gemello del numero WhatsApp Locale operativo sta nella pagina
      // WhatsApp Locale: nella pagina WhatsApp solo i numeri Meta.
      query = canale === "openwa"
        ? query.eq("provider", "openwa")
        : query.or("provider.is.null,provider.neq.openwa");
      const { data, error } = await withClientTimeout(
        query.order("creato_il", { ascending: true }),
        "Caricamento numeri WhatsApp",
      );
      if (error) throw error;
      return data as WANumber[];
    },
  });
}

export function useWhatsAppNumber(id: string | undefined) {
  return useQuery({
    queryKey: [...WA_NUMBERS_KEY, "detail", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await withClientTimeout(
        supabase
        .from("ai_whatsapp_numbers")
        .select(WA_NUMBER_COLUMNS)
        .eq("id", id!)
        .single(),
        "Caricamento numero WhatsApp",
      );
      if (error) throw error;
      return data as WANumber;
    },
  });
}

export function useWhatsAppNumbersByPurpose(canale: CanaleWhatsApp = "meta") {
  const query = useWhatsAppNumbers(canale);
  const byPurpose = (query.data ?? []).reduce<Record<WAPurpose, WANumber[]>>(
    (acc, n) => {
      const p = n.purpose as WAPurpose;
      if (!acc[p]) acc[p] = [];
      acc[p].push(n);
      return acc;
    },
    { bot_operativo: [], assistenza: [], lead: [], marketing: [], notifiche: [] },
  );
  return { ...query, byPurpose };
}

export function useDeleteWANumber() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase
        .from("ai_whatsapp_numbers")
        .update({ deleted_at: new Date().toISOString(), stato: "removed" })
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(SOLO_AMMINISTRATORI_WA);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: WA_NUMBERS_KEY });
      qc.invalidateQueries({ queryKey: ["wa", "metrics"] }); // StatsBar "Numeri attivi" (prima stale fino a 60s)
      toast.success("Numero rimosso.");
    },
    onError: (err: Error) => toast.error(`Errore: ${err.message}`),
  });
}

export interface WANumberUpdate {
  id: string;
  display_name?: string | null;
  messaggio_benvenuto?: string | null;
  messaggio_fuori_orario?: string | null;
  orario_attivo?: Json | null;
  operational_settings?: Json | null;
  daily_budget_eur?: number | null;
  agent_id?: string | null;
}

export interface ConnectPayload {
  purpose: WAPurpose;
  phone_number: string;
  phone_number_id: string;
  waba_id: string;
  access_token: string;
  display_name?: string;
  nome_account?: string;
}

export function useConnectWANumber() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: ConnectPayload) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const { data, error } = await supabase.functions.invoke("whatsapp-connect", {
        body: {
          company_id: companyId,
          purpose: payload.purpose,
          phone_number: payload.phone_number,
          phone_number_id: payload.phone_number_id,
          waba_id: payload.waba_id,
          access_token: payload.access_token,
          display_name: payload.display_name,
          nome_account: payload.nome_account,
        },
      });
      // Il motivo vero, con l'errore di Meta, invece di "non-2xx status code".
      if (error) throw new Error(await readInvokeErrorConDettagli(error));
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [...WA_NUMBERS_KEY, companyId] });
      qc.invalidateQueries({ queryKey: ["wa", "metrics"] });
      toast.success("Numero WhatsApp registrato. Completa la verifica webhook.");
    },
    onError: (err: Error) => toast.error(`Errore: ${err.message}`),
  });
}

export function useUpdateWANumberSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: WANumberUpdate) => {
      const { id, ...updates } = payload;
      const { data, error } = await supabase
        .from("ai_whatsapp_numbers")
        .update(updates)
        .eq("id", id)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(SOLO_AMMINISTRATORI_WA);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: WA_NUMBERS_KEY });
      qc.invalidateQueries({ queryKey: ["wa", "metrics"] }); // StatsBar "Numeri attivi" (prima stale fino a 60s)
      toast.success("Impostazioni salvate.");
    },
    onError: (err: Error) => toast.error(`Errore: ${err.message}`),
  });
}
