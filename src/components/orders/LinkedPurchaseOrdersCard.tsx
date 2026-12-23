import { percorsoDocumentoGenerale, useAspettoOperativo } from "./generali/design/ContestoOperativo";
import { useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { letturaSenzaPrezzi } from "@/lib/acquisti/letturaSenzaPrezzi";
import { ChevronDown, Package, PackageCheck, Link2, Unlink, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency } from "@/lib/formatters";
import { toast } from "sonner";
import { logger } from "@/utils/logger";
import { NuovoOdaCommessaDialog } from "./NuovoOdaCommessaDialog";
import { LinkExistingPurchaseOrderDialog } from "./LinkExistingPurchaseOrderDialog";
import { useDDTCountsByPO } from "@/hooks/useDDTRicezione";
import { arrivatoOrdine, avanzamentoOrdine, type ProcurementItem } from "@/lib/orders/materialProcurement";
import { usePermissions } from "@/hooks/usePermissions";
import { refreshMaterialQueries } from "@/lib/orders/refreshMaterialQueries";
import { OdaDocumentiDialog, type OdaDellaFinestra } from "./OdaDocumentiDialog";
import { dataIt } from "./OrderDocumentiFornitore";
import { CELLA_VUOTA, RiquadroCommessa, TabellaCommessa, type ColonnaTabella } from "./TabellaCommessa";
import { useNavigaDocumento } from "@/lib/orders/documentoPopup";

import {
  ODA_STATUS_LABELS as STATUS_LABELS,
  ODA_STATUS_COLORS as STATUS_COLORS,
} from "@/lib/odaStatus";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const cifra = (n: number) => n.toLocaleString(intlCampo(), { maximumFractionDigits: 3, useGrouping: true });

interface OrdineCollegato {
  id: string;
  oda_number: string;
  status: string;
  /** Imponibile: è quello che la commessa paga davvero, come nelle altre viste. */
  subtotal: number | null;
  total: number;
  issue_date: string | null;
  expected_delivery_date: string | null;
  delivery_warehouse_id: string | null;
  suppliers: { name: string } | null;
  righe: Array<{ quantity: number; quantity_received: number; unit_of_measure: string | null }> | null;
}

interface LinkedPurchaseOrdersCardProps {
  orderId: string;
  orderCode?: string | null;
  items: ProcurementItem[];
  /** I numeri dei materiali, dentro lo stesso riquadro come nelle altre viste. */
  riepilogo?: ReactNode;
}

export function LinkedPurchaseOrdersCard({ orderId, orderCode, items, riepilogo }: LinkedPurchaseOrdersCardProps) {
  const t = useT();
  const aspetto = useAspettoOperativo();
  const naviga = useNavigaDocumento();
  const { effectiveCompany } = useAuth();
  const queryClient = useQueryClient();
  const companyId = effectiveCompany?.id;
  const { canEditOrders, canViewCosts } = usePermissions();
  const [odaAperto, setOdaAperto] = useState<OdaDellaFinestra | null>(null);
  const oggi = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });

  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [nuovoOpen, setNuovoOpen] = useState(false);
  const [unlinkTarget, setUnlinkTarget] = useState<{ id: string; oda_number: string } | null>(null);

  // Unlink mutation
  const unlinkMutation = useMutation({
    mutationFn: async (poId: string) => {
      if (!canEditOrders || !companyId) throw new Error(t("Permessi insufficienti"));
      const { error } = await supabase
        .from("purchase_orders")
        .update({ order_id: null })
        .eq("id", poId).eq("company_id", companyId).eq("order_id", orderId);
      if (error) throw error;

      // Diario: senza company_id (NOT NULL) l'insert falliva SEMPRE, e il
      // `void` senza await lo nascondeva — nessun collegamento OdA è mai
      // finito nel diario. L'evento è cronaca, non transazione: se fallisce
      // lo si logga, lo scollegamento resta valido.
      const { error: diaryErr } = await supabase.from("order_events" as never).insert({
        order_id: orderId,
        company_id: companyId,
        event_type: "ordine_fornitore_scollegato",
        payload: { po_id: poId, order_code: orderCode },
      } as never);
      if (diaryErr) logger.error("[LinkedPurchaseOrdersCard] evento diario non registrato:", diaryErr);
    },
    onSuccess: () => {
      refreshMaterialQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["linked-purchase-orders", orderId] });
      queryClient.invalidateQueries({ queryKey: ["unlinked-purchase-orders", companyId] });
      toast.success(t("OdA scollegato dalla commessa"));
      setUnlinkTarget(null);
    },
    onError: (e: Error) => {
      toast.error(t("Errore nello scollegamento"), { description: e.message });
      setUnlinkTarget(null);
    },
  });

  const { data: linkedPOs = [], isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["linked-purchase-orders", orderId, companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("purchase_orders")
        .select("id, oda_number, status, subtotal, total, issue_date, expected_delivery_date, delivery_warehouse_id, suppliers(name), righe:purchase_order_items(quantity, quantity_received, unit_of_measure)")
        .eq("order_id", orderId).eq("company_id", companyId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as unknown as OrdineCollegato[];
    },
    enabled: !!orderId && !!companyId,
  });

  // DDT aggregato per ODA — evidenzia stato ricezione nei collegamenti
  const { data: ddtCounts, isError: bolleNonLette } = useDDTCountsByPO();

  const colonne: ColonnaTabella<OrdineCollegato>[] = [
    { titolo: t("Ordine"), principale: true, cella: (po) => (
      <Link to={percorsoDocumentoGenerale(`/azienda/ordini-acquisto/${po.id}`, aspetto?.generaleId)} className="font-mono font-medium underline-offset-2 hover:underline" aria-label={t("Apri l'ordine d'acquisto {numero}", { numero: po.oda_number })}>
        {po.oda_number}
      </Link>
    ) },
    { titolo: t("Data"), cella: (po) => <span className="whitespace-nowrap">{dataIt(po.issue_date)}</span> },
    { titolo: t("Fornitore"), cella: (po) => po.suppliers?.name ? <span className="commessa-troncato" title={po.suppliers.name}>{po.suppliers.name}</span> : "—" },
    { titolo: t("Stato"), cella: (po) => (
      <Link to={percorsoDocumentoGenerale(`/azienda/ordini-acquisto/${po.id}`, aspetto?.generaleId)} title={t("Apri per cambiare lo stato")} aria-label={t("Cambia lo stato dell'ordine {numero}", { numero: po.oda_number })}>
        <Badge className={`whitespace-nowrap border-0 text-xs ${STATUS_COLORS[po.status] || ""}`}>{STATUS_LABELS[po.status] ? t(STATUS_LABELS[po.status]) : po.status}<ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" /></Badge>
      </Link>
    ) },
    { titolo: t("Arrivato"), cella: (po) => {
      const a = arrivatoOrdine(po.righe);
      const ddt = ddtCounts?.[po.id];
      // Le bolle si contano e basta: quanta merce è arrivata lo dicono le quantità, non i documenti.
      const bolle = !ddtCounts ? t(bolleNonLette ? "Bolle non lette" : "Lettura…") : !ddt?.total ? t("Nessuna bolla") : ddt.total === 1 ? t("1 bolla") : t("{n} bolle", { n: ddt.total });
      return (
        <button type="button" className="text-left underline-offset-2 hover:underline max-sm:text-right" aria-label={t("Bolle e fatture dell'ordine {numero}", { numero: po.oda_number })}
          onClick={() => setOdaAperto({ id: po.id, oda_number: po.oda_number, status: po.status, total: po.total, fornitore: po.suppliers?.name ?? null })}>
          {a && <span className="block whitespace-nowrap tabular-nums">{a.modo === "quantita"
            ? t("{n} di {tot} {unita}", { n: cifra(a.arrivato), tot: cifra(a.ordinato), unita: a.unita })
            : t("{n} di {tot} righe", { n: a.arrivato, tot: a.ordinato })}</span>}
          <span className="block whitespace-nowrap text-xs text-muted-foreground">{bolle}
            {!!ddt?.non_conformi && <span className="text-orange-800 dark:text-orange-300"> · {ddt.non_conformi === 1 ? t("1 non conforme") : t("{n} non conformi", { n: ddt.non_conformi })}</span>}</span>
        </button>
      );
    } },
    { titolo: t("Consegna"), soloSePiena: true, cella: (po) => {
      const a = avanzamentoOrdine(po, oggi);
      if (!a.aperto || !po.expected_delivery_date) return CELLA_VUOTA;
      return <span className={a.inRitardo ? "whitespace-nowrap font-medium text-orange-800 dark:text-orange-300" : "whitespace-nowrap"}>{a.inRitardo ? `${t("In ritardo")}, ` : ""}{dataIt(po.expected_delivery_date)}</span>;
    } },
    ...(letturaSenzaPrezzi() ? [] : [{ titolo: t("Imponibile"), destra: true, cella: (po: (typeof linkedPOs)[number]) => (
      <span title={t("{importo} IVA inclusa", { importo: formatCurrency(Number(po.total)) })} className="whitespace-nowrap font-medium">{formatCurrency(Number(po.subtotal ?? po.total))}</span>
    ) }]),
    { titolo: t("Azioni"), destra: true, senzaEtichetta: true, cella: (po) => (
      <div className="flex items-center justify-end gap-1">
        {avanzamentoOrdine(po, oggi).aperto && canEditOrders && (
          <Button asChild variant="outline" size="sm" className="h-8 gap-1.5 px-2 text-xs">
            {/* L'arrivo si registra dentro l'ordine: si apre già pronto. */}
            <Link to={percorsoDocumentoGenerale(`/azienda/ordini-acquisto/${po.id}?arrivo=1`, aspetto?.generaleId)} aria-label={t("Merce arrivata per l'ordine {numero}", { numero: po.oda_number })}>
              <PackageCheck className="h-3.5 w-3.5" /><span className="max-sm:hidden">{t("Merce arrivata")}</span>
            </Link>
          </Button>
        )}
        <Button variant="ghost" size="icon" className="h-8 w-8 max-sm:hidden" disabled={!canEditOrders}
          onClick={() => setUnlinkTarget({ id: po.id, oda_number: po.oda_number })} aria-label={t("Scollega OdA {numero}", { numero: po.oda_number })}>
          <Unlink className="h-3.5 w-3.5 text-muted-foreground" />
        </Button>
      </div>
    ) },
  ];

  return (
    <>
    <RiquadroCommessa vista
      icona={<Package aria-hidden="true" />}
      descrizione={t("Acquisti della commessa, consegne previste e documenti collegati.")}
      titolo={t("Ordini d’acquisto")} conteggio={linkedPOs.length}
      azioni={<>
        <Button variant="outline" size="sm" disabled={!canEditOrders} onClick={() => setLinkDialogOpen(true)}>
          <Link2 className="mr-1.5 h-4 w-4" />{t("Collega ordine")}
        </Button>
        {canEditOrders && canViewCosts && (
          <Button size="sm" onClick={() => setNuovoOpen(true)}><Plus className="mr-1.5 h-4 w-4" />{t("Nuovo ordine")}</Button>
        )}
      </>}
      numeri={riepilogo}
    >
      <NuovoOdaCommessaDialog open={nuovoOpen} onOpenChange={setNuovoOpen} orderId={orderId} orderCode={orderCode} items={items} />
      {isLoading ? (
        <p className="text-sm text-muted-foreground">{t("Caricamento...")}</p>
      ) : isError ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">{t("Impossibile caricare gli ordini collegati.")}<Button size="sm" variant="outline" disabled={isFetching} onClick={() => refetch()}>{t("Riprova")}</Button></div>
      ) : linkedPOs.length === 0 ? (
        <p className="commessa-empty text-sm text-muted-foreground">
          {t("Nessun ordine d'acquisto collegato.")}{!items.length && ` ${t("Aggiungi gli articoli e scegli il fornitore oppure la giacenza. Poi prepara l’ordine, registra le ricezioni e collega le uscite verso il cantiere.")}`}
        </p>
      ) : (
        <TabellaCommessa etichetta={t("Ordini d’acquisto")} colonne={colonne} righe={linkedPOs} chiave={(po) => po.id}
          onRiga={(po) => naviga(percorsoDocumentoGenerale(`/azienda/ordini-acquisto/${po.id}`, aspetto?.generaleId))} />
      )}
    </RiquadroCommessa>

      {/* Clic su un ordine: le sue bolle e fatture, senza lasciare la commessa. */}
      {/* Montata solo quando serve: bolle e fatture si leggono al clic, non a ogni apertura della commessa. */}
      {odaAperto && <OdaDocumentiDialog orderId={orderId} oda={odaAperto} onClose={() => setOdaAperto(null)} mostraImporti={!!canViewCosts} />}

      {/* Link existing PO dialog */}
      <LinkExistingPurchaseOrderDialog
        open={linkDialogOpen}
        onOpenChange={setLinkDialogOpen}
        orderId={orderId}
        orderCode={orderCode}
      />

      {/* Unlink confirmation */}
      <AlertDialog open={!!unlinkTarget} onOpenChange={(open) => !open && setUnlinkTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Scollega OdA")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Sei sicuro di voler scollegare l'ordine d'acquisto")}{" "}
              <strong>{unlinkTarget?.oda_number}</strong> {t("da questa commessa? L'OdA non verrà eliminato, ma non sarà più associato a questa commessa.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={unlinkMutation.isPending}>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => unlinkTarget && unlinkMutation.mutate(unlinkTarget.id)}
              disabled={unlinkMutation.isPending}
            >
              {unlinkMutation.isPending ? t("Scollegamento...") : t("Scollega")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
