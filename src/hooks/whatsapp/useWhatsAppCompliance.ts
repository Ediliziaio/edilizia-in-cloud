// Hook di conformità WhatsApp Business Platform per il compose.
//  - useWhatsAppWindow: stato finestra 24h (ultimo inbound del cliente).
//  - useApprovedTemplates: template APPROVATI per il numero scelto.

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";

export interface WhatsAppWindowStatus { open: boolean; lastInboundAt: string | null; hoursLeft: number | null; }
/** The selected Meta sender is part of both authorization and cache identity. */
export function useWhatsAppWindow(phone: string | null | undefined, waNumberId?: string | null) {
  const companyId = useEffectiveCompanyId();
  const clean = (phone ?? "").replace(/[^0-9]/g, "");
  return useQuery<WhatsAppWindowStatus>({
    queryKey: ["whatsapp", "window", companyId, clean, waNumberId ?? null],
    enabled: !!companyId && !!waNumberId && clean.length >= 8,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("whatsapp_window_status", {
        p_company_id: companyId, p_phone: clean, p_wa_number_id: waNumberId, p_sender_phone: null,
      });
      if (error) throw error;
      const at = typeof data?.lastInboundAt === "string" ? data.lastInboundAt : null;
      return { open: data?.open === true, lastInboundAt: at,
        hoursLeft: at ? Math.max(0, Math.round((86400000 - Date.now() + Date.parse(at)) / 3600000)) : null };
    },
  });
}

export interface ApprovedTemplate {
  id: string;
  template_name: string;
  template_language: string;
  category: string | null;
  variables_count: number;
  // Mappa posizione variabile → chiave campo contatto (per auto-compilazione).
  variable_mapping: Record<string, string> | null;
}

/** Template WhatsApp APPROVATI da Meta, opzionalmente filtrati per numero. */
export function useApprovedTemplates(waNumberId?: string | null) {
  const companyId = useEffectiveCompanyId();
  return useQuery<ApprovedTemplate[]>({
    queryKey: ["whatsapp", "approved-templates", companyId, waNumberId ?? "all"],
    enabled: !!companyId,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      let q = supabase
        .from("wa_meta_templates")
        .select("id, template_name, template_language, category, variables_count, variable_mapping, status, wa_number_id")
        .eq("company_id", companyId!)
        .eq("status", "APPROVED")
        .order("template_name", { ascending: true });
      if (waNumberId) q = q.eq("wa_number_id", waNumberId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []).map((t) => ({
        id: t.id,
        template_name: t.template_name,
        template_language: t.template_language,
        category: t.category,
        variables_count: Number(t.variables_count ?? 0),
        variable_mapping: (t.variable_mapping ?? null) as Record<string, string> | null,
      }));
    },
  });
}
