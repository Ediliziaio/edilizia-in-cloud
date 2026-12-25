// ============================================================================
// CostiBankReconcileDialog — "Riconcilia con banca" per i costi non pagati
// ============================================================================
// Prende i costi scaduti/non pagati, carica gli addebiti bancari recenti
// (bank_transactions, già sincronizzati dalla Tesoreria) e
// propone i match via matchCostsToBankTransactions. Conferma singola o in
// blocco (solo match forti): la scrittura passa dal callback onPayCost del
// manager → mutation esistenti (con Prima Nota automatica).
// ============================================================================

import { SimulaAbbinamenti } from "./SimulaAbbinamenti";
import { lazy, Suspense, useMemo, useState } from "react";
import { resolveCostOrigin } from "@/lib/forecastTypes";
import { readAllPages } from "@/lib/personale/readAllPages";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO, subMonths } from "date-fns";
import { ArrowRight, CheckCircle2, Landmark, Loader2 } from "lucide-react";

import { supabase } from "@/integrations/supabase/client";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import type { UnifiedCost } from "@/lib/costsUtils";
import { matchCostsToBankTransactions, type BankTxLite, type CostBankMatch } from "@/lib/costiBankMatch";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const Movimento = lazy(() => import("@/components/tesoreria/BankMovementDetail").then(m=>({default:m.BankMovementDetail})));

export function CostiBankReconcileDialog({
  open,
  onOpenChange,
  companyId,
  puoAprireTesoreria,
  unpaidCosts,
  onPayCost,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | undefined;
  puoAprireTesoreria: boolean;
  unpaidCosts: UnifiedCost[];
  /** Segna pagato il costo alla data del movimento (dispatch per origine nel
   *  manager) e marca il movimento bancario come riconciliato al costo. */
  onPayCost: (cost: UnifiedCost, date: string, txId: string) => Promise<void>;
}) {
  const t = useT();
  const [confirming, setConfirming] = useState<string | null>(null); // cost.id in corso
  const [bulkRunning, setBulkRunning] = useState(false);
  const [done, setDone] = useState<Set<string>>(new Set());

  const [simula, setSimula] = useState(false);
  const [aperto,apri] = useState<string|null>(null);
  const [errore, segnala] = useState("");
  const { data: transactions = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["costi-bank-debits", companyId],
    enabled: open && !!companyId,
    staleTime: 0,
    queryFn: async (): Promise<BankTxLite[]> => {
      const since = format(subMonths(new Date(), 12), "yyyy-MM-dd");
      // Solo addebiti LIBERI: un movimento già abbinato a una scadenza, a una
      // fattura o a un altro costo non può essere riproposto (prima lo stesso
      // bonifico veniva offerto per costi diversi, all'infinito).
      return readAllPages<BankTxLite>((da,a) => supabase
        .from("bank_transactions")
        .select("id, booking_date, amount, description, creditor_name")
        .eq("company_id", companyId!)
        .lt("amount", 0)
        .eq("transaction_type", "debit")
        .or("currency.is.null,currency.eq.EUR")
        .or("status.is.null,status.eq.booked")
        .or("reconciliation_status.is.null,reconciliation_status.not.in.(reconciled,ignored)")
        .is("linked_installment_id", null)
        .is("linked_scadenza_id", null)
        .is("linked_cost_id", null)
        .is("linked_invoice_id", null)
        .gte("booking_date", since)
        .order("booking_date", { ascending: false })
        .order("id").range(da,a));
    },
  });

  const ids = useMemo(() => unpaidCosts.filter(c => !c.is_paid && c.due_date && c.due_date !== "9999-12-31"
    && resolveCostOrigin(c.id,c.realOrderItemId).type === "manual"
    && transactions.some(tx => {
      const giorni = (Date.parse(tx.booking_date)-Date.parse(c.due_date))/86400000;
      return giorni >= -45 && giorni <= 120;
    })).map(c=>c.id).sort(),[unpaidCosts,transactions]);
  const saldi = useQuery({
    queryKey:["costi-bank-saldi", companyId, ids], enabled:open && !!companyId && !!ids.length,
    staleTime:30000, retry:false,
    queryFn:async({signal})=>{
      const saldi = new Map<string,number>();
      let nonVerificati=0;
      for(let i=0;i<ids.length;i+=5){
        if(signal.aborted) throw new Error("Verifica interrotta");
        await Promise.all(ids.slice(i,i+5).map(async id=>{
          const {data,error}=await supabase.rpc("uscita_saldo" as never,{p_id:id} as never).abortSignal(signal);
          if(error) throw error;
          const saldo=data as unknown as {residuo:number|null;verifica:boolean}|null;
          if(saldo?.residuo==null || saldo.verifica || !Number.isFinite(Number(saldo.residuo))) nonVerificati++;
          else saldi.set(id,Math.round(Number(saldo.residuo)*100));
        }));
      }
      return {saldi,nonVerificati};
    },
  });
  const matches = useMemo(()=>{
    const verificati=new Map(saldi.data?.saldi);
    for(const c of unpaidCosts){
      const tipo=resolveCostOrigin(c.id,c.realOrderItemId).type;
      if(tipo==="manual" || tipo==="employee-salary")continue;
      if(c.vat_rate!=null || tipo==="commission") verificati.set(c.id,Math.round(Number(c.amount)*(100+Number(c.vat_rate??0))));
    }
    const disponibili=transactions.filter(tx=>!done.has(tx.id));
    return matchCostsToBankTransactions(unpaidCosts.filter(c=>!done.has(c.id)), disponibili,verificati);
  },[unpaidCosts,transactions,done,saldi.data]);
  const strong = matches.filter((m) => m.strength === "forte" && saldi.data?.saldi.has(m.cost.id));

  async function confirmOne(m: CostBankMatch) {
    setConfirming(m.cost.id);
    try {
      await onPayCost(m.cost, m.tx.booking_date, m.tx.id);
      setDone((prev) => new Set(prev).add(m.cost.id).add(m.tx.id));
      return true;
    } catch (e) {
      segnala(e instanceof Error ? e.message : t("Abbinamento non confermato"));
      void refetch();
      return false;
    } finally {
      setConfirming(null);
    }
  }

  async function confirmAllStrong() {
    setBulkRunning(true);
    try {
      // Sequenziale: ogni conferma scrive anche Prima Nota; niente raffiche parallele
      for (const m of strong) {
         
        if (!(await confirmOne(m))) break;
      }
    } finally {
      setBulkRunning(false);
    }
  }

  return (
    <>
    <Dialog open={open} onOpenChange={v=>{setSimula(false);segnala("");onOpenChange(v)}}>
      <DialogContent className="sm:max-w-[760px] max-h-[85vh] !flex !flex-col overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Landmark className="h-5 w-5 text-orange-500" />
            {t("Riconcilia con banca")}
          </DialogTitle>
          <DialogDescription className={simula ? "sr-only" : ""}>
            {t("Confronto tra i costi non pagati e gli addebiti bancari degli ultimi 12 mesi. Confermando, il costo viene segnato pagato alla data del movimento (con registrazione in Prima Nota).")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Button size="sm" variant={simula?"outline":"default"} aria-pressed={!simula} onClick={()=>setSimula(false)}>Abbinamenti</Button>
          <Button size="sm" variant={simula?"default":"outline"} aria-pressed={simula} disabled={bulkRunning || confirming!==null} onClick={()=>setSimula(true)}>Simula senza salvare</Button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pr-1">
          {!simula && errore && <p role="alert">{errore}</p>}
          {!!saldi.data?.nonVerificati && <p>{t("Saldi da verificare esclusi dalle proposte")} · {saldi.data.nonVerificati}</p>}
          {isError || saldi.isError ? <Button onClick={()=>{void refetch(); if(ids.length)void saldi.refetch()}}>{t("Verifica non riuscita · Riprova")}</Button> : isLoading || saldi.isLoading ? (
            <div className="space-y-2 py-2">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
            </div>
          ) : transactions.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              {t("Nessun movimento bancario disponibile.")}
              <br />{t("Collega o sincronizza il conto in")} <span className="font-medium">{t("Finanza → Tesoreria")}</span>.
            </div>
          ) : simula ? (
            <SimulaAbbinamenti key={companyId} costs={unpaidCosts.filter(c=>!done.has(c.id))} debits={transactions.filter(t=>!done.has(t.id))} matches={matches} balances={saldi.data?.saldi ?? new Map()}/>
          ) : matches.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              {done.size > 0
                ? (t("Abbinamenti completati · {n}", { n: done.size / 2 }))
                : t("Nessun match plausibile tra costi aperti e addebiti bancari.")}
            </div>
          ) : (
            <div className="space-y-2 py-1">
              {matches.map((m) => (
                <div
                  key={m.cost.id}
                  className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row sm:items-center"
                >
                  {/* Costo */}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-800">{m.cost.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[
                        m.cost.supplierName,
                        t("scad. {data}", { data: format(parseISO(m.cost.due_date), "d MMM yyyy", { locale: dateFnsCampo() }) }),
                        t("Saldo") + " " + formatCurrency(Math.abs(Number(m.tx.amount))),
                      ].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <ArrowRight className="hidden h-4 w-4 shrink-0 text-muted-foreground sm:block" />
                  {/* Movimento */}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-slate-700">{m.tx.description || m.tx.creditor_name || t("Addebito")}</p>
                    <p className="text-xs text-muted-foreground">
                      {format(parseISO(m.tx.booking_date), "d MMM yyyy", { locale: dateFnsCampo() })} ·{" "}
                      <span className="font-medium tabular-nums text-rose-600">{formatCurrency(Math.abs(Number(m.tx.amount)))}</span>
                      {" "}({m.amountKind})
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[11px]",
                        m.strength === "forte"
                          ? "border-emerald-300 bg-emerald-50 text-emerald-700"
                          : "border-orange-300 bg-orange-50 text-orange-700",
                      )}
                    >
                      {m.strength === "forte" ? t("Match forte") : t("Possibile")}
                    </Badge>
                    {puoAprireTesoreria&&<Button size="sm" variant="outline" disabled={confirming!==null||bulkRunning} onClick={()=>apri(m.tx.id)}>{t("Apri in Tesoreria")}</Button>}
                    <Button
                      size="sm"
                      className="h-8"
                      disabled={confirming !== null || bulkRunning}
                      onClick={() => confirmOne(m)}
                    >
                      {confirming === m.cost.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <>
                          <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> {t("Segna pagato")}
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {simula ? <DialogFooter><Button variant="outline" onClick={()=>setSimula(false)}>Esci dalla simulazione</Button></DialogFooter> : <DialogFooter className="gap-2 border-t pt-3 sm:justify-between">
          <p className="text-xs text-muted-foreground self-center">
            {(strong.length === 1 ? t("{n} proposte · {forti} match forte", { n: matches.length, forti: strong.length }) : t("{n} proposte · {forti} match forti", { n: matches.length, forti: strong.length }))}
            {done.size > 0 ? ` · ${(done.size === 1 ? t("{n} già chiuso", { n: done.size }) : t("{n} già chiusi", { n: done.size }))}` : ""}
          </p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Chiudi")}</Button>
            <Button
              disabled={isError || saldi.isError || saldi.isLoading || strong.length === 0 || bulkRunning || confirming !== null}
              onClick={confirmAllStrong}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {bulkRunning ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              {(strong.length === 1 ? t("Conferma {n} match forte", { n: strong.length }) : t("Conferma {n} match forti", { n: strong.length }))}
            </Button>
          </div>
        </DialogFooter>}
      </DialogContent>
    </Dialog>
    {open&&companyId&&puoAprireTesoreria&&aperto&&<Suspense fallback={null}><Movimento company={companyId} id={aperto} onClose={()=>{apri(null);segnala("");void refetch();if(ids.length)void saldi.refetch()}}/></Suspense>}
    </>
  );
}
