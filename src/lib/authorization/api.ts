import type { SupabaseClient } from "@supabase/supabase-js";
import { AuthorizationSnapshotError } from "./snapshotError";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type {
  ActionRule,
  AuthorizationScope,
} from "../../../shared/authorization/types";
import {
  parseAuthorizationSnapshot,
  isPlainRecord,
} from "../../../shared/authorization/snapshot";
import { parseActionPolicy } from "../../../shared/authorization/policy";
import type { HrSede, OrgPerson } from "@/types/hr";

type AuthorizationFunctions = {
  authorization_hr_site_edit_context: {
    Args: { _company: string; _site: string };
    Returns: Json;
  };
  authorization_hr_site_references: {
    Args: {
      _company: string;
      _purpose: string;
      _after: string | null;
      _limit: number;
    };
    Returns: Json;
  };
  authorization_hr_site_position: {
    Args: { _company: string; _lat: number; _lng: number };
    Returns: Json;
  };
  authorization_hr_site_command: {
    Args: {
      _company: string;
      _command: string;
      _id: string | null;
      _payload: Json;
    };
    Returns: Json;
  };
  authorization_hr_site_assign: {
    Args: { _company: string; _site: string | null; _people: Json };
    Returns: Json;
  };
  authorization_hr_site_people: {
    Args: { _company: string; _after: string | null; _limit: number };
    Returns: Json;
  };
  authorization_field_progress_permissions: {
    Args: { _company: string; _order: string; _phases: string[] };
    Returns: Json;
  };
  authorization_field_photo_command: {
    Args: { _id: string; _add: string[]; _remove: string[] };
    Returns: Json;
  };
  authorization_field_site_headers: {
    Args: { _company: string; _orders: string[] };
    Returns: Json;
  };
  authorization_field_phases: { Args: { _order: string }; Returns: Json };
  authorization_field_subphases: { Args: { _order: string }; Returns: Json };
  authorization_field_quantities: { Args: { _order: string }; Returns: Json };
  authorization_field_state_command: {
    Args: { _kind: string; _id: string; _complete: boolean };
    Returns: Json;
  };
  authorization_field_progress: {
    Args: {
      _company: string;
      _order: string | null;
      _after_position: number | null;
      _after_id: string | null;
      _limit: number;
    };
    Returns: Json;
  };
  authorization_field_progress_subphases: {
    Args: {
      _company: string;
      _phases: string[];
      _after_position: number | null;
      _after_id: string | null;
      _limit: number;
    };
    Returns: Json;
  };
  authorization_can_manage_team: {
    Args: { _company: string };
    Returns: boolean;
  };
  authorization_catalog: { Args: Record<never, never>; Returns: Json };
  authorization_snapshot: { Args: Record<never, never>; Returns: Json };
  authorization_preview_snapshot: {
    Args: { _company: string; _target: string };
    Returns: Json;
  };
  authorization_user_workspace: {
    Args: { _company: string; _target: string };
    Returns: Json;
  };
  authorization_save_user: {
    Args: {
      _company: string;
      _target: string;
      _expected_revision: number;
      _legacy_patch: Json;
      _action_changes: Json;
    };
    Returns: Json;
  };
  authorization_organization_workspace: {
    Args: { _company: string };
    Returns: Json;
  };
  authorization_save_delegation: {
    Args: {
      _company: string;
      _delegate: string;
      _expected_revision: number;
      _actions: string[];
      _expires_at: string | null;
      _active: boolean;
      _max_scope?: string;
      _recipient_mode?: string;
      _recipient_users?: string[];
    };
    Returns: Json;
  };
};
type AuthorizationDatabase = {
  public: {
    Tables: Record<never, never>;
    Views: Record<never, never>;
    Functions: AuthorizationFunctions;
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
};
// Reuse the authenticated runtime client. This RPC-only type surface avoids
// intersecting the entire generated business schema for every new command.
const client = supabase as unknown as SupabaseClient<AuthorizationDatabase>;

export interface HrSiteReference {
  id: string;
  nome: string;
  attiva: boolean | null;
}
export type HrSiteEditRecord = Omit<Partial<HrSede>, "raggio_mt"> &
  Pick<HrSede, "id" | "nome"> & { raggio_mt?: number | null };
export async function fetchHrSiteEditContext(
  companyId: string,
  siteId: string,
): Promise<HrSiteEditRecord> {
  const { data, error } = await client
    .rpc("authorization_hr_site_edit_context", {
      _company: companyId,
      _site: siteId,
    })
    .abortSignal(AbortSignal.timeout(10000));
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.company_id !== companyId ||
    typeof data.details !== "boolean" ||
    typeof data.gps !== "boolean" ||
    !(data.details || data.gps) ||
    Object.keys(data).some(
      (k) => !["company_id", "details", "gps", "site"].includes(k),
    ) ||
    !isPlainRecord(data.site)
  )
    throw new Error("Dati per modifica sede non validi.");
  const site = data.site;
  const keys = [
    "id",
    "nome",
    ...(data.details
      ? ["indirizzo", "citta", "provincia", "cap", "attiva"]
      : []),
    ...(data.gps ? ["lat", "lng", "raggio_mt"] : []),
  ];
  if (
    site.id !== siteId ||
    typeof site.nome !== "string" ||
    Object.keys(site).length !== keys.length ||
    Object.keys(site).some((k) => !keys.includes(k)) ||
    (data.details &&
      (["indirizzo", "citta", "provincia", "cap"].some(
        (k) => !(site[k] === null || typeof site[k] === "string"),
      ) ||
        typeof site.attiva !== "boolean")) ||
    (data.gps &&
      (["lat", "lng"].some(
        (k) =>
          !(
            site[k] === null ||
            (typeof site[k] === "number" && Number.isFinite(site[k]))
          ),
      ) ||
        !(site.raggio_mt === null || Number.isSafeInteger(site.raggio_mt))))
  )
    throw new Error("Dati per modifica sede non validi.");
  return site as unknown as HrSiteEditRecord;
}
/** Operational names are independent of permission to consult GPS configuration. */
export async function fetchHrSiteReferences(
  companyId: string,
  purpose: "clock" | "hr",
  signal?: AbortSignal,
): Promise<HrSiteReference[]> {
  let after: string | null = null;
  const rows: HrSiteReference[] = [];
  for (;;) {
    let request = client.rpc("authorization_hr_site_references", {
      _company: companyId,
      _purpose: purpose,
      _after: after,
      _limit: 500,
    });
    if (signal) request = request.abortSignal(signal);
    const { data, error } = await request;
    if (error) throw error;
    if (
      !isPlainRecord(data) ||
      data.company_id !== companyId ||
      data.purpose !== purpose ||
      !Array.isArray(data.rows) ||
      data.rows.length > 500 ||
      Object.keys(data).some(
        (k) => !["company_id", "purpose", "rows"].includes(k),
      )
    )
      throw new Error("Riferimenti sede non validi.");
    let previous = after;
    for (const row of data.rows) {
      if (
        !isPlainRecord(row) ||
        typeof row.id !== "string" ||
        !row.id ||
        (previous !== null && row.id <= previous) ||
        typeof row.nome !== "string" ||
        !(row.attiva === null || typeof row.attiva === "boolean") ||
        (purpose === "clock" && row.attiva === false) ||
        Object.keys(row).length !== 3 ||
        Object.keys(row).some((k) => !["id", "nome", "attiva"].includes(k))
      )
        throw new Error("Riferimenti sede non validi.");
      rows.push(row as unknown as HrSiteReference);
      previous = row.id;
    }
    if (data.rows.length < 500)
      return rows.sort((a, b) => a.nome.localeCompare(b.nome));
    after = previous;
  }
}

/** Display hint only: the native clock remains authoritative for saving a stamp. */
export async function fetchHrSitePosition(
  companyId: string,
  lat: number,
  lng: number,
) {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  )
    throw new Error("Posizione non valida.");
  const { data, error } = await client
    .rpc("authorization_hr_site_position", {
      _company: companyId,
      _lat: lat,
      _lng: lng,
    })
    .abortSignal(AbortSignal.timeout(6000));
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.company_id !== companyId ||
    typeof data.in_sede !== "boolean" ||
    Object.keys(data).some(
      (k) => !["company_id", "in_sede", "sede"].includes(k),
    ) ||
    (data.in_sede
      ? !isPlainRecord(data.sede) ||
        typeof data.sede.id !== "string" ||
        !data.sede.id ||
        typeof data.sede.nome !== "string" ||
        Object.keys(data.sede).length !== 2 ||
        Object.keys(data.sede).some((k) => !["id", "nome"].includes(k))
      : data.sede !== null)
  )
    throw new Error("Verifica sede non valida.");
  return {
    in_sede: data.in_sede,
    sede: data.sede as { id: string; nome: string } | null,
  };
}

export async function executeHrSiteCommand(
  companyId: string,
  command: "crea" | "aggiorna" | "elimina" | "importa",
  id: string | null,
  payload: Record<string, string | number | boolean | null> = {},
): Promise<{ id?: string; imported?: number }> {
  const { data, error } = await client.rpc("authorization_hr_site_command", {
    _company: companyId,
    _command: command,
    _id: id,
    _payload: payload,
  });
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.ok !== true ||
    (command === "importa"
      ? !Number.isSafeInteger(data.imported) ||
        Number(data.imported) < 0 ||
        Object.keys(data).some((k) => !["ok", "imported"].includes(k))
      : typeof data.id !== "string" ||
        !data.id ||
        (id !== null && data.id !== id) ||
        Object.keys(data).some((k) => !["ok", "id"].includes(k)))
  )
    throw new Error("Il server non ha confermato l’operazione sulla sede HR.");
  return command === "importa"
    ? { imported: data.imported as number }
    : { id: data.id as string };
}

export interface HrSitePerson {
  id: string;
  nome: string;
  cognome: string;
  mansione: string | null;
  sede_id: string | null;
  attivo: boolean | null;
}
export async function fetchHrSitePeople(
  companyId: string,
  signal?: AbortSignal,
): Promise<HrSitePerson[]> {
  let after: string | null = null;
  const people: HrSitePerson[] = [];
  for (;;) {
    let request = client.rpc("authorization_hr_site_people", {
      _company: companyId,
      _after: after,
      _limit: 500,
    });
    if (signal) request = request.abortSignal(signal);
    const { data, error } = await request;
    if (error) throw error;
    if (
      !isPlainRecord(data) ||
      data.company_id !== companyId ||
      !Array.isArray(data.people) ||
      data.people.length > 500 ||
      Object.keys(data).some((k) => !["company_id", "people"].includes(k))
    )
      throw new Error("Elenco persone per sede HR non valido.");
    let previous = after;
    for (const person of data.people) {
      if (
        !isPlainRecord(person) ||
        typeof person.id !== "string" ||
        !person.id ||
        (previous !== null && person.id <= previous) ||
        typeof person.nome !== "string" ||
        typeof person.cognome !== "string" ||
        !(person.mansione === null || typeof person.mansione === "string") ||
        !(person.sede_id === null || typeof person.sede_id === "string") ||
        !(person.attivo === null || typeof person.attivo === "boolean") ||
        Object.keys(person).length !== 6 ||
        Object.keys(person).some(
          (k) =>
            ![
              "id",
              "nome",
              "cognome",
              "mansione",
              "sede_id",
              "attivo",
            ].includes(k),
        )
      )
        throw new Error("Elenco persone per sede HR non valido.");
      people.push(person as unknown as HrSitePerson);
      previous = person.id;
    }
    if (data.people.length < 500) return people;
    after = previous;
  }
}

export async function assignHrSitePeople(
  companyId: string,
  siteId: string | null,
  people: { id: string; previous_sede_id: string | null }[],
): Promise<number> {
  if (
    !people.length ||
    people.length > 1000 ||
    new Set(people.map((p) => p.id)).size !== people.length
  )
    throw new Error("Seleziona da 1 a 1000 persone differenti.");
  const { data, error } = await client.rpc("authorization_hr_site_assign", {
    _company: companyId,
    _site: siteId,
    _people: people,
  });
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.ok !== true ||
    !Number.isSafeInteger(data.changed) ||
    Number(data.changed) < 0 ||
    Number(data.changed) > people.length ||
    Object.keys(data).some((k) => !["ok", "changed"].includes(k))
  )
    throw new Error(
      "Il server non ha confermato l’assegnazione della sede HR.",
    );
  return data.changed as number;
}

export interface FieldProgressPermissions {
  actorId: string;
  companyId: string;
  orderId: string;
  revision: number;
  mode: "inherit" | "explicit";
  orderProgress: boolean | null;
  phases: Record<string, boolean | null>;
}
/** UI explanation only: no caller identity is sent to SQL. No broader fallback
 * after an error and no partial result if a later batch or revision fails. */
export async function fetchAuthorizationFieldProgressPermissions(
  companyId: string,
  orderId: string,
  actorId: string,
  phaseIds: readonly string[],
  signal?: AbortSignal,
): Promise<FieldProgressPermissions> {
  if (
    !companyId ||
    !orderId ||
    !actorId ||
    phaseIds.some((id) => typeof id !== "string" || !id)
  )
    throw new Error("Contesto dell’avanzamento non valido.");
  const ids = [...new Set(phaseIds)].sort();
  let result: FieldProgressPermissions | undefined;
  for (let offset = 0; offset < Math.max(ids.length, 1); offset += 1000) {
    const batch = ids.slice(offset, offset + 1000),
      wanted = new Set(batch);
    let request = client.rpc("authorization_field_progress_permissions", {
      _company: companyId,
      _order: orderId,
      _phases: batch,
    });
    if (signal) request = request.abortSignal(signal);
    const { data, error } = await request;
    if (error) throw error;
    if (
      !isPlainRecord(data) ||
      data.actor !== actorId ||
      data.company !== companyId ||
      data.order !== orderId ||
      !Number.isSafeInteger(data.revision) ||
      Number(data.revision) < 0 ||
      !["inherit", "explicit"].includes(String(data.mode)) ||
      !Array.isArray(data.phases) ||
      data.phases.length !== batch.length ||
      Object.keys(data).some(
        (key) =>
          ![
            "actor",
            "company",
            "order",
            "revision",
            "mode",
            "order_progress",
            "phases",
          ].includes(key),
      )
    )
      throw new Error("Permessi di avanzamento non verificati.");
    const inherit = data.mode === "inherit";
    if (
      inherit
        ? data.order_progress !== null
        : typeof data.order_progress !== "boolean"
    )
      throw new Error("Permessi di avanzamento non verificati.");
    const rows: unknown[] = data.phases;
    if (
      !rows.every(isPlainRecord) ||
      rows.some(
        (row) =>
          typeof row.id !== "string" ||
          !wanted.has(row.id) ||
          Object.keys(row).some((key) => !["id", "progress"].includes(key)) ||
          (inherit ? row.progress !== null : typeof row.progress !== "boolean"),
      ) ||
      new Set(rows.map((row) => row.id)).size !== batch.length
    )
      throw new Error("Permessi di avanzamento non verificati.");
    if (
      result &&
      (result.revision !== data.revision ||
        result.mode !== data.mode ||
        result.orderProgress !== data.order_progress)
    )
      throw new Error("I permessi sono cambiati durante la verifica. Riprova.");
    const phases = Object.fromEntries(
      rows.map((row) => [String(row.id), row.progress as boolean | null]),
    );
    result = {
      actorId,
      companyId,
      orderId,
      revision: Number(data.revision),
      mode: inherit ? "inherit" : "explicit",
      orderProgress: data.order_progress as boolean | null,
      phases: { ...result?.phases, ...phases },
    };
  }
  return result!;
}

export interface FieldSiteHeader {
  id: string;
  order_code: string | null;
  description: string | null;
  indirizzo_lavori: string | null;
}
/** One bounded query per batch, no client identity or per-order permission calls.
 * Header permission is independent of phase reads; a denial never retries raw. */
export async function fetchAuthorizationFieldSiteHeaders(
  companyId: string,
  orderIds: readonly string[],
  signal?: AbortSignal,
): Promise<FieldSiteHeader[]> {
  if (!companyId || orderIds.some((id) => typeof id !== "string" || !id))
    throw new Error("Elenco intestazioni non valido.");
  const ids = [...new Set(orderIds)].sort();
  const result: FieldSiteHeader[] = [];
  for (let offset = 0; offset < ids.length; offset += 1000) {
    const batch = ids.slice(offset, offset + 1000),
      wanted = new Set(batch);
    let request = client.rpc("authorization_field_site_headers", {
      _company: companyId,
      _orders: batch,
    });
    if (signal) request = request.abortSignal(signal);
    const { data, error } = await request;
    if (error) throw error;
    if (!Array.isArray(data) || data.length > batch.length)
      throw new Error("Intestazioni dei cantieri non verificate.");
    const rows: unknown[] = data;
    if (!rows.every(isPlainRecord))
      throw new Error("Intestazioni dei cantieri non verificate.");
    if (
      rows.some(
        (row) =>
          typeof row.id !== "string" ||
          !wanted.has(row.id) ||
          Object.keys(row).some(
            (key) =>
              !["id", "order_code", "description", "indirizzo_lavori"].includes(
                key,
              ),
          ) ||
          ["order_code", "description", "indirizzo_lavori"].some(
            (key) => row[key] !== null && typeof row[key] !== "string",
          ),
      ) ||
      new Set(rows.map((row) => row.id)).size !== rows.length
    )
      throw new Error("Intestazioni dei cantieri non verificate.");
    result.push(...(rows as unknown as FieldSiteHeader[]));
  }
  return result;
}

/** Minimal selector data, under the actor's existing pipeline RLS. */
export async function fetchAuthorizationPipelines(
  companyId: string,
  signal?: AbortSignal,
): Promise<{ id: string; name: string }[]> {
  let request = supabase
    .from("marketing_pipelines")
    .select("id,name")
    .eq("company_id", companyId)
    .order("name");
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  if (
    !Array.isArray(data) ||
    !data.every(
      (row) =>
        isPlainRecord(row) &&
        typeof row.id === "string" &&
        typeof row.name === "string",
    ) ||
    new Set(data.map((row) => row.id)).size !== data.length
  )
    throw new Error(
      "Elenco delle pipeline non valido. Riprova il caricamento.",
    );
  return data.map((row) => ({ id: row.id, name: row.name }));
}

export async function fetchAuthorizationFieldPhases(
  orderId: string,
  signal?: AbortSignal,
): Promise<Record<string, unknown>[]> {
  let request = client.rpc("authorization_field_phases", { _order: orderId });
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  if (!Array.isArray(data))
    throw new Error(
      "Risposta delle fasi operative non valida. Riprova il caricamento.",
    );
  const rows: unknown[] = data;
  if (!rows.every(isPlainRecord))
    throw new Error(
      "Risposta delle fasi operative non valida. Riprova il caricamento.",
    );
  if (
    rows.some((row) => typeof row.id !== "string") ||
    new Set(rows.map((row) => row.id)).size !== rows.length
  )
    throw new Error(
      "Risposta delle fasi operative non valida. Riprova il caricamento.",
    );
  return rows;
}

export async function fetchAuthorizationFieldSubphases(
  orderId: string,
): Promise<Record<string, unknown>[]> {
  const { data, error } = await client.rpc("authorization_field_subphases", {
    _order: orderId,
  });
  if (error) throw error;
  const rows: unknown[] = Array.isArray(data) ? data : [];
  if (
    !Array.isArray(data) ||
    !rows.every(isPlainRecord) ||
    rows.some(
      (row) => typeof row.id !== "string" || typeof row.phase_id !== "string",
    ) ||
    new Set(rows.map((row) => row.id)).size !== rows.length
  )
    throw new Error(
      "Risposta delle sottofasi operative non valida. Riprova il caricamento.",
    );
  return rows;
}

export interface FieldSubphaseQuantity {
  subphase_id: string;
  quantita: number;
  unita: string | null;
}
export async function fetchAuthorizationFieldQuantities(
  orderId: string,
): Promise<FieldSubphaseQuantity[]> {
  const { data, error } = await client.rpc("authorization_field_quantities", {
    _order: orderId,
  });
  if (error) throw error;
  const rows: unknown[] = Array.isArray(data) ? data : [];
  if (
    !Array.isArray(data) ||
    !rows.every(isPlainRecord) ||
    rows.some(
      (row) =>
        typeof row.subphase_id !== "string" ||
        typeof row.quantita !== "number" ||
        !Number.isFinite(row.quantita) ||
        row.quantita <= 0 ||
        !(row.unita === null || typeof row.unita === "string"),
    ) ||
    new Set(rows.map((row) => row.subphase_id)).size !== rows.length
  )
    throw new Error(
      "Risposta delle quantità operative non valida. Riprova il caricamento.",
    );
  return rows as unknown as FieldSubphaseQuantity[];
}

export async function updateAuthorizationFieldState(
  kind: "phase" | "subphase",
  id: string,
  complete: boolean,
): Promise<boolean> {
  const { data, error } = await client.rpc(
    "authorization_field_state_command",
    { _kind: kind, _id: id, _complete: complete },
  );
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.id !== id ||
    data.kind !== kind ||
    typeof data.complete !== "boolean"
  )
    throw Error(
      "Conferma dello stato non valida. Rileggi il cantiere prima di riprovare.",
    );
  return data.complete;
}

export interface FieldPhotoConfirmation {
  id: string;
  added: number;
  removed: number;
  photo_count: number;
}
export async function updateAuthorizationFieldPhotos(
  id: string,
  add: readonly string[],
  remove: readonly string[],
): Promise<FieldPhotoConfirmation> {
  const { data, error } = await client.rpc(
    "authorization_field_photo_command",
    {
      _id: id,
      _add: [...new Set(add)],
      _remove: [...new Set(remove)],
    },
  );
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.id !== id ||
    Object.keys(data).some(
      (key) => !["id", "added", "removed", "photo_count"].includes(key),
    ) ||
    ![data.added, data.removed, data.photo_count].every(
      (value) =>
        typeof value === "number" && Number.isSafeInteger(value) && value >= 0,
    )
  )
    throw Error(
      "Conferma delle foto non valida. Rileggi il cantiere prima di riprovare.",
    );
  return data as unknown as FieldPhotoConfirmation;
}

export interface FieldProgressCursor {
  position: number;
  id: string;
}
export interface FieldProgressPhase {
  id: string;
  order_id: string;
  name: string;
  position: number;
  status: string;
  percentuale: number;
  notes: string | null;
  foto_urls: unknown;
  completata_il: string | null;
  start_date: string | null;
  end_date: string | null;
}
export async function fetchAuthorizationFieldProgress(
  companyId: string,
  orderId: string | null = null,
  cursor: FieldProgressCursor | null = null,
  signal?: AbortSignal,
): Promise<{ rows: FieldProgressPhase[]; next: FieldProgressCursor | null }> {
  let request = client.rpc("authorization_field_progress", {
    _company: companyId,
    _order: orderId,
    _after_position: cursor?.position ?? null,
    _after_id: cursor?.id ?? null,
    _limit: 1000,
  });
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  const malformed = () =>
    new Error("Risposta dell’avanzamento non valida. Riprova il caricamento.");
  if (!isPlainRecord(data) || !Array.isArray(data.rows)) throw malformed();
  const rows: unknown[] = data.rows;
  if (
    !rows.every(isPlainRecord) ||
    rows.length > 1000 ||
    rows.some(
      (row) =>
        typeof row.id !== "string" ||
        typeof row.order_id !== "string" ||
        !Number.isInteger(row.position),
    ) ||
    new Set(rows.map((row) => row.id)).size !== rows.length
  )
    throw malformed();
  if (cursor && !rows.length) throw malformed();
  let previous = cursor;
  for (const row of rows) {
    const current = { id: row.id as string, position: row.position as number };
    if (
      (orderId && row.order_id !== orderId) ||
      (previous &&
        (current.position < previous.position ||
          (current.position === previous.position &&
            current.id <= previous.id)))
    )
      throw malformed();
    previous = current;
  }
  const next = data.next;
  let parsedCursor: FieldProgressCursor | null = null;
  if (next !== null) {
    if (
      !isPlainRecord(next) ||
      typeof next.id !== "string" ||
      typeof next.position !== "number" ||
      !Number.isInteger(next.position) ||
      next.id !== rows.at(-1)?.id ||
      next.position !== rows.at(-1)?.position
    )
      throw malformed();
    parsedCursor = { id: next.id, position: next.position };
  }
  const nullable = (value: unknown) =>
    typeof value === "string" ? value : null;
  return {
    rows: rows.map((row) => ({
      id: row.id as string,
      order_id: row.order_id as string,
      name: typeof row.name === "string" ? row.name : "",
      position: row.position as number,
      status: typeof row.status === "string" ? row.status : "da_iniziare",
      percentuale: Number(row.percentuale) || 0,
      notes: nullable(row.notes),
      foto_urls: row.foto_urls,
      completata_il: nullable(row.completata_il),
      start_date: nullable(row.start_date),
      end_date: nullable(row.end_date),
    })),
    next: parsedCursor,
  };
}

export async function fetchAuthorizationFieldProgressSubphases(
  companyId: string,
  phaseIds: string[],
  cursor: FieldProgressCursor | null = null,
  signal?: AbortSignal,
): Promise<{
  rows: Record<string, unknown>[];
  next: FieldProgressCursor | null;
}> {
  const phases = [...new Set(phaseIds)];
  if (
    phases.length > 1000 ||
    phases.some((id) => typeof id !== "string" || !id)
  )
    throw new Error("Elenco fasi operative non valido.");
  if (!phases.length) return { rows: [], next: null };
  let request = client.rpc("authorization_field_progress_subphases", {
    _company: companyId,
    _phases: phases,
    _after_position: cursor?.position ?? null,
    _after_id: cursor?.id ?? null,
    _limit: 1000,
  });
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  const malformed = () =>
    new Error(
      "Risposta delle sottofasi di avanzamento non valida. Riprova il caricamento.",
    );
  if (!isPlainRecord(data) || !Array.isArray(data.rows)) throw malformed();
  const rows: unknown[] = data.rows;
  if (
    !rows.every(isPlainRecord) ||
    rows.some(
      (row) =>
        typeof row.id !== "string" ||
        typeof row.phase_id !== "string" ||
        !phases.includes(row.phase_id) ||
        typeof row.position !== "number" ||
        !Number.isInteger(row.position),
    ) ||
    new Set(rows.map((row) => row.id)).size !== rows.length
  )
    throw malformed();
  const next = data.next;
  let parsedCursor: FieldProgressCursor | null = null;
  if (next !== null) {
    if (
      !isPlainRecord(next) ||
      typeof next.id !== "string" ||
      typeof next.position !== "number" ||
      !Number.isInteger(next.position) ||
      next.id !== rows.at(-1)?.id ||
      next.position !== rows.at(-1)?.position
    )
      throw malformed();
    parsedCursor = { id: next.id, position: next.position };
  }
  return { rows, next: parsedCursor };
}

export interface AuthorizationUserWorkspace {
  companyId: string;
  userId: string;
  permissions: Record<string, unknown> | null;
  revision: number;
  management?: {
    mode: "administrator" | "delegate" | "viewer";
    editableActions: string[] | null;
    allowedScopes: Record<string, AuthorizationScope[]>;
    canRestoreInheritance: boolean;
    canManageAreas: boolean;
    targetIsAdministrator?: boolean;
  };
}
function parseWorkspace(
  data: unknown,
  companyId: string,
  userId: string,
): AuthorizationUserWorkspace {
  if (
    !isPlainRecord(data) ||
    data.company_id !== companyId ||
    data.user_id !== userId ||
    !Number.isSafeInteger(data.revision) ||
    Number(data.revision) < 0 ||
    !(data.permissions === null || isPlainRecord(data.permissions))
  )
    throw new Error("Risposta dei permessi non valida. Ricarica la scheda.");
  if (isPlainRecord(data.permissions))
    parseActionPolicy(data.permissions.action_permissions);
  let management: AuthorizationUserWorkspace["management"];
  if (data.management !== undefined) {
    const m = data.management;
    if (
      !isPlainRecord(m) ||
      !["administrator", "delegate", "viewer"].includes(String(m.mode)) ||
      !(
        m.editable_actions === null ||
        (Array.isArray(m.editable_actions) &&
          m.editable_actions.every((id) => typeof id === "string"))
      ) ||
      !isPlainRecord(m.allowed_scopes) ||
      typeof m.can_restore_inheritance !== "boolean" ||
      typeof m.can_manage_areas !== "boolean"
    )
      throw new Error("Risposta degli ambiti di gestione non valida.");
    const allowedScopes: Record<string, AuthorizationScope[]> = {};
    for (const [id, scopes] of Object.entries(m.allowed_scopes)) {
      if (
        !Array.isArray(scopes) ||
        !scopes.every((scope) =>
          ["legacy", "company", "branch", "assigned", "own"].includes(scope),
        )
      )
        throw new Error("Risposta degli ambiti di gestione non valida.");
      allowedScopes[id] = scopes as AuthorizationScope[];
    }
    management = {
      mode: m.mode as "administrator" | "delegate" | "viewer",
      editableActions: m.editable_actions as string[] | null,
      allowedScopes,
      canRestoreInheritance: m.can_restore_inheritance,
      canManageAreas: m.can_manage_areas,
      targetIsAdministrator: m.target_is_administrator === true,
    };
  }
  return {
    companyId,
    userId,
    permissions: data.permissions as Record<string, unknown> | null,
    revision: Number(data.revision),
    ...(management ? { management } : {}),
  };
}
export async function fetchAuthorizationSnapshot(signal?: AbortSignal) {
  let request = client.rpc("authorization_snapshot", {});
  if (signal) request = request.abortSignal(signal);
  const { data, error, status } = await request;
  if (error) throw new AuthorizationSnapshotError(error, status);
  return parseAuthorizationSnapshot(data);
}
export async function fetchAuthorizationPreview(
  companyId: string,
  userId: string,
  signal?: AbortSignal,
) {
  let request = client.rpc("authorization_preview_snapshot", {
    _company: companyId,
    _target: userId,
  });
  if (signal) request = request.abortSignal(signal);
  const { data, error, status } = await request;
  if (error) throw new AuthorizationSnapshotError(error, status);
  return parseAuthorizationSnapshot(data);
}
export async function fetchAuthorizationUser(
  companyId: string,
  userId: string,
  signal?: AbortSignal,
) {
  let request = client.rpc("authorization_user_workspace", {
    _company: companyId,
    _target: userId,
  });
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  return parseWorkspace(data, companyId, userId);
}
export async function saveAuthorizationUser(
  workspace: AuthorizationUserWorkspace,
  legacyPatch: Record<string, Json | undefined>,
  actionChanges: Record<string, ActionRule>,
) {
  // Validate shape without dropping explicit inherit edits, which remove rules.
  parseActionPolicy({ version: 1, actions: actionChanges });
  const { data, error } = await client.rpc("authorization_save_user", {
    _company: workspace.companyId,
    _target: workspace.userId,
    _expected_revision: workspace.revision,
    _legacy_patch: legacyPatch,
    _action_changes: actionChanges as unknown as Json,
  });
  if (error) throw error;
  if (!isPlainRecord(data) || typeof data.changed !== "boolean")
    throw new Error("Il server non ha confermato il salvataggio dei permessi.");
  return {
    changed: data.changed,
    workspace: parseWorkspace(
      { ...data, company_id: workspace.companyId, user_id: workspace.userId },
      workspace.companyId,
      workspace.userId,
    ),
  };
}

export { client as authorizationClient };

export async function fetchAuthorizationBindings(signal?: AbortSignal) {
  let request = client.rpc("authorization_catalog", {});
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  if (!isPlainRecord(data) || data.version !== 1)
    throw new Error(
      "Aggiorna la pagina per caricare il catalogo dei permessi.",
    );
  return parseAuthorizationSnapshot({
    user_id: null,
    blocked: false,
    companies: {},
    actions: data.actions,
  }).actions;
}
export interface AuthorizationOrgPerson extends OrgPerson {
  user_id: string | null;
}
export interface AuthorizationDelegation {
  delegate_user_id: string;
  action_ids: string[];
  expires_at: string | null;
  active: boolean;
  revision: number;
  max_scope: Exclude<AuthorizationScope, "legacy">;
  recipient_mode: "direct" | "branch" | "selected";
  recipient_user_ids: string[];
}
export interface AuthorizationOrganization {
  companyId: string;
  people: AuthorizationOrgPerson[];
  delegations: AuthorizationDelegation[];
  canManageDelegations: boolean;
  manageableUserIds?: string[];
}
function parseDelegation(value: unknown): AuthorizationDelegation {
  if (
    !isPlainRecord(value) ||
    typeof value.delegate_user_id !== "string" ||
    !Array.isArray(value.action_ids) ||
    value.action_ids.some((id) => typeof id !== "string") ||
    !(value.expires_at === null || typeof value.expires_at === "string") ||
    typeof value.active !== "boolean" ||
    !Number.isSafeInteger(value.revision) ||
    !["company", "branch", "assigned", "own"].includes(
      String(value.max_scope),
    ) ||
    !["direct", "branch", "selected"].includes(String(value.recipient_mode)) ||
    !Array.isArray(value.recipient_user_ids) ||
    value.recipient_user_ids.some((id) => typeof id !== "string")
  )
    throw new Error("Dati della delega non validi.");
  return value as unknown as AuthorizationDelegation;
}
export async function fetchAuthorizationOrganization(
  companyId: string,
  signal?: AbortSignal,
): Promise<AuthorizationOrganization> {
  let request = client.rpc("authorization_organization_workspace", {
    _company: companyId,
  });
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    data.company_id !== companyId ||
    !Array.isArray(data.people) ||
    !Array.isArray(data.delegations) ||
    typeof data.can_manage_delegations !== "boolean"
  )
    throw new Error("Risposta dell’organizzazione non valida.");
  const nullableString = (value: unknown) =>
    value === null || typeof value === "string";
  const people: AuthorizationOrgPerson[] = data.people.map((value) => {
    if (
      !isPlainRecord(value) ||
      typeof value.id !== "string" ||
      typeof value.nome !== "string" ||
      typeof value.cognome !== "string" ||
      !["user_id", "responsabile_id", "mansione", "reparto", "sede_id"].every(
        (key) => nullableString(value[key]),
      )
    )
      throw new Error("Dati dell’organigramma non validi.");
    return value as unknown as AuthorizationOrgPerson;
  });
  const delegations = data.delegations.map(parseDelegation);
  return {
    companyId,
    people,
    delegations,
    canManageDelegations: data.can_manage_delegations,
    manageableUserIds:
      Array.isArray(data.manageable_user_ids) &&
      data.manageable_user_ids.every((id) => typeof id === "string")
        ? data.manageable_user_ids
        : [],
  };
}

export async function fetchAuthorizationTeamEntry(
  companyId: string,
  signal?: AbortSignal,
) {
  let request = client.rpc("authorization_can_manage_team", {
    _company: companyId,
  });
  if (signal) request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  if (typeof data !== "boolean")
    throw new Error("Risposta della delega non valida.");
  return data;
}
export async function saveAuthorizationDelegation(
  companyId: string,
  delegateId: string,
  revision: number,
  actions: string[],
  expiresAt: string | null,
  active: boolean,
  options: {
    maxScope?: Exclude<AuthorizationScope, "legacy">;
    recipientMode?: "direct" | "branch" | "selected";
    recipientUsers?: string[];
  } = {},
) {
  const { data, error } = await client.rpc("authorization_save_delegation", {
    _company: companyId,
    _delegate: delegateId,
    _expected_revision: revision,
    _actions: actions,
    _expires_at: expiresAt,
    _active: active,
    _max_scope: options.maxScope ?? "branch",
    _recipient_mode: options.recipientMode ?? "branch",
    _recipient_users: options.recipientUsers ?? [],
  });
  if (error) throw error;
  if (
    !isPlainRecord(data) ||
    typeof data.changed !== "boolean" ||
    !isPlainRecord(data.delegation)
  )
    throw new Error("Il server non ha confermato il salvataggio della delega.");
  return {
    changed: data.changed,
    delegation: parseDelegation(data.delegation),
  };
}
