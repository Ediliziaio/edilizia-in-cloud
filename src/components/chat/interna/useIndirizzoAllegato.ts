import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseStoredAttachmentUrl } from "@/lib/internalChat";
import type { Message } from "./tipi";

export type ConAllegato = Pick<Message, "id" | "attachment_url" | "attachment_name">;

/** I file stanno in un archivio privato: serve un indirizzo a tempo. La stessa chiave vale nel messaggio e fra i file condivisi. */
export function useIndirizzoAllegato(msg: ConAllegato) {
  const salvato = parseStoredAttachmentUrl(msg.attachment_url);
  const { data, isError } = useQuery({
    queryKey: ["internal-chat-attachment-url", msg.id, msg.attachment_url],
    enabled: !!salvato,
    staleTime: 55 * 60 * 1000,
    queryFn: async () => {
      if (!salvato) return null;
      const { data, error } = await supabase.storage.from(salvato.bucket).createSignedUrl(salvato.path, 60 * 60);
      if (error) throw error;
      return data?.signedUrl ?? null;
    },
  });
  return { href: salvato ? data ?? null : msg.attachment_url, errore: isError };
}
