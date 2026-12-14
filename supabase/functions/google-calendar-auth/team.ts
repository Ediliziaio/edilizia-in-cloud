import { preview, syncHistory } from "./checks.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getPlatformSetting } from "../_shared/getPlatformSetting.ts";
import { getCorsHeaders } from "../_shared/headers.ts";

export async function teamCalendar(
  req: Request,
  admin: SupabaseClient,
  actor: string,
  company: string,
  body: Record<string, unknown>,
  list: (id: string) => Promise<Response>,
) {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: getCorsHeaders(req) });
  const { data: allowed, error } = await admin.rpc(
    "has_permission_for_company",
    {
      _user_id: actor,
      _company_id: company,
      _permission: "can_edit_settings_customization",
    },
  );
  if (error || allowed !== true) {
    return reply({ error: "Accesso non disponibile" }, 403);
  }
  if (body.action === "team-preview") {
    const result = await preview(admin, company, body.calendarId, body.date);
    return result
      ? reply(result)
      : reply({ error: "Disponibilità non verificabile" }, 400);
  }
  const [two, all] = await Promise.all(
    [
      "google_calendar_allow_two_way",
      "google_calendar_allow_google_to_crm_import",
    ].map((k) => getPlatformSetting(k)),
  );
  const flags = { inbound: two === "true", importAll: all === "true" };
  if (body.action === "team-overview") {
    const fields = "id,user_id,status,last_sync_at";
    const [g, a, o, s, p, m, t] = await Promise.all([
      admin.from("google_calendar_connections").select(
        fields + ",account:google_account_email",
      ).eq("company_id", company),
      admin.from("apple_calendar_connections").select(
        fields + ",account:apple_id_email",
      ).eq("company_id", company),
      admin.from("outlook_calendar_connections").select(
        fields + ",account:microsoft_account_email",
      ).eq("company_id", company),
      admin.from("google_calendar_settings").select(
        "user_id,connection_id,primary_calendar_id,conflict_calendar_ids,sync_mode,event_privacy,import_google_events_to_crm,updated_at",
      ).eq("company_id", company),
      admin.from("user_calendar_preferences").select(
        "user_id,sync_enabled,sync_direction,updated_at",
      ).eq("company_id", company),
      admin.from("marketing_calendars").select(
        "id,name,calendar_type,owner_id,external_connection_id,external_calendar_id,external_calendar_name,is_active",
      ).eq("company_id", company),
      admin.from("external_teams").select(
        "google_connection_id,google_calendar_id",
      ).eq("company_id", company).eq("google_sync_enabled", true),
    ]);
    if ([g, a, o, s, p, m, t].some((r) => r.error)) {
      return reply({ error: "Lettura incompleta" }, 502);
    }
    const history = g.data?.length
      ? await admin.from("google_calendar_sync_log").select(
        "started_at,results",
      ).order("started_at", { ascending: false }).limit(12)
      : null;
    const accounts = [g, a, o].flatMap((res, i) =>
      (res.data ?? []).map((row) => ({
        ...row as unknown as { user_id: string },
        history: i === 0 && history?.data
          ? syncHistory(
            history.data,
            company,
            (row as unknown as { user_id: string }).user_id,
          )
          : null,
        provider: ["google", "apple", "outlook"][i],
      }))
    );
    const ids = [
      ...new Set([
        ...accounts.map((x) => x.user_id),
        ...(m.data ?? []).map((r) => r.owner_id),
      ].filter(Boolean)),
    ];
    const people = ids.length
      ? await admin.from("profiles").select("id,first_name,last_name").eq(
        "company_id",
        company,
      ).in("id", ids)
      : { data: [], error: null };
    if (people.error) {
      return reply({ error: "Anagrafica non disponibile" }, 502);
    }
    return reply({
      flags,
      accounts,
      people: people.data,
      settings: s.data,
      prefs: p.data,
      calendars: m.data,
      teams: t.data,
    });
  }
  const {
    connectionId,
    owner,
    primary,
    conflicts,
    direction,
    enabled,
    privacy,
    importAll,
    version,
    prefVersion,
  } = body;
  if (
    typeof connectionId !== "string" || typeof owner !== "string" ||
    typeof primary !== "string" || !primary ||
    !Array.isArray(conflicts) || conflicts.length > 250 ||
    !conflicts.every((id) => typeof id === "string") ||
    typeof enabled !== "boolean" || typeof importAll !== "boolean" ||
    !["both", "from_google", "to_google"].includes(String(direction)) ||
    !["full", "busy_only"].includes(String(privacy)) ||
    (direction !== "to_google" && !flags.inbound && enabled) ||
    (importAll &&
      (!flags.importAll || privacy === "busy_only" ||
        direction === "to_google"))
  ) return reply({ error: "Preferenze non disponibili" }, 400);
  const response = await list(connectionId);
  if (!response.ok) return response;
  const { calendars } = await response.json() as {
    calendars: { id: string; primary: boolean; accessRole: string }[];
  };
  const lookup = (id: string) =>
    calendars.find((c) => id === "primary" ? c.primary : c.id === id);
  const main = lookup(primary);
  if (
    !main ||
    !["owner", "writer", ...(direction === "from_google" ? ["reader"] : [])]
      .includes(main.accessRole) ||
    conflicts.some((id) =>
      !["owner", "writer", "reader"].includes(lookup(id)?.accessRole ?? "") ||
      lookup(id)?.id === main.id
    )
  ) {
    return reply({ error: "Verifica accesso ai calendari selezionati" }, 400);
  }
  const result = await admin.rpc("salva_calendario_team", {
    azienda: company,
    attore: actor,
    connessione: connectionId,
    proprietario: owner,
    versione: version,
    versione_pref: prefVersion,
    attiva: enabled,
    verso: direction,
    principale: primary,
    conflitti: [...new Set(conflicts)],
    riservatezza: privacy,
    importa: importAll,
  });
  if (result.error?.code === "PT409") {
    return reply({
      error: "Preferenze modificate da un altro utente",
      conflict: true,
    }, 409);
  }
  if (result.error) {
    return reply(
      { error: "Ricarica la configurazione prima di riprovare" },
      400,
    );
  }
  return reply({ saved: true });
}
