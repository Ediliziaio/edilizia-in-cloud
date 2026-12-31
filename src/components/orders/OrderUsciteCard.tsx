/**
 * OrderUsciteCard — uscite di magazzino registrate per una commessa.
 *
 * Mostra le uscite (warehouse_uscite con order_id = questa commessa) con stato registrata / DDT creato.
 * Da qui si registra un'uscita già intestata a questa commessa e se ne crea il DDT, con la stessa finestra
 * del Magazzino: prima il DDT partiva senza chiedere colli, porto e causale (23/12/2026).
 */
import { lazy, Suspense, useState } from "react";
import { ArrowUpFromLine, FileText, ExternalLink, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RiquadroCommessa, StatoPill, TabellaCommessa, type ColonnaTabella, type TonoStato } from "@/components/orders/TabellaCommessa";
import { usePermissions } from "@/hooks/usePermissions";
import { formatCurrency } from "@/lib/formatters";
import { uscitaPerDdt, type UscitaPerDdt } from "@/lib/magazzino/usciteDdt";
import { useNavigaDocumento } from "@/lib/orders/documentoPopup";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { useCostiUsciteByOrder, useUsciteByOrder, valoreUscita, type UscitaRow } from "@/hooks/warehouse/useWarehouseUscita";

const UscitaCommessaDialog = lazy(() => import("@/components/warehouse/UscitaCommessaDialog"));
const CreaDdtDaUscitaDialog = lazy(() => import("@/components/warehouse/CreaDdtDaUscitaDialog").then((m) => ({ default: m.CreaDdtDaUscitaDialog })));

type RigaUscita = UscitaRow["righe"][number] & { i: number };

const STATO: Record<UscitaRow["stato"], { label: string; tono: TonoStato }> = {
  registrata: { label: "Registrata", tono: "ambra" },
  ddt_creato: { label: "Bolla creata", tono: "verde" },
  annullata: { label: "Annullata", tono: "grigio" },
};

/**
 * `canViewCosts` decide se mostrare il valore delle uscite (costo del
 * magazzino). Senza, la card mostra numeri, date, articoli e DDT.
 */
export function OrderUsciteCard({ orderId, canViewCosts = false }: { orderId: string; canViewCosts?: boolean }) {
  const t = useT();
  const naviga = useNavigaDocumento();
  const permessi = usePermissions();
  // Stessa regola del Magazzino: registra chi può modificarlo.
  const puoRegistrare = !permessi.isLoading && !permessi.solaLettura && permessi.canViewWarehouse && permessi.canEditWarehouse;
  // Il documento invece lo fa anche chi segue commesse o fatture: è la regola di `create_ddt_from_uscita`.
  const puoCreareDdt = !permessi.isLoading && !permessi.solaLettura
    && (permessi.canEditWarehouse || permessi.canEditOrders || permessi.canViewBilling);
  const { data: uscite = [], isLoading, isError, refetch, isFetching } = useUsciteByOrder(orderId);
  const costi = useCostiUsciteByOrder(orderId, canViewCosts);
  // Il costo vero sta sul movimento; le righe valgono solo per le uscite registrate prima.
  const costoDi = (u: UscitaRow) => costi.data?.get(u.id) || valoreUscita(u.righe);
  const [dettaglio, setDettaglio] = useState<UscitaRow | null>(null);
  const [nuova, setNuova] = useState(false);
  const [perDdt, setPerDdt] = useState<UscitaPerDdt | null>(null);
  const valoreTotale = uscite
    .filter((uscita) => uscita.stato !== "annullata")
    .reduce((totale, uscita) => totale + costoDi(uscita), 0);

  const colonne: ColonnaTabella<UscitaRow>[] = [
    { titolo: t("Uscita"), principale: true, cella: (u) => (
      <div className="min-w-0">
        <span className="text-sm font-medium">{u.numero}</span>
        {u.vettore && u.vettore.tipo !== "mittente" && (
          <span className="mt-0.5 flex items-center gap-1 text-xs font-normal text-muted-foreground">
            <Truck className="h-3 w-3" aria-hidden /> {"ragione_sociale" in u.vettore ? u.vettore.ragione_sociale : t("vettore")}
          </span>
        )}
        {u.note && <p className="commessa-troncato mt-0.5 text-xs font-normal text-muted-foreground" title={u.note}>{u.note}</p>}
      </div>
    ) },
    { titolo: t("Data"), cella: (u) => new Date(u.data).toLocaleDateString(intlCampo()) },
    { titolo: t("Articoli"), cella: (u) => {
      const n = Array.isArray(u.righe) ? u.righe.length : 0;
      return (
        <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={() => setDettaglio(u)}>
          {t(n === 1 ? "{n} articolo" : "{n} articoli", { n })}
        </button>
      );
    } },
    ...(canViewCosts ? [{ titolo: t("Valore"), destra: true, cella: (u: UscitaRow) => {
      const valore = costoDi(u);
      return valore > 0 ? formatCurrency(valore) : "—";
    } }] : []),
    { titolo: t("Stato"), cella: (u) => <StatoPill tono={STATO[u.stato].tono}>{t(STATO[u.stato].label)}</StatoPill> },
    { titolo: t("Azione"), intestazione: <span className="sr-only">{t("Azione")}</span>, destra: true, cella: (u) => (
      u.stato === "registrata" ? (puoCreareDdt ? (
        <Button size="sm" variant="outline" className="commessa-azione h-8" onClick={() => setPerDdt(uscitaPerDdt(u))}>
          <FileText className="h-3.5 w-3.5" aria-hidden />{t("Crea bolla")}
        </Button>
      ) : null) : u.documento_id ? (
        <Button size="sm" variant="outline" className="commessa-azione h-8" onClick={() => naviga(`/azienda/documenti/${u.documento_id}`)}>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />{t("Apri bolla")}
        </Button>
      ) : null
    ) },
  ];

  // Riquadro sempre presente: anche vuoto si registra da qui. Da telefono solo se ci sono uscite.
  const vuota = !isLoading && !isError && uscite.length === 0;
  return (
    <div className={vuota ? "max-sm:hidden" : undefined}>
      <RiquadroCommessa icona={<ArrowUpFromLine aria-hidden />} titolo={t("Uscite di magazzino")}
        conteggio={uscite.length} riassunto={canViewCosts && valoreTotale > 0 ? formatCurrency(valoreTotale) : undefined}
        azioni={puoRegistrare ? <Button size="sm" onClick={() => setNuova(true)}><ArrowUpFromLine className="h-4 w-4" aria-hidden />{t("Uscita merce")}</Button> : undefined}>
        {isLoading ? (
          <div className="py-6 text-center text-sm text-muted-foreground">{t("Caricamento…")}</div>
        ) : isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">{t("Impossibile caricare le uscite di magazzino.")}<Button size="sm" variant="outline" disabled={isFetching} onClick={() => refetch()}>{t("Riprova")}</Button></div>
        ) : uscite.length === 0 ? (
          <p className="commessa-empty text-sm text-muted-foreground">{t("Nessuna uscita registrata per questo cantiere.")}</p>
        ) : (
          <TabellaCommessa etichetta={t("Uscite di magazzino")} colonne={colonne} righe={uscite} chiave={(u) => u.id} />
        )}
      </RiquadroCommessa>
      <Dialog open={!!dettaglio} onOpenChange={(aperto) => { if (!aperto) setDettaglio(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t("Uscita {numero}", { numero: dettaglio?.numero ?? "" })}</DialogTitle>
            <DialogDescription>{t("Cosa è uscito dal magazzino per questa commessa.")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-[60vh] overflow-y-auto">
            <TabellaCommessa<RigaUscita> etichetta={t("Articoli dell'uscita")} chiave={(r) => `${r.i}`}
              righe={(dettaglio?.righe ?? []).map((riga, i) => ({ ...riga, i }))}
              colonne={[
                { titolo: t("Articolo"), principale: true, cella: (r) => r.descrizione },
                { titolo: t("Quantità"), destra: true, cella: (r) => `${Number(r.quantita ?? 0).toLocaleString(intlCampo(), { maximumFractionDigits: 3, useGrouping: true })}${r.unita_misura ? ` ${r.unita_misura}` : ""}` },
                ...(canViewCosts && valoreUscita(dettaglio?.righe) > 0 ? [{ titolo: t("Valore"), destra: true, cella: (r: RigaUscita) => valoreUscita([r]) > 0 ? formatCurrency(valoreUscita([r])) : "—" }] : []),
              ]} />
          </div>
        </DialogContent>
      </Dialog>
      <Suspense fallback={null}>
        {nuova && <UscitaCommessaDialog orderId={orderId} onClose={() => setNuova(false)} />}
        {perDdt && <CreaDdtDaUscitaDialog uscita={perDdt} onOpenChange={(aperto) => { if (!aperto) setPerDdt(null); }} />}
      </Suspense>
    </div>
  );
}
