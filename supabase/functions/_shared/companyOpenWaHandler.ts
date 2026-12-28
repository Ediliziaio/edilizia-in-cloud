import { assertWhatsAppAction, assertWhatsAppOpenWaAttempt, WhatsAppPermissionError } from "./authorizationWhatsApp.ts";
import { commercialVisibleRows } from "./commercialVisibility.ts";
import {
  CompanyOpenWaQueueMediaError,
  uploadCompanyOpenWaQueueMedia,
  validateQueueMedia,
} from "./companyOpenWaQueueMedia.ts";
import { isCompanyOpenWaSuppressed } from "./companyOpenWaSuppression.ts";
import {
  cancelCompanyOpenWaJob,
  enqueueCompanyOpenWa,
  listCompanyOpenWaQueue,
} from "./companyOpenWaQueue.ts";
import {
  authorizeCompanyWaContextRecord,
  COMPANY_WA_CONTEXT_PERMISSIONS,
  CompanyWaContextError,
  resolveCompanyWaContext,
} from "./companyOpenWaContext.ts";
import {
  channelAllowed,
  COMPANY_OPENWA_PLATFORM,
  companyOpenWaState,
  tenantPhone,
  tenantSessionName,
  validUuid,
} from "./companyOpenWaPolicy.ts";
import { eQrNonPronto, statoGrezzoDaPayload } from "./openwaStato.ts";
import { OWA_PATHS } from "./openwaPaths.ts";
import type { OwaFetchResult } from "./openwaSend.ts";

type Admin = any;
export type CompanyOpenWaDeps = {
  authenticate: (
    req: Request,
  ) => Promise<{ userId: string; admin: Admin; readClient?: Admin }>;
  superAdmin: (admin: Admin, userId: string) => Promise<void>;
  authorize: (
    admin: Admin,
    userId: string,
    companyId: string,
    permissions: string[],
    options?: { capability?: 1 | 2 | 3 | 4; capabilities?: (1 | 2 | 3 | 4)[]; read?: boolean },
  ) => Promise<void>;
  authorizeRecord?: CompanyOpenWaDeps["authorize"];
  remote: (path: string, init?: RequestInit) => Promise<OwaFetchResult>;
  webhook: () => Promise<{ url: string; secret: string }>;
};
class ChannelError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
function fail(status: number, message: string): never {
  throw new ChannelError(status, message);
}
async function result<T = any>(q: any): Promise<T> {
  const { data, error } = await q;
  if (error) throw new Error("Database operation failed");
  return data;
}
const sessionFields =
  "id,state,phone,profile_name,last_connected_at,last_seen_at,last_error,created_at,revoked_at,purpose";
const viewPermissions = [
  "can_view_settings_integrations",
  "can_edit_settings_integrations",
  "can_view_marketing_contacts",
  "can_view_marketing",
  "can_edit_marketing",
  ...new Set(Object.values(COMPANY_WA_CONTEXT_PERMISSIONS).flat()),
];
const conversationPermissions = [
  "can_view_marketing_contacts",
  "can_view_marketing",
  "can_edit_marketing",
];
const sendPermissions = [
  "can_edit_marketing_contacts",
  "can_edit_marketing",
  "can_edit_settings_integrations",
];
async function accessState(admin: Admin, companyId: string) {
  const [access, company] = await Promise.all([
    result<any>(
      admin.from("company_openwa_access").select("*").eq(
        "company_id",
        companyId,
      ).maybeSingle(),
    ),
    result<any>(
      admin.from("companies").select("status").eq("id", companyId)
        .maybeSingle(),
    ),
  ]);
  return { access, allowed: channelAllowed(access, company) };
}
async function audit(
  admin: Admin,
  companyId: string | null,
  userId: string,
  action: string,
  details: Record<string, unknown> = {},
) {
  await result(
    admin.from("company_openwa_audit").insert({
      company_id: companyId,
      actor_id: userId,
      action,
      details,
    }),
  );
}
async function remoteOk(
  deps: CompanyOpenWaDeps,
  path: string,
  init?: RequestInit,
) {
  const r = await deps.remote(path, init);
  if (!r.ok) {
    fail(503, "Servizio WhatsApp temporaneamente non disponibile. Riprova.");
  }
  return r;
}
export function createCompanyOpenWaHandler(deps: CompanyOpenWaDeps) {
  return async (req: Request, cors: Record<string, string> = {}) => {
    const headers = {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    };
    const reply = (data: unknown, status = 200) =>
      new Response(JSON.stringify(data), { status, headers });
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "POST") {
      return reply({ error: "Metodo non consentito" }, 405);
    }
    let lease: { admin: Admin; companyId: string; token: string } | null = null;
    const renewLease = async () => {
      if (!lease) fail(409, "Operazione scaduta. Riprova.");
      const renewed = await result<boolean>(
        lease.admin.rpc("company_openwa_renew", {
          p_company: lease.companyId,
          p_token: lease.token,
        }),
      );
      if (!renewed) {
        fail(409, "Operazione scaduta: verifica lo stato prima di riprovare.");
      }
    };
    try {
      const { userId, admin, readClient = admin } = await deps.authenticate(
        req,
      );
      const recordAuthorize = deps.authorizeRecord ?? deps.authorize;
      if (Number(req.headers.get("content-length") ?? 0) > 12_000_000) {
        fail(413, "Richiesta troppo grande");
      }
      const raw = await req.text();
      if (raw.length > 12_000_000) fail(413, "Richiesta troppo grande");
      let body: any;
      try {
        body = JSON.parse(raw);
      } catch {
        fail(400, "Richiesta non valida");
      }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        fail(400, "Richiesta non valida");
      }
      let action = String(body.action ?? "");
      let nativeContext: { type: string; id: string } | null = null;
      let nativeAuthorized = false;
      if (
        !["send_media", "send_context", "queue_media_upload"].includes(
          action,
        ) && raw.length > 40_000
      ) {
        fail(413, "Richiesta troppo grande");
      }
      const companyId = body.company_id;
      if (validUuid(companyId) && !action.startsWith("admin_")) {
        const capability = ["context_messages", "messages", "media", "inbox", "threads", "thread_messages"].includes(action) ? 1
          : ["send_context", "send_text", "send_media", "queue_media_upload"].includes(action) ? 2
          : ["enqueue", "list_queue", "cancel_queue"].includes(action) ? 3
          : ["set_provider", "connect", "disconnect", "refresh", "qr"].includes(action) ? 4 : null;
        if (capability) await assertWhatsAppAction(admin, companyId, userId, capability, action === "list_queue");
      }
      if (action === "context_messages") {
        if (!validUuid(companyId)) fail(400, "Azienda non valida.");
        await authorizeCompanyWaContextRecord(
          admin,
          companyId,
          body.context,
          userId,
          recordAuthorize,
          readClient,
        );
        const limit = body.limit ?? 50,
          before = body.before ?? null,
          beforeId = body.before_id ?? null;
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
          fail(400, "Pagina non valida.");
        }
        if (
          (before !== null || beforeId !== null) &&
          (!(typeof before === "string" &&
            Number.isFinite(Date.parse(before))) || !validUuid(beforeId))
        ) fail(400, "Cursore non valido.");
        const messages = await result<any[]>(
          admin.rpc("commercial_openwa_visible_messages", {
            p_company: companyId,
            p_actor: userId,
            p_contact: null,
            p_context_type: body.context.type,
            p_context_id: body.context.id,
            p_before: before,
            p_before_id: beforeId,
            p_limit: limit,
          }),
        );
        const last = messages.at(-1);
        return reply({
          messages,
          next_cursor: messages.length === limit && last
            ? { before: last.created_at, before_id: last.id }
            : null,
        });
      }
      if (action === "media") {
        if (!validUuid(companyId) || !validUuid(body.message_id)) {
          fail(400, "Richiesta non valida.");
        }
        await recordAuthorize(admin, userId, companyId, [
          ...conversationPermissions,
          ...Object.values(COMPANY_WA_CONTEXT_PERMISSIONS).flat(),
        ]);
        const message = await result<any>(
          admin.from("company_openwa_messages").select(
            "context_type,context_id",
          ).eq("id", body.message_id).eq("company_id", companyId).maybeSingle(),
        );
        if (!message || !(await commercialVisibleRows(admin,userId,companyId,"company_openwa_messages",[{id:body.message_id}])).length) fail(404, "Messaggio non trovato.");
        if (message.context_type && message.context_id) {
          await authorizeCompanyWaContextRecord(
            admin,
            companyId,
            { type: message.context_type, id: message.context_id },
            userId,
            recordAuthorize,
            readClient,
          );
        } else {await deps.authorize(
            admin,
            userId,
            companyId,
            conversationPermissions,
          );}
        nativeAuthorized = true;
      }
      if (action === "send_context") {
        if (!validUuid(companyId) || companyId === COMPANY_OPENWA_PLATFORM) {
          fail(400, "Azienda non valida.");
        }
        const resolved = await resolveCompanyWaContext(
          admin,
          companyId,
          body.context,
          userId,
          recordAuthorize,
          readClient,
        );
        if (Object.hasOwn(body, "expected_recipient_phone")) {
          const expected = tenantPhone(body.expected_recipient_phone);
          if (!expected) {
            fail(
              400,
              "Numero del documento non valido: aggiorna la scheda prima di preparare il PDF.",
            );
          }
          if (expected !== resolved.phone) {
            fail(
              409,
              "Il destinatario della scheda è cambiato. Aggiorna i dati e prepara nuovamente il PDF prima dell’invio.",
            );
          }
        }
        nativeContext = { type: resolved.type, id: resolved.id };
        nativeAuthorized = true;
        body.to = resolved.phone;
        body.contact_id = resolved.contactId;
        action = body.media_base64 ? "send_media" : "send_text";
      }
      if (action === "queue_media_upload") {
        if (!validUuid(companyId) || companyId === COMPANY_OPENWA_PLATFORM) {
          fail(400, "Azienda non valida.");
        }
        if (!(await accessState(admin, companyId)).allowed) {
          fail(403, "Canale sospeso o disabilitato.");
        }
        const media = await uploadCompanyOpenWaQueueMedia(admin, {
          companyId,
          sessionId: body.session_id,
          actorId: userId,
          base64: body.media_base64,
          mimeType: body.media_type,
        });
        return reply(media);
      }
      if (action.startsWith("admin_")) {
        await deps.superAdmin(admin, userId);
        if (action === "admin_monitor") {
          const [access, sessions, capacity, audits] = await Promise.all([
            result(
              admin.from("company_openwa_access").select(
                "company_id,enabled,suspended,max_sessions,updated_at",
              ),
            ),
            result(
              admin.from("company_openwa_sessions").select(
                `company_id,${sessionFields}`,
              ).is("revoked_at", null),
            ),
            result(
              admin.from("company_openwa_capacity").select("max_sessions")
                .single(),
            ),
            result(
              admin.from("company_openwa_audit").select("*").order(
                "created_at",
                { ascending: false },
              ).limit(100),
            ),
          ]);
          const filter = body.filter_company_id ?? null,
            stateFilter = body.status ?? null,
            from = body.from ?? null,
            to = body.to ?? null;
          if (filter !== null && !validUuid(filter)) {
            fail(400, "Filtro azienda non valido.");
          }
          for (const d of [from, to]) {
            if (
              d !== null &&
              (typeof d !== "string" || !Number.isFinite(Date.parse(d)))
            ) fail(400, "Periodo non valido.");
          }
          if (
            stateFilter !== null &&
            ![
              "creating",
              "connecting",
              "connected",
              "disconnected",
              "banned",
              "error",
              "revoked",
            ].includes(stateFilter)
          ) fail(400, "Stato non valido.");
          const detail = await result<any>(
            admin.rpc("company_openwa_monitor", {
              p_company: filter,
              p_state: stateFilter,
              p_from: from,
              p_to: to,
            }),
          );
          const alerts = await result<any[]>(
            admin.from("company_openwa_alerts").select(
              "alert_key,company_id,kind,message,observed_at",
            ).eq("active", true).order("observed_at", { ascending: false })
              .limit(50),
          );
          const health = detail.service ?? {};
          const freshProbe = health.checked_at &&
            Date.now() - Date.parse(health.checked_at) < 300000;
          const freshTelemetry = health.telemetry_at &&
            Date.now() - Date.parse(health.telemetry_at) < 300000;

          return reply({
            access,
            alerts: alerts.filter((a) =>
              !filter || !a.company_id || a.company_id === filter
            ),
            sessions: (sessions as any[]).filter((s) =>
              (!filter || s.company_id === filter) &&
              (!stateFilter || s.state === stateFilter)
            ),
            capacity,
            audits,
            ...detail,
            service: {
              ...health,
              available: freshProbe ? health.available : null,
              vpn: {
                state: freshTelemetry
                  ? (health.vpn_state ?? "unknown")
                  : "unknown",
                checked_at: health.telemetry_at,
              },
              resources: freshTelemetry ? (health.resources ?? null) : null,
            },
          });
        }
        if (action === "admin_capacity") {
          if (
            !Number.isInteger(body.max_sessions) || body.max_sessions < 0 ||
            body.max_sessions > 500
          ) fail(400, "Limite non valido");
          await result(
            admin.from("company_openwa_capacity").update({
              max_sessions: body.max_sessions,
              updated_at: new Date().toISOString(),
            }).eq("singleton", true),
          );
          await audit(admin, null, userId, "capacity_changed", {
            max_sessions: body.max_sessions,
          });
          return reply({ ok: true });
        }
        if (!validUuid(companyId) || companyId === COMPANY_OPENWA_PLATFORM) {
          fail(400, "Azienda non valida");
        }
        if (action === "admin_list_suppressions") {
          const phone = body.phone == null || body.phone === ""
            ? null
            : tenantPhone(body.phone);
          if (body.phone && !phone) fail(400, "Numero non valido.");
          let query = admin.from("company_openwa_suppressions").select(
            "recipient_phone,reason,suppressed_at,version",
          ).eq("company_id", companyId);
          if (phone) query = query.eq("recipient_phone", phone);
          const suppressions = await result(
            query.order("suppressed_at", { ascending: false }).limit(50),
          );
          return reply({ suppressions });
        }
        if (action === "admin_release_suppression") {
          const phone = tenantPhone(body.phone);
          if (
            !phone || !Number.isSafeInteger(body.version) || body.version < 1 ||
            body.confirmed !== true || typeof body.reference !== "string" ||
            body.reference.trim().length < 10 ||
            body.reference.trim().length > 500
          ) {
            fail(
              400,
              "Conferma e riferimento della nuova richiesta di contatto sono obbligatori.",
            );
          }
          const released = await result<boolean>(
            admin.rpc("company_openwa_release_suppression", {
              p_company: companyId,
              p_phone: phone,
              p_version: body.version,
              p_actor: userId,
              p_reference: body.reference.trim(),
            }),
          );
          if (!released) {
            fail(
              409,
              "Opposizione aggiornata o già rimossa: aggiorna l’elenco e verifica la nuova richiesta.",
            );
          }
          return reply({ ok: true });
        }
        if (action === "admin_get") {
          const { access } = await accessState(admin, companyId);
          const sessions = await result(
            admin.from("company_openwa_sessions").select(sessionFields).eq(
              "company_id",
              companyId,
            ).is("revoked_at", null),
          );
          const audits = await result(
            admin.from("company_openwa_audit").select(
              "id,action,created_at,details",
            ).eq("company_id", companyId).order("created_at", {
              ascending: false,
            }).limit(20),
          );
          return reply({ access, sessions, audits });
        }
        if (action === "admin_access") {
          if (
            typeof body.enabled !== "boolean" ||
            typeof body.suspended !== "boolean" ||
            !Number.isInteger(body.max_sessions) || body.max_sessions < 1 ||
            body.max_sessions > 10
          ) fail(400, "Abilitazione non valida");
          const prior = (await accessState(admin, companyId)).access;
          const dailyLimit = body.daily_limit ?? prior?.daily_limit ?? 50,
            gap = body.min_gap_seconds ?? prior?.min_gap_seconds ?? 5;
          if (
            !Number.isInteger(dailyLimit) || dailyLimit < 0 ||
            dailyLimit > 500 || !Number.isInteger(gap) || gap < 5 || gap > 3600
          ) fail(400, "Limiti di invio non validi");
          const retention = Object.hasOwn(body, "retention_days")
            ? (body.retention_days === 0 || body.retention_days === null
              ? null
              : body.retention_days)
            : prior?.retention_days ?? null;
          if (
            retention !== null &&
            (!Number.isInteger(retention) || retention < 30 || retention > 3650)
          ) {
            fail(
              400,
              "Conservazione non valida: da30 a3650giorni, oppure0per disattivarla.",
            );
          }
          await result(
            admin.from("company_openwa_access").upsert({
              retention_days: retention,
              company_id: companyId,
              preferred_provider: prior?.preferred_provider ?? "meta",
              daily_limit: dailyLimit,
              min_gap_seconds: gap,
              enabled: body.enabled,
              suspended: body.suspended,
              max_sessions: body.max_sessions,
              updated_by: userId,
              updated_at: new Date().toISOString(),
            }, { onConflict: "company_id" }),
          );
          await audit(admin, companyId, userId, "access_changed", {
            enabled: body.enabled,
            suspended: body.suspended,
            max_sessions: body.max_sessions,
            retention_days: retention,
            daily_limit: dailyLimit,
            min_gap_seconds: gap,
          });
          // Revoke access first. A failed stop never restores send authorization.
          const sessions = await result<any[]>(
            admin.from("company_openwa_sessions").select(
              "id,provider_session_id",
            ).eq("company_id", companyId).is("revoked_at", null),
          );
          let pending = 0;
          if (!body.enabled || body.suspended) {
            for (const s of sessions ?? []) {
              if (!s.provider_session_id) {
                continue;
              }
              const stopped = await deps.remote(
                OWA_PATHS.stopSession(s.provider_session_id),
                { method: "POST" },
              );
              if (!stopped.ok && stopped.status !== 404) pending++;
              await result(
                admin.from("company_openwa_sessions").update({
                  state: "disconnected",
                  last_error: stopped.ok
                    ? null
                    : "Arresto remoto da verificare",
                }).eq("id", s.id),
              );
            }
          }
          return reply({ ok: true, stop_pending: pending });
        }
        if (action !== "admin_revoke") fail(400, "Azione non valida");
      } else {
        if (!validUuid(companyId) || companyId === COMPANY_OPENWA_PLATFORM) {
          fail(400, "Azienda non valida");
        }
        if (["schedule_chat", "enqueue", "list_queue", "cancel_queue"].includes(action)) {
          await deps.authorize(admin, userId, companyId, [
            "can_edit_marketing_automations",
            "can_edit_automazioni",
            "can_edit_marketing",
          ], { capability: 3, read: action === "list_queue" });
          if (action === "list_queue") {
            return reply({
              jobs: await listCompanyOpenWaQueue(admin, companyId, userId, 50),
            });
          }
          if (action === "cancel_queue") {
            if (!validUuid(body.job_id)) fail(400, "Invio non valido.");
            return reply({
              ok: await cancelCompanyOpenWaJob(
                admin,
                companyId,
                body.job_id,
                userId,
              ),
            });
          }
          if (!validUuid(body.request_id)) {
            fail(400, "Identificativo invio mancante.");
          }
          const job = await enqueueCompanyOpenWa(admin, {
            companyId,
            actorId: userId,
            sessionId: body.session_id,
            contactId: body.contact_id,
            text: body.text,
            mediaId: body.media_id,
            sourceKey: `ui:${body.request_id}`,
            purpose: body.purpose,
            windowStart: body.window_start,
            windowEnd: body.window_end,
            timezone: body.timezone,
            ...(action === "schedule_chat" ? {scheduled: {at: body.at, chat: body.chat_id}} : {}),
          });
          return reply({ ok: true, job }, 202);
        }
        const permissions = action === "set_provider"
          ? ["can_edit_settings_integrations"]
          : ["send_text", "send_media"].includes(action)
          ? sendPermissions
          : ["messages", "media", "inbox", "threads", "thread_messages", "update_chat"]
              .includes(action)
          ? conversationPermissions
          : ["connect", "disconnect", "refresh", "qr"].includes(action)
          ? ["can_edit_settings_integrations"]
          : viewPermissions;
        if (!nativeAuthorized) {
          if (action === "status") {
            await recordAuthorize(admin, userId, companyId, permissions, { capabilities: [1, 2, 3, 4], read: true });
          } else await deps.authorize(admin, userId, companyId, permissions, { capability: ["send_text", "send_media"].includes(action) ? 2 : ["messages", "media", "inbox", "threads", "thread_messages"].includes(action) ? 1 : 4 });
        }
        const { access, allowed } = await accessState(admin, companyId);
        if (action === "status") {
          const scope = await result<any>(
            admin.from("staff_permissions").select(
              "only_assigned,only_my_warehouse",
            ).eq("company_id", companyId).eq("user_id", userId).maybeSingle(),
          );
          const recordOnly = scope?.only_assigned === true ||
            scope?.only_my_warehouse === true;
          if (!allowed) {
            return reply({
              enabled: false,
              history_allowed: !!access,
              record_only: recordOnly,
              suspended: !!access?.suspended,
              preferred_provider: access?.preferred_provider ?? "meta",
              sessions: [],
            });
          }
          const sessions = await result(
            admin.from("company_openwa_sessions").select(sessionFields).eq(
              "company_id",
              companyId,
            ).is("revoked_at", null),
          );
          return reply({
            enabled: true,
            history_allowed: true,
            record_only: recordOnly,
            suspended: false,
            preferred_provider: access.preferred_provider,
            max_sessions: access.max_sessions ?? 1,
            sessions,
          });
        }
        if (action === "update_chat") {
          if (!allowed || !validUuid(body.session_id) || typeof body.chat_id !== "string" ||
              body.chat_id.length > 255) fail(400,"Conversazione non valida.");
          const visible = await result<any[]>(admin.rpc("commercial_openwa_history", {
            p_company:companyId,p_actor:userId,p_session:body.session_id,p_chat:body.chat_id,
            p_contact:null,p_before:null,p_before_id:null,p_limit:1,
          }));
          if (!visible?.length) fail(403,"Conversazione non disponibile.");
          const key = {company_id:companyId,session_id:body.session_id,chat_id:body.chat_id};
          if (body.field==="pinned" || body.field==="archived") {
            if (typeof body.value!=="boolean") fail(400,"Preferenza non valida.");
            if (body.field==="archived" && body.value && body.last_id!==visible[0].id)
              fail(409,"Nuovo messaggio. Ricarica prima di archiviare.");
            await result(admin.from("company_openwa_marks").upsert({...key,actor_id:userId,
              [body.field]: body.field==="pinned"?body.value:body.value?visible[0].id:null
            },{onConflict:"company_id,session_id,chat_id,actor_id",defaultToNull:false}));
          } else {
            await deps.authorize(admin,userId,companyId,sendPermissions);
            if(body.field==="paused"){
              if(typeof body.value!=="boolean") fail(400,"Stato non valido.");
              const session=await result<any>(admin.from("company_openwa_sessions").select("purpose")
                .eq("company_id",companyId).eq("id",body.session_id).maybeSingle());
              if(session?.purpose!=="operativo") fail(400,"Numero non operativo.");
            } else if(body.field==="assignee"){
              if(body.value!==null){
                if(!validUuid(body.value)) fail(400,"Collaboratore non valido.");
                const staff=await result<any>(admin.from("profiles").select("id")
                  .eq("company_id",companyId).eq("id",body.value).maybeSingle());
                if(!staff) fail(400,"Collaboratore non disponibile.");
                await deps.authorize(admin,body.value,companyId,conversationPermissions);
              }
            } else fail(400,"Modifica non valida.");
            await result(admin.from("company_openwa_team").upsert({...key,[body.field]:body.value},
              {onConflict:"company_id,session_id,chat_id",defaultToNull:false}));
          }
          return reply({ok:true});
        }
        // Historical messages remain available with conversation permission after
        // disabling the integration; all session operations and sends are denied.
        if (["threads", "thread_messages"].includes(action)) {
          const limit = body.limit ?? 50;
          if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
            fail(400, "Dimensione pagina non valida.");
          }
          const before = body.before ?? null, beforeId = body.before_id ?? null;
          if (
            (before !== null || beforeId !== null) &&
            (!(typeof before === "string" &&
              Number.isFinite(Date.parse(before))) || !validUuid(beforeId))
          ) fail(400, "Cursore non valido.");
          if (action === "thread_messages") {
            if (
              !validUuid(body.session_id) || typeof body.chat_id !== "string" ||
              body.chat_id.length > 255
            ) fail(400, "Conversazione non valida.");
            const own = await result(
              admin.from("company_openwa_sessions").select("id").eq(
                "id",
                body.session_id,
              ).eq("company_id", companyId).maybeSingle(),
            );
            if (!own) fail(404, "Conversazione non trovata.");
          }
          const entries = await result<any[]>(
            admin.rpc(
              action === "threads"
                ? "commercial_openwa_threads"
                : "commercial_openwa_history",
              action === "threads"
                ? {
                  p_company: companyId,
                  p_actor: userId,
                  p_before: before,
                  p_before_id: beforeId,
                  p_limit: limit,
                }
                : {
                  p_company: companyId,
                  p_actor: userId,
                  p_session: body.session_id,
                  p_chat: body.chat_id,
                  p_contact: null,
                  p_before: before,
                  p_before_id: beforeId,
                  p_limit: limit,
                },
            ),
          );
          if(action==="threads" && body.workspace===true && entries.length){
            const chats=entries.map(e=>e.chat_id);
            const [team,marks]=await Promise.all([
              result<any[]>(admin.from("company_openwa_team").select("session_id,chat_id,assignee,paused")
                .eq("company_id",companyId).in("chat_id",chats)),
              result<any[]>(admin.from("company_openwa_marks").select("session_id,chat_id,pinned,archived")
                .eq("company_id",companyId).eq("actor_id",userId).in("chat_id",chats)),
            ]);
            for(const row of entries){
              const match=(r:any)=>r.session_id===row.session_id && r.chat_id===row.chat_id;
              const shared=team.find(match), own=marks.find(match);
              row.workspace={assignee:shared?.assignee??null,paused:!!shared?.paused,
                pinned:!!own?.pinned,archived:own?.archived??null};
            }
          }
          // The actor-bound SQL filters before DISTINCT/LIMIT, so every row
          // and the cursor refer to the same visible page.
          const last = entries?.at(-1);
          const next_cursor = entries.length === limit && last
            ? { before: last.created_at, before_id: last.id }
            : null;
          return reply({
            [action === "threads" ? "threads" : "messages"]: entries,
            next_cursor,
          });
        }
        if (action === "inbox") {
          const messages = await result(admin.rpc("commercial_openwa_visible_messages", {
            p_company: companyId, p_actor: userId, p_contact: null,
            p_context_type: null, p_context_id: null,
            p_before: null, p_before_id: null, p_limit: 100,
          }));
          return reply({ messages });
        }
        if (action === "messages") {
          if (!validUuid(body.contact_id)) fail(400, "Contatto non valido");
          const contact = await result(
            admin.from("marketing_contacts").select("id").eq(
              "id",
              body.contact_id,
            ).eq("company_id", companyId).maybeSingle(),
          );
          if (!contact) fail(404, "Contatto non trovato");
          const messages = await result(admin.rpc("commercial_openwa_visible_messages", {
            p_company: companyId, p_actor: userId, p_contact: body.contact_id,
            p_context_type: null, p_context_id: null,
            p_before: null, p_before_id: null, p_limit: 200,
          }));
          return reply({ messages });
        }
        if (action === "media") {
          if (!validUuid(body.message_id)) fail(400, "Messaggio non valido");
          const message = await result<any>(
            admin.from("company_openwa_messages").select("media_path").eq(
              "id",
              body.message_id,
            ).eq("company_id", companyId).maybeSingle(),
          );
          if (!message?.media_path?.startsWith(`${companyId}/`) || !(await commercialVisibleRows(admin,userId,companyId,"company_openwa_messages",[{id:body.message_id}])).length) {
            fail(404, "Allegato non trovato");
          }
          const signed = await result<any>(
            admin.storage.from("company-openwa-media").createSignedUrl(
              message.media_path,
              600,
            ),
          );
          return reply({ url: signed.signedUrl });
        }
        if (action === "set_provider") {
          if (body.provider !== "meta" && body.provider !== "openwa") {
            fail(400, "Provider non valido");
          }
          if (body.provider === "openwa" && !allowed) {
            fail(403, "WhatsApp Locale non abilitato.");
          }
          if (!access) fail(403, "Integrazione non configurata.");
          await result(
            admin.from("company_openwa_access").update({
              preferred_provider: body.provider,
            }).eq("company_id", companyId),
          );
          await audit(admin, companyId, userId, "preferred_provider_changed", {
            provider: body.provider,
          });
          return reply({ ok: true });
        }
        if (!allowed) {
          fail(403, "WhatsApp Locale non è abilitato per questa azienda.");
        }
        if (
          !["connect", "disconnect", "refresh", "qr", "send_text", "send_media"]
            .includes(action)
        ) fail(400, "Azione non valida");
      }
      // All provider mutations and polls serialized per company, cross-worker.
      const token = crypto.randomUUID();
      const acquired = await result<boolean>(
        admin.rpc("company_openwa_acquire", {
          p_company: companyId,
          p_token: token,
        }),
      );
      if (!acquired) {
        fail(409, "Operazione già in corso. Attendi qualche secondo.");
      }
      lease = { admin, companyId, token };
      if (
        action !== "admin_revoke" &&
        !(await accessState(admin, companyId)).allowed
      ) fail(403, "Canale sospeso o disabilitato.");
      let session: any;
      if (body.session_id) {
        if (!validUuid(body.session_id)) fail(400, "Sessione non valida");
        session = await result(
          admin.from("company_openwa_sessions").select("*").eq(
            "id",
            body.session_id,
          ).eq("company_id", companyId).is("revoked_at", null).maybeSingle(),
        );
        if (!session) fail(404, "Sessione non trovata");
      } else if (action === "connect") {
        // Scopo del numero (07/12/2026): con `purpose` si collega un numero
        // IN PIÙ con quello scopo (fino a max_sessions dell'azienda); senza,
        // si riprende il primo numero come prima.
        const scopo = body.purpose;
        if (
          scopo !== undefined &&
          !["marketing", "operativo", "assistenza"].includes(scopo)
        ) fail(400, "Scopo del numero non valido.");
        const existing = scopo !== undefined ? [] : await result<any[]>(
          admin.from("company_openwa_sessions").select("*").eq(
            "company_id",
            companyId,
          ).is("revoked_at", null).order("created_at").limit(1),
        );
        session = existing?.[0];
        if (!session) {
          const reserved = await admin.rpc("company_openwa_reserve", {
            p_company: companyId,
            p_user: userId,
            p_token: token,
          });
          if (reserved.error) {
            fail(
              409,
              "Capacità delle sessioni esaurita o servizio non ancora attivato.",
            );
          }
          session = reserved.data;
          if (scopo !== undefined && scopo !== session.purpose) {
            const scelto = await admin.from("company_openwa_sessions").update({
              purpose: scopo,
            }).eq("id", session.id).eq("company_id", companyId).select("*")
              .single();
            if (scelto.error) {
              // Il numero appena riservato non serve più: non deve occupare un posto.
              await admin.from("company_openwa_sessions").update({
                state: "revoked",
                revoked_at: new Date().toISOString(),
              }).eq("id", session.id).is("provider_session_id", null);
              fail(
                409,
                scelto.error.code === "23505"
                  ? "L'azienda ha già un numero operativo collegato."
                  : "Scopo del numero non salvato. Riprova.",
              );
            }
            session = scelto.data;
          }
        }
      } else fail(400, "Seleziona una sessione.");

      if (
        session.revocation_pending && action !== "admin_revoke" &&
        action !== "disconnect"
      ) fail(409, "Revoca da completare: riprova lo scollegamento.");
      if (action === "admin_revoke" || action === "disconnect") {
        // Stop sends locally before revoking remote credentials. Do not mark the
        // row revoked until DELETE is confirmed; a failed revoke can be retried.
        await result(
          admin.from("company_openwa_sessions").update({
            state: "disconnected",
            revocation_pending: true,
          }).eq("id", session.id),
        );
        if (session.provider_session_id) {
          const removed = await deps.remote(
            OWA_PATHS.deleteSession(session.provider_session_id),
            { method: "DELETE" },
          );
          if (!removed.ok && removed.status !== 404) {
            await result(
              admin.from("company_openwa_sessions").update({
                last_error: "Revoca remota da riprovare",
              }).eq("id", session.id),
            );
            fail(
              503,
              "Revoca remota non confermata. Riprova lo scollegamento.",
            );
          }
        }
        await result(
          admin.from("company_openwa_sessions").update({
            state: "revoked",
            revoked_at: new Date().toISOString(),
            last_error: null,
          }).eq("id", session.id),
        );
        await audit(admin, companyId, userId, "session_revoked", {
          session_id: session.id,
        });
        return reply({ ok: true });
      }
      if (action === "connect") {
        const hook = await deps.webhook(); // requires a readable, non-empty secret
        // A provider restart may discard the old id. Only a confirmed 404
        // permits recreation; timeouts/auth failures must never create a duplicate.
        if (session.provider_session_id) {
          const known = await deps.remote(
            OWA_PATHS.status(session.provider_session_id),
          );
          if (known.status === 404) {
            await result(
              admin.from("company_openwa_sessions").update({
                provider_session_id: null,
                state: "connecting",
                identity_verified: false,
                phone: null,
                profile_name: null,
                last_error: null,
              }).eq("id", session.id).is("revoked_at", null),
            );
            session.provider_session_id = null;
          } else if (!known.ok) {
            fail(
              503,
              "Servizio WhatsApp temporaneamente non disponibile. Riprova.",
            );
          }
        }
        if (!session.provider_session_id) {
          const name = tenantSessionName(session.id);
          await renewLease();
          let created = await deps.remote(OWA_PATHS.createSession(), {
            method: "POST",
            body: JSON.stringify({ name }),
          });
          // Recovery after a crash between remote creation and local save. Only
          // adopt our own random session name, never a user-supplied identifier.
          if (created.status === 409) {
            const list = await remoteOk(deps, OWA_PATHS.createSession());
            const items = Array.isArray(list.json)
              ? list.json
              : list.json?.data;
            const own = items?.find((s: any) =>
              (s.name ?? s.sessionName) === name
            );
            if (own) created = { ...created, ok: true, json: own };
          }
          const remoteId = created.ok
            ? (created.json?.id ?? created.json?.session?.id)
            : null;
          if (typeof remoteId !== "string" || !remoteId) {
            fail(503, "Creazione sessione non confermata. Riprova.");
          }
          await result(
            admin.from("company_openwa_sessions").update({
              provider_session_id: remoteId,
              state: "connecting",
              identity_verified: false,
              last_error: null,
            }).eq("id", session.id),
          );
          session.provider_session_id = remoteId;
        }
        // Replace only our own registration; duplicate deliveries are also
        // deduplicated atomically by the database's per-session unique index.
        const hooks = await remoteOk(
          deps,
          OWA_PATHS.createWebhook(session.provider_session_id),
        );
        const items = Array.isArray(hooks.json)
          ? hooks.json
          : hooks.json?.data ?? [];
        const existingHook = items.find((h: any) =>
          h.url === hook.url && h.active !== false
        );
        if (
          existingHook?.id &&
          !["message.sent", "message.ack", "message.failed"].every((e) =>
            existingHook.events?.includes(e)
          )
        ) {
          await remoteOk(
            deps,
            `${OWA_PATHS.createWebhook(session.provider_session_id)}/${
              encodeURIComponent(existingHook.id)
            }`,
            {
              method: "PUT",
              body: JSON.stringify({
                events: [
                  "message.received",
                  "message.sent",
                  "session.status",
                  "message.ack",
                  "message.failed",
                ],
              }),
            },
          );
        }
        if (!existingHook) {
          await remoteOk(
            deps,
            OWA_PATHS.createWebhook(session.provider_session_id),
            {
              method: "POST",
              body: JSON.stringify({
                url: hook.url,
                secret: hook.secret,
                events: [
                  "message.received",
                  "message.sent",
                  "session.status",
                  "message.ack",
                  "message.failed",
                ],
              }),
            },
          );
        }
        if (!(await accessState(admin, companyId)).allowed) {
          fail(403, "Canale sospeso o disabilitato.");
        }
        await renewLease();
        const started = await deps.remote(
          OWA_PATHS.startSession(session.provider_session_id),
          { method: "POST" },
        );
        if (
          !started.ok &&
          !(started.status === 400 && /already started/i.test(started.text))
        ) fail(503, "Avvio della sessione non confermato. Riprova.");
        await audit(admin, companyId, userId, "session_started", {
          session_id: session.id,
        });
        return reply({ ok: true, session_id: session.id });
      }
      if (!session.provider_session_id) {
        fail(409, "Completa prima il collegamento.");
      }
      if (action === "qr") {
        const r = await deps.remote(
          OWA_PATHS.getQr(session.provider_session_id),
        );
        if (eQrNonPronto(r)) return reply({ waiting: true });
        if (!r.ok) fail(503, "QR non disponibile. Riprova.");
        const qr = r.json?.qr ?? r.json?.qrCode ?? r.json?.data?.qr ??
          r.json?.data?.qrCode;
        if (typeof qr !== "string" || qr.length > 100_000) {
          return reply({ waiting: true });
        }
        return reply({ qr });
      }
      const current = await remoteOk(
        deps,
        OWA_PATHS.status(session.provider_session_id),
      );
      let state = companyOpenWaState(statoGrezzoDaPayload(current.json));
      const phone = tenantPhone(
        current.json?.phone ?? current.json?.me?.phone ??
          current.json?.data?.phone,
      );
      if (state === "connected" && !phone && !session.identity_verified) {
        state = "connecting";
      }
      await renewLease();
      const patch: any = { last_seen_at: new Date().toISOString() };
      if (state) {
        patch.state = state;
        patch.last_provider_event_at = new Date().toISOString();
      }
      if (phone) patch.phone = phone;
      if (state) {
        patch.identity_verified = state === "connected" &&
          !!(phone || session.identity_verified);
      }
      const profileName = current.json?.pushName ??
        current.json?.data?.pushName;
      if (typeof profileName === "string") {
        patch.profile_name = profileName.slice(0, 200);
      }
      if (state === "connected") {
        patch.last_connected_at = session.state === "connected"
          ? session.last_connected_at
          : new Date().toISOString();
      }
      const synced = await admin.from("company_openwa_sessions").update(patch)
        .eq("id", session.id);
      if (synced.error) {
        if (synced.error.code !== "23505") {
          fail(503, "Stato non aggiornabile. Riprova.");
        }
        await result(
          admin.from("company_openwa_sessions").update({
            state: "error",
            identity_verified: false,
            revocation_pending: true,
            last_error:
              "Numero già collegato ad altra azienda: revoca in corso",
          }).eq("id", session.id).is("revoked_at", null),
        );
        fail(
          409,
          "Questo numero risulta già collegato a un’altra azienda. Revoca in corso.",
        );
      }
      if (action === "refresh") {
        return reply({
          ok: true,
          state: state ?? session.state,
          phone: phone ?? session.phone,
        });
      }
      if (state === "connected" && !patch.identity_verified) {
        fail(409, "Identità del numero WhatsApp non ancora verificata.");
      }
      if (state !== "connected") {
        fail(409, "WhatsApp non è connesso. Ricollega il telefono.");
      }
      if (!validUuid(body.request_id)) {
        fail(400, "Identificativo invio mancante");
      }
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (action === "send_media" && text.length > 1024) {
        fail(400, "La didascalia può contenere massimo 1024 caratteri.");
      }
      if ((!text && action !== "send_media") || text.length > 4096) {
        fail(400, "Scrivi un messaggio di massimo 4096 caratteri.");
      }
      let to = tenantPhone(body.to), contactId: string | null = null;
      if (body.contact_id) {
        if (!validUuid(body.contact_id)) fail(400, "Contatto non valido");
        const contact = await result<any>(
          admin.from("marketing_contacts").select("id,phone,optout_whatsapp")
            .eq("id", body.contact_id).eq("company_id", companyId)
            .maybeSingle(),
        );
        if (!contact) fail(404, "Contatto non trovato");
        if (contact.optout_whatsapp) {
          fail(403, "Il contatto ha rinunciato ai messaggi WhatsApp.");
        }
        if (!nativeContext) to = tenantPhone(contact.phone);
        contactId = contact.id;
      }
      if (!to) {
        fail(
          400,
          "Numero destinatario non valido. Usa il prefisso internazionale.",
        );
      }
      if (await isCompanyOpenWaSuppressed(admin, companyId, to)) {
        fail(403, "Il destinatario ha rinunciato ai messaggi WhatsApp.");
      }
      // Explicit destination never overrides the selected CRM contact. Free-form
      // test sends still honor opt-out on every matching company contact.
      const contacts = await result<any[]>(
        admin.rpc("company_openwa_contacts", {
          p_company: companyId,
          p_phone: to,
        }),
      );
      const matching = (contacts ?? []).filter((c) =>
        tenantPhone(c.phone) === to
      );
      if (matching.some((c) => c.optout_whatsapp)) {
        fail(403, "Il destinatario ha rinunciato ai messaggi WhatsApp.");
      }
      if (!contactId && matching.length === 1) contactId = matching[0].id;
      const fingerprint = [
        ...new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(
              JSON.stringify({
                session: session.id,
                ...(nativeContext ? { context: nativeContext } : {}),
                to,
                text,
                media: body.media_base64 ?? null,
                type: body.media_type ?? null,
              }),
            ),
          ),
        ),
      ].map((b) => b.toString(16).padStart(2, "0")).join("");
      const tombstone = await result<any>(
        admin.from("company_openwa_send_tombstones").select(
          "request_fingerprint,status",
        ).eq("company_id", companyId).eq("request_id", body.request_id)
          .maybeSingle(),
      );
      if (tombstone) {
        if (tombstone.request_fingerprint !== fingerprint) {
          fail(409, "Identificativo invio già utilizzato.");
        }
        if (!["sent", "delivered", "read"].includes(tombstone.status)) {
          fail(409, "Invio archiviato con esito non confermato.");
        }
        return reply({ ok: true, duplicate: true, retained: false });
      }
      const previous = await result<any>(
        admin.from("company_openwa_messages").select(
          "id,status,request_fingerprint",
        ).eq("company_id", companyId).eq("request_id", body.request_id)
          .maybeSingle(),
      );
      if (previous) {
        if (previous.request_fingerprint !== fingerprint) {
          fail(409, "Identificativo invio già usato per un messaggio diverso.");
        }
        if (!["sent", "delivered", "read"].includes(previous.status)) {
          fail(
            409,
            "Invio già registrato con esito non confermato. Verifica prima di inviare di nuovo.",
          );
        }
        return reply({ ok: true, duplicate: true, message: previous });
      }
      // Enforce a conservative rate bound; no automatic retries or fallback to
      // another provider/number, especially after an ambiguous network timeout.
      const recent = await result<any[]>(
        admin.from("company_openwa_messages").select("id,created_at").eq(
          "company_id",
          companyId,
        ).eq("direction", "outbound").gte(
          "created_at",
          new Date(Date.now() - 86400_000).toISOString(),
        ).order("created_at", { ascending: false }).limit(501),
      );
      const limits = (await accessState(admin, companyId)).access;
      if (
        !limits || recent.length >= limits.daily_limit ||
        (recent[0] &&
          Date.now() - Date.parse(recent[0].created_at) <
            limits.min_gap_seconds * 1000)
      ) fail(429, "Limite di invio raggiunto. Attendi prima di riprovare.");
      if (!(await accessState(admin, companyId)).allowed) {
        fail(403, "Canale sospeso o disabilitato.");
      }
      let mediaPath: string | null = null,
        mediaType: string | null = null,
        mediaUrl: string | null = null;
      if (action === "send_media") {
        const allowed: Record<string, string> = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "application/pdf": "pdf",
          "audio/wav": "wav",
        };
        mediaType = String(body.media_type ?? "");
        if (!allowed[mediaType] || typeof body.media_base64 !== "string") {
          fail(400, "Formato non supportato: usa JPEG, PNG, WebP o PDF.");
        }
        if (body.media_base64.length > 10_700_000) {
          fail(413, "Allegato troppo grande: massimo 8 MB.");
        }
        let bytes: Uint8Array;
        try {
          bytes = Uint8Array.from(
            atob(body.media_base64),
            (c) => c.charCodeAt(0),
          );
        } catch {
          fail(400, "Allegato non valido.");
        }
        if (bytes.length > 8_000_000) {
          fail(413, "Allegato troppo grande: massimo 8 MB.");
        }
        // Manual sends must enforce the same byte-level contract as queued
        // attachments before persisting a file or invoking the provider.
        if (mediaType === "audio/wav") {
          const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
          if (bytes.length<=44 || bytes.length>3840044 || bytes.length%2 ||
              v.getUint32(0)!==0x52494646 || v.getUint32(4,true)!==bytes.length-8 ||
              v.getUint32(8)!==0x57415645 || v.getUint32(12)!==0x666d7420 ||
              v.getUint32(16,true)!==16 || v.getUint16(20,true)!==1 ||
              v.getUint16(22,true)!==1 || v.getUint32(24,true)!==16000 ||
              v.getUint32(28,true)!==32000 || v.getUint16(32,true)!==2 ||
              v.getUint16(34,true)!==16 || v.getUint32(36)!==0x64617461 ||
              v.getUint32(40,true)!==bytes.length-44) fail(400,"Audio non valido.");
        } else validateQueueMedia(bytes, mediaType);
        mediaPath = `${companyId}/${session.id}/outbound-${body.request_id}.${
          allowed[mediaType]
        }`;
        await result(
          admin.storage.from("company-openwa-media").upload(mediaPath, bytes, {
            contentType: mediaType,
            upsert: true,
          }),
        );
        const signed = await result<any>(
          admin.storage.from("company-openwa-media").createSignedUrl(
            mediaPath,
            60,
          ),
        );
        mediaUrl = signed?.signedUrl;
        if (!mediaUrl) fail(503, "Allegato non accessibile.");
      }
      const chatId = `${to}@c.us`;
      const message = await result<any>(
        admin.from("company_openwa_messages").insert({
          company_id: companyId,
          session_id: session.id,
          request_id: body.request_id,
          request_fingerprint: fingerprint,
          contact_id: contactId,
          commercial_actor_id:userId,
          context_type: nativeContext?.type ?? null,
          context_id: nativeContext?.id ?? null,
          chat_id: chatId,
          direction: "outbound",
          body: text || null,
          media_path: mediaPath,
          media_type: mediaType,
          status: "sending",
        }).select("id").single(),
      );
      if (!(await accessState(admin, companyId)).allowed) {
        fail(403, "Canale sospeso o disabilitato.");
      }
      const sendPath = mediaPath
        ? (mediaType === "application/pdf" || mediaType === "audio/wav"
          ? OWA_PATHS.sendDocument(session.provider_session_id)
          : OWA_PATHS.sendImage(session.provider_session_id))
        : OWA_PATHS.sendText(session.provider_session_id);
      await renewLease();
      if (await isCompanyOpenWaSuppressed(admin, companyId, to)) {
        await result(
          admin.from("company_openwa_messages").update({
            status: "failed",
            error: "Opposizione ricevuta prima dell'invio",
          }).eq("id", message.id),
        );
        fail(403, "Il destinatario ha rinunciato ai messaggi WhatsApp.");
      }
      if (nativeContext && Object.hasOwn(body, "expected_recipient_phone")) {
        const current = await resolveCompanyWaContext(
          admin,
          companyId,
          nativeContext,
          userId,
          recordAuthorize,
          readClient,
        );
        if (
          current.phone !== to ||
          tenantPhone(body.expected_recipient_phone) !== to
        ) {
          await result(
            admin.from("company_openwa_messages").update({
              status: "failed",
              error: "Destinatario cambiato prima dell'invio",
            }).eq("id", message.id),
          );
          fail(
            409,
            "Il destinatario della scheda è cambiato. Prepara nuovamente il PDF prima dell’invio.",
          );
        }
      }
      const contextFence=await admin.rpc("commercial_openwa_context_allowed",{p_company_id:companyId,p_id:message.id,p_kind:"message"});
      if(contextFence.error)fail(503,"Verifica della fonte del messaggio non disponibile.");
      if(contextFence.data!==true)fail(403,"Fonte commerciale cambiata o revocata.");
      try { await assertWhatsAppOpenWaAttempt(admin, companyId, userId, message.id); }
      catch (error) {
        await result(admin.from("company_openwa_messages").update({status: "failed", error: "Autorizzazione cambiata prima dell’invio"}).eq("id", message.id));
        throw error;
      }
      const sent = await deps.remote(sendPath, {
        method: "POST",
        body: JSON.stringify(
          mediaPath
            ? {
              chatId,
              url: mediaUrl,
              caption: text || undefined,
              filename: mediaType === "audio/wav" ? "vocale.wav" : mediaType === "application/pdf"
                ? "documento.pdf"
                : undefined,
            }
            : { chatId, text },
        ),
      });
      const rawProviderId = sent.json?.id ?? sent.json?.messageId;
      const providerId = typeof rawProviderId === "string" && rawProviderId.trim()
        ? rawProviderId
        : null;
      const status = sent.ok && providerId
        ? "sent"
        : sent.status === 0 || sent.status >= 500 || sent.ok
        ? "unknown"
        : "failed";
      await result(
        admin.from("company_openwa_messages").update({
          status,
          provider_msg_id: typeof providerId === "string" ? providerId : null,
          error: status === "sent" ? null : "Invio non confermato dal provider",
        }).eq("id", message.id),
      );
      if (typeof providerId === "string") {
        await result(
          admin.rpc("company_openwa_apply_receipts", { p_message: message.id }),
        );
      }
      if (status !== "sent") {
        fail(
          502,
          status === "unknown"
            ? "Esito incerto: verifica sul telefono prima di un nuovo invio."
            : "Invio non riuscito.",
        );
      }
      return reply({ ok: true, message_id: message.id, status });
    } catch (e) {
      if (e instanceof Response) {
        return new Response(await e.text(), {
          status: e.status,
          headers: { ...Object.fromEntries(e.headers), ...headers },
        });
      }
      if (
        e instanceof WhatsAppPermissionError || e instanceof ChannelError || e instanceof CompanyWaContextError ||
        e instanceof CompanyOpenWaQueueMediaError
      ) {
        return reply({ error: e.message }, e.status);
      }
      return reply(
        { error: "Operazione non riuscita. Riprova tra poco." },
        500,
      );
    } finally {
      if (lease) {
        try {
          await lease.admin.rpc("company_openwa_release", {
            p_company: lease.companyId,
            p_token: lease.token,
          });
        } catch { /* lease expires */ }
      }
    }
  };
}
