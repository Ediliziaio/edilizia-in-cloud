interface Db {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }>;
}
export class WhatsAppPermissionError extends Error {
  constructor(public status: 403 | 503) {
    super(
      status === 403
        ? "Operazione non autorizzata"
        : "Impossibile verificare i permessi",
    );
  }
}
async function call(
  db: Db,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  try {
    const r = await db.rpc(name, args);
    if (r.error) throw new WhatsAppPermissionError(503);
    return r.data;
  } catch {
    throw new WhatsAppPermissionError(503);
  }
}
/** Identity is a verified JWT result or the actor loaded from the actual job.
 * This overlay never authorizes a CRM source, arbitrary sender or tenant. */
export async function assertWhatsAppAction(
  db: Db,
  company: string,
  actor: string,
  action: 1 | 2 | 3 | 4,
  read = false,
): Promise<boolean> {
  const r = await call(db, "authorization_whatsapp_action_check", {
    _company: company,
    _actor: actor,
    _action: action,
    _read: read,
  });
  if (!r || typeof r !== "object") throw new WhatsAppPermissionError(503);
  const value = r as Record<string, unknown>;
  if (
    typeof value.allowed !== "boolean" || typeof value.granted !== "boolean"
  ) throw new WhatsAppPermissionError(503);
  if (!value.allowed) throw new WhatsAppPermissionError(403);
  return value.granted;
}
async function requireTrue(
  db: Db,
  name: string,
  args: Record<string, unknown>,
): Promise<void> {
  const value = await call(db, name, args);
  if (typeof value !== "boolean") throw new WhatsAppPermissionError(503);
  if (!value) throw new WhatsAppPermissionError(403);
}
export async function assertWhatsAppMetaAttempt(
  db: Db,
  company: string,
  actor: string,
  operation: { id: string; owner: string },
  number: string | null,
  phone: string,
  recipient: string,
): Promise<void> {
  await requireTrue(db, "authorization_whatsapp_meta_attempt", {
    _company: company,
    _actor: actor,
    _operation: operation.id,
    _owner: operation.owner,
    _number: number,
    _phone: phone,
    _recipient: recipient,
  });
}
export async function assertWhatsAppOpenWaAttempt(
  db: Db,
  company: string,
  actor: string,
  message: string,
): Promise<void> {
  await requireTrue(db, "authorization_whatsapp_openwa_attempt", {
    _company: company,
    _actor: actor,
    _message: message,
  });
}
export async function assertWhatsAppJob(
  db: Db,
  company: string,
  actor: string,
  job: string,
): Promise<void> {
  await requireTrue(db, "authorization_whatsapp_job_check", {
    _company: company,
    _actor: actor,
    _job: job,
  });
}
