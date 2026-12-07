import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
// ============================================================================
// RiBa ai fornitori — che cosa la banca addebiterà, e se sul conto c'è
// ----------------------------------------------------------------------------
// Una RiBa non la paghi tu: la banca la avvisa e alla scadenza la addebita da
// sola. Puoi solo bloccarla prima. Se quel giorno la provvista manca, va
// insoluta. Per questo sta in Tesoreria, accanto al saldo, e non nella lista
// dei costi: la domanda è «questo mese ci sono i soldi per le RiBa?».
//
// Legge `v_riba_fornitori`: una riga per RiBa, da `rate_fornitori` (dal
// 29/10/2026 ogni RiBa è una riga a sé, anche le quattro di una stessa
// fattura). Due tipi di stato:
//   · CALCOLATI dalla data: in arrivo, passata, futura. «Passata» non vuol
//     dire «pagata»: la data è passata e nessuno l'ha registrata — addebitata,
//     o insoluta. Lo dice l'estratto conto, non la pagina;
//   · REGISTRATI da una persona, dal menu di ogni riga: avvisata dalla banca,
//     pagata, da bloccare, richiamata, insoluta. Restano chi e quando.
// Segnare pagate tutte le RiBa di una fattura segna pagato il costo, da solo;
// toglierne una lo riapre, senza toccare le altre.
//
// Se l'azienda non ha RiBa il riquadro non c'è: niente rumore per chi paga
// solo con bonifico.
// ============================================================================

import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { AlertTriangle, ArrowRight, CalendarClock, Landmark, MoreHorizontal } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { queryKeys } from "@/lib/queryKeys";
import { linkDistinta } from "@/lib/finance/collegamentiFinanza";
import {
  AZIONI_RIBA,
  riepilogoRiba,
  type RibaFornitore,
  type StatoRegistrato,
} from "@/lib/costi/ribaFornitori";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// La vista e la tabella delle rate sono del 29/10/2026 e in `types.ts` non ci
// sono: su questo progetto i tipi generati non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

function etichettaStato(r: RibaFornitore, t: ReturnType<typeof useT>): { testo: string; classe: string } {
  if (r.stato === "in_arrivo") {
    const g = r.giorni ?? 0;
    return {
      testo: g <= 0 ? t("Oggi") : g === 1 ? t("Domani") : t("Tra {g} giorni", { g }),
      classe: g <= 7
        ? "border-amber-300 bg-amber-100 text-amber-800 dark:border-amber-900 dark:bg-amber-900/30 dark:text-amber-300"
        : "border-sky-300 bg-sky-100 text-sky-800 dark:border-sky-900 dark:bg-sky-900/30 dark:text-sky-300",
    };
  }
  if (r.stato === "passata") {
    return {
      testo: t("Passata: addebitata?"),
      classe: "border-rose-300 bg-rose-100 text-rose-700 dark:border-rose-900 dark:bg-rose-900/30 dark:text-rose-300",
    };
  }
  if (r.stato === "avvisata") {
    return {
      testo: r.giorni != null ? t("Avvisata · tra {giorni} gg", { giorni: r.giorni }) : t("Avvisata"),
      classe: "border-sky-300 bg-sky-100 text-sky-800 dark:border-sky-900 dark:bg-sky-900/30 dark:text-sky-300",
    };
  }
  if (r.stato === "da_bloccare") {
    return {
      testo: t("Da bloccare"),
      classe: "border-orange-300 bg-orange-100 text-orange-800 dark:border-orange-900 dark:bg-orange-900/30 dark:text-orange-300",
    };
  }
  if (r.stato === "richiamata") {
    return { testo: t("Richiamata"), classe: "border-slate-300 bg-slate-100 text-slate-600" };
  }
  if (r.stato === "insoluta") {
    return {
      testo: t("Insoluta"),
      classe: "border-rose-400 bg-rose-200 text-rose-800 dark:border-rose-800 dark:bg-rose-900/40 dark:text-rose-200",
    };
  }
  if (r.stato === "senza_data") {
    return { testo: t("Senza data"), classe: "border-slate-300 bg-slate-100 text-slate-700" };
  }
  return { testo: t("Più avanti"), classe: "border-slate-300 bg-slate-100 text-slate-600" };
}

export function RibaFornitoriCard({
  companyId,
  liquidita,
}: {
  companyId: string;
  /** Il saldo dei conti collegati; NULL se nessun conto è collegato. */
  liquidita: number | null;
}) {
  const t = useT();
  const { data: righe = [], isError, refetch } = useQuery<RibaFornitore[]>({
    queryKey: ["riba-fornitori", companyId],
    queryFn: async () => {
      const { data, error } = await db
        .from("v_riba_fornitori")
        .select("rata_id, cost_id, fornitore, order_code, numero_fattura, numero_rata, rate_riba_della_fattura, scadenza, importo, stato, giorni")
        .eq("company_id", companyId)
        .neq("stato", "pagata")
        .order("scadenza", { ascending: true, nullsFirst: false })
        .limit(200);
      if (error) throw error;
      return (data ?? []) as RibaFornitore[];
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  /* «Passata: addebitata?» è una domanda che spesso ha già risposta: se la rata
     è uscita in una distinta, il registro lo sa. Una chiamata sola per tutte le
     righe della scheda — il giro inverso costa quanto una query, non quanto una
     per riga. */
  const rateIds = righe.map((x) => x.rata_id).filter((id): id is string => !!id);
  const { data: distinte } = useQuery<Record<string, { movimento_id: string; data: string | null; strumento: string }>>({
    queryKey: ["riba-fornitori", "distinte", companyId, rateIds.length],
    enabled: !!companyId && rateIds.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinte_delle_rate", { p_company: companyId, p_rate: rateIds });
      if (error) throw new Error(error.message);
      return (data ?? {}) as Record<string, { movimento_id: string; data: string | null; strumento: string }>;
    },
  });

  const queryClient = useQueryClient();
  const cambiaStato = useMutation({
    mutationFn: async ({ rataId, stato }: { rataId: string; stato: StatoRegistrato }) => {
      // `.select` perché una regola che non lascia scrivere non dà errore:
      // aggiorna zero righe in silenzio, e il salvataggio sembrerebbe riuscito.
      const { data, error } = await db
        .from("rate_fornitori")
        .update({ stato })
        .eq("id", rataId)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error(t("Non hai il permesso di modificare i costi di questa azienda."));
      }
    },
    onSuccess: (_d, v) => {
      toast.success(AZIONI_RIBA.find((a) => a.stato === v.stato)?.label ?? t("Stato aggiornato"));
      refreshFinancialQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["riba-fornitori", companyId] });
      // Pagare tutte le RiBa di una fattura paga il costo: anche i Costi cambiano.
      queryClient.invalidateQueries({ queryKey: queryKeys.costs.all });
    },
    onError: (e: Error) => toast.error(e.message || t("Stato non aggiornato")),
  });

  const r = useMemo(() => riepilogoRiba(righe, liquidita), [righe, liquidita]);

  // Le passate, viste addebitate sull'estratto conto, si segnano pagate tutte insieme (01/11/2026):
  // ognuna alla SUA data di scadenza, che è il giorno in cui la banca le ha addebitate.
  const [confermaPassate, setConfermaPassate] = useState(false);
  const pagaPassate = useMutation({
    mutationFn: async () => {
      const perData = new Map<string, string[]>();
      for (const x of r.passate) {
        if (!x.rata_id || !x.scadenza) continue;
        perData.set(x.scadenza, [...(perData.get(x.scadenza) ?? []), x.rata_id]);
      }
      let segnate = 0;
      for (const [data, ids] of perData) {
        const { data: fatte, error } = await db
          .from("rate_fornitori")
          .update({ stato: "pagata", pagata_il: data })
          .in("id", ids)
          // Solo quelle ancora attese: un'insoluta o una richiamata segnata altrove non diventa pagata.
          .in("stato", ["da_pagare", "avvisata"])
          .select("id");
        if (error) throw error;
        segnate += fatte?.length ?? 0;
      }
      if (segnate === 0) throw new Error(t("Nessuna RiBa aggiornata: non hai il permesso di modificare i costi."));
      return segnate;
    },
    onSuccess: (n) => {
      toast.success(n === 1 ? t("Una RiBa segnata pagata") : t("{n} RiBa segnate pagate", { n: String(n ?? "") }));
      setConfermaPassate(false);
      refreshFinancialQueries(queryClient);
      queryClient.invalidateQueries({ queryKey: ["riba-fornitori", companyId] });
      queryClient.invalidateQueries({ queryKey: queryKeys.costs.all });
    },
    onError: (e: Error) => toast.error(e.message || t("RiBa non aggiornate")),
  });

  // Prima quelle che stanno per partire, poi le passate da verificare, poi le altre.
  const ordine = {
    insoluta: 0, da_bloccare: 1, in_arrivo: 2, avvisata: 2, passata: 3,
    futura: 4, senza_data: 5, richiamata: 6, pagata: 7,
  } as const;
  const prossime = [...righe]
    .sort((a, b) => ordine[a.stato] - ordine[b.stato] || String(a.scadenza).localeCompare(String(b.scadenza)))
    .slice(0, 8);

  if(isError)return <div role="alert" className="rounded-xl border p-4 text-sm xl:col-span-2">{t("RiBa non disponibili.")} <button className="underline" onClick={()=>void refetch()}>{t("Riprova")}</button></div>;
  if (righe.length === 0) return null;

  return (
    <Card className="rounded-2xl shadow-sm xl:col-span-2">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="flex items-center gap-2 text-base sm:text-lg">
          <Landmark className="h-4 w-4 text-primary" />
          {t("RiBa ai fornitori")}
          <Badge variant="secondary" className="text-xs">{righe.length}</Badge>
        </CardTitle>
        <Link
          to="/azienda/costi?tab=spese&preset=riba"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {t("Vedi nei costi")} <ArrowRight className="h-3 w-3" />
        </Link>
      </CardHeader>
      <details><summary className="cursor-pointer px-6 pb-3 text-xs font-medium text-primary">{t("Apri le scadenze RiBa e le azioni")}</summary>
      <CardContent className="space-y-3">
        <div className="grid gap-2 sm:grid-cols-2">
          {/* In arrivo: la finestra in cui va garantita la provvista */}
          <div className="rounded-xl border p-3">
            <p className="text-xs text-muted-foreground flex items-center gap-1.5">
              <CalendarClock className="h-3.5 w-3.5" /> {t("In arrivo nei prossimi 30 giorni")}
            </p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatCurrency(r.totaleInArrivo)}
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">{t("{n} RiBa", { n: r.inArrivo.length })}</span>
            </p>
            {r.scoperto == null ? (
              <p className="mt-1 text-[11px] text-muted-foreground">
                {t("Nessun conto collegato: se ci sono i soldi non si può verificare.")}
              </p>
            ) : r.scoperto > 0 ? (
              <p className="mt-1 text-[11px] font-medium text-rose-600 flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" />
                {t("Mancano {importo} sul conto: rischio insoluto", { importo: formatCurrency(r.scoperto) })}
              </p>
            ) : (
              <p className="mt-1 text-[11px] text-emerald-700">{t("Il saldo attuale le copre.")}</p>
            )}
          </div>

          {/* Passate e non registrate: da verificare sull'estratto conto */}
          <div className={cn("rounded-xl border p-3", r.passate.length > 0 && "border-rose-200 bg-rose-50/50 dark:border-rose-900/50 dark:bg-rose-950/20")}>
            <p className="text-xs text-muted-foreground">{t("Passate, non registrate")}</p>
            <p className="mt-1 text-lg font-semibold tabular-nums">
              {formatCurrency(r.totalePassate)}
              <span className="ml-1.5 text-xs font-normal text-muted-foreground">{t("{n} RiBa", { n: r.passate.length })}</span>
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {r.passate.length > 0
                ? t("Addebitate o insolute? Lo dice l'estratto conto.")
                : t("Nessuna: tutte le RiBa passate sono registrate.")}
            </p>
            {r.passate.some((x) => x.rata_id && x.scadenza) && (
              confermaPassate ? (
                <div className="mt-2 space-y-1.5">
                  <p className="text-[11px] text-rose-800 dark:text-rose-200">{t("Segni pagate {n} RiBa per {totalePassate}, ognuna alla sua scadenza. Fallo solo se le hai viste addebitate sull'estratto conto.", { n: r.passate.length, totalePassate: formatCurrency(r.totalePassate) })}</p>
                  <div className="flex gap-2">
                    <Button size="sm" className="h-7 text-xs" disabled={pagaPassate.isPending} onClick={() => pagaPassate.mutate()}>
                      {t("Sì, sono addebitate")}
                    </Button>
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setConfermaPassate(false)}>
                      {t("Annulla")}
                    </Button>
                  </div>
                </div>
              ) : (
                <Button size="sm" variant="outline" className="mt-2 h-7 text-xs" onClick={() => setConfermaPassate(true)}>
                  {t("Segna pagate le passate")}
                </Button>
              )
            )}
          </div>
        </div>

        {r.insolute.length > 0 && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <p>
              <strong>{r.insolute.length} {r.insolute.length === 1 ? t("RiBa insoluta") : t("RiBa insolute")}</strong>{" "}
              {t("per {importo}: il fornitore non è stato pagato e la banca addebiterà le spese. Va sentito il fornitore, e va rifatto il pagamento.", { importo: formatCurrency(r.totaleInsolute) })}
            </p>
          </div>
        )}

        <div className="divide-y rounded-xl border">
          {prossime.map((x) => {
            const s = etichettaStato(x, t);
            return (
              <div key={`${x.cost_id}-${x.numero_rata}`} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-20 shrink-0 tabular-nums text-xs text-muted-foreground">
                  {x.scadenza ? formatDateIt(x.scadenza) : "—"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{x.fornitore ?? t("Fornitore")}</p>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {x.numero_fattura ? t("Fattura {numero_fattura}", { numero_fattura: String(x.numero_fattura ?? "") }) : t("Registrata a mano")}
                    {x.rate_riba_della_fattura > 1 ? ` · ${t("RiBa {numero_rata} di {rate_riba_della_fattura}", { numero_rata: String(x.numero_rata ?? ""), rate_riba_della_fattura: String(x.rate_riba_della_fattura ?? "") })}` : ""}
                    {x.order_code ? ` · ${x.order_code}` : ""}
                  </p>
                  {x.rata_id && distinte?.[x.rata_id] && (
                    <Link
                      to={linkDistinta(distinte[x.rata_id].movimento_id)}
                      className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                    >
                      <Landmark aria-hidden="true" className="h-3 w-3" />
                      {distinte[x.rata_id].strumento === "rid"
                        ? t("Uscita nella distinta RID del {data}", { data: formatDateIt(distinte[x.rata_id].data) })
                        : t("Uscita nella distinta Ri.Ba. del {data}", { data: formatDateIt(distinte[x.rata_id].data) })}
                    </Link>
                  )}
                </div>
                <span className="shrink-0 tabular-nums font-medium">{formatCurrency(x.importo)}</span>
                <Badge className={cn("shrink-0 text-[10px] font-normal", s.classe)}>{s.testo}</Badge>
                {x.rata_id ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        aria-label={t("Cambia lo stato della RiBa di {fornitore}", { fornitore: x.fornitore ?? t("fornitore") })}
                        disabled={cambiaStato.isPending}
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {AZIONI_RIBA.map((a, i) => (
                        <div key={a.stato}>
                          {i === AZIONI_RIBA.length - 1 && <DropdownMenuSeparator />}
                          <DropdownMenuItem
                            onClick={() => cambiaStato.mutate({ rataId: x.rata_id!, stato: a.stato })}
                          >
                            {a.label}
                          </DropdownMenuItem>
                        </div>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <span className="h-7 w-7 shrink-0" />
                )}
              </div>
            );
          })}
        </div>
        {righe.length > prossime.length && (
          <p className="text-[11px] text-muted-foreground">{t("E altre {n}: tutte nei costi, col filtro RiBa.", { n: righe.length - prossime.length })}</p>
        )}
      </CardContent></details>
    </Card>
  );
}
