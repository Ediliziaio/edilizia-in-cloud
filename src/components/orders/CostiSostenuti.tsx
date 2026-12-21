import { Fragment, lazy, Suspense, useState } from "react";
import { useSaldiVoce, type SaldoRicevuta } from "@/hooks/useSaldiRicevute";
import { conflittoPagamento, etichettaPagamento } from "@/lib/fatturazione/saldoDocumento";
import type { DocumentoCosto } from "@/hooks/useDocumentiCostoCommessa";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useCostiMaterialiFasi } from "@/hooks/useCostiMaterialiFasi";
import { useDocumentiCostoCommessa } from "@/hooks/useDocumentiCostoCommessa";
import type { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { useVociCantiereAzienda } from "@/hooks/useVociCantiereAzienda";
import { documentiDb as db } from "@/lib/ddt/documentiPersistenti";
import { formatCurrency as euro } from "@/lib/formatters";
import { readAllOrderRows } from "@/lib/orders/listScope";
import type { VoceConto } from "@/lib/orders/contoEconomicoCommessa";
import {
  registrazioniVoce,
  righeAcquisti,
  righeSquadre,
  sommaRighe,
  type OrdineCosto,
  type Prodotto,
  type RigaCosto,
} from "@/lib/orders/righeCostoVoce";

const Riepilogo = lazy(() =>
  import("@/components/fatturazione/RiepilogoFatturaRicevuta").then((m) => ({
    default: m.RiepilogoFatturaRicevuta,
  })),
);

type Props = {
  fatturazione: boolean;
  orderId: string;
  voce: VoceConto;
  totale: number;
  fonti: ReturnType<typeof useCostoPrevistoCommessa>["fonti"];
  ordini: OrdineCosto[];
  squadre: number;
  sal: number;
  link: boolean;
};

export function CostiSostenuti({ orderId, voce, totale, fonti, ordini, squadre, sal, link, fatturazione }: Props) {
  const { effectiveCompany, user } = useAuth();
  const azienda = effectiveCompany?.id;
  const documenti = useDocumentiCostoCommessa(orderId, true);
  const mappa = useVociCantiereAzienda();
  const materiali = voce === "materiali";
  const consumi = useCostiMaterialiFasi(orderId, materiali);
  const prodotti = useQuery({
    queryKey: ["commessa-impegni-acquisti", azienda, orderId, "prodotti", user?.id],
    enabled: !!azienda && materiali && ordini.length > 0,
    staleTime: 60000,
    queryFn: async () => {
      const elenco = await readAllOrderRows<Prodotto & { purchase_order_id: string }>((da, a) =>
        db
          .from("purchase_order_items")
          .select(
            "purchase_order_id,description,order_item_id,quantity,unit_of_measure,unit_price,line_total,price_pending,purchase_orders!inner(order_id,status)",
          )
          .eq("company_id", azienda)
          .eq("purchase_orders.order_id", orderId)
          .in("purchase_orders.status", ["inviato", "confermato", "parziale", "ricevuto"])
          .order("purchase_order_id")
          .order("sort_order")
          .order("id")
          .range(da, a),
      );
      const indice = new Map<string, Prodotto[]>();
      for (const r of elenco) {
        const lista = indice.get(r.purchase_order_id) ?? [];
        lista.push(r);
        indice.set(r.purchase_order_id, lista);
      }
      return indice;
    },
  });
  const errore = [documenti, mappa, ...(materiali ? [consumi, prodotti] : [])].filter((q) => q.isError);
  if (errore.length)
    return (
      <button type="button" className="text-primary" onClick={() => errore.forEach((q) => void q.refetch())}>
        Dettaglio costi non disponibile · Riprova
      </button>
    );
  if (!documenti.data || mappa.isLoading || (materiali && (!consumi.data || prodotti.isLoading)))
    return <span role="status">Lettura costi…</span>;
  const d = documenti.data;
  const righe = registrazioniVoce(voce, orderId, d, mappa.mappa);
  if (materiali && consumi.data)
    righe.push(
      ...righeAcquisti(
        ordini.map((o) => ({ ...o, prodotti: prodotti.data?.get(o.id) })),
        fonti.materials,
        consumi.data,
        d.costi,
        d.fatture,
      ),
    );
  if (voce === "subappalti") {
    righe.push(...righeSquadre(fonti.allAssignments, d, squadre));
    if (Math.round(sal * 100))
      righe.push({
        soggetto: "SAL da fatturare",
        voce: "Maturato residuo",
        documento: "SAL approvati",
        cent: Math.round(sal * 100),
      });
  }
  return (
    <CostiConSaldi
      righe={righe}
      totale={totale}
      fonti={fonti}
      link={link}
      ditte={voce === "subappalti"}
      azienda={fatturazione ? azienda : undefined}
      utente={user?.id}
    />
  );
}

function CostiConSaldi({
  righe,
  totale,
  fonti,
  link,
  ditte,
  azienda,
  utente,
}: Pick<Props, "totale" | "fonti" | "link"> & {
  righe: RigaCosto[];
  ditte: boolean;
  azienda?: string;
  utente?: string;
}) {
  const [aperta, apri] = useState<string | null>(null);
  const ids = azienda && utente ? righe.flatMap((r) => r.fatture?.map((f) => f.id) ?? []) : [];
  const saldi = useSaldiVoce(azienda, utente, ids);
  return (
    <>
      <ElencoCosti
        righe={righe}
        totale={totale}
        fasi={new Map(fonti.phases.map((p) => [p.id, p.name]))}
        link={link}
        ditte={ditte}
        apri={azienda && utente ? apri : undefined}
        saldi={saldi.isError ? undefined : saldi.data}
        caricamento={saldi.isLoading}
      />
      {saldi.isError && ids.length > 0 && (
        <button type="button" className="text-primary" onClick={() => void saldi.refetch()}>
          Saldi non disponibili · Riprova
        </button>
      )}
      {aperta && ids.includes(aperta) && (
        <Suspense fallback={<p role="status">Apertura fattura…</p>}>
          <Riepilogo
            fatturaId={aperta}
            companyId={azienda}
            onClose={() => {
              apri(null);
              void saldi.refetch();
            }}
          />
        </Suspense>
      )}
    </>
  );
}

const importo = (n: number | null | undefined) =>
  n != null && Number.isFinite(Number(n)) ? euro(Number(n)) : "—";

function SaldoFattura({ f, saldo }: { f: DocumentoCosto; saldo?: SaldoRicevuta }) {
  const certo = saldo && !conflittoPagamento(saldo) && !saldo.stornata;
  return (
    <div className="space-y-2 whitespace-normal bg-muted/40 p-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <strong>
          {f.numero || "Documento"} {f.data && "· " + f.data.slice(0, 10).split("-").reverse().join("/")}
        </strong>
        <span>Imponibile {importo(f.imponibile)}</span>
        <span className="font-semibold">Quota commessa {importo(f.quota)}</span>
      </div>
      <dl className="grid gap-3 tabular-nums sm:grid-cols-4">
        {[
          ["Totale documento", f.totale],
          ["Dovuto", saldo?.dovuto],
          ["Pagato", certo ? saldo.pagato : null],
          ["Da pagare", certo ? saldo.residuo : null],
        ].map(([label, n]) => (
          <div key={String(label)}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-semibold">{importo(n as number | null)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-muted-foreground">
        Pagamenti dell’intero documento, IVA compresa ove dovuta. Il costo della voce comprende solo la sua quota
        netta.
      </p>
    </div>
  );
}

export function ElencoCosti({
  righe,
  totale,
  fasi,
  link,
  ditte,
  apri,
  saldi,
  caricamento,
}: {
  apri?: (id: string) => void;
  saldi?: Map<string, SaldoRicevuta>;
  caricamento?: boolean;
  righe: RigaCosto[];
  totale: number;
  fasi: Map<string, string>;
  link: boolean;
  ditte: boolean;
}) {
  const [selezione, seleziona] = useState<{ riga: string; id: string } | null>(null);
  const documenti = !!apri && righe.some((r) => r.fatture?.length);
  const gruppi = new Map<string, RigaCosto[]>();
  for (const r of righe) {
    const chiave = r.soggettoId || r.soggetto;
    const lista = gruppi.get(chiave) ?? [];
    lista.push(r);
    gruppi.set(chiave, lista);
  }
  const somma = sommaRighe(righe);
  const residuo = Math.round(totale * 100) - somma;
  const prezzi = righe.some((r) => r.quantita != null || r.prezzo != null);
  const conti = righe.some((r) => r.conto && r.conto !== "Acquisti");
  const singole = [...gruppi.values()].every((g) => g.length === 1);
  const soloSquadre = singole && ditte && righe.every((r) => r.voce === "Squadra esterna");
  const colspan = 3 + Number(documenti) + Number(singole && !soloSquadre) + (prezzi ? 2 : 0) + Number(conti);
  const titolo = ditte ? "Costi per ditta e fase" : "Costi per fornitore e fase";
  if (!righe.length && !residuo) return <p className="text-muted-foreground">Nessun costo registrato ad oggi.</p>;
  return (
    <div className="space-y-1.5 text-xs">
      {!!righe.length && (
        <div
          role="region"
          aria-label={titolo}
          tabIndex={0}
          className="max-h-96 overflow-auto rounded-md border bg-background"
        >
          <table className="w-full whitespace-nowrap text-left text-xs tabular-nums [&_td]:px-2 [&_th]:px-2 [&_td]:py-2 [&_th]:py-2">
            <caption className="sr-only">{titolo}</caption>
            <thead className="sticky top-0 z-10 bg-muted text-muted-foreground">
              <tr>
                {singole ? (
                  <>
                    <th scope="col">{ditte ? "Ditta" : "Fornitore"}</th>
                    {!soloSquadre && <th scope="col">Voce</th>}
                  </>
                ) : (
                  <th scope="col">{ditte ? "Ditta / Lavorazione" : "Fornitore / Voce"}</th>
                )}
                <th scope="col">Fase</th>
                <th scope="col">{documenti ? "Fattura / rif." : "Riferimento"}</th>
                {documenti && <th scope="col">Pagamento</th>}
                {conti && <th scope="col">Conto di costo</th>}
                {prezzi && (
                  <>
                    <th scope="col" className="text-right">
                      Quantità
                    </th>
                    <th scope="col" className="text-right">
                      {righe.every((r) => r.prezzo == null || (r.ordine && r.riferimento))
                        ? "Prezzo unit. ODA"
                        : "Prezzo unit."}
                    </th>
                  </>
                )}
                <th scope="col" className="sticky right-0 bg-muted text-right">
                  Costo ad oggi
                </th>
              </tr>
            </thead>
            {[...gruppi].map(([key, lista]) => (
              <tbody key={key}>
                {!singole && (
                  <tr className="border-y bg-blue-50/60 font-semibold dark:bg-muted">
                    <th scope="rowgroup" colSpan={colspan}>
                      {lista[0].soggetto}
                    </th>
                    <td className="sticky right-0 bg-blue-50 text-right dark:bg-muted">
                      {euro(sommaRighe(lista) / 100)}
                    </td>
                  </tr>
                )}
                {lista.map((r, i) => {
                  const ref = JSON.stringify([key, i]);
                  const fatture = apri ? (r.fatture ?? []) : [];
                  const scelta = selezione?.riga === ref && fatture.find((f) => f.id === selezione.id);
                  return (
                    <Fragment key={ref}>
                      <tr className="border-b last:border-0">
                        {singole && (
                          <th scope="row" className="font-medium">
                            {r.soggetto}
                          </th>
                        )}
                        {!soloSquadre && <td>{r.voce}</td>}
                        <td>
                          {r.fase ? (
                            (fasi.get(r.fase) ?? "Fase non disponibile")
                          ) : (
                            <span className="text-muted-foreground">Senza fase</span>
                          )}
                        </td>
                        <td>
                          {fatture.map((f) => (
                            <div key={f.id}>
                              <button
                                type="button"
                                aria-haspopup="dialog"
                                className="text-primary hover:underline"
                                onClick={() => apri?.(f.id)}
                              >
                                {f.tipo === "TD04" || f.tipo === "passive_credit_note" ? "NC" : "FT"}{" "}
                                {f.numero || f.data || "Apri"}
                              </button>
                            </div>
                          ))}
                          {fatture.length > 0 && r.ordine && (
                            <span className="mr-1 text-muted-foreground">Ordine</span>
                          )}
                          {link && r.ordine ? (
                            <Link
                              className="text-primary hover:underline"
                              to={"/azienda/ordini-acquisto/" + r.ordine}
                            >
                              {r.documento}
                            </Link>
                          ) : (
                            (!fatture.length || r.ordine) && r.documento
                          )}
                        </td>
                        {documenti && (
                          <td>
                            {!fatture.length
                              ? r.ordine && !r.voce.startsWith("Reso ·")
                                ? "FT da verificare"
                                : "—"
                              : fatture.map((f) => {
                                  const stato = caricamento ? "Verifica…" : etichettaPagamento(saldi?.get(f.id));
                                  const aperto = !!scelta && scelta.id === f.id;
                                  return (
                                    <button
                                      type="button"
                                      key={f.id}
                                      aria-expanded={aperto}
                                      aria-label={stato + " · " + (f.numero || "fattura")}
                                      className={
                                        "block rounded-md px-2 py-0.5 font-medium " +
                                        (stato === "Pagata"
                                          ? "bg-emerald-50 text-emerald-800"
                                          : stato === "Parziale"
                                            ? "bg-amber-50 text-amber-900"
                                            : "bg-muted text-foreground")
                                      }
                                      onClick={() => seleziona(aperto ? null : { riga: ref, id: f.id })}
                                    >
                                      {stato} {aperto ? "⌃" : "⌄"}
                                    </button>
                                  );
                                })}
                          </td>
                        )}
                        {conti && <td>{r.conto || "—"}</td>}
                        {prezzi && (
                          <>
                            <td className="text-right">
                              {r.quantita == null
                                ? "—"
                                : Number(r.quantita).toLocaleString("it-IT", { maximumFractionDigits: 4 }) +
                                  " " +
                                  (r.unita || "")}
                            </td>
                            <td className="text-right">
                              {r.prezzo != null && r.riferimento && r.ordine && documenti && (
                                <span className="mr-1 text-[11px] text-muted-foreground">ODA</span>
                              )}
                              {r.prezzo == null ? "—" : euro(r.prezzo)}
                            </td>
                          </>
                        )}
                        <td className="sticky right-0 bg-background text-right font-medium">
                          {r.registrazioni && (
                            <span className="mr-2 text-[11px] font-normal text-muted-foreground max-lg:sr-only">
                              {r.registrazioni.length <= 3
                                ? r.registrazioni
                                    .map((n) => n.toLocaleString("it-IT", { maximumFractionDigits: 2 }))
                                    .join(" + ") + " ="
                                : r.registrazioni.length + " registrazioni"}
                            </span>
                          )}
                          {r.cent == null ? "—" : euro(r.cent / 100)}
                        </td>
                      </tr>
                      {scelta && (
                        <tr>
                          <td colSpan={colspan + 1}>
                            <SaldoFattura f={scelta} saldo={saldi?.get(scelta.id)} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            ))}
            {gruppi.size > 1 && (
              <tfoot className="border-t bg-muted font-semibold">
                <tr>
                  <th scope="row" colSpan={colspan}>
                    Totale righe
                  </th>
                  <td className="sticky right-0 bg-muted text-right">{euro(somma / 100)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      {apri && !documenti && righe.some((r) => r.ordine) && (
        <p className="text-amber-800">
          Nessuna fattura identificata per questi acquisti. Gli ordini sono riferimenti, gli importi derivano dai
          costi registrati.
        </p>
      )}
      {documenti && (
        <p className="text-muted-foreground">
          Apri lo stato di pagamento per vedere la quota della commessa e il saldo dell’intera fattura.
        </p>
      )}
      {prezzi && righe.some((r) => r.riferimento) && (
        <p className="text-muted-foreground">
          Quantità e prezzi da ordine o tariffa. Il costo ad oggi considera gli importi registrati, al netto dei
          resi.
        </p>
      )}
      {righe.some((r) => r.cent == null) && (
        <p>Le righe senza importo descrivono i prodotti. Il costo è riportato nelle registrazioni dell’ordine.</p>
      )}
      {!!residuo && (
        <p role="alert" className="text-amber-800">
          Dettaglio parziale · differenza rispetto al costo ad oggi {euro(residuo / 100)} da verificare.
        </p>
      )}
    </div>
  );
}
