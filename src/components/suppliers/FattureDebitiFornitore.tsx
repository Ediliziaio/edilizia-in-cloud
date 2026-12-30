/**
 * «Fatture e debiti» del fornitore (01/11/2026): le fatture ricevute col loro stato di pagamento, le
 * rate e le RiBa ancora aperte, l'estratto conto dare/avere. Le fatture si trovano dal fornitore
 * collegato E dalla P.IVA scritta nell'XML: il 01/11/2026 solo 907 fatture su 14.445 avevano il
 * fornitore collegato, e senza la P.IVA la scheda ne avrebbe mostrate quasi nessuna.
 */
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

// Le letture con i join (costo, fornitore, commessa proposta) superano la profondità dei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { readAllPages } from "@/lib/personale/readAllPages";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import {
  ETICHETTA_STATO_PAGAMENTO,
  creditoNoteNonUsato,
  eNotaCredito,
  estrattoConto,
  restoIgnoto,
  restoRata,
  statoFatture,
  totaliFornitore,
  variantiPartitaIva,
  type FatturaFornitore,
  type RataFornitore,
  type StatoPagamento,
  type StornoNota,
} from "@/lib/fornitori/estrattoConto";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const COLORE: Record<StatoPagamento, string> = {
  pagata: "bg-emerald-50 text-emerald-700",
  parziale: "bg-amber-50 text-amber-800",
  scaduta: "bg-red-50 text-red-700",
  da_pagare: "bg-amber-50 text-amber-800",
  da_registrare: "bg-slate-100 text-slate-700",
  nota_credito: "bg-slate-100 text-slate-700",
  stornata: "bg-slate-100 text-slate-700",
};

const METODO: Record<string, string> = { riba: "RiBa", bonifico: "Bonifico", carta: "Carta", contanti: "Contanti" };

const oggi = () => new Date().toLocaleDateString("en-CA");

export function FattureDebitiFornitore({ supplierId, partitaIva }: { supplierId: string | null; partitaIva: string | null }) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const [vista, setVista] = useState<"fatture" | "conto">("fatture");

  const q = useQuery({
    queryKey: ["fornitore-fatture-debiti", companyId, supplierId, partitaIva],
    enabled: !!companyId && (!!supplierId || variantiPartitaIva(partitaIva).length > 0),
    staleTime: 30_000,
    refetchInterval: 30_000,
    queryFn: async ({ signal }) => {
      const filtro = [
        ...(supplierId ? [`fornitore_id.eq.${supplierId}`] : []),
        ...variantiPartitaIva(partitaIva).map((v) => `cedente_piva.eq.${v}`),
      ].join(",");
      const fatture = await readAllPages<FatturaFornitore>((from, to) =>
        db
          .from("fatture_ricevute")
          .select("id,numero_fattura,data_fattura,tipo_documento,totale_documento,netto_a_pagare,stato,company_cost_id,storico_esterno,costo:company_costs(is_paid,paid_date,order_id)")
          .eq("company_id", companyId!)
          .or(filtro)
          .order("data_fattura", { ascending: false })
          .order("id")
          .range(from, to)
          .abortSignal(signal) as never,
      );
      // Le rate: quelle dei costi del fornitore e quelle delle sue fatture.
      const rate = !supplierId ? [] : await readAllPages<RataFornitore>((from, to) =>
        db
          .from("rate_fornitori")
          .select("id,fattura_ricevuta_id,company_cost_id,numero,scadenza,importo,metodo,stato,pagata_il,cost:company_costs!inner(supplier_id)")
          .eq("company_id", companyId!)
          .eq("cost.supplier_id", supplierId)
          .order("scadenza")
          .order("id")
          .range(from, to)
          .abortSignal(signal) as never,
      );
      const viste = new Set(rate.map((r) => r.id));
      const ids = fatture.map((f) => f.id);
      for (let i = 0; i < ids.length; i += 150) {
        const aggiuntive = await readAllPages<RataFornitore>((from, to) => db
          .from("rate_fornitori")
          .select("id,fattura_ricevuta_id,company_cost_id,numero,scadenza,importo,metodo,stato,pagata_il")
          .eq("company_id", companyId!)
          .in("fattura_ricevuta_id", ids.slice(i, i + 150))
          .order("id")
          .range(from, to)
          .abortSignal(signal) as never);
        for (const r of aggiuntive) if (!viste.has(r.id)) {
          viste.add(r.id);
          rate.push(r);
        }
      }
      // Il residuo vero (acconti e banca tolti) è quello dello Scadenzario.
      const residui = new Map<string, number | null>();
      const idRate = rate.map((r) => r.id);
      for (let i = 0; i < idRate.length; i += 150) {
        const letti = await readAllPages<{ id: string; residuo: number | null }>((from, to) => db
          .rpc("scadenzario_rate_fornitori", { p_company_id: companyId! })
          .select("id,residuo")
          .in("id", idRate.slice(i, i + 150))
          .order("id")
          .range(from, to)
          .abortSignal(signal) as never);
        for (const r of letti) residui.set(r.id, r.residuo);
      }
      // Quanto di ogni nota di credito è già stato usato su una fattura.
      const storni: StornoNota[] = [];
      const note = fatture.filter(eNotaCredito).map((f) => f.id);
      for (let i = 0; i < note.length; i += 150) {
        storni.push(...await readAllPages<StornoNota>((from, to) => db
          .from("note_credito_storni")
          .select("nota_id,importo,credito_residuo")
          .eq("company_id", companyId!)
          .in("nota_id", note.slice(i, i + 150))
          .order("id")
          .range(from, to)
          .abortSignal(signal) as never));
      }
      return { fatture, storni, rate: rate.map((r) => ({ ...r, residuo: residui.get(r.id) })) };
    },
  });

  const giorno = oggi();
  const righe = useMemo(() => (q.data ? statoFatture(q.data.fatture, q.data.rate, giorno) : []), [q.data, giorno]);
  const totali = useMemo(() => totaliFornitore(righe, giorno), [righe, giorno]);
  const conto = useMemo(() => estrattoConto(righe), [righe]);
  const credito = useMemo(() => creditoNoteNonUsato(righe, q.data?.storni ?? []), [righe, q.data]);
  const ignoto = (q.data?.rate ?? []).some(restoIgnoto);
  const aperte = useMemo(
    () => (q.data?.rate ?? []).filter((r) => r.stato !== "pagata" && r.stato !== "stornata" && !(r.residuo != null && Number(r.residuo) <= 0)).sort((a, b) => (a.scadenza ?? "9999").localeCompare(b.scadenza ?? "9999")),
    [q.data],
  );

  if (q.isLoading) return <Skeleton className="h-40 w-full" />;
  if (q.isError)
    return (
      <div role="alert" className="space-y-2 rounded-lg border border-destructive/30 p-4 text-sm">
        <p>{t("Non riesco a leggere fatture e debiti del fornitore.")}</p>
        <Button size="sm" variant="outline" onClick={() => void q.refetch()}>{t("Riprova")}</Button>
      </div>
    );

  return (
    <div className="space-y-3">
      {ignoto && <p role="status" className="text-xs text-muted-foreground">{t("Quanto è già stato pagato non è visibile con i tuoi permessi.")}</p>}
      {(righe.length > 0 || aperte.length > 0) && (
        <div className="grid grid-cols-2 gap-2 md:auto-cols-fr md:grid-flow-col md:grid-cols-none">
          {[
            { nome: t("Fatturato"), valore: totali.fatturato },
            { nome: t("Pagato"), valore: ignoto ? null : totali.pagato, tinta: "text-emerald-700" },
            { nome: "Fatture da pagare", valore: ignoto ? null : totali.daPagare, scaduto: ignoto ? 0 : totali.scaduto,
              netto: !ignoto && credito > 0 && totali.daPagare > 0 ? Math.max(0, totali.daPagare - credito) : null,
              // Note più alte di quanto resta da pagare (anche tutto saldato): il credito va detto.
              aCredito: !ignoto && credito > totali.daPagare ? Math.round((credito - totali.daPagare) * 100) / 100 : null },
            // Le note di credito compaiono solo quando ci sono; «da registrare» lo dice l'avviso qui sotto.
            ...(totali.noteCredito !== 0 ? [{ nome: t("Note di credito"), valore: totali.noteCredito }] : []),
          ].map((r) => (
            <div key={r.nome} className="rounded-xl border bg-card px-3 py-2">
              <p className="truncate text-xs text-muted-foreground">
                {r.nome}
                {!!r.scaduto && <span className="text-red-700 max-[1359px]:hidden"> · {Math.round(r.scaduto).toLocaleString("it-IT", { useGrouping: true })} € scaduti</span>}
              </p>
              <p className={`text-base font-semibold tabular-nums ${r.tinta ?? ""}`}>{r.valore === null ? "—" : formatCurrency(r.valore)}</p>
              {r.netto != null && <p className="text-xs text-muted-foreground">{t("Tolte le note di credito: {importo}", { importo: formatCurrency(r.netto) })}</p>}
              {r.aCredito != null && <p className="text-xs font-medium text-emerald-700">{t("Credito a tuo favore: {importo}", { importo: formatCurrency(r.aCredito) })}</p>}
            </div>
          ))}
        </div>
      )}
      {totali.daRegistrare > 0 && (
        <p className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700">
          {t("Hai {importo} di fatture da registrare. Prima di disporre un pagamento, verifica i versamenti già registrati sui SAL e collega i documenti corrispondenti.", { importo: formatCurrency(totali.daRegistrare) })}{" "}
          <Link to="/azienda/documenti/fatture-ricevute" className="font-medium underline">{t("Registrale")}</Link>
        </p>
      )}

      {aperte.length > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-sm font-semibold">{t("Rate e RiBa da pagare")}</h3>
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {aperte.slice(0, 30).map((r) => {
              const scaduta = !!r.scadenza && r.scadenza < giorno;
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                  <span className={scaduta ? "text-red-700" : ""}>
                    {r.scadenza ? formatDateIt(r.scadenza) : t("Senza data")} · {t(METODO[r.metodo ?? ""] ?? "Pagamento")}
                    {scaduta && ` ${t("· scaduta")}`}
                  </span>
                  <span className="font-medium tabular-nums">{formatCurrency(restoRata(r))}</span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {righe.length > 0 && <div className="flex gap-2">
        <Button size="sm" variant={vista === "fatture" ? "scelta" : "outline"} onClick={() => setVista("fatture")}>{t("Fatture ({n})", { n: righe.length })}</Button>
        <Button size="sm" variant={vista === "conto" ? "scelta" : "outline"} onClick={() => setVista("conto")}>
          {t("Estratto conto")}
        </Button>
      </div>}

      {righe.length === 0 ? (
        <p className="rounded-xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          {partitaIva ? t("Nessuna fattura ricevuta da questo fornitore.") : t("Nessuna fattura ricevuta da questo fornitore: aggiungi la P.IVA in anagrafica per trovare quelle arrivate dallo SDI.")}
        </p>
      ) : vista === "fatture" ? (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">{t("Fattura")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("Stato")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("Importo")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("Residuo")}</th>
                <th className="hidden px-3 py-2 text-left font-medium sm:table-cell">{t("Prossima scadenza")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {righe.slice(0, 200).map((r) => (
                <tr key={r.fattura.id}>
                  <td className="px-3 py-1.5">
                    <span className="font-medium">{r.fattura.numero_fattura ?? "—"}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{r.fattura.data_fattura ? formatDateIt(r.fattura.data_fattura) : ""}</span>
                  </td>
                  <td className="px-3 py-1.5">
                    <Badge className={`${COLORE[r.stato]} font-normal`}>{t(ETICHETTA_STATO_PAGAMENTO[r.stato])}</Badge>
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{formatCurrency(r.importo)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{r.residuo > 0 && !r.rate.some(restoIgnoto) ? formatCurrency(r.residuo) : "—"}</td>
                  <td className="hidden px-3 py-1.5 sm:table-cell">{r.prossimaScadenza ? formatDateIt(r.prossimaScadenza) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="border-b text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left font-medium">{t("Data")}</th>
                <th className="px-3 py-2 text-left font-medium">{t("Movimento")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("Dare")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("Avere")}</th>
                <th className="px-3 py-2 text-right font-medium">{t("Saldo")}</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {conto.map((m, i) => (
                <tr key={i}>
                  <td className="whitespace-nowrap px-3 py-1.5">{m.data ? formatDateIt(m.data) : "—"}</td>
                  <td className="px-3 py-1.5">{m.descrizione}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{m.dare ? formatCurrency(m.dare) : ""}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{m.avere ? formatCurrency(m.avere) : ""}</td>
                  <td className="px-3 py-1.5 text-right font-medium tabular-nums">{ignoto ? "—" : formatCurrency(m.saldo)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t px-3 py-2 text-xs text-muted-foreground">
            {t("Avere: le fatture (il debito sale). Dare: pagamenti e note di credito (il debito scende). Il saldo è quanto resta da pagare.")}
          </p>
        </div>
      )}
    </div>
  );
}
