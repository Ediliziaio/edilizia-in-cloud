/** I messaggi di una conversazione: ultima pagina, pagine precedenti e ascolto in diretta. Spostato da InternalChat.tsx. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import {
  channelMessagesQueryKey, readChannelMessagesHasOlder, readChannelMessagesItems, refreshChannelMessages,
  upsertChannelMessage, type ChannelMessagesCache,
} from "@/lib/chat/channelMessagesCache";
import { normalizzaMetadatiMessaggio } from "@/lib/chat/normalizzaMetadatiMessaggio";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Message } from "./tipi";

/**
 * Quanti messaggi si leggono aprendo. Erano 5, per aprire in fretta: ma cinque non riempiono lo schermo, e con sei non
 * letti il primo non c'era. Una pagina sola, che cresce quando ci sono più non letti.
 */
export const PAGINA = 30;
const PAGINA_MAX = 100;
const SALTO_MAX = 500;

export type ChannelMessagesData = ChannelMessagesCache<Message>;

export function useMessaggiCanale(channelId: string | null, nonLetti: number, onNewMessage?: () => void) {
  const t = useT();
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => channelMessagesQueryKey(channelId), [channelId]);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  // La misura si decide aprendo (la conversazione si rimonta ogni volta) e resta quella: cambiarla a metà butterebbe via
  // le pagine già lette.
  const [quanti] = useState(() => Math.min(PAGINA_MAX, Math.max(PAGINA, nonLetti + 10)));

  const { data, isError, isFetchedAfterMount, refetch } = useQuery({
    queryKey,
    enabled: !!channelId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("internal_chat_messages").select("*")
        .eq("channel_id", channelId!)
        .order("created_at", { ascending: false })
        .limit(quanti + 1);
      if (error) throw error;
      const rows = (data ?? []).map(normalizzaMetadatiMessaggio) as Message[];
      const ultimi = rows.slice(0, quanti).reverse();
      // Tutta la conversazione in una pagina: vale solo ciò che dice il server, anche se il primo messaggio è stato eliminato.
      if (rows.length <= quanti) return { items: ultimi, hasOlder: false };
      // Pagina 0: ciò che è già stato letto resta anche quando è una pagina sola. Prima ogni messaggio nuovo faceva sparire
      // il più vecchio, e la riga che si stava leggendo scivolava via.
      const tutti = refreshChannelMessages<Message>(queryClient.getQueryData<ChannelMessagesData>(queryKey), ultimi, true, 0);
      return tutti.items.length > ultimi.length ? tutti : { items: ultimi, hasOlder: true };
    },
    retry: 2,
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
  });

  const messages = useMemo(() => readChannelMessagesItems<Message>(data), [data]);
  const hasOlder = readChannelMessagesHasOlder(data) ?? false;

  const anteponi = useCallback((righe: Message[], altri: boolean) => {
    queryClient.setQueryData<ChannelMessagesData>(queryKey, (corrente) => {
      const gia = readChannelMessagesItems<Message>(corrente);
      const ids = new Set(gia.map((m) => m.id));
      return { items: [...righe.filter((m) => !ids.has(m.id)), ...gia], hasOlder: altri };
    });
  }, [queryClient, queryKey]);

  const occupato = useRef(false);
  const loadOlder = useCallback(async () => {
    if (!channelId || occupato.current || messages.length === 0 || !hasOlder) return;
    occupato.current = true;
    setIsLoadingOlder(true);
    try {
      const { data: righe, error } = await supabase
        .from("internal_chat_messages").select("*")
        .eq("channel_id", channelId)
        .lt("created_at", messages[0].created_at)
        .order("created_at", { ascending: false })
        .limit(PAGINA + 1);
      if (error) throw error;
      const rows = (righe ?? []).map(normalizzaMetadatiMessaggio) as Message[];
      anteponi(rows.slice(0, PAGINA).reverse(), rows.length > PAGINA);
    } catch (error) {
      toast.error(t("Non riesco a caricare i messaggi precedenti"), {
        description: error instanceof Error ? error.message : t("Errore sconosciuto"),
      });
    } finally {
      occupato.current = false;
      setIsLoadingOlder(false);
    }
  }, [channelId, messages, hasOlder, anteponi, t]);

  /** Legge fino a un messaggio più vecchio (citato, fissato o trovato con la ricerca). `false` se non ci si arriva. */
  const leggiFinoA = useCallback(async (id: string, quando: string): Promise<boolean> => {
    if (messages.some((m) => m.id === id)) return true;
    if (!channelId || messages.length === 0) return false;
    const { data: righe, error } = await supabase
      .from("internal_chat_messages").select("*")
      .eq("channel_id", channelId)
      .gte("created_at", quando).lt("created_at", messages[0].created_at)
      .order("created_at", { ascending: false })
      .limit(SALTO_MAX);
    if (error) return false;
    const rows = ((righe ?? []).map(normalizzaMetadatiMessaggio) as Message[]).reverse();
    if (rows.length === 0) return false;
    anteponi(rows, true);
    return rows.some((m) => m.id === id);
  }, [channelId, messages, anteponi]);

  useEffect(() => {
    if (!channelId) return;
    const sub = supabase
      .channel(`chat-${channelId}`)
      .on("postgres_changes", {
        event: "INSERT", schema: "public",
        table: "internal_chat_messages",
        filter: `channel_id=eq.${channelId}`,
      }, () => {
        queryClient.invalidateQueries({ queryKey: ["internal-chat-messages", channelId] });
        queryClient.invalidateQueries({ queryKey: ["internal-chat-sidebar-state"] });
        onNewMessage?.();
      })
      .on("postgres_changes", {
        event: "UPDATE", schema: "public", table: "internal_chat_messages",
        filter: `channel_id=eq.${channelId}`,
      }, (payload) => {
        const message = payload.new as Message;
        if (message?.id && message.channel_id === channelId) {
          queryClient.setQueryData<ChannelMessagesData>(queryKey, (prev) => upsertChannelMessage(prev, message));
        }
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void queryClient.invalidateQueries({ queryKey });
      });
    return () => { supabase.removeChannel(sub); };
  }, [channelId, queryClient, onNewMessage, queryKey]);

  return { messages, isError, lettoOra: isFetchedAfterMount, refetch, hasOlder, loadOlder, isLoadingOlder, leggiFinoA };
}
