import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { fetchHrSiteReferences } from "@/lib/authorization/api";

/** Only labels needed by an operational flow; no site configuration or personnel. */
export function useHrSiteReferences(
  purpose: "clock" | "hr",
  options: {
    companyId?: string | null;
    enabled?: boolean;
    revision?: number;
  } = {},
) {
  const { user, effectiveCompany } = useAuth();
  const companyId =
    options.companyId === undefined ? effectiveCompany?.id : options.companyId;
  return useQuery({
    queryKey: [
      "hr-site-references",
      user?.id,
      companyId,
      purpose,
      options.revision ?? 0,
    ],
    enabled: !!user?.id && !!companyId && options.enabled !== false,
    queryFn: ({ signal }) => fetchHrSiteReferences(companyId!, purpose, signal),
    staleTime: 60_000,
  });
}
