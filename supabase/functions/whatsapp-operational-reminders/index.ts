import { modoPersona } from "../_shared/waPersonale.ts";
import { numeroWhatsAppOperativo } from "../_shared/telefonoE164.ts";
import { resolveIdentity } from "../whatsapp-ai-processor/identity.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/headers.ts";
import { normalizeOperationalSettings } from "../whatsapp-ai-processor/settings.ts";
import { chiamataInternaValida, rispostaNonAutorizzata } from "../_shared/chiamataInterna.ts";
import { eRapportoCliente } from "../_shared/rapportoGiornaliero.ts";
import { copertiDaRapportini } from "../_shared/todoOperaio.ts";
import { pianoDelGiorno, squadreSenzaGiorno } from "../_shared/pianoDelGiorno.ts";
import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";

interface ReminderRunBody {
  force?: boolean;
  company_id?: string;
}

interface WaNumberRow {
  id: string;
  company_id: string;
  operational_settings: unknown;
}

interface EmployeeRow {
  id: string;
  user_id: string | null;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  phone_whatsapp: string | null;
}

function romeParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  const hour = Number(get("hour"));
  const minute = Number(get("minute"));
  return { date, hour, minute, minutesOfDay: hour * 60 + minute };
}

function parseHHMM(value: string) {
  const [h, m] = value.split(":").map((part) => Number(part));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
  return h * 60 + m;
}

function shouldRunAtTime(configuredHHMM: string, force: boolean) {
  if (force) return true;
  const configured = parseHHMM(configuredHHMM);
  if (configured == null) return false;
  const now = romeParts();
  return now.minutesOfDay >= configured && now.minutesOfDay < configured + 15;
}

function employeeName(employee: EmployeeRow) {
  return `${employee.first_name ?? ""} ${employee.last_name ?? ""}`.trim() || "ciao";
}

interface RapportinoRow {
  user_id: string | null;
  order_id: string;
  presenze: unknown;
  ufficio_employee_id: string | null;
  lavoro_completato: boolean | null;
  firma_cliente_url: string | null;
}

serveConMetricheRapida("whatsapp-operational-reminders", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  // Solo il cron o un'altra nostra funzione: segreto del cron, oppure
  // Authorization: Bearer <chiave di servizio> uguale carattere per carattere.
  // NON si legge il ruolo dal JWT: con verify_jwt = false un token con
  // role: service_role se lo scrive chiunque (buco chiuso il 26/09/2026).
  if (!chiamataInternaValida(req)) {
    return rispostaNonAutorizzata(corsHeaders);
  }

  const body = (await req.json().catch(() => ({}))) as ReminderRunBody;
  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  const { date: today } = romeParts();

  let numbersQuery = supabase
    .from("ai_whatsapp_numbers")
    .select("id, company_id, operational_settings")
    .eq("purpose", "bot_operativo")
    .is("deleted_at", null);

  if (body.company_id) {
    numbersQuery = numbersQuery.eq("company_id", body.company_id);
  }

  const { data: numbers, error: numbersError } = await numbersQuery;
  if (numbersError) {
    return new Response(JSON.stringify({ error: numbersError.message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let sent = 0;
  let skipped = 0;
  let failed = 0;
  const details: Array<Record<string, unknown>> = [];

  for (const waNumber of (numbers ?? []) as WaNumberRow[]) {
    const settings = normalizeOperationalSettings(waNumber.operational_settings);
    if (!settings.daily_rapportino_enabled || !shouldRunAtTime(settings.daily_rapportino_time, !!body.force)) {
      skipped++;
      continue;
    }

    const { company_id } = waNumber;

    // Se sullo stesso numero è accesa la routine «Rapportino della sera», ci pensa lei: niente doppioni.
    const { data: routineSera, error: routineError } = await supabase.from("bot_routine").select("id")
      .eq("company_id", company_id).eq("wa_number_id", waNumber.id).eq("tipo", "rapportino_sera").eq("attiva", true).limit(1);
    // Chi ha già mandato. Una lettura fallita non vuol dire «non l'ha mandato nessuno»: non si scrive a nessuno.
    const { data: reports, error: reportsError } = await supabase
      .from("campo_rapportini")
      .select("user_id, order_id, presenze, ufficio_employee_id, lavoro_completato, firma_cliente_url")
      .eq("company_id", company_id)
      .eq("data_lavoro", today)
      .is("annullato_at", null)
      .in("stato", ["inviato", "approvato"]);
    if (routineError || reportsError) {
      failed++;
      details.push({ wa_number_id: waNumber.id, error: (routineError ?? reportsError)?.message });
      continue;
    }
    if (routineSera?.length) {
      skipped++;
      continue;
    }

    // Chi oggi è in cantiere: squadre delle fasi, squadre interne e assegnazioni dirette (25/12/2026).
    // Prima si leggevano solo le assegnazioni dirette, e chi non ha l'account non riceveva mai niente.
    const { lavoro, empById, empByUser, infoOrdine } = await pianoDelGiorno(supabase, { company_id }, today);

    // Un collaudo col cliente non vale come rapportino della giornata: il promemoria resta.
    // Il rapportino del capocantiere vale anche per la squadra che ha nelle presenze.
    const copertiPerCantiere = new Map<string, Set<string>>();
    const giornalieri = ((reports ?? []) as RapportinoRow[]).filter((x) => !eRapportoCliente(x));
    for (const orderId of new Set(giornalieri.map((x) => x.order_id))) {
      copertiPerCantiere.set(orderId, copertiDaRapportini(
        giornalieri.filter((x) => x.order_id === orderId), (userId) => empByUser.get(userId)?.id ?? null,
      ));
    }

    const daChiedere = new Map<string, Array<{ id: string; titolo: string }>>();
    for (const [employeeId, perOrdine] of lavoro) {
      daChiedere.set(employeeId, [...perOrdine.keys()].flatMap((id) => {
        const info = infoOrdine.get(id);
        return info && !copertiPerCantiere.get(id)?.has(employeeId) ? [{ id, titolo: info.titolo }] : [];
      }));
    }

    // Chi è in squadra su una commessa ma senza un giorno preciso: si chiede solo nei feriali
    // e solo se oggi non ha mandato nessun rapportino, perché non sappiamo su quale cantiere era.
    const giornoSettimana = new Date(`${today}T12:00:00Z`).getUTCDay();
    if (giornoSettimana >= 1 && giornoSettimana <= 5) {
      const conRapportino = new Set([...copertiPerCantiere.values()].flatMap((x) => [...x]));
      const altri = ([...empById.values()] as EmployeeRow[])
        .filter((x) => !lavoro.has(x.id) && !conRapportino.has(x.id) && numeroWhatsAppOperativo(x.phone_whatsapp || x.phone))
        .map((x) => x.id);
      const senzaGiorno = await squadreSenzaGiorno(supabase, company_id, altri, today);
      for (const [employeeId, ids] of senzaGiorno.cantieri) {
        daChiedere.set(employeeId, ids.map((id) => ({ id, titolo: senzaGiorno.infoOrdine.get(id)!.titolo })));
      }
    }

    // Un messaggio a persona, con tutti i cantieri che mancano.
    for (const [employeeId, mancanti] of daChiedere) {
      const employee = empById.get(employeeId) as EmployeeRow | undefined;
      const phone = numeroWhatsAppOperativo(employee?.phone_whatsapp || employee?.phone);
      if (!employee || !phone || mancanti.length === 0) {
        skipped++;
        continue;
      }

      // Il numero deve portare proprio a questa persona, con o senza account.
      const userId = employee.user_id ?? null;
      const mittente = await resolveIdentity(supabase, phone, company_id);
      if (!mittente.matched || mittente.employee_id !== employeeId || mittente.user_id !== userId || mittente.solaLettura ||
          await modoPersona(supabase, company_id, mittente.employee_id, mittente.user_id) !== "ruolo") {
        skipped++;
        continue;
      }

      // Già scritto oggi? Si guarda il telefono: senza account l'indice unico del registro non ferma i doppioni.
      const { data: giaScritto, error: registroError } = await supabase.from("wa_operational_reminder_log").select("id")
        .eq("company_id", company_id).eq("wa_number_id", waNumber.id).eq("reminder_date", today)
        .eq("reminder_kind", "rapportino_daily").eq("phone", phone).limit(1);
      if (registroError || giaScritto?.length) {
        skipped++;
        continue;
      }

      const { data: logRow, error: logError } = await supabase
        .from("wa_operational_reminder_log")
        .insert({
          company_id,
          wa_number_id: waNumber.id,
          employee_user_id: userId,
          order_id: mancanti[0].id,
          reminder_date: today,
          reminder_kind: "rapportino_daily",
          phone,
          status: "pending",
        })
        .select("id")
        .maybeSingle();

      if (logError) {
        skipped++;
        continue;
      }

      const message = [
        // Con tanti cantieri l'elenco non aiuta: lo dice l'operaio dov'era.
        mancanti.length <= 3
          ? `Ciao ${employeeName(employee)}, mi mandi il rapportino di oggi per ${mancanti.map((c) => c.titolo).join(lavoro.has(employeeId) ? " e " : " o ")}?`
          : `Ciao ${employeeName(employee)}, mi mandi il rapportino di oggi? Dimmi anche il cantiere.`,
        "Puoi rispondere con audio o testo: ore, lavori fatti, materiali usati, problemi e foto.",
        "Silvio lo prepara e lo collega alla commessa.",
      ].join("\n");

      const sendResp = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/whatsapp-send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({
          wa_number_id: waNumber.id,
          company_id: waNumber.company_id,
          to: phone,
          text: message,
          // Due giri sovrapposti non mandano due messaggi.
          idempotency_key: `rapportino-daily:${waNumber.id}:${phone}:${today}`,
        }),
      });

      if (sendResp.ok) {
        sent++;
        await supabase
          .from("wa_operational_reminder_log")
          .update({ status: "sent", sent_at: new Date().toISOString() })
          .eq("id", logRow?.id);
      } else {
        failed++;
        const errorDetail = (await sendResp.text()).slice(0, 500);
        await supabase
          .from("wa_operational_reminder_log")
          .update({ status: "failed", error_detail: errorDetail })
          .eq("id", logRow?.id);
      }
    }
  }

  return new Response(JSON.stringify({ ok: true, sent, skipped, failed, details }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
