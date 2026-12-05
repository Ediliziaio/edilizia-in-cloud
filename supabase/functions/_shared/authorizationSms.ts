interface Db {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }>;
}
export class SmsActionDenied extends Error {
  constructor() {
    super("Operazione non autorizzata");
    this.name = "SmsActionDenied";
  }
}
export class SmsAuthorizationUnavailable extends Error {
  constructor() {
    super("Impossibile verificare i permessi");
    this.name = "SmsAuthorizationUnavailable";
  }
}
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
async function call(
  db: Db,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  try {
    const result = await db.rpc(name, args);
    if (result.error) throw new SmsAuthorizationUnavailable();
    return result.data;
  } catch {
    throw new SmsAuthorizationUnavailable();
  }
}
/** Actor is always the authenticated getUser result. Source IDs must be loaded
 * from the same verified company; the service RPC checks the persisted row. */
export async function assertSmsSend(
  db: Db,
  company: string,
  actor: string,
  campaign: string | null = null,
  sending = false,
): Promise<boolean> {
  if (
    !uuid.test(company) || !uuid.test(actor) ||
    (campaign !== null && !uuid.test(campaign))
  ) throw new SmsActionDenied();
  const result = await call(db, "authorization_sms_send_check", {
    _company: company,
    _actor: actor,
    _campaign: campaign,
    _sending: sending,
  });
  if (!result || typeof result !== "object") {
    throw new SmsAuthorizationUnavailable();
  }
  const value = result as Record<string, unknown>;
  if (
    typeof value.allowed !== "boolean" || typeof value.granted !== "boolean"
  ) throw new SmsAuthorizationUnavailable();
  if (!value.allowed) throw new SmsActionDenied();
  return value.granted;
}
export async function assertSmsRecipient(
  db: Db,
  company: string,
  actor: string,
  campaign: string,
  contact: string,
  recipient: string,
  message: string,
  sender: string,
): Promise<void> {
  const value = await call(db, "authorization_sms_recipient_check", {
    _company: company,
    _actor: actor,
    _campaign: campaign,
    _contact: contact,
    _recipient: recipient,
    _message: message,
    _sender: sender,
  });
  if (typeof value !== "boolean") throw new SmsAuthorizationUnavailable();
  if (!value) throw new SmsActionDenied();
}
export async function assertSmsMessage(
  db: Db,
  company: string,
  actor: string,
  message: string,
  recipient: string,
  body: string,
  contact: string | null = null,
): Promise<void> {
  const value = await call(db, "authorization_sms_message_check", {
    _company: company,
    _actor: actor,
    _message: message,
    _recipient: recipient,
    _body: body,
    _contact: contact,
  });
  if (typeof value !== "boolean") throw new SmsAuthorizationUnavailable();
  if (!value) throw new SmsActionDenied();
}

export async function assertSmsStatus(
  db: Db,
  company: string,
  actor: string,
  providerId: string,
): Promise<void> {
  const value = await call(db, "authorization_sms_status_check", {
    _company: company,
    _actor: actor,
    _provider: providerId,
  });
  if (typeof value !== "boolean") throw new SmsAuthorizationUnavailable();
  if (!value) throw new SmsActionDenied();
}
