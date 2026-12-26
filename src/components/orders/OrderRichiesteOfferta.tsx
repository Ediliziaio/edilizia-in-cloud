/**
 * Le richieste d'offerta di una commessa, dentro «Materiali e acquisti». L'elenco e il dettaglio restano quelli di
 * /azienda/richieste-offerta: qui si vedono solo quelle della commessa e se ne crea una nuova già collegata.
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { useNavigaDocumento } from "@/lib/orders/documentoPopup";
import { ChevronDown, FileQuestion, Plus } from "lucide-react";
import { NuovaRichiestaDialog } from "@/components/rdo/NuovaRichiestaDialog";
import { MiglioreOfferta } from "@/components/acquisti/MiglioreOfferta";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/usePermissions";
import { useSupplierRfqs, type SupplierRfq } from "@/hooks/useSupplierRfqs";
import { RDO_STATUS_COLORS, RDO_STATUS_LABELS } from "@/lib/rdoStatus";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ContatoriFiltro } from "./ContatoriFiltro";
import { CELLA_VUOTA, RiquadroCommessa, TabellaCommessa, type ColonnaTabella } from "./TabellaCommessa";

const dataIt = (iso?: string | null) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "");

export function OrderRichiesteOfferta({ orderId, orderCode, commesse }: {
  orderId: string;
  orderCode?: string | null;
  commesse?: readonly { id: string; codice: string | null; nome: string }[];
}) {
  const t = useT();
  const perm = usePermissions();
  const naviga = useNavigaDocumento();
  const { rfqs, contatori, isLoading, isError } = useSupplierRfqs(commesse ? commesse.map(c => c.id) : [orderId]);
  const [nuova, setNuova] = useState(false);
  const [filtro, setFiltro] = useState<string | null>(null);
  const puoCreare = !perm.solaLettura && (perm.canManagePurchasing || perm.canEditOrders || perm.isAdmin);
  const commessePerId = commesse && new Map(commesse.map(c => [c.id, c]));
  const dellaCommessa = rfqs.filter(r => commessePerId ? !!r.order_id && commessePerId.has(r.order_id) : r.order_id === orderId);

  const aperte = ["bozza", "inviata", "in_valutazione"];
  const filtri: Record<string, (r: SupplierRfq) => boolean> = {
    aperte: (r) => aperte.includes(r.status),
    attesa: (r) => (contatori[r.id]?.inAttesa ?? 0) > 0,
    offerte: (r) => aperte.includes(r.status) && (contatori[r.id]?.risposte ?? 0) > 0,
    aggiudicate: (r) => r.status === "aggiudicata",
  };
  const conta = (chiave: string) => dellaCommessa.filter(filtri[chiave]).length;
  const visibili = filtro && filtri[filtro] && conta(filtro) > 0 ? dellaCommessa.filter(filtri[filtro]) : dellaCommessa;
  // «2 fornitori» e «2 offerte» non si spezzano, ma a tabella stretta vanno uno sotto l'altro.
  const insieme = (testo: string) => testo.replace(/ /g, "\u00a0");
  const colonne: ColonnaTabella<SupplierRfq>[] = [
    { titolo: t("Numero"), principale: true, cella: (r) => <Link to={`/azienda/richieste-offerta/${r.id}`} className="font-medium underline-offset-2 hover:underline">{r.rfq_number}</Link> },
    ...(commessePerId ? [{ titolo: t("Commessa"), cella: (r: SupplierRfq) => {
      const c = commessePerId.get(r.order_id ?? "");
      return c ? <span title={c.nome}>{c.codice ?? c.nome}</span> : "—";
    } }] : []),
    { titolo: t("Data"), cella: (r) => <span className="whitespace-nowrap">{dataIt(r.created_at)}</span> },
    { titolo: t("Cosa serve"), cella: (r) => <Link to={`/azienda/richieste-offerta/${r.id}`} className="commessa-nome-lungo underline-offset-2 hover:underline">{r.titolo}</Link> },
    { titolo: t("Fornitori"), cella: (r) => {
      const c = contatori[r.id];
      return c ? <div className="whitespace-normal text-xs text-muted-foreground"><p>{`${insieme(t(c.invitati === 1 ? "{n} fornitore" : "{n} fornitori", { n: c.invitati }))} · ${insieme(t(c.risposte === 1 ? "{n} offerta" : "{n} offerte", { n: c.risposte }))}`}</p>{c.inAttesa > 0 && <p className="whitespace-nowrap">{t("{n} in attesa", { n: c.inAttesa })}</p>}</div> : <span className="text-muted-foreground">—</span>;
    } },
    { titolo: t("Stato"), cella: (r) => (
      <Link to={`/azienda/richieste-offerta/${r.id}`} title={t("Apri per gestirla")} aria-label={t("Gestisci la richiesta {numero}", { numero: r.rfq_number })}>
        <Badge className={cn("whitespace-nowrap border-0 text-xs", RDO_STATUS_COLORS[r.status])}>{RDO_STATUS_LABELS[r.status] ? t(RDO_STATUS_LABELS[r.status]) : r.status}<ChevronDown className="ml-1 h-3 w-3" aria-hidden="true" /></Badge>
      </Link>
    ) },
    { titolo: t("Risposta entro"), soloSePiena: true, cella: (r) => r.scadenza_offerte && r.status !== "aggiudicata" ? <span className="whitespace-nowrap">{dataIt(r.scadenza_offerte)}</span> : CELLA_VUOTA },
    ...(perm.canViewCosts ? [{ titolo: t("Migliore offerta"), destra: true, cella: (r: SupplierRfq) => <MiglioreOfferta richiesta={r} contatori={contatori[r.id]} /> }] : []),
    { titolo: t("Azioni"), destra: true, senzaEtichetta: true, cella: (r) => r.purchase_order_id ? <Link to={`/azienda/ordini-acquisto/${r.purchase_order_id}`} className="whitespace-nowrap text-xs underline underline-offset-2">{t("Vedi l’ordine")}</Link> : null },
  ];

  return (
    <>
      <RiquadroCommessa vista
        icona={<FileQuestion aria-hidden="true" />}
        titolo={t("Richieste d’offerta")} conteggio={dellaCommessa.length}
        azioni={puoCreare ? <Button size="sm" onClick={() => setNuova(true)}><Plus className="h-4 w-4" />{commesse ? t("Nuova richiesta sulla generale") : t("Nuova richiesta")}</Button> : undefined}
        numeri={dellaCommessa.length > 0 ? (
          <ContatoriFiltro etichetta={t("Richieste per stato")} tutti={t("Tutte")} totale={dellaCommessa.length} attivo={filtro} onScegli={setFiltro} voci={[
            { chiave: "aperte", etichetta: t("Aperte"), valore: conta("aperte") },
            { chiave: "attesa", etichetta: t("In attesa di risposta"), valore: conta("attesa"), avviso: true },
            { chiave: "offerte", etichetta: t("Con offerte"), valore: conta("offerte") },
            { chiave: "aggiudicate", etichetta: t("Aggiudicate"), valore: conta("aggiudicate") },
          ]} />
        ) : undefined}
      >
        {isLoading ? (
          <p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
        ) : isError ? (
          <p role="alert" className="text-sm">{t("Non riesco a leggere le richieste d’offerta.")}</p>
        ) : dellaCommessa.length === 0 ? (
          <p className="commessa-empty text-sm text-muted-foreground">{commesse ? t("Nessuna richiesta d’offerta sull’operazione.") : t("Nessuna richiesta d’offerta per questa commessa.")}</p>
        ) : (
          <TabellaCommessa etichetta={t("Richieste d’offerta")} colonne={colonne} righe={visibili} chiave={(r) => r.id}
            onRiga={(r) => naviga(`/azienda/richieste-offerta/${r.id}`)} />
        )}
      </RiquadroCommessa>
      {nuova && <NuovaRichiestaDialog orderId={orderId} orderCode={orderCode} onChiudi={() => setNuova(false)} />}
    </>
  );
}
