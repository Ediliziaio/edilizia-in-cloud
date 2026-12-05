import { authorizeCompanyOpenWa } from "./companyOpenWaAuth.ts";
import {
  channelAllowed,
  COMPANY_OPENWA_PLATFORM,
  validUuid,
} from "./companyOpenWaPolicy.ts";
export class CompanyOpenWaQueueMediaError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "CompanyOpenWaQueueMediaError";
  }
}
const extensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
const permissions = [
  "can_edit_marketing_automations",
  "can_edit_automazioni",
  "can_edit_marketing",
];
async function result(q: any) {
  const r = await q;
  if (r.error) {
    throw new CompanyOpenWaQueueMediaError(
      "Servizio allegati temporaneamente non disponibile",
      503,
    );
  }
  return r.data;
}
export async function queueMediaHash(bytes: Uint8Array) {
  return [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", Uint8Array.from(bytes).buffer),
    ),
  ].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function validateQueueMedia(bytes: Uint8Array, mimeType: string) {
  if (!extensions[mimeType] || bytes.length === 0 || bytes.length > 8_000_000) {
    throw new CompanyOpenWaQueueMediaError(
      "Usa JPEG, PNG, WebP o PDF, massimo 8 MB",
    );
  }
  const ascii = (start: number, len: number) =>
    String.fromCharCode(...bytes.slice(start, start + len));
  const valid = mimeType === "application/pdf"
    ? ascii(0, 5) === "%PDF-"
    : mimeType === "image/jpeg"
    ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : mimeType === "image/png"
    ? [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)
    : ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
  if (!valid) {
    throw new CompanyOpenWaQueueMediaError(
      "Il contenuto non corrisponde al formato dichiarato",
    );
  }
}
function pathFor(row: any) {
  return `${row.company_id}/${row.session_id}/queue/${row.id}.${
    extensions[row.mime_type]
  }`;
}
export async function uploadCompanyOpenWaQueueMedia(
  admin: any,
  input: {
    companyId: string;
    sessionId: string;
    actorId: string;
    base64: string;
    mimeType: string;
  },
) {
  if (
    ![input.companyId, input.sessionId, input.actorId].every(validUuid) ||
    input.companyId === COMPANY_OPENWA_PLATFORM
  ) throw new CompanyOpenWaQueueMediaError("Ambito allegato non valido");
  await authorizeCompanyOpenWa(
    admin,
    input.actorId,
    input.companyId,
    permissions,
    {capability:3},
  );
  await authorizeCompanyOpenWa(admin, input.actorId, input.companyId, [
    "can_edit_marketing",
    "can_edit_marketing_contacts",
    "can_edit_settings_integrations",
  ], {capability:2});
  const access = await result(
    admin.from("company_openwa_access").select("*").eq(
      "company_id",
      input.companyId,
    ).maybeSingle(),
  );
  const company = await result(
    admin.from("companies").select("status").eq("id", input.companyId)
      .maybeSingle(),
  );
  if (!channelAllowed(access, company)) {
    throw new CompanyOpenWaQueueMediaError(
      "Canale aziendale non disponibile",
      403,
    );
  }
  const session = await result(
    admin.from("company_openwa_sessions").select("id").eq("id", input.sessionId)
      .eq("company_id", input.companyId).is("revoked_at", null).eq(
        "revocation_pending",
        false,
      ).maybeSingle(),
  );
  if (!session) {
    throw new CompanyOpenWaQueueMediaError(
      "Sessione allegato non disponibile",
      404,
    );
  }
  if (typeof input.base64 !== "string" || input.base64.length > 10_700_000) {
    throw new CompanyOpenWaQueueMediaError(
      "Allegato troppo grande: massimo 8 MB",
    );
  }
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(input.base64), (c) => c.charCodeAt(0));
  } catch {
    throw new CompanyOpenWaQueueMediaError("Allegato non valido");
  }
  validateQueueMedia(bytes, input.mimeType);
  const row = {
    id: crypto.randomUUID(),
    company_id: input.companyId,
    session_id: input.sessionId,
    created_by: input.actorId,
    mime_type: input.mimeType,
    size: bytes.length,
    sha256: await queueMediaHash(bytes),
  };
  const path = pathFor(row);
  await result(
    admin.storage.from("company-openwa-media").upload(path, bytes, {
      contentType: input.mimeType,
      upsert: false,
    }),
  );
  try {
    await result(
      admin.from("company_openwa_queue_media").insert({ ...row, path }),
    );
  } catch (e) {
    await admin.storage.from("company-openwa-media").remove([path]);
    throw e;
  }
  return {
    id: row.id,
    mimeType: row.mime_type,
    size: row.size,
    expiresAt: new Date(Date.now() + 90 * 86400000).toISOString(),
  };
}
export async function readCompanyOpenWaQueueMedia(
  admin: any,
  companyId: string,
  sessionId: string,
  mediaId: string,
  metadataOnly = false,
) {
  if (![companyId, sessionId, mediaId].every(validUuid)) {
    throw new CompanyOpenWaQueueMediaError("Allegato non valido");
  }
  const row = await result(
    admin.from("company_openwa_queue_media").select("*").eq("id", mediaId).eq(
      "company_id",
      companyId,
    ).eq("session_id", sessionId).maybeSingle(),
  );
  if (
    !row ||
    (!metadataOnly &&
      (row.deleting_at || Date.parse(row.expires_at) <= Date.now())) ||
    row.path !== pathFor(row)
  ) {
    throw new CompanyOpenWaQueueMediaError(
      "Allegato scaduto o non disponibile nella sessione aziendale",
      404,
    );
  }
  if (metadataOnly) return { row, bytes: new Uint8Array() };
  const blob = await result(
    admin.storage.from("company-openwa-media").download(row.path),
  );
  // Bound before allocation, then verify the actual immutable bytes rather than metadata alone.
  if (!blob || blob.size !== row.size || blob.size > 8_000_000) {
    throw new CompanyOpenWaQueueMediaError("Dimensione allegato non valida");
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  validateQueueMedia(bytes, row.mime_type);
  if (await queueMediaHash(bytes) !== row.sha256) {
    throw new CompanyOpenWaQueueMediaError("Contenuto allegato modificato");
  }
  return { row, bytes };
}
export async function companyOpenWaQueuePayload(admin: any, job: any) {
  const payload: any = {
    action: "send_text",
    company_id: job.company_id,
    session_id: job.session_id,
    contact_id: job.contact_id,
    text: job.body,
    request_id: job.id,
  };
  if (job.media_id) {
    const { row, bytes } = await readCompanyOpenWaQueueMedia(
      admin,
      job.company_id,
      job.session_id,
      job.media_id,
    );
    let encoded = "";
    for (let i = 0; i < bytes.length; i += 32768) {
      encoded += String.fromCharCode(...bytes.subarray(i, i + 32768));
    }
    payload.action = "send_media";
    payload.media_type = row.mime_type;
    payload.media_base64 = btoa(encoded);
  }
  return payload;
}
export async function cleanupCompanyOpenWaQueueMedia(admin: any) {
  const rows = await result(
    admin.rpc("company_openwa_queue_media_claim_cleanup", { p_limit: 25 }),
  );
  let purged = 0, failed = 0;
  for (const row of rows ?? []) {
    if (
      ![row.id, row.company_id, row.session_id].every(validUuid) ||
      row.path !== pathFor(row)
    ) {
      failed++;
      continue;
    }
    const token = crypto.randomUUID();
    const lock = await admin.rpc("company_openwa_retention_acquire", {
      p_company: row.company_id,
      p_token: token,
    });
    if (lock.error || lock.data !== true) continue;
    try {
      const valid = await admin.rpc(
        "company_openwa_queue_media_validate_cleanup",
        {
          p_id: row.id,
          p_company: row.company_id,
          p_token: token,
          p_claim: row.deleting_at,
        },
      );
      if (valid.error) {
        failed++;
        continue;
      }
      if (valid.data !== true) continue;
      const renew = await admin.rpc("company_openwa_retention_renew", {
        p_company: row.company_id,
        p_token: token,
      });
      if (renew.error || renew.data !== true) {
        failed++;
        continue;
      }
      const r = await admin.storage.from("company-openwa-media").remove([
        row.path,
      ]);
      if (r.error) {
        failed++;
        continue;
      }
      const saved = await admin.from("company_openwa_queue_media").update({
        purged_at: new Date().toISOString(),
      }).eq("id", row.id).eq("company_id", row.company_id).eq(
        "deleting_at",
        row.deleting_at,
      );
      if (saved.error) failed++;
      else purged++;
    } finally {
      await admin.rpc("company_openwa_retention_release", {
        p_company: row.company_id,
        p_token: token,
      });
    }
  }
  return { purged, failed };
}
