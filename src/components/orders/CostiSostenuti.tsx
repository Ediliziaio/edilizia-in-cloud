import { TabellaASchede } from "@/components/common/TabellaASchede";
import { controlliProspetto } from "@/lib/orders/controlliProspetto";
import { prospettoDocumenti, type Ripartizione } from "@/lib/orders/prospettoDocumenti";
import { extraDaConsegna } from "@/lib/orders/economiaFasi";
import { consumiPerArticolo } from "@/lib/distinta/consumiMateriali";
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
import { voceOrdineAcquisto, type VoceConto } from "@/lib/orders/contoEconomicoCommessa";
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
  raggruppa?: Ripartizione;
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

export function CostiSostenuti({
  raggruppa,
  orderId,
  voce,
  totale,
  fonti,
  ordini: tuttiGliOrdini,
  squadre,
  sal,
  link,
  fatturazione,
}: Props) {
  const { effectiveCompany, user } = useAuth();
  const azienda = effectiveCompany?.id;
  const documenti = useDocumentiCostoCommessa(orderId, true);
  const mappa = useVociCantiereAzienda();
  const materiali = voce === "materiali";
  const ordini = tuttiGliOrdini.filter((o) => voceOrdineAcquisto(o.suppliers?.tipo) === voce);
  const conOrdini = ordini.length > 0;
  const consumi = useCostiMaterialiFasi(orderId, materiali);
  const prodotti = useQuery({
    queryKey: ["commessa-impegni-acquisti", azienda, orderId, "prodotti", user?.id],
    enabled: !!azienda && conOrdini,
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
  const errore = [documenti, mappa, ...(materiali ? [consumi] : []), ...(conOrdini ? [prodotti] : [])].filter((q) => q.isError);
  if (errore.length)
    return (
      <button type="button" className="text-primary" onClick={() => errore.forEach((q) => void q.refetch())}>
        Dettaglio costi non disponibile · Riprova
      </button>
    );
  if (!documenti.data || mappa.isLoading || (materiali && !consumi.data) || (conOrdini && prodotti.isLoading))
    return <span role="status">Lettura costi…</span>;
  const d = documenti.data;
  const righe = registrazioniVoce(voce, orderId, d, mappa.mappa);
  if (materiali ? consumi.data : conOrdini)
    righe.push(
      ...righeAcquisti(
        ordini.map((o) => ({ ...o, prodotti: prodotti.data?.get(o.id) })),
        fonti.materials,
        // Resi e scarichi di magazzino stanno solo in Materiali.
        (materiali && consumi.data) || { acquisti: [], movimenti: [] },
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
      raggruppa={raggruppa}
      dettaglio={materiali ? (r) => <DettaglioMateriale r={r} orderId={orderId} fonti={fonti} /> : undefined}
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

type Espansione = { raggruppa?: Ripartizione; dettaglio?: (r: RigaCosto) => React.ReactNode };
function CostiConSaldi({
  raggruppa,
  dettaglio,
  righe,
  totale,
  fonti,
  link,
  ditte,
  azienda,
  utente,
}: Pick<Props, "totale" | "fonti" | "link"> &
  Espansione & {
    righe: RigaCosto[];
    ditte: boolean;
    azienda?: string;
    utente?: string;
  }) {
  const [aperta, apri] = useState<string | null>(null);
  const ids = azienda && utente ? righe.flatMap((r) => r.fatture?.map((f) => f.id) ?? []) : [];
  const saldi = useSaldiVoce(azienda, utente, ids);
  const Vista = azienda && utente ? FornitoriMateriali : ElencoCosti;
  return (
    <>
      <Vista
        raggruppa={raggruppa}
        dettaglio={dettaglio}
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
        <span>IVA {importo(f.iva)}</span>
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
  dettaglio,
  righe,
  totale,
  fasi,
  link,
  ditte,
  apri,
  saldi,
  caricamento,
}: Espansione & {
  apri?: (id: string) => void;
  saldi?: Map<string, SaldoRicevuta>;
  caricamento?: boolean;
  righe: RigaCosto[];
  totale: number;
  fasi: Map<string, string>;
  link: boolean;
  ditte: boolean;
}) {
  const [espansa, espandi] = useState<string>();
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
                  const ref = JSON.stringify([key, r.ordine, r.articoloId, r.voce, i]);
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
                        {!soloSquadre && (
                          <td>
                            {r.articoloId && dettaglio ? (
                              <button
                                type="button"
                                className="text-primary font-medium"
                                aria-expanded={espansa === ref}
                                onClick={() => espandi(espansa === ref ? undefined : ref)}
                              >
                                <span aria-hidden>{espansa === ref ? "⌄ " : "› "}</span>
                                {r.voce}
                              </button>
                            ) : (
                              r.voce
                            )}
                          </td>
                        )}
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
                                            ? "bg-orange-50 text-orange-800"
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
                      {espansa === ref && dettaglio && (
                        <tr className="bg-muted/40 border-b">
                          <td colSpan={colspan + 1}>{dettaglio(r)}</td>
                        </tr>
                      )}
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
        <p className="text-orange-800">
          Nessuna fattura identificata per questi acquisti. Gli ordini sono riferimenti, gli importi derivano dai
          costi registrati.
        </p>
      )}
      {righe.some((r) => r.cent == null) && (
        <p>Le righe senza importo descrivono i prodotti. Il costo è riportato nelle registrazioni dell’ordine.</p>
      )}
      {!!residuo && (
        <p role="alert" className="text-orange-800">
          Dettaglio parziale · differenza rispetto al costo ad oggi {euro(residuo / 100)} da verificare.
        </p>
      )}
    </div>
  );
}

type Consegna = {
  tipo: string;
  quantita: number;
  unita_misura: string;
  ddt_ricezione: { numero_ddt: string; purchase_order_id: string | null };
};

function DettaglioMateriale({ r, orderId, fonti }: Pick<Props, "orderId" | "fonti"> & { r: RigaCosto }) {
  const { effectiveCompany, user } = useAuth();
  const azienda = effectiveCompany?.id;
  const q = useCostiMaterialiFasi(orderId, true);
  const ddt = useQuery({
    queryKey: ["ddt-consegne", azienda, "articolo", orderId, r.articoloId, user?.id],
    enabled: !!azienda && !!r.articoloId,
    staleTime: 60000,
    queryFn: () =>
      readAllOrderRows<Consegna>((da, a) =>
        db
          .from("ddt_consegne")
          .select("tipo,quantita,unita_misura,ddt_ricezione!inner(numero_ddt,purchase_order_id)")
          .eq("company_id", azienda)
          .eq("order_id", orderId)
          .eq("order_item_id", r.articoloId)
          .eq("destinazione", "cantiere")
          .in("tipo", ["ingresso", "reso"])
          .order("id")
          .range(da, a),
      ),
  });
  const a = fonti.materials.find((m) => m.id === r.articoloId);
  if (!a || !q.data) return <span>Dettaglio articolo non disponibile</span>;
  const posa = consumiPerArticolo(
    q.data.rapportini,
    new Map([[a.id, { unita: a.unita_misura, stock: a.stock_item_id }]]),
  ).get(a.id);
  const lotti = new Map<string, { nome: string; uscite: number; resi: number }>();
  for (const m of q.data.movimenti) {
    if (m.order_item_id !== a.id || (m.movement_type !== "scarico" && !m.rientro_commessa)) continue;
    const id = JSON.stringify([m.stock_item_id, m.lot_number]);
    const l = lotti.get(id) ?? { nome: m.lot_number || "Senza lotto", uscite: 0, resi: 0 };
    if (m.movement_type === "scarico") l.uscite += m.quantity;
    else if (m.notes?.startsWith("Divisione tra le fasi:")) l.uscite -= m.quantity;
    else l.resi += m.quantity;
    lotti.set(id, l);
  }
  const qty = (n: number, u?: string | null) =>
    Number(n).toLocaleString("it-IT", { maximumFractionDigits: 4 }) + " " + (u || "");
  const docs = ddt.data?.filter((d) => !r.ordine || d.ddt_ricezione.purchase_order_id === r.ordine);
  return (
    <div className="space-y-2 px-3 py-1 whitespace-normal">
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        {r.ordinati != null && (
          <span>
            Ordinati <b>{qty(r.ordinati, r.umOrdine)}</b>
          </span>
        )}
        {ddt.isError ? (
          <button className="text-primary" type="button" onClick={() => void ddt.refetch()}>
            Bolle non disponibili · Riprova
          </button>
        ) : !docs ? (
          "Lettura bolle…"
        ) : !docs.length ? (
          "Nessuna bolla diretta collegata"
        ) : (
          docs.map((d, i) => (
            <span key={i}>
              {d.ddt_ricezione.numero_ddt} · {d.tipo === "reso" ? "Resi" : "Ricevuti"}{" "}
              <b>{qty(d.quantita, d.unita_misura)}</b>
            </span>
          ))
        )}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-muted-foreground">
        <span>
          Articolo in commessa ·{" "}
          {extraDaConsegna(a) ? "Extra da bolle" : "Previsti " + qty(a.quantity, a.unita_misura)}
        </span>
        <span>
          Posati ·{" "}
          {posa?.altreUnita.size ? "Verifica unità" : posa ? qty(posa.posati, a.unita_misura) : "Nessun dato"}
        </span>
        {[...lotti].map(([id, l]) => (
          <span key={id}>
            Lotto {l.nome} · Scaricati {qty(l.uscite)} · Rientrati {qty(l.resi)}
          </span>
        ))}
        <Link to="/azienda/magazzino" className="text-primary">
          Apri magazzino ↗
        </Link>
      </div>
    </div>
  );
}

export function FornitoriMateriali(props: React.ComponentProps<typeof ElencoCosti>) {
  const { righe, totale, apri, saldi, caricamento, fasi, dettaglio, link } = props;
  const [locale, cambia] = useState<Ripartizione>("Documento");
  const [aperto, mostra] = useState<string>();
  const [extra, leggi] = useState<string>();
  const modo = props.raggruppa ?? locale;
  const controlli = controlliProspetto(righe, fasi);
  const elenco = prospettoDocumenti(righe, modo, fasi);
  const gruppi = new Map<string, typeof elenco>();
  for (const v of elenco) {
    const k = modo === "Fornitore" ? JSON.stringify([v.gruppo, v.fonti[0].soggettoId]) : v.gruppo;
    if (!gruppi.has(k)) gruppi.set(k, []);
    gruppi.get(k)!.push(v);
  }
  const somma = (lista: typeof elenco) => lista.reduce((s, v) => s + (v.cent ?? 0), 0);
  const delta = Math.round(totale * 100) - somma(elenco);
  const fase = (r: RigaCosto) => fasi.get(r.fase ?? "") || "Senza fase";
  if (!righe.length) return <ElencoCosti {...props} />;
  return (
    <div className="space-y-2 text-xs">
      <div className="flex items-center justify-between gap-3 flex-wrap text-muted-foreground">
        {!props.raggruppa && (
          <label>
            Raggruppa per{" "}
            <select
              className="rounded border bg-background p-1 text-foreground"
              value={modo}
              onChange={(e) => {
                cambia(e.target.value as Ripartizione);
                mostra(undefined);
                leggi(undefined);
              }}
            >
              {["Documento", "Conto", "Fase", "Fornitore", "Mese"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
        )}
        <span>Costi netti imputati alla commessa</span>
        {!caricamento && (controlli.fase + controlli.fornitore + controlli.eccessi.length > 0) && <details className="text-orange-800 dark:text-orange-300" open={controlli.eccessi.length>0}>
          <summary className="cursor-pointer">Verifica collegamenti{controlli.eccessi.length ? " · possibile duplicazione" : ""}</summary>
          {!!controlli.fase && <p>Righe senza fase verificabile · {controlli.fase}</p>}
          {!!controlli.fornitore && <p>Righe senza fornitore · {controlli.fornitore}</p>}
          {controlli.eccessi.map((q,i)=><p key={i}>{q.numero} · {q.n} righe superano la quota fattura di {importo((q.somma-q.limite)/100)}. Controlla il riparto.</p>)}
        </details>}
      </div>
      <div className="ce-documenti overflow-auto rounded-md border bg-background">
        <TabellaASchede className="w-full whitespace-nowrap text-left tabular-nums [&_td]:px-3 [&_th]:px-3 [&_td]:py-2 [&_th]:py-2">
          <caption className="sr-only">Documenti e costi della commessa</caption>
          <thead className="bg-muted text-muted-foreground">
            <tr>
              <th>Fattura / Origine</th>
              <th>Fornitore</th>
              <th>Data</th>
              <th>Fase</th>
              <th>Stato</th>
              <th className="text-right">Costo commessa</th>
            </tr>
          </thead>
          {[...gruppi].map(([key, lista]) => (
            <tbody key={key}>
              {key && (
                <tr className="bg-blue-50 font-semibold dark:bg-muted">
                  <th colSpan={5}>{lista[0].gruppo}</th>
                  <td className="text-right">{euro(somma(lista) / 100)}</td>
                </tr>
              )}
              {lista.map(({ id, cent, docs, fonti, data, fornitore }) => {
                const r = fonti[0],
                  reso = r.voce.startsWith("Reso ·"),
                  f = docs[0];
                const titolo =
                  docs.length > 1
                    ? docs.length + " documenti collegati"
                    : f?.numero || (f ? "Fattura" : reso ? "Reso di magazzino" : r.ordine ? r.documento : r.voce);
                const stato = f
                  ? docs.length > 1
                    ? "Vedi dettaglio"
                    : caricamento
                      ? "Verifica…"
                      : etichettaPagamento(saldi?.get(f.id))
                  : reso
                    ? "Rientrato"
                    : r.ordine
                      ? "Da verificare"
                      : r.documento === "Scarichi netti"
                        ? "Magazzino"
                        : "—";
                const on = aperto === id;
                return (
                  <Fragment key={id}>
                    <tr
                      className={
                        on
                          ? "ce-documento border-t bg-blue-50/60 dark:bg-muted"
                          : "ce-documento border-t hover:bg-muted/30"
                      }
                    >
                      <td>
                        <button
                          type="button"
                          className="text-primary font-medium"
                          aria-expanded={on}
                          onClick={() => {
                            mostra(on ? undefined : id);
                            leggi(undefined);
                          }}
                        >
                          <span aria-hidden>{on ? "⌄ " : "› "}</span>
                          {titolo}
                        </button>
                      </td>
                      <td>{fornitore}</td>
                      <td>{reso ? "—" : data?.slice(0, 10).split("-").reverse().join("/") || "—"}</td>
                      <td>{new Set(fonti.map(fase)).size === 1 ? fase(r) : "Più fasi"}</td>
                      <td>
                        <span
                          className={
                            "rounded px-2 py-1 " +
                            (stato === "Pagata"
                              ? "bg-emerald-50 text-emerald-800"
                              : stato === "Parziale" || stato === "Da verificare"
                                ? "bg-orange-50 text-orange-800"
                                : "bg-muted")
                          }
                        >
                          {stato}
                        </span>
                      </td>
                      <td className="text-right font-semibold">{cent == null ? "—" : euro(cent / 100)}</td>
                    </tr>
                    {on && (
                      <tr>
                        <td colSpan={6} className="bg-muted/25">
                          <div className="overflow-x-auto">
                            <table className="w-full">
                              <thead className="text-muted-foreground">
                                <tr>
                                  <th>Voce</th>
                                  <th>Conto di costo</th>
                                  <th>Fase</th>
                                  <th className="text-right">Quantità</th>
                                  <th className="text-right">Prezzo unit.</th>
                                  <th className="text-right">Quota netta</th>
                                </tr>
                              </thead>
                              <tbody>
                                {fonti.map((a, i) => (
                                  <Fragment key={i}>
                                    <tr className="border-t">
                                      <td>{a.voce}</td>
                                      <td>{a.conto || "—"}</td>
                                      <td>{fase(a)}</td>
                                      <td className="text-right">
                                        {a.quantita == null
                                          ? "—"
                                          : a.quantita.toLocaleString("it-IT") + " " + (a.unita || "")}
                                      </td>
                                      <td className="text-right">
                                        {a.riferimento && a.ordine && a.prezzo != null ? "ODA " : ""}
                                        {importo(a.prezzo)}
                                      </td>
                                      <td className="text-right">{a.cent == null ? "—" : euro(a.cent / 100)}</td>
                                    </tr>
                                    {a.articoloId && dettaglio && (
                                      <tr>
                                        <td colSpan={6}>{dettaglio(a)}</td>
                                      </tr>
                                    )}
                                  </Fragment>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <div className="flex flex-wrap gap-4 px-3 py-2 text-primary">
                            {docs.map((doc) => (
                              <Fragment key={doc.id}>
                                <button type="button" onClick={() => apri?.(doc.id)}>
                                  Apri fattura {docs.length > 1 ? doc.numero : ""} ↗
                                </button>
                                <button
                                  type="button"
                                  aria-expanded={extra === doc.id}
                                  onClick={() => leggi(extra === doc.id ? undefined : doc.id)}
                                >
                                  IVA e pagamenti {docs.length > 1 ? doc.numero : ""} ⌄
                                </button>
                              </Fragment>
                            ))}
                            {link &&
                              [...new Map(fonti.filter((a) => a.ordine).map((a) => [a.ordine, a.documento]))].map(
                                ([ordine, n]) => (
                                  <Link key={ordine} to={"/azienda/ordini-acquisto/" + ordine}>
                                    Ordine {n} ↗
                                  </Link>
                                ),
                              )}
                            {!f && r.ordine && !reso && (
                              <span className="text-orange-800">Costo registrato senza fattura collegata</span>
                            )}
                          </div>
                          {docs
                            .filter((doc) => doc.id === extra)
                            .map((doc) => (
                              <SaldoFattura key={doc.id} f={doc} saldo={saldi?.get(doc.id)} />
                            ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          ))}
        </TabellaASchede>
      </div>
      {!!delta && <p role="alert">Differenza da verificare {euro(delta / 100)}</p>}
    </div>
  );
}
