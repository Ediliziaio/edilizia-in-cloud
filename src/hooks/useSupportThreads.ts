import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import type { SupportThread } from "@/integrations/supabase/appDatabase";

export function useSupportThreads(companyId?: string, enabled = true) {
  const { user } = useAuth();
  const client = useQueryClient();
  const scope = user?.id;
  const query = useQuery({
    queryKey: ["platform-support", scope, companyId],
    enabled: enabled && !!scope,
    refetchInterval: 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const result: SupportThread[] = [];
      for (;;) {
        let q = supabase.from("platform_support_threads").select("*");
        if (companyId) q = q.eq("company_id", companyId);
        const { data, error } = await q
          .order("updated_at", { ascending: false })
          .order("id")
          .range(result.length, result.length + 199)
          .abortSignal(signal);
        if (error) throw error;
        result.push(...data);
        if (data.length < 200) break;
      }
      return Array.from(new Map(result.map((row) => [row.id, row])).values());
    },
  });
  useEffect(() => {
    if (!scope || !enabled) return;
    const refresh = () => {
      void client.invalidateQueries({ queryKey: ["platform-support", scope, companyId] });
    };
    const channel = supabase
      .channel("threads-" + scope + "-" + (companyId ?? "admin"))
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "platform_support_threads",
          ...(companyId ? { filter: "company_id=eq." + companyId } : {}),
        },
        refresh,
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") refresh();
      });
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [scope, enabled, client, companyId]);
  return query;
}
