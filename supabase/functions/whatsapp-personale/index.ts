import { normalizeOperationalSettings } from "../whatsapp-ai-processor/settings.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { amministraAzienda } from "../_shared/amministraAzienda.ts";
import { corsHeaders } from "../_shared/headers.ts";
import { resolveIdentity } from "../whatsapp-ai-processor/identity.ts";
import { assignedSiteIds } from "../whatsapp-ai-processor/tools/shared/siteAccess.ts";
import { numeroWhatsAppOperativo as numero } from "../_shared/telefonoE164.ts";
import { applicaModo, benvenuto, modoPersona } from "../_shared/waPersonale.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

type Riga = {
  chiave: string;
  dip: string | null;
  utente: string | null;
  nome: string;
  telefono: string | null;
  profilo: string | null;
};
const json = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: { ...corsHeaders, "Cache-Control": "no-store" },
  });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({}, 405);
  try {
    const { userId, supabaseAdmin } = await requireAuth(req, corsHeaders);
    const db: SupabaseClient = supabaseAdmin;
    const b = await req.json(), c = b.company_id;
    await requireCompanyAccess(db, userId, c, corsHeaders);
    if (!await amministraAzienda(db, userId, c)) return json({}, 403);
    const { data: staff, error: staffError } = await db.from(
      "staff_permissions",
    ).select("sola_lettura").eq("company_id", c).eq("user_id", userId)
      .maybeSingle();
    if (staffError || staff?.sola_lettura) return json({}, 403);
    async function lineeAttive(n: string, grants: string[]) {
      const { data: linee, error: le } = await db.from("ai_whatsapp_numbers")
        .select(
          "id,numero,provider,stato,operational_settings,openwa_session_id,webhook_verified",
        )
        .eq("company_id", c).eq("purpose", "bot_operativo").is(
          "deleted_at",
          null,
        );
      if (le) throw le;
      const opzioni = [];
      for (const l of linee ?? []) {
        if (
          (l.stato && l.stato !== "active") ||
          l.operational_settings?.bot_enabled === false ||
          l.operational_settings?.ai_auto_process === false
        ) continue;
        const locale = l.provider === "openwa";
        let da = numero(l.numero);
        if (locale) {
          const { data: s } = await db.from("company_openwa_sessions").select(
            "phone",
          ).eq("company_id", c).eq("id", l.openwa_session_id).eq(
            "state",
            "connected",
          ).eq("purpose", "operativo").is("revoked_at", null).maybeSingle();
          da = numero(s?.phone);
        } else if (l.stato !== "active" || !l.webhook_verified) continue;
        if (!da || da === n) continue;
        const config = normalizeOperationalSettings(l.operational_settings);
        if (config.ai_mode === "draft_only") continue;
        const permessi = grants.filter((g) =>
          (config.media_save_to_diary || g !== "foto.write") &&
          (config.safety_escalation_enabled || g !== "segnalazione.write") &&
          (config.attendance_enabled || g !== "presenze.write")
        );
        let testo = benvenuto(da, permessi);
        let template;
        if (!locale) {
          const { data: t } = await db.from("wa_meta_templates").select(
            "components_json,status,template_language",
          ).eq("company_id", c).eq("wa_number_id", l.id).eq(
            "template_name",
            "silvio_benvenuto",
          ).in("template_language", ["it", "it_IT"]).limit(1).maybeSingle();
          const body = t?.components_json?.[0];
          if (
            t?.status?.toUpperCase() !== "APPROVED" ||
            t.components_json.length !== 1 ||
            body?.type?.toUpperCase() !== "BODY" ||
            typeof body.text !== "string" || !body.text.includes("{{1}}") ||
            body.text.replace("{{1}}", "").includes("{{")
          ) continue;
          testo = body.text.replace("{{1}}", "+" + da);
          template = {
            name: "silvio_benvenuto",
            language: t.template_language,
            variables: { "1": "+" + da },
          };
        }
        opzioni.push({ id: l.id, da, locale, testo, template, permessi });
      }
      return opzioni;
    }
    if (b.action === "setup") {
      return json({
        opzioni: await lineeAttive("", [
          "ddt.write",
          "rapportino.write",
          "foto.write",
          "segnalazione.write",
        ]),
      });
    }
    if (b.action === "check-new") {
      const n = numero(b.phone);
      if (!n) return json({}, 400);
      const identity = await resolveIdentity(db, n, c);
      return json({ available: !identity.matched && !identity.negata });
    }
    const page = Number.isSafeInteger(b.page) && b.page >= 0 ? b.page : 0;
    const q = db.rpc("wa_personale_rubrica", { azienda: c }).order("nome")
      .order("chiave");
    if (b.action === "list") {
      if (typeof b.search === "string" && b.search.trim()) {
        q.ilike("nome", "%" + b.search.trim().slice(0, 60) + "%");
      }
      q.range(page * 8, page * 8 + 8);
    } else {
      if (b.action === "invite" && typeof b.hr === "string") {
        q.eq("profilo", b.hr);
      } else {
        if (typeof b.key !== "string") return json({}, 400);
        q.eq("chiave", b.key);
      }
    }
    const { data, error } = await q;
    if (error) throw error;
    const rows = data as Riga[];
    async function verifica(r: Riga) {
      const n = numero(r.telefono);
      const modo = await modoPersona(db, c, r.dip, r.utente);
      const i = n ? await resolveIdentity(db, n, c) : null;
      const valido = !!i?.matched &&
        (r.dip
          ? i.employee_id === r.dip ||
            (!!r.utente && i.user_id === r.utente && !i.employee_id)
          : i.user_id === r.utente);
      const identity = valido && i ? applicaModo(i, modo) : null;
      return { r, n, modo, identity };
    }
    if (b.action === "list") {
      const persone = await Promise.all(
        rows.slice(0, 8).map(async (r) => {
          const { n, modo, identity: i } = await verifica(r);
          return {
            ...r,
            telefono: n,
            modo,
            ruolo: i?.kind,
            stato: modo === "sospeso"
              ? "Sospeso"
              : !n
              ? "Numero mancante o non valido"
              : !i
              ? "Da verificare"
              : i.solaLettura
              ? "Sola lettura"
              : "Riconosciuto",
          };
        }),
      );
      return json({ persone, oltre: rows.length > 8 });
    }
    const r = rows[0];
    if (!r) return json({}, 404);
    if (b.action === "mode") {
      if (!["sospeso", "lettura", "ruolo"].includes(b.mode)) {
        return json({}, 400);
      }
      const keys = [r.chiave];
      if (r.dip && r.utente) keys.push("u:" + r.utente);
      const { error } = await db.from("wa_personale_accessi").upsert(
        keys.map((soggetto) => ({
          company_id: c,
          soggetto,
          modo: b.mode,
          autore: userId,
          aggiornato: new Date().toISOString(),
        })),
      );
      if (error) throw error;
      return json({ ok: true });
    }
    const { identity: i, n } = await verifica(r);
    if (!i?.matched || !n || n !== b.phone) {
      return json({ errore: "Identità cambiata o sospesa" }, 409);
    }
    const opzioni = await lineeAttive(n, i.role_grants);
    if (b.action === "detail") {
      const ids = await assignedSiteIds({
        ...i,
        supabase: db,
        phone: n,
        waNumberId: "",
        sessionId: null,
      });
      const cantieri = [];
      if (ids?.size) {
        const { data, error } = await db.from("orders").select(
          "order_code,description",
        ).eq("company_id", c).in("id", [...ids].slice(0, 100));
        if (error) throw error;
        for (const o of data ?? []) {
          cantieri.push(o.order_code || o.description);
        }
      }
      const { data: avvisi, error } = await db.from("wa_personale_avvisi")
        .select("linea,stato").eq("company_id", c).eq("telefono", n);
      if (error) throw error;
      return json({
        cantieri: ids ? cantieri : null,
        oltre: !!ids && ids.size > 100,
        grants: i.role_grants,
        opzioni,
        avvisi,
      });
    }
    const linea = opzioni.find((l) => l.id === b.line);
    if (
      b.action !== "invite" || !linea || linea.testo !== b.preview ||
      linea.da !== b.sender || b.confirm !== true
    ) return json({}, 409);
    const key = { company_id: c, linea: linea.id, telefono: n };
    const { error: claim } = await db.from("wa_personale_avvisi").insert({
      ...key,
      soggetto: r.chiave,
      autore: userId,
    });
    if (claim) return json({}, claim.code === "23505" ? 409 : 503);
    let stato = "incerto";
    try {
      const result = await fetch(
        Deno.env.get("SUPABASE_URL") + "/functions/v1/whatsapp-send",
        {
          method: "POST",
          headers: {
            Authorization: req.headers.get("Authorization")!,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            company_id: c,
            wa_number_id: linea.id,
            to: n,
            ...(linea.locale
              ? { text: linea.testo }
              : { template: linea.template }),
          }),
          signal: AbortSignal.timeout(25000),
        },
      );
      const reply = await result.json();
      if (result.ok && reply.success && reply.meta_message_id) {
        stato = "accettato";
      } else if (result.status >= 400 && result.status < 500) {
        stato = "rifiutato";
      }
    } catch { /* Nessun retry cieco dopo un timeout. */ }
    const { error: log } = await db.from("wa_personale_avvisi").update({
      stato,
    }).match(key);
    if (log) throw log;
    return json({ stato });
  } catch (e) {
    if (e instanceof Response) return e;
    return json({ errore: "Operazione non disponibile" }, 503);
  }
});
