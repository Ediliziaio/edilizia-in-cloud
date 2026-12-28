import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { avvisoAlCliente } from "@/lib/orders/statoCommessa";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Aprire un'assistenza su una commessa la sposta nello stato «Assistenza» (lo fa il
 * database) e, come ogni cambio di stato, può avvisare il cliente: lo si dice prima.
 */
export function AvvisoCommessaInAssistenza({ companyId, orderId }: { companyId?: string; orderId: string }) {
  const t = useT();
  const attivo = !!companyId && !!orderId && orderId !== "none";
  const { data } = useQuery({
    queryKey: ["avviso-commessa-assistenza", companyId, orderId],
    enabled: attivo,
    queryFn: async () => {
      const [commessa, fase, azienda] = await Promise.all([
        supabase.from("orders").select("customer_id,current_status_id,di_manutenzione").eq("company_id", companyId!).eq("id", orderId).maybeSingle(),
        supabase.from("order_statuses").select("id,name").eq("company_id", companyId!).eq("is_support_phase", true).maybeSingle(),
        supabase.from("companies").select("avvisa_cliente_cambio_fase").eq("id", companyId!).maybeSingle(),
      ]);
      if (commessa.error || fase.error) throw commessa.error ?? fase.error;
      const o = commessa.data as unknown as { customer_id: string | null; current_status_id: string | null; di_manutenzione: boolean | null } | null;
      if (!o || !fase.data || o.current_status_id === fase.data.id) return null;
      // Impostazione non letta: di base l'avviso è acceso, quindi si avverte.
      const acceso = (azienda.data as { avvisa_cliente_cambio_fase?: boolean } | null)?.avvisa_cliente_cambio_fase;
      return { stato: fase.data.name, avvisa: !o.di_manutenzione && avvisoAlCliente(o.customer_id, acceso) };
    },
  });
  if (!attivo || !data) return null;
  return (
    <p role="note" className="text-sm text-muted-foreground">
      {t("La commessa passerà allo stato «{stato}».", { stato: data.stato })}{" "}
      {data.avvisa
        ? <strong className="font-medium text-foreground">{t("Il cliente riceverà un avviso.")}</strong>
        : t("Il cliente non riceverà avvisi.")}
    </p>
  );
}
