import { recordCompanyOpenWaStop } from "./companyOpenWaSuppression.ts";
import { receiptFromPayload } from "./companyOpenWaOperations.ts";
import {
  channelAllowed,
  companyOpenWaState,
  inboundEnvelope,
  tenantPhone,
  verifyOpenWaSignature,
} from "./companyOpenWaPolicy.ts";
import { statoGrezzoDaPayload } from "./openwaStato.ts";
import { inoltraAlBotOperativo } from "./botOperativoLocale.ts";

type Deps = { admin: any; secret: () => Promise<string> };
export function createCompanyOpenWaWebhook({ admin, secret }: Deps) {
  return async (req: Request) => {
    const headers = {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    };
    const reply = (value: unknown, status = 200) =>
      new Response(JSON.stringify(value), { status, headers });
    if (req.method !== "POST") {
      return reply({ error: "Method not allowed" }, 405);
    }
    try {
      if (Number(req.headers.get("content-length") ?? 0) > 12_000_000) {
        return reply({ error: "Payload too large" }, 413);
      }
      const raw = await req.text();
      if (raw.length > 12_000_000) {
        return reply({ error: "Payload too large" }, 413);
      }
      let key: string;
      try {
        key = await secret();
      } catch {
        return reply({ error: "Secret unavailable, retry" }, 503);
      }
      if (!key) return reply({ error: "Secret unavailable" }, 503);
      const signature = req.headers.get("x-openwa-signature") ??
        req.headers.get("x-signature") ??
        req.headers.get("x-hub-signature-256");
      if (!await verifyOpenWaSignature(key, raw, signature)) {
        return reply({ error: "Invalid signature" }, 401);
      }
      let payload: any;
      try {
        payload = JSON.parse(raw);
      } catch {
        return reply({ error: "Invalid JSON" }, 400);
      }
      const { event, sessionId, msg } = inboundEnvelope(
        payload,
        req.headers.get("x-openwa-event"),
      );
      if (typeof sessionId !== "string" || !sessionId) {
        return reply({ error: "Missing session" }, 400);
      }
      if (
        ![
          "message.received",
          "message.sent",
          "session.status",
          "message.ack",
          "message.receipt",
          "message.failed",
        ].includes(event)
      ) {
        return reply({ ok: true, ignored: "event" });
      }
      const { data: session, error: sessionError } = await admin.from(
        "company_openwa_sessions",
      ).select("*").eq("provider_session_id", sessionId).maybeSingle();
      if (sessionError) throw sessionError;
      // Creation callbacks may race the local save. Ask the provider to retry.
      if (!session) {
        return reply({ error: "Session not registered, retry" }, 503);
      }
      if (
        ["message.ack", "message.receipt", "message.failed"].includes(event)
      ) {
        const receipt = receiptFromPayload(
          event,
          msg,
          new Date().toISOString(),
        );
        if (!receipt) {
          return reply({ ok: true, ignored: "unsupported-receipt" });
        }
        const eventKey = payload.idempotencyKey ??
          `${receipt.id}:${receipt.status}:${receipt.at}`;
        const saved = await admin.rpc("company_openwa_record_receipt", {
          p_company: session.company_id,
          p_session: session.id,
          p_provider: receipt.id,
          p_event: String(eventKey).slice(0, 512),
          p_state: receipt.status,
          p_at: receipt.at,
        });
        if (saved.error) {
          return reply(
            { error: "Receipt persistence unavailable, retry" },
            503,
          );
        }
        return reply({ ok: true });
      }
      if (session.revoked_at || session.revocation_pending) {
        return reply({ ok: true, ignored: "revoked" });
      }
      const [{ data: access, error: ae }, { data: company, error: ce }] =
        await Promise.all([
          admin.from("company_openwa_access").select("enabled,suspended").eq(
            "company_id",
            session.company_id,
          ).maybeSingle(),
          admin.from("companies").select("status").eq("id", session.company_id)
            .maybeSingle(),
        ]);
      if (ae || ce) throw new Error("Access lookup failed");
      if (event === "session.status" && !channelAllowed(access, company)) {
        return reply({ ok: true, ignored: "disabled" });
      }
      if (event === "session.status") {
        const state = companyOpenWaState(statoGrezzoDaPayload(payload));
        if (!state) return reply({ ok: true, ignored: "unknown-state" });
        const phone = tenantPhone(msg.phone ?? msg.me?.phone ?? payload.phone);
        const eventTime = typeof payload.timestamp === "string" &&
            Number.isFinite(Date.parse(payload.timestamp))
          ? new Date(payload.timestamp).toISOString()
          : new Date().toISOString();
        const profileName = msg.pushName ?? payload.pushName;
        const { error } = await admin.rpc("company_openwa_status_event", {
          p_session: session.id,
          p_state: state,
          p_phone: phone,
          p_event_at: eventTime,
          p_profile: typeof profileName === "string"
            ? profileName.slice(0, 200)
            : null,
        });
        if (error) {
          if (error.code !== "23505") {
            return reply({ error: "Status update unavailable, retry" }, 503);
          }
          const quarantine = await admin.from("company_openwa_sessions").update(
            {
              state: "error",
              identity_verified: false,
              revocation_pending: true,
              last_error:
                "Numero già collegato ad altra azienda: revoca in corso",
            },
          ).eq("id", session.id).is("revoked_at", null);
          if (quarantine.error) {
            return reply({ error: "Quarantine unavailable, retry" }, 503);
          }
          return reply({ error: "Session identity conflict" }, 409);
        }
        return reply({ ok: true });
      }
      if (!session.identity_verified) {
        return reply({ error: "Session identity not verified, retry" }, 503);
      }
      const conflict = await admin.rpc("company_openwa_identity_conflict", {
        p_phone: tenantPhone(session.phone),
      });
      if (conflict.error) {
        return reply({ error: "Identity check unavailable, retry" }, 503);
      }
      if (conflict.data) {
        const quarantine = await admin.from("company_openwa_sessions").update({
          state: "error",
          identity_verified: false,
          revocation_pending: true,
          last_error:
            "Numero già utilizzato in un’altra integrazione: revoca in corso",
        }).eq("id", session.id).is("revoked_at", null);
        if (quarantine.error) {
          return reply({ error: "Quarantine unavailable, retry" }, 503);
        }
        return reply({ ok: true, ignored: "identity-conflict" });
      }

      const outbound = event === "message.sent" || msg.fromMe === true || msg.from_me === true;
      const direction = outbound ? "outbound" : "inbound";
      const source = outbound ? msg.to ?? msg.chatId ?? msg.chat_id : msg.from ?? msg.chatId ?? msg.sender;
      if (typeof source !== "string" || /@g\.us$|@broadcast$/i.test(source)) {
        return reply({ ok: true, ignored: "non-direct" });
      }
      const phone = /@lid$/i.test(source)
        ? tenantPhone(outbound ? msg.recipientPhone ?? msg.toPhone : msg.senderPhone ?? msg.phone)
        : tenantPhone(source);
      const chatId = phone
        ? `${phone}@c.us`
        : /^\d+@lid$/.test(source)
        ? source
        : null;
      if (!chatId || (outbound && phone && phone === tenantPhone(session.phone))) return reply({ ok: true, ignored: "invalid-sender" });
      const text = typeof (msg.body ?? msg.text ?? msg.caption) === "string"
        ? String(msg.body ?? msg.text ?? msg.caption).slice(0, 32000)
        : "";
      const b64 = msg.media?.data ?? msg.mediaData ??
        (typeof msg.data === "string" ? msg.data : null);
      const unavailableMedia =
        !!((outbound && (msg.hasMedia || msg.media)) || msg.media?.omitted || msg.mediaUrl || msg.media_url) && !b64;
      if (!text && !b64 && !unavailableMedia) {
        return reply({ ok: true, ignored: "empty" });
      }
      const id = msg.id ?? msg.messageId ?? msg.message_id ??
        req.headers.get("x-openwa-idempotency-key");
      // Stable digest prevents duplicates even when the provider omits its id.
      const providerId = typeof id === "string" ? id : [
        ...new Uint8Array(
          await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(raw),
          ),
        ),
      ].map((b) => b.toString(16).padStart(2, "0")).join("");
      // Numero «operativo»: il messaggio va anche al bot operativo (ponte
      // del 07/12/2026). Se il ponte fallisce si risponde 500 e il gateway
      // riprova; il messaggio non si duplica (vedi inoltraAlBotOperativo).
      const inoltra = async (
        testo: string,
        percorso: string | null,
        tipo: string | null,
      ) => {
        if (session.purpose !== "operativo") return;
        const control=await admin.from("company_openwa_team").select("paused")
          .eq("company_id",session.company_id).eq("session_id",session.id).eq("chat_id",chatId).maybeSingle();
        if(control.error) throw control.error;
        if(control.data?.paused) return;
        const esito = await inoltraAlBotOperativo(admin, {
          session,
          phone,
          providerId,
          text: testo,
          mediaPath: percorso,
          mediaType: tipo,
        });
        if (esito !== "inoltrato" && esito !== "duplicato") {
          console.warn(JSON.stringify({ fn: "company-openwa-webhook", bot_operativo: esito }));
        }
      };
      if (!outbound) await recordCompanyOpenWaStop(admin,{companyId:session.company_id,sessionId:session.id,phone,text,providerMsgId:providerId});
      if (!channelAllowed(access,company)) return reply({ok:true,ignored:"disabled"});
      const { data: duplicate, error: de } = await admin.from(
        "company_openwa_messages",
      ).select("id,body,media_path,media_type").eq("session_id", session.id).eq(
        "provider_msg_id",
        providerId,
      ).eq("direction", direction).maybeSingle();
      if (de) throw de;
      if (duplicate) {
        // Un nuovo tentativo del gateway: se il bot non l'aveva ancora ricevuto
        // (errore al giro prima), glielo si porta ora. È idempotente.
        if (!outbound) await inoltra(duplicate.body ?? "", duplicate.media_path, duplicate.media_type);
        return reply({ ok: true, duplicate: true });
      }
      if (outbound) {
        // An API send reserves a row before calling OpenWA. Let it bind its
        // provider id before accepting the echo on a webhook retry.
        const pending = await admin.from("company_openwa_messages").select("id")
          .eq("session_id", session.id).eq("chat_id", chatId).eq("direction", "outbound")
          .eq("status", "sending").gte("created_at", new Date(Date.now() - 60000).toISOString())
          .limit(1);
        if (pending.error || pending.data?.length) return reply({ error: "Send in progress, retry" }, 503);
      }
      let contactId = null;
      if (phone) {
        const { data: contacts, error } = await admin.rpc(
          "company_openwa_contacts",
          { p_company: session.company_id, p_phone: phone },
        );
        if (error) throw error;
        const matches = (contacts ?? []).filter((c: any) =>
          tenantPhone(c.phone) === phone
        );
        if (matches.length === 1) contactId = matches[0].id;
      }
      let mediaPath: string | null = null, mediaType: string | null = null;
      if (typeof b64 === "string") {
        const encoded = b64.replace(/^data:[^;]+;base64,/, "");
        if (encoded.length > 10_700_000) {
          return reply({ error: "Media exceeds 8MB" }, 413);
        }
        const bin = atob(encoded);
        if (bin.length > 8_000_000) {
          return reply({ error: "Media exceeds 8MB" }, 413);
        }
        mediaType = String(
          msg.media?.mimetype ?? msg.mimetype ?? msg.mimeType ??
            "application/octet-stream",
        );
        const extensions: Record<string, string> = {
          "image/jpeg": "jpg",
          "image/png": "png",
          "image/webp": "webp",
          "application/pdf": "pdf",
          "audio/ogg": "ogg",
          "audio/mpeg": "mp3",
          "audio/mp4": "m4a",
          "video/mp4": "mp4",
        };
        // UUID path avoids collisions and never incorporates untrusted filenames.
        const digest = [
          ...new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(providerId),
            ),
          ),
        ].map((b) => b.toString(16).padStart(2, "0")).join("");
        mediaPath = `${session.company_id}/${session.id}/${digest}.${
          extensions[mediaType.split(";")[0].trim().toLowerCase()] ?? "bin"
        }`;
        const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        const { error } = await admin.storage.from("company-openwa-media")
          .upload(mediaPath, bytes, { contentType: mediaType, upsert: true });
        if (error) throw error; // Retry: never acknowledge lost attachment content.
      }
      const { error } = await admin.from("company_openwa_messages").insert({
        company_id: session.company_id,
        session_id: session.id,
        provider_msg_id: providerId,
        contact_id: contactId,
        chat_id: chatId,
        direction,
        body: text ||
          (unavailableMedia
            ? "Allegato non disponibile: il provider non ha fornito il contenuto."
            : null),
        media_path: mediaPath,
        media_type: mediaType,
        status: outbound ? "sent" : "received",
        error: unavailableMedia ? "Media URL-only non acquisito" : null,
      });
      if (error && error.code !== "23505") throw error;
      if (!outbound) await inoltra(text, mediaPath, mediaType);
      return reply({ ok: true, duplicate: error?.code === "23505" });
    } catch {
      return reply({ error: "Processing failed, retry" }, 500);
    }
  };
}
