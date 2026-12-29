import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { RiepilogoFatturaRicevuta, leggiDettaglio, riepilogoQueryKey } from "./RiepilogoFatturaRicevuta";
import { CollegaOrdineFatturaDialog } from "./CollegaOrdineFatturaDialog";
import { CollegaNotaCreditoDialog } from "./CollegaNotaCreditoDialog";
import { isNotaCreditoRicevuta } from "./PagamentoRicevuta";
import { useContabilizzaPerPagare } from "@/hooks/useContabilizzaPerPagare";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import type { QuotaOrdine } from "@/lib/fatturazione/quoteOrdini";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

/** La scheda completa, con le azioni della pagina Fatture anche quando si arriva da una scadenza. */
export function FatturaRicevutaOperativa(props: {
  fatturaId: string; companyId: string; onClose: () => void;
}) {
  const [attiva, setAttiva] = useState(props.fatturaId);
  return <SchedaOperativa key={`${props.companyId}:${attiva}`} {...props} fatturaId={attiva} onApriFattura={setAttiva} />;
}

function SchedaOperativa({ fatturaId, companyId, onClose, onApriFattura }: {
  fatturaId: string; companyId: string; onClose: () => void; onApriFattura: (id: string) => void;
}) {
  const t = useT();
  const permessi = usePermissions();
  const queryClient = useQueryClient();
  const [azione, setAzione] = useState<"ordini" | "contabilizza" | "nota" | null>(null);
  const dettaglio = useQuery({ queryKey: riepilogoQueryKey(fatturaId, companyId), queryFn: () => leggiDettaglio(fatturaId, companyId) });
  const f = dettaglio.data?.fattura;
  const puoModificare = !!permessi.canViewCosts && !permessi.solaLettura && (!permessi.studioDelegato || !!permessi.studioOperativo);
  const contabilizza = useContabilizzaPerPagare();
  const collega = useMutation({
    mutationFn: async (quote: QuotaOrdine[]) => {
      const { error } = await supabase.rpc("collega_fattura_a_ordini", { p_fattura_id: fatturaId, p_quote: quote.map(q => ({ purchase_order_id: q.purchase_order_id, importo: q.importo })) });
      if (error) throw error;
    },
    onSuccess: () => {
      refreshFinancialQueries(queryClient);
      void queryClient.invalidateQueries({ queryKey: ["fatture-quote-ordini"] });
      setAzione(null);
      toast.success(t("Collegamenti aggiornati"));
    },
    onError: (e: Error) => toast.error(t("Collegamento non riuscito"), { description: e.message }),
  });
  const testo = (v: unknown) => v == null ? null : String(v);
  const importo = (v: unknown) => v == null ? null : Number(v);
  return <>
    {(!azione || !puoModificare) && <RiepilogoFatturaRicevuta fatturaId={fatturaId} companyId={companyId} onClose={onClose} onApriFattura={onApriFattura}
      azioni={f && puoModificare ? {
        onCollegaOrdine: () => setAzione("ordini"),
        onContabilizza: () => setAzione(isNotaCreditoRicevuta(String(f.tipo_documento ?? "")) && !f.purchase_order_id ? "nota" : "contabilizza"),
        ...(isNotaCreditoRicevuta(String(f.tipo_documento ?? "")) ? { onCollegaNota: () => setAzione("nota") } : {}),
      } : undefined} />}
    {azione === "ordini" && puoModificare && f && <CollegaOrdineFatturaDialog open companyId={companyId}
      onOpenChange={o => { if (!o && !collega.isPending) setAzione(null); }} saving={collega.isPending}
      fattura={{ id: fatturaId, cedente_ragione_sociale: String(f.cedente_ragione_sociale ?? ""), cedente_piva: testo(f.cedente_piva), cedente_cf: testo(f.cedente_cf), totale_documento: importo(f.totale_documento), imponibile_totale: importo(f.imponibile_totale) }}
      onScelto={quote => { if (puoModificare) collega.mutate(quote); }} />}
    {azione === "nota" && puoModificare && f && <CollegaNotaCreditoDialog onChiudi={() => setAzione(null)} nota={{ id: fatturaId, company_id: companyId, numero_fattura: testo(f.numero_fattura), data_fattura: testo(f.data_fattura), cedente_ragione_sociale: testo(f.cedente_ragione_sociale), totale_documento: importo(f.totale_documento), imponibile_totale: importo(f.imponibile_totale), iva_totale: importo(f.iva_totale) }} />}
    <AlertDialog open={azione === "contabilizza" && puoModificare} onOpenChange={o => { if (!o && !contabilizza.isPending) setAzione(null); }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t("Contabilizza fattura ricevuta")}</AlertDialogTitle>
        <AlertDialogDescription>{t("La fattura verrà registrata nei costi. I pagamenti restano da registrare separatamente.")}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={contabilizza.isPending}>{t("Annulla")}</AlertDialogCancel>
          <AlertDialogAction disabled={!puoModificare || contabilizza.isPending} onClick={e => { e.preventDefault(); if (puoModificare) contabilizza.mutate(fatturaId, { onSuccess: () => setAzione(null) }); }}>{t(contabilizza.isPending ? "Registrazione…" : "Contabilizza")}</AlertDialogAction>
        </AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
  </>;
}
