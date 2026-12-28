/** Chi ha confermato il rendiconto e quando; se dopo è stato corretto lo dice (28/12/2026). Confermato si corregge ancora:
 *  qui si informa, non si riapre niente. */
import { useQuery } from "@tanstack/react-query";
import { fmtSafeDate } from "@/components/orders/TesseraGiorno";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Riga = { confermato_da: string | null; confermato_at: string | null; updated_at: string | null };

export function ConfermatoDa({ rendicontoId, orderId, companyId }: { rendicontoId: string; orderId: string; companyId: string | null | undefined }) {
  const t = useT();
  const { data } = useQuery({
    // Stessa testa di chiave del documento: confermando o riaprendo si rilegge anche questo.
    queryKey: ["rendiconto-giornaliero", rendicontoId, orderId, companyId, "confermato-da"],
    retry: false,
    queryFn: async () => {
      const { data: r, error } = await supabase.from("rendiconti_giornalieri").select("confermato_da, confermato_at, updated_at").eq("id", rendicontoId).maybeSingle();
      if (error) throw error;
      const riga = r as Riga | null;
      if (!riga?.confermato_at) return null;
      const p = riga.confermato_da ? (await supabase.from("profiles").select("first_name, last_name").eq("id", riga.confermato_da).maybeSingle()).data : null;
      return { nome: [p?.first_name, p?.last_name].filter(Boolean).join(" "), il: riga.confermato_at,
        corretto: riga.updated_at && Date.parse(riga.updated_at) - Date.parse(riga.confermato_at) > 60_000 ? riga.updated_at : null };
    },
  });
  if (!data) return null;
  const quando = (d: string) => fmtSafeDate(d, "dd/MM/yyyy HH:mm");
  return (
    <p className="text-xs text-muted-foreground">
      {data.nome ? t("Confermato da {nome} il {data}", { nome: data.nome, data: quando(data.il) }) : t("Confermato il {data}", { data: quando(data.il) })}
      {data.corretto && <span className="font-medium text-amber-700"> · {t("modificato dopo, il {data}", { data: quando(data.corretto) })}</span>}
    </p>
  );
}
