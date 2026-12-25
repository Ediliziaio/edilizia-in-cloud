/**
 * Sopralluoghi: elenco per la bacheca e pianificazione con appuntamento in calendario.
 * Pianificare crea (o sposta) l'appuntamento nel calendario del tecnico, collegato al
 * sopralluogo con surveys.appointment_id: da lì arriva su Google con la scheda cliente.
 */
import { supabase } from "@/integrations/supabase/client";
import { oraFine, type SopralluogoBacheca } from "@/lib/sopralluoghi/bacheca";
import { assegnaTecnicoSopralluogo } from "@/lib/api/surveys";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const nomePersona = (p: { first_name?: string | null; last_name?: string | null } | undefined | null) =>
  [p?.first_name, p?.last_name].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ") || null;

/** Tutti i sopralluoghi dell'azienda, con nome e telefono del cliente, tecnico e stato dell'appuntamento. */
export async function listaSopralluoghiBacheca(companyId: string, signal?: AbortSignal): Promise<SopralluogoBacheca[]> {
  let query = db
    .from("surveys")
    .select("id, code, status, tipo, scheduled_at, address, address_number, city, zip, province, contact_id, client_id, technician_id, estimate_id, order_id, appointment_id, created_at, updated_at")
    .eq("company_id", companyId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(500);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) {
    console.error("[surveys] listaSopralluoghiBacheca failed", error);
    throw new Error("Errore caricamento sopralluoghi");
  }
  const righe = (data ?? []) as SopralluogoBacheca[];
  const uniq = (xs: Array<string | null | undefined>) => Array.from(new Set(xs.filter((x): x is string => !!x)));

  const contatti = uniq(righe.map((r) => r.contact_id));
  const persone = uniq(righe.flatMap((r) => [r.client_id, r.technician_id]));
  const appuntamenti = uniq(righe.map((r) => r.appointment_id));

  // Arricchimenti: se uno fallisce, la bacheca si vede lo stesso (senza quel dato).
  signal?.throwIfAborted();
  const read = (table: string, fields: string, ids: string[]) => {
    if (!ids.length) return Promise.resolve({ data: [] });
    const request = db.from(table).select(fields).in("id", ids);
    return signal ? request.abortSignal(signal) : request;
  };
  // Quanti elementi mancano serve solo dove il rilievo è cominciato: gli altri non pesano sulla lettura.
  const iniziati = righe.filter((r) => r.status === "in_progress").map((r) => r.id).slice(0, 150);
  const [cRes, pRes, aRes, eRes] = await Promise.all([
    read("marketing_contacts", "id, first_name, last_name, phone, company_name", contatti),
    read("profiles", "id, first_name, last_name, phone", persone),
    read("appointments", "id, status", appuntamenti),
    read("surveys", "id, survey_elements(is_complete)", iniziati),
  ]);
  signal?.throwIfAborted();
  type Persona = { id: string; first_name: string | null; last_name: string | null; phone?: string | null; company_name?: string | null };
  const mappa = <T extends { id: string }>(x: { data?: T[] | null }) => new Map((x.data ?? []).map((r) => [r.id, r]));
  const c = mappa<Persona>(cRes);
  const p = mappa<Persona>(pRes);
  const a = mappa<{ id: string; status: string | null }>(aRes);
  const e = mappa<{ id: string; survey_elements: Array<{ is_complete: boolean | null }> | null }>(eRes);

  return righe.map((r) => {
    const contatto = r.contact_id ? c.get(r.contact_id) : undefined;
    const elementi = e.get(r.id)?.survey_elements;
    const cliente = r.client_id ? p.get(r.client_id) : undefined;
    return {
      ...r,
      cliente_nome: nomePersona(contatto) ?? contatto?.company_name ?? nomePersona(cliente),
      cliente_telefono: contatto?.phone ?? cliente?.phone ?? null,
      tecnico_nome: r.technician_id ? nomePersona(p.get(r.technician_id)) : null,
      appuntamento_stato: r.appointment_id ? a.get(r.appointment_id)?.status ?? null : null,
      elementi: elementi ? { totale: elementi.length, daCompletare: elementi.filter((x) => !x.is_complete).length } : null,
    };
  });
}

export interface PianificaInput {
  surveyId: string;
  companyId: string;
  /** yyyy-MM-dd e HH:mm. */
  data: string;
  ora: string;
  durataMin: number;
  tecnicoId: string | null;
  userId: string;
  /** Se il tecnico è un operaio, può aprirlo e compilarlo dall'app. */
  appOperai?: boolean;
}

export interface PianificaEsito {
  appointmentId: string;
  /** true = l'appuntamento esisteva già ed è stato spostato (serve update-event su Google). */
  spostato: boolean;
  /** L'operaio scelto può aprirlo dall'app. */
  appOperai: boolean;
}

/** Il calendario del tecnico: quello suo e attivo, preferendo uno «rilievo» o «sopralluogo». */
async function calendarioDelTecnico(companyId: string, tecnicoId: string | null): Promise<string | null> {
  if (!tecnicoId) return null;
  const { data } = await db
    .from("marketing_calendars")
    .select("id, name")
    .eq("company_id", companyId)
    .eq("owner_id", tecnicoId)
    .eq("is_active", true)
    .order("created_at", { ascending: true });
  const lista = (data ?? []) as Array<{ id: string; name: string }>;
  return (lista.find((x) => /rilievo|sopralluog/i.test(x.name)) ?? lista[0])?.id ?? null;
}

/**
 * Fissa data, ora e tecnico del sopralluogo e il relativo appuntamento in calendario:
 * lo crea, o lo sposta se già c'è. La data del sopralluogo e quella dell'appuntamento
 * restano la stessa (il database le allinea anche se si sposta dal calendario).
 */
export async function pianificaSopralluogo(i: PianificaInput): Promise<PianificaEsito> {
  const { data: s, error: e1 } = await db
    .from("surveys")
    .select("id, code, tipo, address, address_number, city, zip, province, latitude, longitude, contact_id, opportunity_id, order_id, appointment_id")
    .eq("id", i.surveyId).eq("company_id", i.companyId).maybeSingle();
  if (e1 || !s) throw new Error("Sopralluogo non trovato");

  let nomeCliente = "";
  if (s.contact_id) {
    const { data: c } = await db.from("marketing_contacts").select("first_name, last_name, company_name").eq("id", s.contact_id).maybeSingle();
    nomeCliente = nomePersona(c) ?? c?.company_name ?? "";
  }
  const via = [s.address, s.address_number].filter(Boolean).join(" ");
  const indirizzo = [via, [s.zip, s.city].filter(Boolean).join(" "), s.province ? `(${s.province})` : ""].filter(Boolean).join(", ");
  const campi = {
    appointment_date: i.data,
    appointment_time: `${i.ora}:00`,
    appointment_end_time: `${oraFine(i.ora, i.durataMin)}:00`,
    assigned_to: i.tecnicoId,
  };
  const scheduledAt = new Date(`${i.data}T${i.ora}:00`).toISOString();

  // Prima la data (finisce nell'avviso), poi il tecnico con la funzione unica: assegnazione,
  // accesso all'app e avviso. Va fatto PRIMA di toccare l'appuntamento, altrimenti il
  // trigger «il rilievo segue l'appuntamento» assegnerebbe lui, con l'app sempre accesa.
  const { error: e2 } = await db.from("surveys").update({ scheduled_at: scheduledAt })
    .eq("id", i.surveyId).eq("company_id", i.companyId);
  if (e2) throw new Error("Sopralluogo non aggiornato: " + e2.message);
  const assegnato = await assegnaTecnicoSopralluogo(i.surveyId, i.tecnicoId, i.appOperai ?? true);

  let appointmentId: string | null = s.appointment_id ?? null;
  let spostato = false;
  if (appointmentId) {
    const { error } = await db.from("appointments").update({ ...campi, status: "confermato" }).eq("id", appointmentId).eq("company_id", i.companyId);
    if (error) throw new Error("Appuntamento non aggiornato: " + error.message);
    spostato = true;
  } else {
    const calendarId = await calendarioDelTecnico(i.companyId, i.tecnicoId);
    const { data: nuovo, error } = await db.from("appointments").insert({
      company_id: i.companyId,
      calendar_id: calendarId,
      contact_id: s.contact_id ?? null,
      opportunity_id: s.opportunity_id ?? null,
      order_id: s.order_id ?? null,
      title: `Sopralluogo${nomeCliente ? ` · ${nomeCliente}` : ""} (${s.code})`,
      description: `Sopralluogo ${s.code}`,
      // Il tipo dell'appuntamento dice il tipo del sopralluogo: prima era sempre «preventivo».
      appointment_type: s.tipo === "commerciale" ? "sopralluogo_preventivo" : "rilievo_tecnico",
      status: "confermato",
      created_by: i.userId,
      address_line: via || null,
      address_city: s.city ?? null,
      address_postal_code: s.zip ?? null,
      address_province: s.province ?? null,
      address_country: "IT",
      formatted_address: indirizzo || null,
      lat: s.latitude ?? null,
      lng: s.longitude ?? null,
      ...campi,
    }).select("id").single();
    if (error || !nuovo) throw new Error("Appuntamento non creato: " + (error?.message ?? "errore"));
    appointmentId = nuovo.id as string;
  }

  if (appointmentId !== s.appointment_id) {
    const { error: e3 } = await db.from("surveys").update({ appointment_id: appointmentId })
      .eq("id", i.surveyId).eq("company_id", i.companyId);
    if (e3) throw new Error("Sopralluogo non aggiornato: " + e3.message);
  }
  return { appointmentId, spostato, appOperai: assegnato.app_operai };
}
