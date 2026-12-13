import { mappaStatoOpenWa } from "./openwaStato.ts";
/** Pure contracts shared by backend, webhook and offline tests. */
export const COMPANY_OPENWA_PLATFORM = "00000000-0000-0000-0000-000000000001";
export function validUuid(v: unknown): v is string {
  // Match PostgreSQL's canonical UUID representation, not a generator's RFC
  // version/variant bits. Existing imported/demo identities also use this type.
  // Authentication, tenant ownership and record ACLs are checked separately.
  return typeof v === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
      .test(v);
}
export function channelAllowed(
  access: { enabled?: boolean; suspended?: boolean } | null,
  company: { status?: string } | null,
): boolean {
  return !!access?.enabled && !access.suspended && !!company &&
    ["active", "trial", "free"].includes(company.status ?? "");
}
export function tenantSessionName(sessionId: string): string {
  if (!validUuid(sessionId)) throw new Error("Invalid session id");
  return `eic-t-${sessionId}`;
}
export function tenantPhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  // LID/group identifiers must never become a guessed phone number.
  if (
    trimmed.includes("@") && !/^\d+@(?:c\.us|s\.whatsapp\.net)$/i.test(trimmed)
  ) return null;
  const n = trimmed.replace(/@(?:c\.us|s\.whatsapp\.net)$/i, "").replace(
    /[^0-9]/g,
    "",
  );
  return n.length >= 7 && n.length <= 15 ? n : null;
}
export function inboundEnvelope(payload: any, eventHeader: string | null) {
  const event = eventHeader ?? payload.event ?? payload.type ?? "";
  const sessionId = typeof payload.session === "string"
    ? payload.session
    : payload.sessionId ?? payload.session_id ?? payload.data?.sessionId;
  const msg = payload.payload ?? payload.message ?? payload.data ?? payload;
  return { event, sessionId, msg };
}
export async function verifyOpenWaSignature(
  secret: string,
  raw: string,
  signature: string | null,
): Promise<boolean> {
  if (!secret || !signature) return false;
  const provided = signature.replace(/^sha256=/i, "").trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(provided)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(raw),
  );
  const hex = [...new Uint8Array(bytes)].map((b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
  let diff = 0;
  for (let i = 0; i < 64; i++) {
    diff |= hex.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

/** Provider authenticating/authenticated is not yet a ready transport. */
export function companyOpenWaState(raw: string) {
  const state = raw.trim().toLowerCase();
  if (["created", "authenticating", "authenticated"].includes(state)) {
    return "connecting";
  }
  if (state === "action_required") return "error";
  return mappaStatoOpenWa(state);
}
