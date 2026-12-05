import {
  EmailActionDenied,
  EmailAuthorizationUnavailable,
} from "./authorizationEmail.ts";
interface Db {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }>;
}
export interface MarketingCampaignAuthority {
  sourceRequired: boolean;
  actorId: string | null;
}
/** Caller actor comes only from getUser; background identity is read from the
 * schedule record. No request-body actor, permission flag or metadata is used. */
export async function assertMarketingCampaign(
  db: Db,
  company: string,
  campaign: string,
  actor: string | null,
  source?: () => Promise<boolean>,
  preview = false,
): Promise<MarketingCampaignAuthority> {
  let result: { data: unknown; error: unknown };
  try {
    result = await db.rpc("authorization_marketing_campaign_check", {
      _company: company,
      _campaign: campaign,
      _actor: actor,
      _preview: preview,
    });
  } catch {
    throw new EmailAuthorizationUnavailable();
  }
  if (result.error || !result.data || typeof result.data !== "object") {
    throw new EmailAuthorizationUnavailable();
  }
  const value = result.data as Record<string, unknown>;
  if (
    typeof value.allowed !== "boolean" ||
    typeof value.source_required !== "boolean"
  ) throw new EmailAuthorizationUnavailable();
  if (!value.allowed) throw new EmailActionDenied();
  if (
    value.source_required &&
    (typeof value.actor_id !== "string" ||
      !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.actor_id) ||
      (actor !== null && value.actor_id !== actor))
  ) throw new EmailAuthorizationUnavailable();
  if (value.source_required && actor) {
    if (!source) throw new EmailActionDenied();
    let visible: boolean;
    try {
      visible = await source();
    } catch {
      throw new EmailAuthorizationUnavailable();
    }
    if (visible !== true) throw new EmailActionDenied();
  }
  return {
    sourceRequired: value.source_required,
    actorId: typeof value.actor_id === "string" ? value.actor_id : null,
  };
}
export async function assertMarketingRecipient(
  db: Db,
  company: string,
  campaign: string,
  contact: string,
  recipient: string,
  actor: string | null,
  preview = false,
): Promise<void> {
  let result: { data: unknown; error: unknown };
  try {
    result = await db.rpc("authorization_marketing_recipient_check", {
      _company: company,
      _campaign: campaign,
      _contact: contact,
      _recipient: recipient,
      _actor: actor,
      _preview: preview,
    });
  } catch {
    throw new EmailAuthorizationUnavailable();
  }
  if (result.error || typeof result.data !== "boolean") {
    throw new EmailAuthorizationUnavailable();
  }
  if (!result.data) throw new EmailActionDenied();
}
