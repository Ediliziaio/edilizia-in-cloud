import { supabase } from "@/integrations/supabase/client";
import { verificaInvioEmail } from "./esitoInvio";

/** Un solo tentativo. Un abort locale non annulla un invio già accettato. */
export async function inviaDaCasella(id: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const { data, error } = await supabase.functions.invoke("email-send", {
      body: { outbox_id: id },
      signal: controller.signal,
    }).catch((error: unknown) => ({ data: null as null, error }));
    await verificaInvioEmail(data, error);
  } finally {
    clearTimeout(timer);
  }
}
