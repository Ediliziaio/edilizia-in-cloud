import { tenantPhone, validUuid } from "./companyOpenWaPolicy.ts";

export type CompanyOpenWaStopReason =
  | "STOP"
  | "UNSUBSCRIBE"
  | "DISISCRIVIMI"
  | "BASTA";
/** Commands are whole-message opt-outs, not arbitrary mentions of the word.
 * Handles case, full-width Unicode, accents, surrounding punctuation and emoji. */
export function companyOpenWaStopReason(
  text: unknown,
): CompanyOpenWaStopReason | null {
  if (typeof text !== "string" || text.length > 120) return null;
  const normalized = text.normalize("NFKC").normalize("NFD").replace(
    /\p{M}|\p{Cf}/gu,
    "",
  ).toUpperCase().trim().replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, "");
  return ["STOP", "UNSUBSCRIBE", "DISISCRIVIMI", "BASTA"].includes(normalized)
    ? normalized as CompanyOpenWaStopReason
    : null;
}
export async function recordCompanyOpenWaStop(
  admin: any,
  input: {
    companyId: string;
    sessionId: string;
    phone: string | null;
    text: unknown;
    providerMsgId?: string | null;
    chatId?: string | null;
  },
): Promise<boolean> {
  const reason = companyOpenWaStopReason(input.text);
  if (!reason) return false;
  const phone = tenantPhone(input.phone);
  // Do not turn an unresolved LID into a phone number. The caller must pass
  // an authenticated senderPhone mapping, otherwise the event remains visible
  // for manual handling and no unrelated E164 is ever suppressed.
  if (!phone) return false;
  if (!validUuid(input.companyId) || !validUuid(input.sessionId)) {
    throw new Error("Invalid suppression scope");
  }
  const { data, error } = await admin.rpc("company_openwa_record_stop", {
    p_company: input.companyId,
    p_session: input.sessionId,
    p_phone: phone,
    p_reason: reason,
    p_provider_msg: typeof input.providerMsgId === "string"
      ? input.providerMsgId.slice(0, 500)
      : null,
  });
  if (error || data !== true) {
    throw new Error("Opposizione non registrata: riprovare il webhook");
  }
  return true;
}
export async function isCompanyOpenWaSuppressed(
  admin: any,
  companyId: string,
  phoneInput: unknown,
): Promise<boolean> {
  const phone = tenantPhone(phoneInput);
  if (!validUuid(companyId) || !phone) {
    throw new Error("Invalid suppression scope");
  }
  const { data, error } = await admin.rpc("company_openwa_is_suppressed", {
    p_company: companyId,
    p_phone: phone,
  });
  if (error || typeof data !== "boolean") {
    throw new Error("Verifica opposizione non disponibile");
  }
  return data;
}
