/** I resi dal cantiere già entrati: si può ancora dire se un avanzo vale qualcosa, finché non è uscito di nuovo. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ValoreAvanzo } from "@/components/warehouse/ValoreAvanzo";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formattaQuantitaMovimento } from "@/lib/magazzino/quantitaMovimento";
import { queryKeys } from "@/lib/queryKeys";

interface Riga { name: string; quantita: number; unita?: string | null; movimenti?: string[] | null; senza_valore?: boolean }
interface Reso { id: string; data: string; order_id: string | null; righe: Riga[] }

export function ResiConfermati() {
  const t = useT();
  const qc = useQueryClient();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? null;
  const [aperto, setAperto] = useState(false);
  const { data: resi = [] } = useQuery({
    queryKey: ["resi-campo-confermati", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("prelievi_campo" as never).select("id, data, order_id, righe")
        .eq("company_id" as never, companyId as never).eq("tipo" as never, "reso" as never).eq("stato" as never, "consegnato" as never)
        .order("data" as never, { ascending: false }).limit(30);
      if (error) throw error;
      return (data ?? []) as unknown as Reso[];
    },
  });
  const ordini = [...new Set(resi.map(r => r.order_id).filter((id): id is string => !!id))];
  const { data: commesse = {} } = useQuery({
    queryKey: ["resi-campo-commesse", ordini],
    enabled: aperto && ordini.length > 0,
    queryFn: async () => {
      const { data } = await supabase.from("orders").select("id, order_code").in("id", ordini);
      return Object.fromEntries((data ?? []).map(o => [o.id, o.order_code ?? ""])) as Record<string, string>;
    },
  });
  const cambia = useMutation({
    mutationFn: async (v: { id: string; indice: number; senzaValore: boolean }) => {
      const { error } = await supabase.rpc("reso_campo_cambia_valore", { p_prelievo_id: v.id, p_indice: v.indice, p_senza_valore: v.senzaValore });
      if (error) throw error;
    },
    onSuccess: () => {
      for (const queryKey of [["warehouse-stock"], ["reso-articoli"], ["order-material-usage"], queryKeys.companyCosts.all]) void qc.invalidateQueries({ queryKey });
      if (companyId) void qc.invalidateQueries({ queryKey: queryKeys.warehouse.movementsRegistry(companyId) });
      toast.success(t("Valore aggiornato"));
      return qc.invalidateQueries({ queryKey: ["resi-campo-confermati"] });
    },
    onError: (e: unknown) => toast.error(t("Operazione non riuscita"), { description: e instanceof Error ? e.message : t("Riprova.") }),
  });
  if (resi.length === 0) return null;

  return (
    <>
      <Button type="button" size="sm" variant="ghost" className="gap-1.5 text-muted-foreground max-md:min-h-11" onClick={() => setAperto(true)}>
        <Undo2 className="h-4 w-4" />{t("Resi dal cantiere confermati")}
      </Button>
      <Dialog open={aperto} onOpenChange={setAperto}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Resi dal cantiere confermati")}</DialogTitle>
            <DialogDescription>{t("Puoi ancora cambiare il valore di un avanzo, finché non esce di nuovo dal magazzino.")}</DialogDescription>
          </DialogHeader>
          <ul className="divide-y">
            {resi.map(reso => (
              <li key={reso.id} className="space-y-2 py-3 text-sm">
                <p className="text-xs text-muted-foreground">{[format(new Date(reso.data), "d MMM yyyy", { locale: dateFnsCampo() }), reso.order_id && commesse[reso.order_id]].filter(Boolean).join(" · ")}</p>
                {reso.righe.map((riga, indice) => (
                  <div key={indice} className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 break-words font-medium">{riga.name}</span>
                      <span className="shrink-0 tabular-nums">{formattaQuantitaMovimento(Number(riga.quantita))} {riga.unita}</span>
                    </div>
                    {!!riga.movimenti?.length && <ValoreAvanzo nome={riga.name} senzaValore={!!riga.senza_valore} disabled={cambia.isPending}
                      onCambia={senzaValore => cambia.mutate({ id: reso.id, indice, senzaValore })} />}
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
    </>
  );
}
