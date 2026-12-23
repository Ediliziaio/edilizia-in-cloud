import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { mail } from "@/lib/attivita/collaboration";

export function useTaskMailbox(mode: Parameters<typeof mail>[1] = "unread", page = 0) {
  const { effectiveCompany, user, role, isImpersonating } = useAuth();
  const company = effectiveCompany?.id;
  const access = usePermissions();
  const enabled = !!company && !!user?.id && !access.isLoading;
  const key = [
    "task-mail",
    company,
    user?.id,
    role,
    isImpersonating,
    access.canViewTeamTasks,
    access.solaLettura,
  ];
  const list = useQuery({
    queryKey: [...key, mode, page],
    enabled,
    queryFn: () => mail(company!, mode, page),
    refetchInterval: 30000,
    staleTime: 15000,
    gcTime: 0,
    // Un singolo intoppo di rete non deve svuotare la Posta.
    retry: 1,
    retryDelay: 400,
  });
  return { list, key, enabled };
}
