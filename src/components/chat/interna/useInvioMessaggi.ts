/** Spedisce i messaggi scritti ai colleghi: prima il file, poi il messaggio con l'id già scelto. */
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { estensioneSicura } from "@/lib/chat/allegatiChat";
import { personeCitate } from "@/lib/chat/flussoMessaggi";
import { ascoltaUscita, leggiUscita, mettiInUscita, riprendiUscita, riprovaUscita, togliDaUscita, type MessaggioInUscita } from "@/lib/chat/postaInUscita";
import { toStoredAttachmentUrl } from "@/lib/internalChat";
import type { Profile } from "./tipi";

const giaCaricato = (e: { message?: string; statusCode?: string | number } | null) => String(e?.statusCode ?? "") === "409" || /already exists/i.test(e?.message ?? "");

async function caricaFile(m: MessaggioInUscita): Promise<string> {
  const file = m.file!;
  // Il nome è l'id del messaggio: riprovando non restano due copie.
  const percorso = `${m.companyId}/${m.canale}/${m.id}.${estensioneSicura(file.name)}`;
  let errore: { message?: string; statusCode?: string | number } | null = null;
  // Se il primo archivio rifiuta si usa quello delle richieste di assistenza, come prima.
  for (const bucket of ["chat-attachments", "ticket-attachments"]) {
    const { error } = await supabase.storage.from(bucket).upload(percorso, file, { contentType: file.type });
    if (!error || giaCaricato(error)) return toStoredAttachmentUrl(bucket, percorso);
    errore = error;
  }
  throw errore;
}

export function useInvioMessaggi(companyId: string | null, userId: string | undefined, profili: Profile[]) {
  const queryClient = useQueryClient();
  const elenco = useSyncExternalStore(ascoltaUscita, leggiUscita, leggiUscita);
  useEffect(() => { if (companyId && userId) riprendiUscita(companyId, userId); }, [companyId, userId]);
  const miei = useMemo(() => elenco.filter((m) => m.companyId === companyId && m.userId === userId), [elenco, companyId, userId]);

  const spedisci = useCallback(async (m: MessaggioInUscita, segnaAllegato: (url: string) => void) => {
    let allegato = m.allegato;
    if (m.file && !allegato) { allegato = await caricaFile(m); segnaAllegato(allegato); }
    const citate = personeCitate(m.testo, profili);
    const { error } = await supabase.from("internal_chat_messages").insert({
      id: m.id, channel_id: m.canale, sender_id: m.userId, company_id: m.companyId,
      content: m.testo, reply_to_id: m.rispostaA, mentions: citate.length ? citate : null,
      ...(allegato ? { attachment_url: allegato, attachment_name: m.nomeFile } : {}),
    });
    if (error) throw error;
    await supabase.from("internal_chat_channels").update({ updated_at: new Date().toISOString() }).eq("id", m.canale);
  }, [profili]);

  const finito = useCallback((canale: string) => {
    void queryClient.invalidateQueries({ queryKey: ["internal-chat-messages", canale] });
    void queryClient.invalidateQueries({ queryKey: ["internal-chat-channels"] });
    void queryClient.invalidateQueries({ queryKey: ["internal-chat-sidebar-state"] });
  }, [queryClient]);

  /** Ogni file è un messaggio; il testo va col primo. */
  const invia = useCallback((canale: string, testo: string, file: File[], rispostaA: string | null) => {
    if (!companyId || !userId) return;
    const pezzi: (File | null)[] = file.length ? file : [null];
    pezzi.forEach((f, i) => {
      const scritto = i === 0 ? testo.trim() : "";
      if (!scritto && !f) return;
      void mettiInUscita({
        id: crypto.randomUUID(), canale, companyId, userId, file: f,
        testo: scritto || `📎 ${f!.name}`, rispostaA: i === 0 ? rispostaA : null,
      }, spedisci, () => finito(canale));
    });
  }, [companyId, userId, spedisci, finito]);

  const riprova = useCallback((id: string) => {
    const canale = leggiUscita().find((m) => m.id === id)?.canale;
    if (canale) void riprovaUscita(id, spedisci, () => finito(canale));
  }, [spedisci, finito]);
  const elimina = useCallback((id: string) => togliDaUscita([id]), []);

  return { miei, invia, riprova, elimina };
}
