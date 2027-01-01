import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";

/**
 * Conta i messaggi non letti nei ticket del cliente.
 * Usa ticket_read_status.last_read_at per determinare quali messaggi sono nuovi.
 * Ascolta in realtime per aggiornare il badge.
 */
export function useCustomerUnreadCount() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const { data: unreadCount = 0 } = useQuery({
    queryKey: queryKeys.customerUnread.messages(user?.id),
    queryFn: async () => {
      // 1. Get all tickets belonging to this customer
      const { data: tickets, error: ticketsError } = await supabase
        .from("tickets")
        .select("id")
        .eq("customer_id", user!.id);
      if (ticketsError) throw ticketsError;
      if (!tickets || tickets.length === 0) return 0;

      const ticketIds = tickets.map((t) => t.id);

      // 2. Get read status for each ticket
      const { data: readStatuses, error: rsError } = await supabase
        .from("ticket_read_status")
        .select("ticket_id, last_read_at")
        .eq("user_id", user!.id)
        .in("ticket_id", ticketIds);
      if (rsError) throw rsError;

      const readMap: Record<string, string> = {};
      for (const rs of readStatuses || []) {
        readMap[rs.ticket_id] = rs.last_read_at;
      }

      // 3. Messaggi degli altri arrivati dopo l'ultima lettura: un conteggio ogni 40 ticket, non uno per ticket.
      const blocchi: string[][] = [];
      for (let i = 0; i < ticketIds.length; i += 40) blocchi.push(ticketIds.slice(i, i + 40));
      const conteggi = await Promise.all(blocchi.map(async (blocco) => {
        const { count, error } = await supabase
          .from("ticket_messages")
          .select("id", { count: "exact", head: true })
          .neq("sender_id", user!.id)
          .or(blocco.map((id) => readMap[id]
            ? `and(ticket_id.eq.${id},created_at.gt."${readMap[id]}")`
            : `ticket_id.eq.${id}`).join(","));
        if (error) throw error;
        return count ?? 0;
      }));
      const totalUnread = conteggi.reduce((somma, n) => somma + n, 0);

      return totalUnread;
    },
    enabled: !!user?.id,
    staleTime: 30 * 1000,
  });

  // Realtime subscription for new ticket messages
  useEffect(() => {
    if (!user?.id) return;
    const channel = supabase
      .channel("customer-ticket-messages-badge")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "ticket_messages",
        },
        () => {
          queryClient.invalidateQueries({ queryKey: queryKeys.customerUnread.messages(user.id) });
        }
      )
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [user?.id, queryClient]);

  return unreadCount;
}
