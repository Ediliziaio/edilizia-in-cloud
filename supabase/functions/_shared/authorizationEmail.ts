/** Additional per-action fences. Native actor, ownership, tenant, commercial
 * source and delivery-receipt checks remain mandatory at each caller. */
interface EmailAuthorizationDb {
  rpc(
    name: string,
    args: Record<string, unknown>,
  ): PromiseLike<{ data: unknown; error: unknown }>;
}
export class EmailActionDenied extends Error {
  constructor() {
    super("Operazione email non autorizzata o permessi non verificabili");
  }
}
export class EmailAuthorizationUnavailable extends Error {
  constructor() {
    super("Verifica dei permessi email non disponibile. Riprova.");
  }
}
async function verified(
  db: EmailAuthorizationDb,
  name: string,
  args: Record<string, unknown>,
): Promise<void> {
  let result: { data: unknown; error: unknown };
  try {
    result = await db.rpc(name, args);
  } catch {
    throw new EmailAuthorizationUnavailable();
  }
  if (result.error || (result.data !== true && result.data !== false)) {
    throw new EmailAuthorizationUnavailable();
  }
  if (result.data !== true) throw new EmailActionDenied();
}
export async function assertEmailAction(
  db: EmailAuthorizationDb,
  companyId: string,
  actorId: string,
  action: string,
): Promise<void> {
  await verified(db, "authorization_email_service_check", {
    _company: companyId,
    _actor: actorId,
    _action: action,
  });
}
export async function assertEmailDelivery(
  db: EmailAuthorizationDb,
  companyId: string,
  outboxId: string,
): Promise<void> {
  await verified(db, "authorization_email_delivery_check", {
    _company: companyId,
    _outbox: outboxId,
  });
}

export async function assertEmailConnection(
  db: EmailAuthorizationDb,
  companyId: string,
  actorId: string,
  provider: string,
  address: string | null = null,
): Promise<void> {
  await verified(db, "authorization_email_connection_check", {
    _company: companyId,
    _actor: actorId,
    _provider: provider,
    _address: address,
  });
}

/** This is an authoritative semantic settings decision. The overlay helper
 * assumes that a native operation was already allowed and cannot grant it. */
export async function emailSettingsAllowed(
  db: EmailAuthorizationDb,
  companyId: string,
  actorId: string,
  action: "email_caselle.4" | "email_caselle.5",
): Promise<boolean> {
  try {
    await verified(db, "authorization_email_settings_check", {
      _company: companyId,
      _actor: actorId,
      _action: action,
    });
    return true;
  } catch (error) {
    if (error instanceof EmailActionDenied) return false;
    throw error;
  }
}

export function emailAuthorizationResponse(
  error: unknown,
  headers: HeadersInit,
): Response {
  return new Response(
    JSON.stringify({
      error: error instanceof Error
        ? error.message
        : "Operazione email non autorizzata",
    }),
    {
      status: error instanceof EmailActionDenied ? 403 : 503,
      headers: {
        ...Object.fromEntries(new Headers(headers)),
        "Content-Type": "application/json",
      },
    },
  );
}
