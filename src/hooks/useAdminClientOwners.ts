import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Only the current page; no per-row request and no implicit assignments. */
export function useAdminClientOwners(ids: string[], enabled: boolean) {
  const companyIds = [...new Set(ids)].sort();
  const query = useQuery({
    queryKey: ["admin-client-owner-labels", companyIds], enabled: enabled && companyIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("admin_client_owners" as never)
        .select("company_id,owner_id").in("company_id", companyIds);
      if (error) throw error;
      const owners = (data ?? []) as { company_id: string; owner_id: string | null }[];
      const userIds = [...new Set(owners.map(o => o.owner_id).filter((id): id is string => !!id))];
      const names = new Map<string, string>();
      if (userIds.length) {
        const people = await supabase.from("profiles").select("id,first_name,last_name,email").in("id", userIds);
        if (people.error) throw people.error;
        for (const p of people.data ?? []) names.set(p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || p.email || "Nome non disponibile");
      }
      return Object.fromEntries(owners.map(o => [o.company_id, o.owner_id ? names.get(o.owner_id) ?? "Responsabile precedente non disponibile" : "Non assegnato"]));
    },
  });
  return (companyId: string) => query.isError ? "Non disponibile" : query.isPending ? "Caricamento…" : query.data?.[companyId] ?? "Non assegnato";
}
