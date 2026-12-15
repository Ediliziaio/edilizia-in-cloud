import { useEffect, useCallback, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";

export function useUnreadSupportCount({ enabled = true, onReply }: { enabled?: boolean; onReply?: () => void } = {}) {
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const key = companyId && user ? "support_last_read_" + companyId + "_" + user.id : null;
  const client = useQueryClient();
  const listener = useRef(onReply);
  useEffect(() => { listener.current = onReply; }, [onReply]);
  const readAt = useCallback(() => {
    try { return (key && localStorage.getItem(key)) || new Date(0).toISOString(); }
    catch { return new Date(0).toISOString(); }
  }, [key]);
  const count = useQuery({
    queryKey: ["support-unread", key],
    enabled: enabled && !!key,
    queryFn: async ({ signal }) => {
      const { count, error } = await supabase.from("support_messages")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId!).eq("sender_role", "super_admin")
        .gt("created_at", readAt()).abortSignal(signal);
      if (error) throw error;
      return count ?? 0;
    },
  });
  useEffect(() => {
    if (!companyId || !enabled || !key) return;
    let active = true;
    const refresh = () => { if (active) void client.invalidateQueries({ queryKey: ["support-unread", key] }); };
    const channel = supabase.channel("unread-support-" + key)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "support_messages",
        filter: `company_id=eq.${companyId}` }, ({ new: msg }) => {
        if (!active || msg.company_id !== companyId || msg.sender_role !== "super_admin") return;
        refresh();
        if (Date.parse(msg.created_at) > Date.parse(readAt())) listener.current?.();
      }).subscribe(status => { if (status === "SUBSCRIBED") refresh(); });
    return () => { active = false; void supabase.removeChannel(channel); };
  }, [companyId, enabled, key, client, readAt]);
  const markAsRead = useCallback((date: string) => {
    if (!key || Date.parse(date) <= Date.parse(readAt())) return;
    try { localStorage.setItem(key, date); } catch { return; }
    void client.invalidateQueries({ queryKey: ["support-unread", key] });
  }, [key, client, readAt]);
  return { unreadCount: enabled ? count.data ?? 0 : 0, markAsRead };
}
