import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
export const statusLabels: Record<string, string> = {
  sent: "Inviata",
  delivered: "Consegnata",
  queued: "In coda",
  failed: "Fallita",
  bounced: "Respinta",
};
export function useDeliveryHistory(companyId: string) {
  return useQuery({
    queryKey: ["company-email-delivery-history", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_delivery_log")
        .select("id, recipient, subject, status, template_type, sent_at")
        .eq("company_id", companyId)
        .order("sent_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data ?? [];
    },
  });
}
