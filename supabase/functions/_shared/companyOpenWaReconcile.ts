import {
  channelAllowed,
  companyOpenWaState,
  tenantPhone,
  tenantSessionName,
} from "./companyOpenWaPolicy.ts";
import { OWA_PATHS } from "./openwaPaths.ts";
import { statoGrezzoDaPayload } from "./openwaStato.ts";
import type { OwaFetchResult } from "./openwaSend.ts";
/** A bounded, fair sweep. Unbound reservations advance too, so they cannot
 * starve actual sessions. Re-read state after taking the same lease as API calls. */
export async function reconcileCompanyOpenWa(
  admin: any,
  remote: (path: string, init?: RequestInit) => Promise<OwaFetchResult>,
  webhookUrl?: string,
) {
  const { data: due, error } = await admin.from("company_openwa_sessions")
    .select("*").is("revoked_at", null).lte(
      "next_check_at",
      new Date().toISOString(),
    ).order("next_check_at").limit(10);
  if (error) throw new Error("Session lookup failed");
  const report = { checked: 0, stopped: 0, revoked: 0, failed: 0 };
  for (const row of due ?? []) {
    const claim = await admin.from("company_openwa_sessions").update({
      next_check_at: new Date(Date.now() + 60_000).toISOString(),
    }).eq("id", row.id).is("revoked_at", null);
    if (claim.error) {
      report.failed++;
      continue;
    }
    let token: string | null = null;
    try {
      const first = await admin.from("company_openwa_access").select("*").eq(
        "company_id",
        row.company_id,
      ).maybeSingle();
      if (first.error) throw first.error;
      if (first.data) {
        token = crypto.randomUUID();
        const lock = await admin.rpc("company_openwa_acquire", {
          p_company: row.company_id,
          p_token: token,
        });
        if (lock.error || lock.data !== true) {
          token = null;
          continue;
        }
      }
      const [
        { data: s, error: se },
        { data: access, error: ae },
        { data: company, error: ce },
      ] = await Promise.all([
        admin.from("company_openwa_sessions").select("*").eq("id", row.id).is(
          "revoked_at",
          null,
        ).maybeSingle(),
        admin.from("company_openwa_access").select("*").eq(
          "company_id",
          row.company_id,
        ).maybeSingle(),
        admin.from("companies").select("status").eq("id", row.company_id)
          .maybeSingle(),
      ]);
      if (se || ae || ce) throw new Error("Lookup failed");
      if (!s) continue;
      report.checked++;
      if (!s.provider_session_id) {
        // Recover a remote creation whose local save was lost. Never adopt another
        // name, and never free capacity on an unavailable/ambiguous provider response.
        const listed = await remote(OWA_PATHS.createSession());
        if (!listed.ok) throw new Error("Provider unavailable");
        const items = Array.isArray(listed.json)
          ? listed.json
          : listed.json?.data;
        if (!Array.isArray(items)) throw new Error("Invalid provider response");
        const own = items.find((x: any) =>
          (x.name ?? x.sessionName) === tenantSessionName(s.id)
        );
        if (own) {
          const id = own.id ?? own.sessionId;
          if (typeof id !== "string" || !id) {
            throw new Error("Missing provider id");
          }
          const bound = await admin.from("company_openwa_sessions").update({
            provider_session_id: id,
          }).eq("id", s.id).is("revoked_at", null);
          if (bound.error) throw bound.error;
          s.provider_session_id = id;
        } else {
          // Leave a crashed request one full lease window plus grace to finish.
          if (Date.now() - Date.parse(s.created_at) > 10 * 60_000) {
            const cleared = await admin.from("company_openwa_sessions").update({
              state: "revoked",
              revoked_at: new Date().toISOString(),
              revocation_pending: false,
              last_error: "Prenotazione senza sessione remota scaduta",
            }).eq("id", s.id).is("revoked_at", null);
            if (cleared.error) throw cleared.error;
            report.revoked++;
          }
          continue;
        }
      }
      const revoke = !company || s.revocation_pending;
      if (revoke || !channelAllowed(access, company)) {
        const r = await remote(
          revoke
            ? OWA_PATHS.deleteSession(s.provider_session_id)
            : OWA_PATHS.stopSession(s.provider_session_id),
          { method: revoke ? "DELETE" : "POST" },
        );
        if (!r.ok && r.status !== 404) throw new Error("Stop not confirmed");
        const patch: {
          state: "revoked" | "disconnected";
          revoked_at?: string;
          revocation_pending?: boolean;
          last_error: string | null;
        } = revoke
          ? {
            state: "revoked",
            revoked_at: new Date().toISOString(),
            revocation_pending: false,
            last_error: null,
          }
          : { state: "disconnected", last_error: null };
        const updated = await admin.from("company_openwa_sessions").update(
          patch,
        ).eq("id", s.id).is("revoked_at", null);
        if (updated.error) throw updated.error;
        if (revoke) report.revoked++;
        else report.stopped++;
        continue;
      }
      const r = await remote(OWA_PATHS.status(s.provider_session_id));
      const state = r.ok
        ? companyOpenWaState(statoGrezzoDaPayload(r.json))
        : r.status === 404
        ? "disconnected"
        : null;
      if (!state) throw new Error("Status unavailable");
      const phone = tenantPhone(
        r.json?.phone ?? r.json?.me?.phone ?? r.json?.data?.phone,
      );
      const patch: any = {
        state,
        identity_verified: state === "connected" &&
          !!(phone || s.identity_verified),
        ...(phone ? { phone } : {}),
        last_seen_at: new Date().toISOString(),
        last_provider_event_at: new Date().toISOString(),
      };
      if (state === "connected" && s.state !== "connected") {
        patch.last_connected_at = new Date().toISOString();
      }
      const updated = await admin.from("company_openwa_sessions").update(patch)
        .eq("id", s.id).is("revoked_at", null);
      if (updated.error) {
        if (updated.error.code === "23505") {
          await admin.from("company_openwa_sessions").update({
            state: "error",
            identity_verified: false,
            revocation_pending: true,
            last_error:
              "Numero già collegato ad altra azienda: revoca in corso",
          }).eq("id", s.id).is("revoked_at", null);
        }
        throw updated.error;
      }
      // Existing linked devices must not need a new QR code.
      if (webhookUrl && patch.identity_verified) {
        const path = OWA_PATHS.createWebhook(s.provider_session_id);
        const hooks = await remote(path);
        const items = Array.isArray(hooks.json) ? hooks.json : hooks.json?.data;
        if (!hooks.ok || !Array.isArray(items)) throw new Error("Webhook lookup failed");
        const hook = items.find((item: {url?: string; active?: boolean}) =>
          item.url === webhookUrl && item.active !== false);
        if (hook?.id && Array.isArray(hook.events) && !hook.events.includes("message.sent")) {
          const saved = await remote(path + "/" + encodeURIComponent(hook.id), {
            method: "PUT",
            body: JSON.stringify({ events: [...hook.events, "message.sent"] }),
          });
          if (!saved.ok) throw new Error("Webhook update failed");
        }
      }
    } catch {
      report.failed++;
    } finally {
      if (token) {
        await admin.rpc("company_openwa_release", {
          p_company: row.company_id,
          p_token: token,
        });
      }
    }
  }
  return report;
}
