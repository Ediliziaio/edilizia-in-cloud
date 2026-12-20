import { assertWhatsAppAction, assertWhatsAppJob, WhatsAppPermissionError } from "./authorizationWhatsApp.ts";
import {commercialDatabaseMode} from "./commercialScopedDatabase.ts";
import {assertCommercialRenderFence} from "./commercialAutomation.ts";
import { commercialQueueGuard } from "./commercialAutomation.ts";
import { readCompanyOpenWaQueueMedia } from "./companyOpenWaQueueMedia.ts";
import { isCompanyOpenWaSuppressed } from "./companyOpenWaSuppression.ts";
import { authorizeCompanyOpenWa } from "./companyOpenWaAuth.ts";
import {
  channelAllowed,
  COMPANY_OPENWA_PLATFORM,
  tenantPhone,
  validUuid,
} from "./companyOpenWaPolicy.ts";

type Admin = any;
export interface CompanyOpenWaJobInput {
  companyId: string;
  sessionId: string;
  contactId: string;
  text: string;
  mediaId?: string | null;
  actorId: string;
  sourceKey: string;
  purpose: "transactional" | "marketing";
  windowStart?: string;
  windowEnd?: string;
  timezone?: string;
  flowId?: string | null;
  enrollmentId?: string | null;
  sourceQueueId?: string | null;
  scheduled?: { at: string; chat: string };
  commercialRenderFence?:unknown;
}
export interface CompanyOpenWaJob extends Record<string, any> {
  id: string;
  company_id: string;
  session_id: string;
  contact_id: string;
  actor_id: string;
  body: string;
  status: string;
  purpose: string;
  attempts: number;
  max_attempts: number;
  window_start: string;
  window_end: string;
  timezone: string;
}
const sendPermissions = [
  "can_edit_marketing",
  "can_edit_marketing_contacts",
  "can_edit_settings_integrations",
];
const queuePermissions = [
  "can_edit_marketing_automations",
  "can_edit_automazioni",
  "can_edit_marketing",
];
async function data<T = any>(q: any): Promise<T> {
  const r = await q;
  if (r.error?.code === "42501") throw new WhatsAppPermissionError(403);
  if (r.error) throw new Error(r.error.message ?? "Database unavailable");
  return r.data;
}
export async function enqueueCompanyOpenWa(
  admin: Admin,
  input: CompanyOpenWaJobInput,
): Promise<{ id: string; status: string; duplicate: boolean }> {
  if (
    ![input.companyId, input.sessionId, input.contactId, input.actorId].every(
      validUuid,
    ) || input.companyId === COMPANY_OPENWA_PLATFORM
  ) throw new Error("Ambito aziendale non valido");
  if (!["marketing", "transactional"].includes(input.purpose)) {
    throw new Error("Finalità del messaggio obbligatoria");
  }
  const text = input.text?.trim() ?? "";
  if ((!text && !input.mediaId) || text.length > (input.mediaId ? 1024 : 4096)) {
    throw new Error("Testo obbligatorio, massimo4096caratteri");
  }
  if (!input.sourceKey || input.sourceKey.length > 255) {
    throw new Error("Identificativo sorgente non valido");
  }
  const start = input.windowStart ?? "08:00",
    end = input.windowEnd ?? "20:00",
    timezone = input.timezone ?? "Europe/Rome";
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || start === end ||
    !["Europe/Rome", "UTC"].includes(timezone)
  ) throw new Error("Finestra di invio non valida");
  for (const id of [input.flowId, input.enrollmentId, input.sourceQueueId]) {
    if (id && !validUuid(id)) {
      throw new Error("Sorgente automazione non valida");
    }
  }
  if (input.enrollmentId && !input.flowId) {
    throw new Error("Flusso obbligatorio per iscrizione");
  }
  await assertWhatsAppAction(admin, input.companyId, input.actorId, 3);
  await assertWhatsAppAction(admin, input.companyId, input.actorId, 2);
  if(input.sourceQueueId&&input.commercialRenderFence!==undefined&&(await commercialDatabaseMode(admin)).restricted){
    await assertCommercialRenderFence(admin,input.companyId,input.sourceQueueId,input.commercialRenderFence);
    return data(admin.rpc("commercial_automation_openwa_enqueue",{p_company_id:input.companyId,p_queue_id:input.sourceQueueId,p_input:{session_id:input.sessionId,contact_id:input.contactId,text,media_id:input.mediaId??null,source_key:input.sourceKey,purpose:input.purpose,window_start:start,window_end:end,timezone,commercial_render_fence:input.commercialRenderFence}}));
  }
  await authorizeCompanyOpenWa(
    admin,
    input.actorId,
    input.companyId,
    queuePermissions, { capability: 3 },
  );
  await authorizeCompanyOpenWa(
    admin,
    input.actorId,
    input.companyId,
    sendPermissions, { capability: 2 },
  );
  const target = await data<any>(
    admin.from("marketing_contacts").select("phone").eq("id", input.contactId)
      .eq("company_id", input.companyId).maybeSingle(),
  );
  if (
    target?.phone &&
    await isCompanyOpenWaSuppressed(admin, input.companyId, target.phone)
  ) {
    throw new Error(
      "Il destinatario ha richiesto di non ricevere messaggi WhatsApp",
    );
  }
  const previous = input.mediaId ? await data<any>(admin.from("company_openwa_jobs").select("media_id").eq("company_id",input.companyId).eq("source_key",input.sourceKey).maybeSingle()) : null;
  const media = input.mediaId ? await readCompanyOpenWaQueueMedia(admin,input.companyId,input.sessionId,input.mediaId,previous?.media_id===input.mediaId) : null;
  const normalized = {
    ...input,
    mediaHash: media?.row.sha256 ?? null,
    text,
    windowStart: start,
    windowEnd: end,
    timezone,
  };
  const fingerprint = [
    ...new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(normalized)),
      ),
    ),
  ].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (input.scheduled) {
    if (input.mediaId || input.flowId || input.enrollmentId || input.sourceQueueId ||
        !Number.isFinite(Date.parse(input.scheduled.at)) ||
        Date.parse(input.scheduled.at) <= Date.now() ||
        !/^[0-9]+@c[.]us$/.test(input.scheduled.chat)) throw new Error("Programmazione non valida");
    return data(admin.rpc("company_openwa_schedule", {
      p_company: input.companyId, p_session: input.sessionId, p_contact: input.contactId,
      p_actor: input.actorId, p_source: input.sourceKey, p_fingerprint: fingerprint,
      p_purpose: input.purpose, p_body: text, p_start: start, p_end: end,
      p_timezone: timezone, p_at: input.scheduled.at, p_chat: input.scheduled.chat,
    }));
  }
  return data(admin.rpc("company_openwa_enqueue_job", {
    p_company: input.companyId,
    p_session: input.sessionId,
    p_contact: input.contactId,
    p_actor: input.actorId,
    p_source: input.sourceKey,
    p_fingerprint: fingerprint,
    p_purpose: input.purpose,
    p_body: text,
    p_start: start,
    p_end: end,
    p_timezone: timezone,
    p_flow: input.flowId ?? null,
    p_enrollment: input.enrollmentId ?? null,
    p_queue: input.sourceQueueId ?? null,
    ...(input.mediaId ? {p_media: input.mediaId} : {}),
  }));
}
export async function listCompanyOpenWaQueue(
  admin: Admin,
  companyId: string,
  actorId: string,
  limit = 50,
) {
  if (!validUuid(companyId) || !validUuid(actorId)) throw new Error("Azienda o utente non valido");
  return data(admin.rpc("commercial_openwa_visible_jobs", {
    p_company: companyId, p_actor: actorId,
    p_limit: Math.max(1, Math.min(limit, 100)),
  }));
}
export async function cancelCompanyOpenWaJob(
  admin: Admin,
  companyId: string,
  jobId: string,
  actorId: string,
): Promise<boolean> {
  if (!validUuid(jobId) || !validUuid(companyId) || !validUuid(actorId)) {
    throw new Error("Invio non valido");
  }
  await authorizeCompanyOpenWa(admin, actorId, companyId, queuePermissions, {capability:3});
  return data<boolean>(admin.rpc("commercial_openwa_cancel_job", {
    p_company: companyId, p_actor: actorId, p_job: jobId,
  }));
}
export function companyOpenWaWindowOpen(
  job: Pick<CompanyOpenWaJob, "window_start" | "window_end" | "timezone">,
  now: Date,
): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: job.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const minute = Number(parts.find((p) => p.type === "hour")?.value) * 60 +
    Number(parts.find((p) => p.type === "minute")?.value);
  const parse = (v: string) =>
    Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
  const start = parse(job.window_start), end = parse(job.window_end);
  return start < end
    ? minute >= start && minute < end
    : minute >= start || minute < end;
}
export async function dispatchCompanyOpenWaQueue(
  admin: Admin,
  deps: {
    send: (job: CompanyOpenWaJob) => Promise<{ status: number; body: any }>;
    now?: () => Date;
  },
) {
  const now = deps.now ?? (() => new Date()), token = crypto.randomUUID();
  const jobs = await data<CompanyOpenWaJob[]>(
    admin.rpc("company_openwa_claim_jobs", { p_token: token, p_limit: 5 }),
  );
  const report = {
    claimed: jobs.length,
    sent: 0,
    paused: 0,
    failed: 0,
    unknown: 0,
    cancelled: 0,
  };
  for (const job of jobs) {
    const finish = async (
      status: "sent" | "paused" | "failed" | "unknown" | "cancelled",
      error: string | null = null,
      delay = 60,
      restore = false,
    ) => {
      const finished = await data<boolean>(
        admin.rpc("company_openwa_finish_job", {
          p_id: job.id,
          p_token: token,
          p_status: status,
          p_error: error,
          p_available: status === "paused"
            ? new Date(now().getTime() + delay * 1000).toISOString()
            : null,
          p_restore_attempt: restore,
        }),
      );
      if (finished) report[status]++;
      return finished;
    };
    let attempted = false;
    try {
      if (now().getTime() - Date.parse(job.created_at) > 7 * 86400_000) {
        await finish("cancelled", "Invio scaduto dopo sette giorni");
        continue;
      }
      if (
        job.company_id === COMPANY_OPENWA_PLATFORM || job.provider !== "openwa"
      ) {
        await finish("failed", "Provider o ambito non valido");
        continue;
      }
      await authorizeCompanyOpenWa(
        admin,
        job.actor_id,
        job.company_id,
        queuePermissions, { capability:3 },
      );
      await authorizeCompanyOpenWa(
        admin,
        job.actor_id,
        job.company_id,
        sendPermissions, { capability:2 },
      );
      const [access, company, session, contact] = await Promise.all([
        data<any>(
          admin.from("company_openwa_access").select("*").eq(
            "company_id",
            job.company_id,
          ).maybeSingle(),
        ),
        data<any>(
          admin.from("companies").select("status").eq("id", job.company_id)
            .maybeSingle(),
        ),
        data<any>(
          admin.from("company_openwa_sessions").select("*").eq(
            "id",
            job.session_id,
          ).eq("company_id", job.company_id).maybeSingle(),
        ),
        data<any>(
          admin.from("marketing_contacts").select("*").eq("id", job.contact_id)
            .eq("company_id", job.company_id).maybeSingle(),
        ),
      ]);
      if (
        !company || !contact || contact.deleted_at || contact.optout_whatsapp ||
        contact.opt_out
      ) {
        await finish("cancelled", "Destinatario non disponibile o in opt-out");
        continue;
      }
      if (job.purpose === "marketing" && contact.marketing_consent !== true) {
        await finish(
          "cancelled",
          "Consenso marketing non registrato o revocato",
        );
        continue;
      }
      if (!tenantPhone(contact.phone)) {
        await finish("failed", "Numero destinatario non valido");
        continue;
      }
      if (
        await isCompanyOpenWaSuppressed(
          admin,
          job.company_id,
          job.recipient_phone,
        )
      ) {
        await finish("cancelled", "Opposizione ricevuta dal destinatario");
        continue;
      }
      if (tenantPhone(contact.phone) !== job.recipient_phone) {
        await finish(
          "cancelled",
          "Numero del contatto modificato dopo l’accodamento",
        );
        continue;
      }
      if (!session || session.revoked_at || session.revocation_pending) {
        await finish("cancelled", "Sessione revocata o non disponibile");
        continue;
      }
      if (job.flow_id) {
        const flow = await data<any>(
          admin.from("automation_flows").select("status,deleted_at")
            .eq("id", job.flow_id).eq("company_id", job.company_id)
            .maybeSingle(),
        );
        if (!flow || flow.deleted_at) {
          await finish("cancelled", "Flusso rimosso o non disponibile");
          continue;
        }
        if (flow.status !== "published") {
          await finish("paused", "Flusso non pubblicato", 300);
          continue;
        }
      }
      if (job.enrollment_id) {
        const enrollment = await data<any>(
          admin.from("automation_enrollments").select("status").eq(
            "id",
            job.enrollment_id,
          ).eq("flow_id", job.flow_id).eq("company_id", job.company_id)
            .maybeSingle(),
        );
        if (
          !enrollment ||
          !["active", "waiting", "paused"].includes(enrollment.status)
        ) {
          await finish("cancelled", "Iscrizione terminata");
          continue;
        }
        if (enrollment.status === "paused") {
          await finish("paused", "Iscrizione in pausa", 300);
          continue;
        }
      }
      if (job.source_queue_id) {
        const commercial=await commercialQueueGuard(admin,job.company_id,job.source_queue_id);
        if(!commercial.allowed){await finish("cancelled","Accesso commerciale revocato");continue;}
        const source = await data<any>(
          admin.from("automation_queue").select("status,flow_id").eq(
            "id",
            job.source_queue_id,
          ).eq("company_id", job.company_id).maybeSingle(),
        );
        if (
          !source || source.flow_id !== job.flow_id ||
          !["pending", "processing"].includes(source.status)
        ) {
          await finish("cancelled", "Passo sorgente annullato o terminato");
          continue;
        }
      }
      if (
        !channelAllowed(access, company) || session.state !== "connected" ||
        !session.identity_verified
      ) {
        await finish("paused", "Canale o sessione temporaneamente sospesi", 60);
        continue;
      }
      if (!companyOpenWaWindowOpen(job, now())) {
        await finish("paused", "Fuori dalla finestra di invio", 300);
        continue;
      }
      if(job.media_id){
        try{await readCompanyOpenWaQueueMedia(admin,job.company_id,job.session_id,job.media_id);}catch{await finish("cancelled","Allegato scaduto, modificato o non disponibile");continue;}
      }
      const attempt = await data<boolean>(
        admin.rpc("company_openwa_attempt_job", {
          p_id: job.id,
          p_token: token,
        }),
      );
      if (!attempt) {
        await finish("failed", "Tentativi esauriti o presa in carico scaduta");
        continue;
      }
      await assertWhatsAppJob(admin, job.company_id, job.actor_id, job.id);
      const contextFence=await admin.rpc("commercial_openwa_context_allowed",{p_company_id:job.company_id,p_id:job.id,p_kind:"job"});
      if(contextFence.error)throw new Error("Verifica della fonte del messaggio non disponibile");
      if(contextFence.data!==true){await finish("cancelled","Fonte commerciale cambiata o revocata");continue;}
      attempted = true;
      const response = await deps.send(job);
      if (
        response.status >= 200 && response.status < 300 &&
        response.body?.ok === true
      ) {
        await finish("sent");
        continue;
      }
      // The core persists the outbound row BEFORE it can call the provider. Its
      // absence, confirmed by a successful DB lookup, proves a pre-send failure.
      const message = await data<any>(
        admin.from("company_openwa_messages").select("status").eq(
          "company_id",
          job.company_id,
        ).eq("request_id", job.id).maybeSingle(),
      );
      if (message) {
        await finish(
          ["sent", "delivered", "read"].includes(message.status)
            ? "sent"
            : message.status === "failed"
            ? "failed"
            : "unknown",
          ["sent", "delivered", "read"].includes(message.status)
            ? null
            : "Esito invio da verificare",
        );
        continue;
      }
      if (response.status === 403) {
        const [latestAccess, latestCompany] = await Promise.all([
          data<any>(
            admin.from("company_openwa_access").select("*").eq(
              "company_id",
              job.company_id,
            ).maybeSingle(),
          ),
          data<any>(
            admin.from("companies").select("status").eq("id", job.company_id)
              .maybeSingle(),
          ),
        ]);
        if (!channelAllowed(latestAccess, latestCompany)) {
          await finish(
            "paused",
            "Canale sospeso durante il controllo preliminare",
            300,
            true,
          );
          continue;
        }
      }
      if ([409, 429].includes(response.status)) {
        await finish("paused", "Invio rinviato prima del provider", 300, true);
        continue;
      }
      if (response.status >= 500 && job.attempts + 1 < job.max_attempts) {
        await finish(
          "paused",
          "Servizio non disponibile prima dell’invio",
          Math.min(900, 60 * 2 ** job.attempts),
        );
        continue;
      }
      await finish(
        "failed",
        response.status === 403
          ? "Autorizzazione revocata"
          : "Invio non accettato prima del provider",
      );
    } catch (e) {
      if (e instanceof Response && [401, 403].includes(e.status)) {
        await finish("cancelled", "Autorizzazione dell’autore non più valida");
        continue;
      }
      // If send was attempted and state cannot be proved, do not retry.
      await finish(
        attempted ? "unknown" : "paused",
        attempted
          ? "Esito incerto: verifica manuale richiesta"
          : "Verifica preliminare non disponibile",
        60,
      );
    }
  }
  return report;
}
