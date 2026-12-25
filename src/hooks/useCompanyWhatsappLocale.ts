import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
/** A cosa serve il numero Locale (07/12/2026). */
export type ScopoNumeroLocale = "marketing" | "operativo" | "assistenza";
export interface CompanyWaSession {
  id: string;
  /** Assente nelle risposte di prima del 07/12/2026: vale «marketing». */
  purpose?: ScopoNumeroLocale;
  state: string;
  phone: string | null;
  profile_name: string | null;
  last_connected_at: string | null;
  last_seen_at: string | null;
  last_error: string | null;
}
export interface CompanyWaStatus {
  enabled: boolean;
  suspended: boolean;
  /** Context history remains readable after sending is disabled. */
  history_allowed?: boolean;
  preferred_provider?: "meta" | "openwa";
  /** Restricted operators can work only through an authorized native record. */
  record_only?: boolean;
  /** Quanti numeri Locale l'azienda può collegare. */
  max_sessions?: number;
  sessions: CompanyWaSession[];
}
export interface CompanyWaMessage {
  id: string;
  session_id: string;
  contact_id?: string | null;
  chat_id?: string;
  body: string | null;
  direction: string;
  status: string;
  media_path: string | null;
  media_type: string | null;
  created_at: string;
}
export async function companyWaInvoke<T = Record<string, unknown>>(
  action: string,
  companyId: string | null,
  params: Record<string, unknown> = {},
): Promise<T> {
  if (
    import.meta.env.DEV && import.meta.env.VITE_COMPANY_OPENWA_LOCAL === "1"
  ) {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) throw new Error("Accedi per usare WhatsApp QR Code.");
    const response = await fetch(
      "/__company-openwa-local/functions/v1/company-openwa",
      {
        method: "POST",
        signal: AbortSignal.timeout(30000),
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ ...params, action, company_id: companyId }),
      },
    );
    const data = await response.json();
    if (!response.ok || data?.error) {
      throw new Error(data?.error || "Operazione WhatsApp QR Code non riuscita");
    }
    return data as T;
  }
  const { data, error } = await supabase.functions.invoke("company-openwa", {
    body: { ...params, action, company_id: companyId },
  });
  if (error) {
    throw new Error(
      await edgeErrorMessage(error, "Operazione WhatsApp QR Code non riuscita"),
    );
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}
export function useCompanyWhatsappLocale(
  companyId: string | undefined,
  enabled = true,
) {
  const access = useWhatsAppAccess();
  return useQuery({
    queryKey: ["company-openwa", companyId, access.key],
    enabled: !!companyId && enabled && !access.loading,
    queryFn: () => companyWaInvoke<CompanyWaStatus>("status", companyId!),
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    retry: false,
  });
}
