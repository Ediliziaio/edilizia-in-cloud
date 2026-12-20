import { useQuery } from "@tanstack/react-query";

import { mail } from "@/lib/attivita/collaboration";

export function useTaskSignals(
  company: string | undefined,
  user: string | undefined,
  scope: string,
  ids: string[],
  enabled: boolean,
) {
  const q = useQuery({
    queryKey: ["task-mail", company, user, scope, "rows", ids],
    enabled: !!company && !!user && enabled && ids.length > 0,
    queryFn: () => mail(company!, "rows", 0, ids),
    retry: false,
    refetchInterval: 60000,
    gcTime: 0,
  });
  return new Map((enabled && q.isSuccess ? q.data : []).map((r) => [r.id, r]));
}
