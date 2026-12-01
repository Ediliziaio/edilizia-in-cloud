import { cleanupCompanyOpenWaQueueMedia } from "./companyOpenWaQueueMedia.ts";
import { validUuid } from "./companyOpenWaPolicy.ts";
export function receiptFromPayload(
  event: string,
  msg: any,
  receivedAt: string,
) {
  if (!["message.ack", "message.receipt", "message.failed"].includes(event)) {
    return null;
  }
  const id = msg.messageId ?? msg.message_id ?? msg.id;
  const raw = event === "message.failed" ? "failed" : msg.status ?? msg.state;
  // Provider-neutral states only: numeric engine-specific ack codes are not guessed.
  if (
    typeof id !== "string" || !id || id.length > 512 ||
    !["sent", "delivered", "read", "failed"].includes(raw)
  ) return null;
  const at = typeof msg.timestamp === "string" &&
      Number.isFinite(Date.parse(msg.timestamp))
    ? new Date(msg.timestamp).toISOString()
    : receivedAt;
  return { id, status: raw, at };
}
export async function maintainCompanyOpenWa(
  admin: any,
  remote: (path: string) => Promise<any>,
) {
  const started = Date.now();
  let health: any;
  try {
    let probe = await remote("/api/health/ready");
    if (probe.status === 404) probe = await remote("/api/sessions");
    health = {
      available: probe.ok,
      latency_ms: Date.now() - started,
      checked_at: new Date().toISOString(),
      errors: probe.ok ? 0 : 1,
    };
  } catch {
    health = {
      available: false,
      latency_ms: Date.now() - started,
      checked_at: new Date().toISOString(),
      errors: 1,
    };
  }
  // Gateway reachability cannot prove VPN or host RAM/CPU. No fabricated numbers.
  const saved = await admin.from("company_openwa_health").upsert({
    singleton: true,
    ...health,
  }, { onConflict: "singleton" });
  if (saved.error) throw new Error("Health persistence failed");
  const claimed = await admin.rpc("company_openwa_retention_claim", {
    p_limit: 50,
  });
  if (claimed.error) throw new Error("Retention claim failed");
  const result = { health: health.available, purged: 0, failed: 0 };
  for (const row of claimed.data ?? []) {
    if (!validUuid(row.id) || !validUuid(row.company_id)) {
      result.failed++;
      continue;
    }
    const token = crypto.randomUUID();
    const lock = await admin.rpc("company_openwa_retention_acquire", {
      p_company: row.company_id,
      p_token: token,
    });
    if (lock.error || lock.data !== true) continue;
    try {
      const valid = await admin.rpc("company_openwa_retention_validate", {
        p_id: row.id,
        p_company: row.company_id,
        p_token: token,
      });
      if (valid.error) {
        result.failed++;
        continue;
      }
      if (valid.data !== true) continue;
      if (row.media_path) {
        if (!row.media_path.startsWith(`${row.company_id}/`)) {
          result.failed++;
          continue;
        }
        const renew = await admin.rpc("company_openwa_retention_renew", {
          p_company: row.company_id,
          p_token: token,
        });
        if (renew.error || renew.data !== true) {
          result.failed++;
          continue;
        }
        const removed = await admin.storage.from("company-openwa-media").remove(
          [row.media_path],
        );
        if (removed.error) {
          result.failed++;
          continue;
        }
      }
      const finished = await admin.rpc("company_openwa_retention_finish", {
        p_id: row.id,
        p_company: row.company_id,
        p_token: token,
      });
      if (finished.error || finished.data !== true) result.failed++;
      else result.purged++;
    } finally {
      await admin.rpc("company_openwa_retention_release", {
        p_company: row.company_id,
        p_token: token,
      });
    }
  }
  const jobs = await admin.rpc("company_openwa_redact_finished_jobs", {});
  if (jobs.error) result.failed++;
  const alerts = await admin.rpc("company_openwa_evaluate_alerts", {});
  if (alerts.error) result.failed++;
  const queueMedia = await cleanupCompanyOpenWaQueueMedia(admin);
  result.failed += queueMedia.failed;
  return {
    ...result,
    queue_media: queueMedia,
    redacted_jobs: jobs.data ?? 0,
    alerts: alerts.data ?? 0,
  };
}
