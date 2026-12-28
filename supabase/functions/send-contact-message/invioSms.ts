import { inviaSmsSingolo } from "../_shared/smsSingolo.ts";
import { assertSmsMessage } from "../_shared/authorizationSms.ts";

/**
 * L'SMS scritto dalla scheda contatto (28/12/2026): passa da inviaSmsSingolo, come la scheda cliente.
 *
 * Prima andava a telnyx-proxy, che cerca il mittente solo fra i numeri degli agenti vocali: nessuna
 * azienda ne ha uno, quindi ogni invio finiva in «Nessun numero mittente disponibile» (13 su 13).
 * inviaSmsSingolo usa il numero SMS dell'azienda se c'è, altrimenti il suo nome, e scala il credito.
 */
export interface EsitoSmsContatto {
  ok: boolean;
  status: number;
  error: string | null;
  code: string | null;
  /** Il fornitore l'ha ricevuto (anche se poi l'ha rifiutato): solo allora resta nella cronologia. */
  tentato: boolean;
}

// deno-lint-ignore no-explicit-any
export async function inviaSmsContatto(admin: any, p: {
  companyId: string;
  userId: string;
  contactId: string;
  telefono: string;
  testo: string;
}): Promise<EsitoSmsContatto> {
  const to = p.telefono.trim();
  const esito = await inviaSmsSingolo(admin, {
    companyId: p.companyId, userId: p.userId, contactId: p.contactId, to, body: p.testo, trigger_type: "manual",
    beforeProvider: (id, contatto) => assertSmsMessage(admin, p.companyId, p.userId, id, to, p.testo, contatto),
  });
  if (!esito.ok) {
    return {
      ok: false, status: esito.status, error: esito.error ?? "Invio SMS non riuscito",
      code: esito.status === 402 ? "insufficient_credits" : null, tentato: esito.status === 502,
    };
  }

  // «Log SMS» della scheda e Conversazioni leggono sms_logs; il webhook di Telnyx vi scrive la consegna.
  const { data: messaggio } = await admin.from("sms_messages").select("from_number").eq("id", esito.message_id).maybeSingle();
  const { error } = await admin.from("sms_logs").insert({
    company_id: p.companyId, contact_id: p.contactId, direction: "outbound",
    from_number: messaggio?.from_number ?? "", to_number: to, body: p.testo,
    status: "queued", telnyx_message_id: esito.telnyx_id ?? null,
  });
  if (error) console.error("[send-contact-message] SMS partito ma non scritto in sms_logs:", error);
  return { ok: true, status: 200, error: null, code: null, tentato: true };
}
