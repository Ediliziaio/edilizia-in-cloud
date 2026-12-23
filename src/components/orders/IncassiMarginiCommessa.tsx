import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, WalletCards } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCommercialiCommessa, type OrderSalesperson } from "@/hooks/useCommercialiCommessa";
import { useRitenuteBonificiCommessa } from "@/hooks/useRitenuteBonifici";
import { useRitenuteGaranzia } from "@/hooks/useRitenuteGaranzia";
import { useRitenuteClienteCommessa } from "@/components/ritenute/RitenuteClienteCommessa";
import { calculateStoredCommissionNet } from "@/lib/commissions";
import { formatCurrency } from "@/lib/formatters";
import { isDocumentoEmesso, isNotaCredito, isTipoVendita } from "@/lib/fatturazione/registroVendite";
import { saldiIvaCommessa, type saldoIva } from "@/lib/orders/ivaCommessa";
import { quadraturaCassaCommessa, riepilogoBonificiCommessa } from "@/lib/orders/quadraturaCassaCommessa";
import type { FatturaCommessa } from "@/lib/orders/fattureCommessa";
import type { OrderDetailSection } from "@/lib/orders/detailNavigation";
import type { Installment } from "@/lib/orderUtils";
import { IvaCommessa, useIvaCommessa } from "./IvaCommessa";
import { RitenuteTab } from "@/components/ritenute/RitenuteTab";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Traduci = ReturnType<typeof useT>;
type Dettaglio = "section-iva-commessa" | "section-ritenute";

/** Il dettaglio chiesto dal link (#section-iva-commessa, #section-ritenute), se ce n'è uno. */
function useDettaglioDalLink(): Dettaglio | null {
  const { hash, search } = useLocation();
  const sezione = hash.slice(1) || new URLSearchParams(search).get("section");
  return sezione === "section-iva-commessa" || sezione === "section-ritenute" ? sezione : null;
}

/**
 * IVA e ritenute per chi non vede il riquadro completo (gli mancano gli importi o i costi, oppure i
 * totali degli incassi sono da verificare). Le ritenute si gestiscono comunque da qui.
 */
export function IvaRitenuteCommessa({ orderId, conIva }: { orderId: string; conIva: boolean }) {
  const dalLink = useDettaglioDalLink();
  return <div className="space-y-2">
    {conIva && <div id="section-iva-commessa" className="scroll-mt-24">
      <IvaCommessa orderId={orderId} compatta aperta={dalLink === "section-iva-commessa"} />
    </div>}
    <div id="section-ritenute" className="scroll-mt-24">
      <RitenuteTab orderId={orderId} aperta={dalLink === "section-ritenute"} />
    </div>
  </div>;
}

interface Props {
  orderId: string;
  rate: Installment[];
  documenti: FatturaCommessa[];
  statoIncassi: "pronto" | "in_caricamento" | "errore";
  residuoContratto: number;
  incassato: number;
  conCommerciali: boolean;
  conRitenuteBancarie: boolean;
  apriRegistroBancario: boolean;
  vaiA: (section: OrderDetailSection) => void;
}

function Importo({ voce, children }: { voce: string; children: ReactNode }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-sm">
    <dt className="text-muted-foreground">{voce}</dt>
    <dd className="font-medium tabular-nums">{children}</dd>
  </div>;
}

function testoSaldo(saldo: ReturnType<typeof saldoIva>, t: Traduci) {
  if (saldo.verso === "pari") return t("In pari");
  return saldo.verso === "credito"
    ? t("{importo} a credito", { importo: formatCurrency(saldo.importo) })
    : t("{importo} da versare", { importo: formatCurrency(saldo.importo) });
}

export function IncassiMarginiCommessa({
  orderId, rate, documenti, statoIncassi, residuoContratto, incassato, conCommerciali, conRitenuteBancarie,
  apriRegistroBancario, vaiA,
}: Props) {
  const t = useT();
  const iva = useIvaCommessa(orderId);
  const garanzia = useRitenuteClienteCommessa(orderId);
  const subappalti = useRitenuteGaranzia(orderId);
  const commerciali = useCommercialiCommessa(conCommerciali ? orderId : undefined).data ?? [];
  const fattureNative = documenti.filter(doc => doc.origine !== "importata" && isTipoVendita(doc.tipo) &&
    !isNotaCredito(doc.tipo) && isDocumentoEmesso(doc.stato) && doc.stato !== "stornata");
  const bancarie = useRitenuteBonificiCommessa(fattureNative.map(doc => doc.id), conRitenuteBancarie && statoIncassi === "pronto");
  const ivaCommessa = !iva.isError ? iva.data : null;
  const importiGaranzia = garanzia.permissions.isAdmin && garanzia.q.isSuccess;
  const statoBonifici = !conRitenuteBancarie ? "riservato"
    : statoIncassi === "errore" || bancarie.isError ? "errore"
      : statoIncassi === "in_caricamento" || bancarie.isLoading ? "in_caricamento" : "pronto";

  return <QuadroIncassiMargini
    saldi={ivaCommessa ? saldiIvaCommessa(ivaCommessa) : null}
    aliquota={ivaCommessa?.aliquota ?? null} ivaInCaricamento={iva.isPending}
    trattenuteSal={importiGaranzia ? garanzia.trattenuteSal : 0}
    trattenuteCliente={importiGaranzia ? formatCurrency(garanzia.trattenute)
      : !garanzia.permissions.isAdmin ? t("Riservate all’amministrazione") : garanzia.q.isError ? t("Dati non disponibili") : t("Caricamento…")}
    trattenuteSubappalti={subappalti.isError ? t("Dati non disponibili")
      : subappalti.isLoading ? t("Caricamento…") : formatCurrency(subappalti.totaleRitenuto)}
    bonifici={riepilogoBonificiCommessa(fattureNative, bancarie.data ?? [])} statoBonifici={statoBonifici}
    commerciali={commerciali} apriRegistroBancario={apriRegistroBancario && conRitenuteBancarie}
    rate={rate} documenti={documenti} statoIncassi={statoIncassi}
    residuoContratto={residuoContratto} incassato={incassato} vaiA={vaiA}
    dettagli={{
      "section-iva-commessa": () => <IvaCommessa orderId={orderId} soloDettaglio />,
      "section-ritenute": () => <RitenuteTab orderId={orderId} soloDettaglio />,
    }}
  />;
}

type DatiQuadro = Omit<Props, "orderId" | "conCommerciali" | "conRitenuteBancarie"> & {
  saldi: ReturnType<typeof saldiIvaCommessa> | null;
  aliquota: number | null;
  ivaInCaricamento?: boolean;
  trattenuteSal: number;
  trattenuteCliente: string;
  trattenuteSubappalti: string;
  bonifici: ReturnType<typeof riepilogoBonificiCommessa>;
  statoBonifici: Props["statoIncassi"] | "riservato";
  commerciali: OrderSalesperson[];
  /** Il calcolo dell’IVA e la gestione delle garanzie: si aprono qui sotto, non in un’altra scheda. */
  dettagli: Record<Dettaglio, () => ReactNode>;
};

export function QuadroIncassiMargini({
  saldi, aliquota, ivaInCaricamento, trattenuteSal, trattenuteCliente, trattenuteSubappalti,
  bonifici, statoBonifici, commerciali, apriRegistroBancario, rate, documenti, statoIncassi,
  residuoContratto, incassato, vaiA, dettagli,
}: DatiQuadro) {
  const t = useT();
  const dalLink = useDettaglioDalLink();
  const [aperto, setAperto] = useState<Dettaglio | null>(dalLink);
  // Un link nuovo a pagina già aperta apre il suo dettaglio.
  const [linkSeguito, setLinkSeguito] = useState(dalLink);
  if (dalLink !== linkSeguito) { setLinkSeguito(dalLink); if (dalLink) setAperto(dalLink); }
  const comandoDettaglio = (quale: Dettaglio, testo: string) => (
    <button type="button" className={`${collegamento} inline-flex items-center gap-1`} aria-expanded={aperto === quale}
      aria-controls="dettaglio-iva-trattenute" onClick={() => setAperto(aperto === quale ? null : quale)}>
      {testo}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${aperto === quale ? "rotate-180" : ""}`} aria-hidden />
    </button>
  );
  const quadratura = quadraturaCassaCommessa(residuoContratto, rate, documenti, trattenuteSal, aliquota);
  const nomi = commerciali.map(({ salesperson }) => `${salesperson.first_name} ${salesperson.last_name}`.trim()).filter(Boolean);
  const provvigioni = commerciali.reduce((totale, riga) =>
    totale + calculateStoredCommissionNet(riga.commission_amount, riga.deduction_amount), 0);
  const collegamento = "text-xs font-medium text-primary hover:underline";

  return (
    <section aria-labelledby="titolo-iva-trattenute-cassa" className="rounded-xl border bg-background">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h3 id="titolo-iva-trattenute-cassa" className="flex items-center gap-2 text-base font-semibold">
          <WalletCards className="h-4 w-4 text-primary" aria-hidden /> {t("IVA, trattenute e cassa")}
        </h3>
        {nomi.length > 0 && <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><button type="button" className="text-left text-sm text-muted-foreground hover:text-primary"
          onClick={() => vaiA("section-provvigioni")}>
          {nomi.length === 1 ? t("Commerciale") : t("Commerciali")} <strong className="text-foreground">{nomi.join(", ")}</strong>
        </button>
          <span className="text-sm text-muted-foreground">{nomi.length === 1 ? t("Provvigione") : t("Provvigioni")} <strong className="text-foreground tabular-nums">{formatCurrency(provvigioni)}</strong></span>
        </div>}
      </header>
      <div className="grid grid-cols-1 gap-px bg-border lg:grid-cols-3">
        <div id="section-iva-commessa" className="scroll-mt-40 space-y-2 bg-background px-4 py-3">
          <h4 className="text-sm font-semibold">{t("IVA della commessa")}</h4>
          {saldi ? <dl className="space-y-1.5">
            <Importo voce={t("Ad oggi")}>{saldi.senzaFatture ? t("Nessuna fattura rilevata") : testoSaldo(saldi.oggi, t)}</Importo>
            <Importo voce={t("Stima finale")}>{testoSaldo(saldi.fine, t)}</Importo>
          </dl> : <p className="text-sm text-muted-foreground">{ivaInCaricamento ? t("Caricamento…") : t("Dati IVA non disponibili")}</p>}
          {comandoDettaglio("section-iva-commessa", t("Dettaglio IVA"))}
        </div>
        <div id="section-ritenute" className="scroll-mt-40 space-y-2 bg-background px-4 py-3">
          <h4 className="text-sm font-semibold">{t("Ritenute di garanzia")}</h4>
          <dl className="space-y-1.5">
            <Importo voce={t("Trattenute dal cliente")}>{trattenuteCliente}</Importo>
            <Importo voce={t("Da svincolare ai subappaltatori")}>{trattenuteSubappalti}</Importo>
          </dl>
          {comandoDettaglio("section-ritenute", t("Dettaglio garanzie e svincoli"))}
        </div>
        <div className="space-y-2 bg-background px-4 py-3">
          <h4 className="text-sm font-semibold">{t("Ritenuta d’acconto bancaria")}</h4>
          {statoBonifici === "riservato" ? <p className="text-sm text-muted-foreground">{t("Registro riservato all’amministrazione.")}</p>
            : statoBonifici === "errore" ? <p className="text-sm text-muted-foreground">{t("Dati dei bonifici non disponibili.")}</p>
              : statoBonifici === "in_caricamento" ? <p className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
                : bonifici.da_verificare ? <p role="alert" className="text-sm text-muted-foreground">{t("La ripartizione dei bonifici tra le commesse è da verificare. I totali bancari non sono disponibili.")}</p>
                  : bonifici.lordo === 0 ? <p className="text-sm text-muted-foreground">{t("Nessun bonifico parlante registrato.")}</p>
                  : <dl className="space-y-1.5">
                    <Importo voce={t("Bonifici lordi")}>{formatCurrency(bonifici.lordo)}</Importo>
                    <Importo voce={t("Trattenuta dalla banca")}>{formatCurrency(bonifici.ritenuta)}</Importo>
                    {bonifici.commissioni > 0 && <Importo voce={t("Commissioni bancarie")}>{formatCurrency(bonifici.commissioni)}</Importo>}
                    <Importo voce={t("Netto accreditato")}>{formatCurrency(bonifici.netto)}</Importo>
                  </dl>}
          {apriRegistroBancario && <Link className={collegamento} to="/azienda/contabilita-fiscale?vista=ritenute_bancarie">{t("Registro ritenute bancarie")}</Link>}
        </div>
      </div>
      <div id="dettaglio-iva-trattenute" className={aperto ? "border-t bg-muted/20 px-4 py-3" : undefined}>
        {aperto && <section aria-label={aperto === "section-iva-commessa" ? t("IVA della commessa") : t("Ritenute di garanzia")}>{dettagli[aperto]()}</section>}
      </div>
      <div className="space-y-2 border-t px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-semibold">{t("Quadratura del residuo")} <span className="font-normal text-muted-foreground">· {t("IVA inclusa")}</span></h4>
          <Button variant="outline" size="sm" onClick={() => vaiA("section-pagamenti")}>{t("Apri Fatture e Incassi")}</Button>
        </div>
        {statoIncassi !== "pronto" ? <p className="text-sm text-muted-foreground">{statoIncassi === "errore" ? t("Quadratura non disponibile.") : t("Caricamento incassi e rate…")}</p> : <>
          <dl className="grid grid-cols-2 gap-2 xl:grid-cols-4 [&>div]:grid [&>div]:content-start [&>div]:rounded-md [&>div]:bg-muted/35 [&>div]:px-3 [&>div]:py-2 [&_dd]:text-base [&_dd]:font-semibold [&_dt]:text-xs">
            <Importo voce={t("Incassato dal cliente")}>{formatCurrency(incassato)}</Importo>
            <Importo voce={t("Residuo contrattuale")}>{formatCurrency(residuoContratto)}</Importo>
            <Importo voce={t("Residuo delle rate registrate")}>{rate.length > 0 ? formatCurrency(quadratura.rateAperte) : t("Nessuna rata")}</Importo>
            <Importo voce={t("Differenza")}>{rate.length > 0 ? formatCurrency(quadratura.differenza) : "—"}</Importo>
          </dl>
          {rate.length > 0 && quadratura.differenza !== 0 && <p className="text-xs text-muted-foreground">
            {quadratura.coerenteConGaranzia
              ? ((aliquota ?? 0) > 0
                ? t("Lo scarto corrisponde a {importo} di garanzia dei SAL più IVA. Il residuo delle rate è già al netto di questa garanzia.", { importo: formatCurrency(trattenuteSal) })
                : t("Lo scarto corrisponde a {importo} di garanzia dei SAL. Il residuo delle rate è già al netto di questa garanzia.", { importo: formatCurrency(trattenuteSal) }))
              : t("Il residuo del contratto differisce dal piano registrato. Verifica gli importi in Fatture e Incassi.")}
          </p>}
        </>}
      </div>
    </section>
  );
}
