import { detectTopic, wantsStop } from "../../../../shared/whatsapp/customerCare.ts";
import { WhatsAppReservationError } from "../reservationError.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { InboundContext } from "../types.ts";
import { messaggioGiaRicevuto, persistInboundMessage } from "./_shared.ts";
import {
  avvisaAutomazioni,
  isStopMessage,
  markOptOut,
  resolveOrCreateContact,
} from "./_contact.ts";

export async function handleAssistenza(
  supabase: SupabaseClient,
  ctx: InboundContext,
): Promise<void> {
  const { waNumber, extracted, senderPhone } = ctx;

  const stop = isStopMessage(extracted.content) || wantsStop(extracted.content ?? "");
  // Independent of the CRM write and of contact resolution. The insert trigger is a second path.
  const consent = await supabase.rpc("wa_care_consent", {
    p_company: waNumber.company_id, p_phone: senderPhone, p_stop: stop,
  });
  if (consent.error) console.error("wa_care_consent", consent.error.code);
  ctx = { ...ctx, extracted: { ...extracted, metadata: {
    ...extracted.metadata, care_intake: stop ? "stop" : "message",
    care_rule: detectTopic(extracted.content ?? "", extracted.messageType),
  } } };

  if (await messaggioGiaRicevuto(supabase, ctx)) return;

  const contact = await resolveOrCreateContact(supabase, senderPhone, waNumber.company_id, {
    tipo: "cliente_prospect",
    stato: "nuovo",
    source: "whatsapp_assistenza",
    firstMessage: undefined,
    profileName: ctx.senderName,
  });

  // Il messaggio si salva anche senza contatto: prima andava perso.
  const messageId = await persistInboundMessage(supabase, ctx, { contactId: contact?.id ?? null });

  if (!messageId && ctx.msg.id && !(await messaggioGiaRicevuto(supabase, ctx))) {
    throw new WhatsAppReservationError("care_inbound_store_unavailable");
  }
  if (!contact) {
    console.error(
      JSON.stringify({
        level: "error",
        fn: "handleAssistenza",
        msg: "contact resolution failed",
      }),
    );
    return;
  }

  if (isStopMessage(extracted.content)) {
    await markOptOut(supabase, contact.id);
    return;
  }
  if (wantsStop(extracted.content ?? "")) {
    await markOptOut(supabase, contact.id);
    return;
  }
  if (consent.error || consent.data !== true || contact.opt_out || contact.optout_whatsapp || !messageId) return;

  await avvisaAutomazioni(supabase, ctx, contact.id, messageId);

  const baseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const processing = fetch(`${baseUrl}/functions/v1/assistenza-ai-processor`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${serviceKey}`,
    },
    body: JSON.stringify({
      message_id: messageId,
      contact_id: contact.id,
      wa_number_id: waNumber.id,
    }),
  })
    .then((response) => {
      if (!response.ok)
        console.error("assistenza-ai-processor", response.status);
    })
    .catch(() => console.error("assistenza-ai-processor non disponibile"));
  const runtime = (
    globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }
  ).EdgeRuntime;
  if (runtime) runtime.waitUntil(processing);
  else await processing;
}
