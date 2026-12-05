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
export async function assertEmailDocumentAction(
  db: EmailAuthorizationDb,
  companyId: string,
  actorId: string,
  kind: "invoice" | "fiscal" | "quote" | "order",
  documentId: string,
  action: "email_documenti.1" | "email_documenti.2",
  nativeSource?: () => Promise<boolean>,
): Promise<void> {
  let requirement: {data:unknown;error:unknown};
  try { requirement=await db.rpc("authorization_email_document_needs_source",{_company:companyId,_actor:actorId,_action:action}); }
  catch { throw new EmailAuthorizationUnavailable(); }
  if(requirement.error || (requirement.data!==true && requirement.data!==false)) throw new EmailAuthorizationUnavailable();
  let proof: boolean | null=null;
  if(requirement.data){
    if(!nativeSource) throw new EmailActionDenied();
    proof=await nativeSource();
    if(proof!==true) throw new EmailActionDenied();
  }
  await verified(db, "authorization_email_document_check", {
    _company: companyId,
    _actor: actorId,
    _kind: kind,
    _document: documentId,
    _action: action,
    _native_source: proof,
  });
}
export async function emailDocumentSourceVisible(db:EmailAuthorizationDb,companyId:string,kind:"invoice"|"order",documentId:string):Promise<boolean>{
  let result:{data:unknown;error:unknown};
  try{result=await db.rpc("authorization_email_document_visible",{_company:companyId,_kind:kind,_document:documentId});}
  catch{throw new EmailAuthorizationUnavailable();}
  if(result.error||(result.data!==true&&result.data!==false))throw new EmailAuthorizationUnavailable();
  return result.data;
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
export async function assertEmailSequenceExecution(
  db:EmailAuthorizationDb,companyId:string,executionId:string,connectionId:string,
):Promise<void>{
 await verified(db,"authorization_email_sequence_execution_check",{
  _company:companyId,_execution:executionId,_connection:connectionId,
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
export function emailAuthorizationResultResponse(
  result: { status: number; body: unknown },
  headers: HeadersInit,
): Response | null {
  const body = result.body as Record<string, unknown> | null;
  if (body?.email_authorization !== "stopped" || ![403, 503].includes(result.status)) return null;
  return new Response(JSON.stringify(body), {
    status: result.status,
    headers: { ...Object.fromEntries(new Headers(headers)), "Content-Type": "application/json" },
  });
}
