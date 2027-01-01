import { filtriRicercaContatti, filtriRicercaParole } from "@/lib/ricerca/ricercaContatti";
import { stageCommercialUpload } from "@/lib/commercial/storage";
/**
 * src/lib/api/surveys.ts — API client modulo Sopralluoghi
 *
 * Tutte le query rispettano il pattern Supabase con check `error` esplicito.
 * Errori user-friendly in italiano, log a console.error.
 */
import { righeToccate } from "@/lib/impostazioni/erroriPerUtente";
import { supabase } from "@/integrations/supabase/client";
import { withSurveyDoorProducts } from "@/lib/surveys/doorSurvey";
import { normalizzaMimeFile } from "@/lib/documenti/filePersonale";
import { schemaPerTipo } from "@/lib/surveys/sezioniPerTipo";
import { withEnergySurveyProducts, shouldEnrichEnergySurvey } from "@/lib/surveys/energySurvey";
import type {
  SurveyRow,
  SurveyTemplateRow,
  SurveyAreaRow,
  SurveyElementRow,
  SurveyMediaRow,
  SurveyMediaType,
  TemplateSchema,
} from "@/types/surveys";

/**
 * TTL (in secondi) per i signed URL dei media del sopralluogo.
 * 7 giorni è un compromesso fra: link condivisibili (email/WA brevi) e
 * tempi di refresh ragionevoli — getSurvey rigenera l'URL ad ogni load,
 * quindi anche dopo la scadenza il tecnico vede le foto al login successivo.
 */
const SURVEY_MEDIA_SIGNED_URL_TTL_SEC = 60 * 60 * 24 * 7;

// ─── TEMPLATES ──────────────────────────────────────────────────────────────

export async function listTemplates(category?: string): Promise<SurveyTemplateRow[]> {
  // Usa la RPC che restituisce solo i template ENABLED per la company corrente
  // (filtrabili via SettingsSopralluoghi). Fallback su query diretta se RPC
  // non disponibile (graceful degradation).
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data, error } = await (supabase as any).rpc("list_survey_templates_with_settings");
    if (error) throw error;
    let rows = (data ?? []) as Array<SurveyTemplateRow & { enabled_for_company: boolean }>;
    rows = rows.filter((r) => r.enabled_for_company);
    if (category) rows = rows.filter((r) => r.category === category);
    return rows.map(t => withEnergySurveyProducts(withSurveyDoorProducts(t)));
  } catch {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let q = (supabase as any).from("survey_templates").select("*").eq("is_active", true);
    if (category) q = q.eq("category", category);
    const { data, error } = await q
      .order("is_system", { ascending: false })
      .order("name", { ascending: true });
    if (error) {
      console.error("[surveys] listTemplates failed", error);
      throw new Error("Impossibile caricare i template del rilievo");
    }
    return ((data ?? []) as SurveyTemplateRow[]).map(t => withEnergySurveyProducts(withSurveyDoorProducts(t)));
  }
}

export async function getTemplate(id: string, enrichEnergy = true): Promise<SurveyTemplateRow> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("survey_templates").select("*").eq("id", id).maybeSingle();
  if (error) {
    console.error("[surveys] getTemplate failed", error);
    throw new Error("Impossibile caricare il template");
  }
  if (!data) throw new Error("Template non trovato");
  const template=withSurveyDoorProducts(data as SurveyTemplateRow);
  return enrichEnergy ? withEnergySurveyProducts(template) : template;
}

// ─── SURVEYS ────────────────────────────────────────────────────────────────

export interface CreateSurveyInput {
  appointment_id?: string | null;
  template_id: string;
  client_id?: string | null;
  /** Contatto CRM (prospect non ancora cliente). */
  contact_id?: string | null;
  /** Opportunità CRM: il suo contatto si eredita in contact_id. */
  opportunity_id?: string | null;
  order_id?: string | null;
  technician_id?: string | null;
  scheduled_at?: string | null;
  address?: string | null;
  address_number?: string | null;
  city?: string | null;
  zip?: string | null;
  province?: string | null;
  notes?: string | null;
  mode?: "structured" | "express";
  ruolo_misure?: "preliminare" | "definitivo" | null;
  tipo?: TipoSopralluogo;
}

export async function createSurvey(
  input: CreateSurveyInput,
  /** L'azienda in cui si sta lavorando (useEffectiveCompanyId). */
  companyIdEffettiva?: string | null,
): Promise<SurveyRow> {
  // L'azienda è quella aperta, non quella del profilo: un super admin entrato in
  // un'azienda non ne ha nessuna e chi lavora su più aziende creava il
  // sopralluogo in quella di casa. Il profilo resta il ripiego.
  let companyId = companyIdEffettiva ?? null;
  if (!companyId) {
    const { data: profile } = await supabase
      .from("profiles" as never)
      .select("company_id")
      .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
      .maybeSingle();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    companyId = (profile as any)?.company_id ?? null;
  }
  if (!companyId) throw new Error("Nessuna azienda aperta: entra in un'azienda per creare il sopralluogo");

  let appuntamento: { id: string; scheduled_at: string | null; technician_id: string | null } | null = null;
  if (input.appointment_id) {
    const { data: a, error } = await supabase.from("appointments")
      .select("id, order_id, appointment_date, appointment_time, assigned_to")
      .eq("id", input.appointment_id).eq("company_id", companyId).maybeSingle();
    if (error || !a || !input.order_id || a.order_id !== input.order_id) throw new Error("Appuntamento non disponibile per questa commessa.");
    // Non creare un secondo rilievo se l'appuntamento è già collegato.
    const { data: esistente, error: erroreEsistente } = await supabase.from("surveys").select("*")
      .eq("appointment_id", a.id).eq("company_id", companyId).is("deleted_at", null).limit(1).maybeSingle();
    if (erroreEsistente) throw new Error("Non è stato possibile verificare il rilievo collegato.");
    if (esistente) {
      if (esistente.order_id !== input.order_id) throw new Error("Il rilievo dell'appuntamento appartiene a un'altra commessa.");
      // Stesso confine di getSurvey: i tipi generati non includono tutti i campi del rilievo.
      return esistente as unknown as SurveyRow;
    }
    appuntamento = { id: a.id, technician_id: a.assigned_to,
      scheduled_at: a.appointment_date && a.appointment_time ? new Date(`${a.appointment_date}T${a.appointment_time}`).toISOString() : null };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("surveys")
    .insert({
      company_id: companyId,
      template_id: input.template_id,
      client_id: input.client_id ?? null,
      contact_id: input.contact_id ?? null,
      opportunity_id: input.opportunity_id ?? null,
      order_id: input.order_id ?? null,
      technician_id: appuntamento ? appuntamento.technician_id : input.technician_id ?? null,
      scheduled_at: appuntamento ? appuntamento.scheduled_at : input.scheduled_at ?? null,
      ...(appuntamento ? {appointment_id: appuntamento.id} : {}),
      address: input.address ?? null,
      address_number: input.address_number ?? null,
      city: input.city ?? null,
      zip: input.zip ?? null,
      province: input.province ?? null,
      notes: input.notes ?? null,
      mode: input.mode ?? "structured",
      status: "draft",
      ruolo_misure: input.ruolo_misure ?? null,
      // Senza tipo: commerciale se le misure sono di massima, altrimenti tecnico (come il database).
      tipo: input.tipo ?? (input.ruolo_misure === "preliminare" ? "commerciale" : "tecnico"),
    })
    .select("*")
    .single();
  if (error) {
    console.error("[surveys] createSurvey failed", error);
    throw new Error("Creazione sopralluogo fallita");
  }
  // Il tecnico scritto nella testata è anche assegnato: senza, un operaio non lo apriva
  // dall'app. Il rilievo esiste già, quindi un errore qui non lo annulla: si rifà da «Pianifica».
  const creato = data as SurveyRow;
  if (creato.technician_id) {
    try {
      await assegnaTecnicoSopralluogo(creato.id, creato.technician_id, true);
    } catch (e) {
      console.warn("[surveys] tecnico non assegnato", e);
    }
  }
  return creato;
}

/**
 * Fissa il sopralluogo nel calendario del tecnico.
 *
 * Crea la riga di `appointments` e la lega al sopralluogo
 * (`surveys.appointment_id`): il legame esiste nel database da sempre — il
 * trigger `survey_segue_appuntamento` sposta il rilievo quando si sposta
 * l'appuntamento — ma nessuno lo scriveva, quindi il rilievo non occupava
 * nessuno slot e non compariva in agenda.
 *
 * Non lancia: se l'agenda non accetta la riga il sopralluogo resta comunque
 * creato, e chi chiama avvisa. Restituisce l'id dell'appuntamento, o null.
 */
export async function fissaSopralluogoInAgenda(
  surveyId: string,
  riga: Record<string, unknown>,
): Promise<string | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;
  // `appointments.created_by` e' NOT NULL e senza default: chi crea lo deve dire.
  const { data: auth } = await supabase.auth.getUser();
  const creatoDa = auth.user?.id ?? null;
  if (!creatoDa) {
    console.error("[surveys] appuntamento del sopralluogo: nessun utente in sessione");
    return null;
  }
  const { data, error } = await sb
    .from("appointments")
    .insert({ ...riga, created_by: creatoDa })
    .select("id")
    .single();
  if (error || !data?.id) {
    console.error("[surveys] appuntamento del sopralluogo non creato", error);
    return null;
  }
  const { error: errLegame } = await sb
    .from("surveys")
    .update({ appointment_id: data.id })
    .eq("id", surveyId);
  if (errLegame) {
    console.error("[surveys] legame sopralluogo/appuntamento non scritto", errLegame);
  }
  return data.id as string;
}

export interface SurveyDetail {
  survey: SurveyRow;
  template: SurveyTemplateRow;
  areas: SurveyAreaRow[];
  elements: SurveyElementRow[];
  media: SurveyMediaRow[];
}

export async function getSurvey(id: string, field = false): Promise<SurveyDetail> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;
  const [{ data: survey, error: e1 }, { data: areas, error: e2 }, { data: elements, error: e3 }, { data: media, error: e4 }] =
    await Promise.all([
      sb.from("surveys").select("*").eq("id", id).maybeSingle(),
      sb.from("survey_areas").select("*").eq("survey_id", id).order("position"),
      sb.from("survey_elements").select("*").eq("survey_id", id).order("position"),
      sb.from("survey_media").select("*").eq("survey_id", id).order("position"),
    ]);
  if (e1 || !survey) {
    console.error("[surveys] getSurvey failed", e1);
    throw new Error("Sopralluogo non trovato");
  }
  if (e2 || e3 || e4) {
    console.error("[surveys] getSurvey related failed", e2 || e3 || e4);
    throw new Error("Errore caricamento dati sopralluogo");
  }
  const template = await getTemplate((survey as SurveyRow).template_id,shouldEnrichEnergySurvey(survey as SurveyRow,(elements??[]) as SurveyElementRow[]));

  // Rinfresca gli URL firmati: quelli salvati in DB scadono dopo 7 giorni e
  // non serviranno mai più per generare PDF / archivio storico. Rigenerare
  // ad ogni load garantisce che le foto siano sempre visibili senza dover
  // ri-uploadare. Il fallback su data.url tiene compatibilità con righe
  // create prima di questa modifica (dove storage_path potrebbe non esserci).
  const rawMedia = (media ?? []) as SurveyMediaRow[];
  const refreshed = await Promise.all(rawMedia.map(async (m) => {
    const storagePath = (m as { storage_path?: string | null }).storage_path;
    if (!storagePath) return m;
    try {
      const { data: signed, error } = await supabase.storage
        .from("surveys")
        .createSignedUrl(storagePath, field ? 300 : SURVEY_MEDIA_SIGNED_URL_TTL_SEC);
      if (field && (error || !signed?.signedUrl)) throw new Error("Foto non più autorizzata");
      if (signed?.signedUrl) return { ...m, url: signed.signedUrl } as SurveyMediaRow;
    } catch (err) {
      if (field) throw err;
      console.warn("[surveys] refresh signed url failed", storagePath, err);
    }
    return m;
  }));

  // Commerciale: il modello senza le parti «solo tecnico» (lotto 2 del piano sopralluoghi).
  const riga = survey as SurveyRow & { template_schema_snapshot?: TemplateSchema | null };
  const tipo = riga.tipo;
  return {
    survey: { ...riga, template_schema_snapshot: schemaPerTipo(riga.template_schema_snapshot, tipo) } as SurveyRow,
    template: { ...template, schema: schemaPerTipo(template.schema, tipo) },
    areas: (areas ?? []) as SurveyAreaRow[],
    elements: (elements ?? []) as SurveyElementRow[],
    media: refreshed,
  };
}

export async function updateSurvey(id: string, patch: Partial<SurveyRow>): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("surveys").update(patch).eq("id", id).select("id").single();
  if (error) {
    console.error("[surveys] updateSurvey failed", error);
    throw new Error("Salvataggio sopralluogo fallito");
  }
}

/**
 * Marca un sopralluogo come 'converted' SOLO se non è già in uno stato terminale.
 * Evita che importare le misure da un sopralluogo archiviato/annullato lo
 * "resusciti"; è anche idempotente (salta i già 'converted').
 */
export async function markSurveyConverted(id: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("surveys")
    .update({ status: "converted" })
    .eq("id", id)
    .not("status", "in", "(converted,archived,cancelled)");
  if (error) {
    console.error("[surveys] markSurveyConverted failed", error);
    throw new Error("Aggiornamento stato sopralluogo fallito");
  }
}

export async function listMySurveys(opts?: { status?: string; limit?: number; companyId?: string | null }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase as any)
    .from("surveys")
    .select("id, code, status, scheduled_at, address, city, client_id, contact_id, opportunity_id, order_id, technician_id, template_id, created_at, updated_at")
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  // Solo QUESTA azienda: il super admin (e chi ha più aziende) le vedeva tutte.
  if (opts?.companyId) q = q.eq("company_id", opts.companyId);
  if (opts?.status) q = q.eq("status", opts.status);
  if (opts?.limit) q = q.limit(opts.limit);
  const { data, error } = await q;
  if (error) {
    console.error("[surveys] listMySurveys failed", error);
    throw new Error("Errore caricamento lista sopralluoghi");
  }
  return (data ?? []) as SurveyRow[];
}

/** Sopralluoghi collegati a una commessa (per la scheda "Sopralluoghi" in OrderDetail). */
export async function listSurveysByOrder(orderId: string, companyId: string) {
  if (!companyId || !orderId) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("surveys")
    .select("id, code, status, scheduled_at, completed_at, address, city, client_id, contact_id, opportunity_id, order_id, estimate_id, technician_id, template_id, created_at, updated_at, ruolo_misure, appointment_id, tipo, mode")
    .eq("order_id", orderId)
    .eq("company_id", companyId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("[surveys] listSurveysByOrder failed", error);
    throw new Error("Errore caricamento sopralluoghi della commessa");
  }
  return (data ?? []) as SurveyRow[];
}

// ─── CRM: contatti e opportunità per il collegamento del sopralluogo ──────────
// Il sopralluogo si può fare su un prospect (contatto/opportunità) non ancora
// cliente. Queste liste alimentano il selettore «A chi si riferisce».

export interface CrmContactLite {
  id: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
}

export interface CrmOpportunityLite {
  id: string;
  name: string | null;
  value: number | null;
  contact: CrmContactLite | null;
}

/** Nome leggibile di un contatto (nome + cognome). */
export function nomeContatto(c: Pick<CrmContactLite, "first_name" | "last_name"> | null | undefined): string {
  if (!c) return "";
  return [c.first_name, c.last_name].filter(Boolean).join(" ").trim();
}

export async function listCrmContacts(companyId: string, search?: string, limit = 20): Promise<CrmContactLite[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase as any)
    .from("marketing_contacts")
    .select("id, first_name, last_name, phone, email, address, city")
    .eq("company_id", companyId)
    // Un contatto nel cestino non si collega a un sopralluogo nuovo.
    .is("deleted_at", null)
    .order("last_name", { ascending: true })
    .limit(limit);
  for (const filtro of filtriRicercaContatti(search ?? "")) q = q.or(filtro);
  const { data, error } = await q;
  if (error) {
    console.error("[surveys] listCrmContacts failed", error);
    throw new Error("Errore caricamento contatti");
  }
  return (data ?? []) as CrmContactLite[];
}

export async function listCrmOpportunities(companyId: string, search?: string, limit = 20): Promise<CrmOpportunityLite[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;
  let q = sb
    .from("marketing_opportunities")
    .select("id, name, value, contact_id")
    .eq("company_id", companyId)
    .is("deleted_at", null)
    .order("name", { ascending: true })
    .limit(limit);
  for (const filtro of filtriRicercaParole(search ?? "", ["name"])) q = q.or(filtro);
  const { data, error } = await q;
  if (error) {
    console.error("[surveys] listCrmOpportunities failed", error);
    throw new Error("Errore caricamento opportunità");
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const opps = (data ?? []) as any[];
  // Il contatto dell'opportunità si risolve a parte (niente embed: evita
  // ambiguità di relazione su PostgREST) così si può ereditare in automatico.
  const contactIds = [...new Set(opps.map((o) => o.contact_id).filter(Boolean))] as string[];
  const contattiById: Record<string, CrmContactLite> = {};
  if (contactIds.length > 0) {
    const { data: cs } = await sb
      .from("marketing_contacts")
      .select("id, first_name, last_name, phone, email, address, city")
      .in("id", contactIds);
    (cs ?? []).forEach((c: CrmContactLite) => { contattiById[c.id] = c; });
  }
  return opps.map((o) => ({
    id: o.id,
    name: o.name,
    value: o.value,
    contact: o.contact_id ? (contattiById[o.contact_id] ?? null) : null,
  }));
}

export async function listAssignedToMe() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc("surveys_assigned_to_me");
  if (error) {
    console.error("[surveys] listAssignedToMe failed", error);
    throw new Error("Errore caricamento sopralluoghi assegnati");
  }
  return (data ?? []) as Array<{
    id: string;
    code: string;
    status: string;
    template_name: string;
    template_category: string;
    scheduled_at: string | null;
    address: string | null;
    city: string | null;
    client_id: string | null;
    order_id: string | null;
    notes: string | null;
    is_complete: boolean;
    my_role: string;
    assigned_at: string;
  }>;
}

// ─── AREAS ──────────────────────────────────────────────────────────────────

export async function addArea(surveyId: string, area: Partial<SurveyAreaRow>): Promise<SurveyAreaRow> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("survey_areas")
    .insert({ survey_id: surveyId, name: area.name ?? "Nuova area", area_data: area.area_data ?? {}, position: area.position ?? 0 })
    .select("*")
    .single();
  if (error) throw new Error("Aggiunta area fallita");
  return data as SurveyAreaRow;
}

export async function updateArea(id: string, patch: Partial<SurveyAreaRow>): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("survey_areas").update(patch).eq("id", id).select("id").single();
  if (error) throw new Error("Modifica area fallita");
}

export async function deleteArea(id: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("survey_areas").delete().eq("id", id).select("id").single();
  if (error) throw new Error("Eliminazione area fallita");
}

// ─── ELEMENTS ───────────────────────────────────────────────────────────────

export async function addElement(
  surveyId: string,
  areaId: string,
  element: Partial<SurveyElementRow>,
): Promise<SurveyElementRow> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("survey_elements")
    .insert({
      survey_id: surveyId,
      area_id: areaId,
      element_type: element.element_type ?? "generic",
      element_label: element.element_label ?? null,
      values: element.values ?? {},
      quantity: element.quantity ?? 1,
      position: element.position ?? 0,
    })
    .select("*")
    .single();
  if (error) throw new Error("Aggiunta elemento fallita");
  return data as SurveyElementRow;
}

export async function updateElement(id: string, patch: Partial<SurveyElementRow>): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("survey_elements").update(patch).eq("id", id).select("id").single();
  if (error) throw new Error("Modifica elemento fallita");
}

export async function deleteElement(id: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("survey_elements").delete().eq("id", id).select("id").single();
  if (error) throw new Error("Eliminazione elemento fallita");
}

// ─── MEDIA UPLOAD ───────────────────────────────────────────────────────────

/** Limite dimensione media allineato al bucket storage 'surveys' (25MB). */
export const SURVEY_MEDIA_MAX_BYTES = 25 * 1024 * 1024;

/** Valida un file foto prima dell'upload. Ritorna un messaggio d'errore o null se ok. */
export function validateSurveyPhoto(file: File): string | null {
  const tipo = normalizzaMimeFile(file).type;
  if (!tipo.startsWith("image/")) return `"${file.name}" non è un'immagine.`;
  if (!["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(tipo)) return "Scegli una foto JPG, PNG, WEBP, HEIC o HEIF.";
  if (!file.size) return `"${file.name}" è vuoto. Scegli un'altra foto.`;
  if (file.size > SURVEY_MEDIA_MAX_BYTES) {
    return `"${file.name}" supera i 25MB (${(file.size / 1024 / 1024).toFixed(1)}MB).`;
  }
  return null;
}

export interface UploadMediaOpts {
  type: SurveyMediaType;
  /** Id deciso da chi carica (foto in attesa sul telefono): la stessa foto mandata due volte resta una. */
  id?: string;
  areaId?: string | null;
  elementId?: string | null;
  checklistKey?: string | null;
  checklistLabel?: string | null;
  /** Editable provenance for an annotated copy; never replaces the source photo. */
  annotations?: Record<string, unknown> | null;
  position?: number;
  /** New element sheet: reject stale company/signed survey before any storage write. */
  expectedCompanyId?: string;
}

export async function uploadMedia(surveyId: string, file: File, opts: UploadMediaOpts): Promise<SurveyMediaRow> {
  if (["photo", "annotated_photo", "sketch"].includes(opts.type)) {
    const errore = validateSurveyPhoto(file);
    if (errore) throw new Error(errore);
    file = normalizzaMimeFile(file);
    if (["image/heic", "image/heif"].includes(file.type)) {
      const { convertiHeic } = await import("@/lib/files/convertiHeic");
      file = await convertiHeic(file);
      const erroreConvertita = validateSurveyPhoto(file);
      if (erroreConvertita) throw new Error(erroreConvertita);
    }
  }
  // 1) Carica nello storage
  const { data: profile } = await supabase
    .from("profiles" as never)
    .select("company_id")
    .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
    .maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const companyId = (profile as any)?.company_id;
  if (!companyId) throw new Error("Profilo senza azienda");

  if (opts.expectedCompanyId) {
    if (companyId !== opts.expectedCompanyId) throw new Error("Azienda cambiata: riapri il rilievo prima di caricare foto.");
    const { data: survey, error: surveyError } = await supabase.from("surveys")
      .select("id,client_signature_at,status").eq("id", surveyId).eq("company_id", companyId).maybeSingle();
    if (surveyError || !survey) throw new Error("Sopralluogo non disponibile o permessi modificati.");
    if (survey.client_signature_at || survey.status === "signed") throw new Error("Il rilievo contiene una firma: non aggiungo foto.");
    if (opts.elementId) {
      const { data: element, error: elementError } = await supabase.from("survey_elements")
        .select("id,area_id").eq("id", opts.elementId).eq("survey_id", surveyId).maybeSingle();
      if (elementError || !element || element.area_id !== (opts.areaId ?? null)) throw new Error("L’elemento è stato spostato o non appartiene al rilievo. Ricarica prima di caricare foto.");
    }
  }

  if (opts.id) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data: gia } = await (supabase as any).from("survey_media").select("*").eq("id", opts.id).eq("survey_id", surveyId).maybeSingle();
    if (gia) return gia as SurveyMediaRow;
  }

  const ext = file.name.includes(".") ? file.name.split(".").pop()!.toLowerCase() : "bin";
  const subfolder =
    opts.type === "audio" ? "audio" :
    opts.type === "sketch" ? "sketches" :
    opts.type === "signature" ? "signatures" :
    opts.type === "document" ? "documents" :
    "photos";
  const filename = `${opts.id ?? crypto.randomUUID()}.${ext}`;
  const storagePath = `${companyId}/${surveyId}/${subfolder}/${filename}`;

  await stageCommercialUpload({companyId,bucket:"surveys",path:storagePath,sourceType:"survey",sourceId:surveyId});
  const { error: uploadErr } = await supabase.storage
    .from("surveys")
    .upload(storagePath, file, { contentType: file.type, upsert: false });
  // Già arrivata al tentativo prima, di cui si era persa la risposta: si prosegue.
  if (uploadErr && !(opts.id && /already exists|duplicate/i.test(uploadErr.message))) {
    console.error("[surveys] uploadMedia storage failed", uploadErr);
    throw new Error("Upload file fallito");
  }

  // Newly uploaded URLs expire quickly. getSurvey refreshes them after authorized reads.
  const { data: signed } = await supabase.storage
    .from("surveys")
    .createSignedUrl(storagePath, 300);
  const url = signed?.signedUrl ?? "";

  // 2) Insert in survey_media (con rollback dello storage se il DB fallisce)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("survey_media")
    .insert({
      ...(opts.id && { id: opts.id }),
      survey_id: surveyId,
      area_id: opts.areaId ?? null,
      element_id: opts.elementId ?? null,
      type: opts.type,
      url,
      storage_path: storagePath,
      checklist_key: opts.checklistKey ?? null,
      checklist_label: opts.checklistLabel ?? null,
      annotations: opts.annotations ?? null,
      filename: file.name,
      mime_type: file.type,
      size_bytes: file.size,
      position: opts.position ?? 0,
    })
    .select("*")
    .single();
  // Senza codice la risposta si è persa per strada: la riga può esserci già, il file non si tocca. Il prossimo tentativo la trova.
  if (error && opts.id && (!error.code || error.code === "23505")) throw new Error("Registrazione file fallita");
  if (error) {
    console.error("[surveys] uploadMedia insert failed", error);
    // Rollback: rimuovi il file appena caricato per evitare orfani permanenti
    try {
      await supabase.storage.from("surveys").remove([storagePath]);
    } catch (cleanupErr) {
      console.warn("[surveys] uploadMedia storage rollback failed", cleanupErr);
    }
    throw new Error("Registrazione file fallita");
  }
  return data as SurveyMediaRow;
}

export async function deleteMedia(id: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data: existing } = await (supabase as any)
    .from("survey_media").select("storage_path").eq("id", id).maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const storagePath = (existing as any)?.storage_path;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).from("survey_media").delete().eq("id", id).select("id").single();
  if (error) throw new Error("Eliminazione media fallita");
  // Rimuovi il file dallo storage; se fallisce logga ma non bloccare:
  // la riga DB è già rimossa, il file orfano verrà ripulito dal cleanup job.
  if (storagePath) {
    try {
      const { error: rmErr } = await supabase.storage.from("surveys").remove([storagePath]);
      if (rmErr) console.warn("[surveys] deleteMedia storage cleanup failed", storagePath, rmErr);
    } catch (rmErr) {
      console.warn("[surveys] deleteMedia storage cleanup exception", storagePath, rmErr);
    }
  }
}

// ─── ACTIVITY LOG ───────────────────────────────────────────────────────────

export async function logActivity(surveyId: string, eventType: string, eventData?: Record<string, unknown>): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("survey_activity_log")
    .insert({ survey_id: surveyId, event_type: eventType, event_data: eventData ?? {} });
  if (error) console.error("[surveys] logActivity failed (non-blocking)", error);
}

// ─── ASSIGNEES ──────────────────────────────────────────────────────────────

export async function assignUser(surveyId: string, userId: string, role: "technician" | "subcontractor" | "employee" | "observer" = "technician", fieldAuthorized = false): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("survey_assignees")
    .insert({ survey_id: surveyId, user_id: userId, role, field_authorized: fieldAuthorized });
  if (error) {
    console.error("[surveys] assignUser failed", error);
    throw new Error("Assegnazione utente fallita");
  }
}

export async function unassignUser(surveyId: string, userId: string): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any)
    .from("survey_assignees")
    .delete()
    .eq("survey_id", surveyId)
    .eq("user_id", userId);
  if (error) throw new Error("Rimozione assegnazione fallita");
}

// ─── TEMPLATE SETTINGS (S6) ─────────────────────────────────────────────────

export interface TemplateWithSettings extends SurveyTemplateRow {
  enabled_for_company: boolean;
  sort_order_for_company: number;
}

export async function listTemplatesWithSettings(): Promise<TemplateWithSettings[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc("list_survey_templates_with_settings");
  if (error) {
    console.error("[surveys] listTemplatesWithSettings failed", error);
    throw new Error("Errore caricamento template");
  }
  return (data ?? []) as TemplateWithSettings[];
}

export async function toggleTemplateEnabled(templateId: string, enabled: boolean): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { error } = await (supabase as any).rpc("toggle_survey_template", {
    p_template_id: templateId,
    p_enabled: enabled,
  });
  if (error) throw new Error("Toggle template fallito");
}

export async function cloneTemplate(sourceId: string, newName: string): Promise<string> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc("clone_survey_template", {
    p_source_id: sourceId,
    p_new_name: newName,
  });
  if (error) throw new Error("Clonazione template fallita");
  return data as string;
}

export async function updateTemplate(
  templateId: string,
  patch: {
    name?: string;
    description?: string | null;
    schema?: unknown;
    is_active?: boolean;
    category?: string;
    area_label?: string;
    area_label_plural?: string;
    element_label?: string;
  },
): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("survey_templates").update(patch).eq("id", templateId).select("id");
  if (error) {
    console.error("[surveys] updateTemplate failed", error);
    throw new Error("Aggiornamento template fallito: " + error.message);
  }
  // Le regole di accesso non danno errore: lasciano toccare zero righe. Non è un salvataggio.
  if (righeToccate(data) === 0) throw new Error("Aggiornamento template fallito: row-level security, nessuna riga toccata");
}

export async function createBlankTemplate(opts: {
  name: string;
  category: string;
  description?: string | null;
  /** Modello già pronto (es. scritto dall'AI e ripulito): senza, nasce vuoto. */
  schema?: TemplateSchema;
}): Promise<string> {
  // Crea un template vuoto company-owned. companyId via profiles.
  const { data: profile } = await supabase
    .from("profiles" as never)
    .select("company_id")
    .eq("id", (await supabase.auth.getUser()).data.user?.id ?? "")
    .maybeSingle();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const companyId = (profile as any)?.company_id;
  if (!companyId) throw new Error("Profilo senza azienda");

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("survey_templates")
    .insert({
      company_id: companyId,
      category: opts.category,
      name: opts.name.trim(),
      description: opts.description ?? null,
      is_system: false,
      is_active: true,
      area_label: String(opts.schema?.area_definition?.label || "Area"),
      area_label_plural: String(opts.schema?.area_definition?.label_plural || "Aree"),
      element_label: "Elemento",
      schema: opts.schema ?? {
        version: 1,
        header_schema: [],
        area_definition: {
          label: "Area",
          label_plural: "Aree",
          fields: [],
          required_photos: [],
        },
        element_types: [],
        general_required_photos: [],
      },
      version: 1,
    })
    .select("id")
    .single();
  if (error) throw new Error("Creazione template fallita: " + error.message);
  return data.id as string;
}

export async function deleteTemplate(templateId: string): Promise<void> {
  // surveys.template_id e' NOT NULL e senza cascata: un rilievo non puo'
  // restare senza il suo modello, quindi il database rifiuta. Contare prima e
  // dirlo col numero, invece di un "fallita" senza motivo.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { count, error: errConteggio } = await (supabase as any)
    .from("surveys").select("id", { count: "exact", head: true }).eq("template_id", templateId);
  if (errConteggio) throw new Error("Non sono riuscito a controllare i rilievi collegati al template. Riprova.");
  const n = (count as number | null) ?? 0;
  if (n > 0) {
    throw new Error(`Il template è usato da ${n} riliev${n === 1 ? "o" : "i"}: finché esistono non si può eliminare.`);
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("survey_templates").delete().eq("id", templateId).select("id");
  if (error) throw new Error(`Eliminazione template fallita: ${error.message}`);
  if (righeToccate(data) === 0) throw new Error("Eliminazione template fallita: row-level security, nessuna riga toccata");
}

export async function listAssignees(surveyId: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any)
    .from("survey_assignees")
    .select("user_id, role, assigned_at, assigned_by, field_authorized")
    .eq("survey_id", surveyId);
  if (error) throw new Error("Errore caricamento assegnatari");
  return data ?? [];
}

// ─── Misure definitive: dal sopralluogo alle righe della commessa ─────────────
// Le scritture sono atomiche nel database: doppio clic e due schede non fanno doppioni.

export interface PosizioneCommessa {
  id: string;
  name: string;
  riferimento: string | null;
  componente: string | null;
  quantity: number | null;
  unita_misura: string | null;
  misure_preventivo: Record<string, number> | null;
  misure_rilevate: Record<string, number> | null;
  measure_status: "da_rilevare" | "rilevato" | "confermato" | null;
  misura_tipo: "foro" | "telaio" | "finita" | null;
  misura_forma: "LxH" | "LxPxH" | "mq" | "ml" | "m" | "pz" | null;
  survey_id: string | null;
  survey_element_id: string | null;
  gruppo_id: string | null;
}

export interface PosizioniCommessa {
  order_id: string | null;
  ruolo_misure: "preliminare" | "definitivo" | null;
  gioco_posa_mm: number;
  soglia_scarto_mm: number;
  righe: PosizioneCommessa[];
}

export interface VoceMisure {
  order_item_id?: string;
  survey_element_id?: string;
  componente?: string;
  misure: Record<string, number>;
  misura_tipo?: string | null;
  misura_forma?: string | null;
  unita?: string | null;
  scelta?: "tieni_nuovo" | "tieni_precedente";
  crea?: { name: string; quantity?: number; unita_misura?: string | null; riferimento?: string | null };
  elemento?: { area?: string; element_type: string; element_label?: string | null; values: Record<string, unknown>; quantity?: number };
}

export interface EsitoMisure {
  applicate: number;
  create: number;
  invariate: number;
  tenute: number;
  con_ordine: string[];
}

export interface EsitoConferma {
  confermate: number;
  gia_confermate: number;
  saltate: number;
  scarti: Array<{ id: string; name: string; scarto_mm: number; costo_prima: number; costo_dopo: number; con_ordine: boolean }>;
}

async function rpcMisure<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  // Funzioni nuove, non ancora nei tipi generati.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data, error } = await (supabase as any).rpc(nome, args);
  if (error) throw new Error(error.message || "Operazione non riuscita");
  return data as T;
}

export const posizioniDellaCommessa = (surveyId: string) =>
  rpcMisure<PosizioniCommessa>("sopralluogo_posizioni_commessa", { p_survey: surveyId });

export const applicaMisure = (surveyId: string, voci: VoceMisure[]) =>
  rpcMisure<EsitoMisure>("sopralluogo_applica_misure", { p_survey: surveyId, p_voci: voci });

export const confermaMisure = (orderId: string, righe: string[] | null) =>
  rpcMisure<EsitoConferma>("misure_conferma", { p_order: orderId, p_righe: righe });

export const salvaMisureRiga = (itemId: string, misure: Record<string, number>, tipo?: string | null, forma?: string | null) =>
  rpcMisure<boolean>("riga_misure_salva", { p_item: itemId, p_misure: misure, p_tipo: tipo ?? null, p_forma: forma ?? null });

export const impostaSfridoRiga = (itemId: string, sfrido: number) =>
  rpcMisure<void>("riga_imposta_sfrido", { p_item: itemId, p_sfrido: sfrido });

export const salvaImpostazioniMisure = (companyId: string, giocoMm: number, sogliaMm: number) =>
  rpcMisure<void>("misure_impostazioni_salva", { p_company: companyId, p_gioco_mm: giocoMm, p_soglia_mm: sogliaMm });

export interface SopralluogoDaAgganciare {
  id: string;
  code: string | null;
  status: string;
  ruolo_misure: "preliminare" | "definitivo" | null;
  created_at: string;
  completed_at: string | null;
  address: string | null;
  city: string | null;
}

export const sopralluoghiDaAgganciare = (orderId: string) =>
  rpcMisure<SopralluogoDaAgganciare[]>("sopralluoghi_da_agganciare", { p_order: orderId });

export const agganciaSopralluogo = (surveyId: string, orderId: string) =>
  rpcMisure<void>("sopralluogo_aggancia_commessa", { p_survey: surveyId, p_order: orderId });

// ─── TECNICO E APPUNTAMENTO (lotto 1, docs/piano-sopralluoghi-vendita-tecnico.md) ──

export type TipoSopralluogo = "commerciale" | "tecnico";

export interface EsitoAssegnaTecnico {
  tecnico: string | null;
  /** L'operaio può aprirlo dall'app (/campo). */
  app_operai: boolean;
  operaio?: boolean;
  notificato: boolean;
}

/**
 * L'unica strada per scegliere il tecnico: scrive tecnico, assegnazione, accesso all'app
 * operai (solo se `appOperai` e la persona è un operaio) e l'avviso. Il tecnico sostituito
 * perde l'incarico.
 */
export async function assegnaTecnicoSopralluogo(
  surveyId: string,
  tecnicoId: string | null,
  appOperai = true,
): Promise<EsitoAssegnaTecnico> {
  const { data, error } = await supabase.rpc(
    "sopralluogo_assegna_tecnico" as never,
    { p_survey: surveyId, p_tecnico: tecnicoId, p_app_operai: appOperai } as never,
  );
  if (error) throw new Error(error.message || "Tecnico non assegnato");
  return data as unknown as EsitoAssegnaTecnico;
}

/**
 * Prepara il rilievo di un appuntamento di sopralluogo (cliente, commessa, indirizzo, ora,
 * tecnico). Se c'è già, restituisce quello: un appuntamento ha al massimo un rilievo.
 */
export async function rilievoDaAppuntamento(
  appointmentId: string,
  templateId: string,
  tipo: TipoSopralluogo | null = null,
  appOperai = true,
  /** Su carta (lotto 8): niente modulo, si caricano foto e PDF del foglio. */
  suCarta = false,
): Promise<string> {
  const { data, error } = await supabase.rpc(
    "sopralluogo_da_appuntamento" as never,
    { p_appointment: appointmentId, p_template: suCarta ? null : templateId, p_tipo: tipo, p_app_operai: appOperai, p_su_carta: suCarta } as never,
  );
  if (error || !data) throw new Error(error?.message || "Rilievo non preparato");
  return data as unknown as string;
}

/**
 * Crea il rilievo tecnico dal sopralluogo commerciale (copia testata, ambienti, elementi).
 * Se c'è già, restituisce quello (piano sopralluoghi, lotto 2).
 */
export async function tecnicoDaCommerciale(surveyId: string): Promise<string> {
  const { data, error } = await supabase.rpc(
    "sopralluogo_tecnico_da_commerciale" as never,
    { p_survey: surveyId } as never,
  );
  if (error || !data) throw new Error(error?.message || "Rilievo tecnico non creato");
  return data as unknown as string;
}
