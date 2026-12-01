import { channelAllowed, companyOpenWaState } from "./companyOpenWaPolicy.ts";
import { OWA_PATHS } from "./openwaPaths.ts";
import { statoGrezzoDaPayload } from "./openwaStato.ts";
import type { OwaFetchResult } from "./openwaSend.ts";
/** Read-through reconciliation plus retryable stop/revoke. No message sending. */
export async function reconcileCompanyOpenWa(
  admin: any,
  remote: (path: string, init?: RequestInit) => Promise<OwaFetchResult>,
) {
  const { data: sessions, error } = await admin.from("company_openwa_sessions")
    .select("*").is("revoked_at", null).lte(
      "next_check_at",
      new Date().toISOString(),
    ).order("next_check_at").limit(10);
  if (error) throw new Error("Session lookup failed");
  const report = { checked: 0, stopped: 0, revoked: 0, failed: 0 };
  for (const s of sessions ?? []) {
    if (!s.provider_session_id) continue;
    report.checked++;
    const claim = await admin.from("company_openwa_sessions").update({
      next_check_at: new Date(Date.now() + 60_000).toISOString(),
    }).eq("id", s.id).is("revoked_at", null);
    if (claim.error) {
      report.failed++;
      continue;
    }
    const [{ data: access, error: ae }, { data: company, error: ce }] =
      await Promise.all([
        admin.from("company_openwa_access").select("*").eq(
          "company_id",
          s.company_id,
        ).maybeSingle(),
        admin.from("companies").select("status").eq("id", s.company_id)
          .maybeSingle(),
      ]);
    if (ae || ce) {
      report.failed++;
      continue;
    }
    // Never race an authenticated operation holding an unexpired lease.
    if (access?.lease_until && Date.parse(access.lease_until) > Date.now()) {
      continue;
    }
    let token: string | null = null;
    if (access) {
      token = crypto.randomUUID();
      const lock = await admin.rpc("company_openwa_acquire", {
        p_company: s.company_id,
        p_token: token,
      });
      if (lock.error || lock.data !== true) continue;
    }
    try {
      const revoke = !company || s.revocation_pending;
      if (revoke || !channelAllowed(access, company)) {
        const r = await remote(
          revoke
            ? OWA_PATHS.deleteSession(s.provider_session_id)
            : OWA_PATHS.stopSession(s.provider_session_id),
          { method: revoke ? "DELETE" : "POST" },
        );
        if (!r.ok && r.status !== 404) {
          report.failed++;
          continue;
        }
        const patch = revoke
          ? {
            state: "revoked",
            revoked_at: new Date().toISOString(),
            revocation_pending: false,
            last_error: null,
          }
          : { state: "disconnected", last_error: null };
        const { error } = await admin.from("company_openwa_sessions").update(
          patch,
        ).eq("id", s.id).is("revoked_at", null);
        if (error) report.failed++;
        else if (revoke) report.revoked++;
        else report.stopped++;
        continue;
      }
      const r = await remote(OWA_PATHS.status(s.provider_session_id));
      const state = r.ok
        ? companyOpenWaState(statoGrezzoDaPayload(r.json))
        : r.status === 404
        ? "disconnected"
        : null;
      if (!state) {
        report.failed++;
        continue;
      }
      const patch: any = {
        state,
        last_seen_at: new Date().toISOString(),
        last_provider_event_at: new Date().toISOString(),
      };
      if (state === "connected" && s.state !== "connected") {
        patch.last_connected_at = new Date().toISOString();
      }
      const { error } = await admin.from("company_openwa_sessions").update(
        patch,
      ).eq("id", s.id).is("revoked_at", null);
      if (error) report.failed++;
    } finally {
      if (token) {
        await admin.rpc("company_openwa_release", {
          p_company: s.company_id,
          p_token: token,
        });
      }
    }
  }
  return report;
}
