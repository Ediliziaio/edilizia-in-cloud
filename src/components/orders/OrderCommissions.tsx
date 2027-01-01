import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { CalendarIcon, Check, ChevronDown, Loader2, MinusCircle, MoreHorizontal, Pencil, Plus, PlusCircle, RotateCcw, Trash2, Undo2, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { formatCurrency } from "@/lib/formatters";
import { parseDecimalITStrict } from "@/lib/parseDecimalIT";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { calculateCommissionGross, calculateStoredCommissionNet, type CompensationMode } from "@/lib/commissions";
import { useCommercialiCommessa, type OrderSalesperson } from "@/hooks/useCommercialiCommessa";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { QUANDO_SI_PAGA, siSegnaPagata, situazioneProvvigione, type QuandoSiPaga } from "@/lib/orders/pagamentiProvvigione";
import { useProvvigioniMaturate } from "@/hooks/useProvvigioniMaturate";
import { PagamentiProvvigione } from "./PagamentiProvvigione";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Card } from "@/components/ui/card";
import { TestataSezione } from "./SezioneCommessa";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface CommissionLedgerEntry {
  id: string;
  order_salesperson_id: string;
  entry_type: string;
  amount_delta: number | string;
  balance_after: number | string;
  source: string;
  description: string | null;
  effective_date: string;
  created_at: string;
}

interface OrderCommissionsProps {
  orderId: string;
  /** Contratto più varianti approvate: la stessa base su cui il database calcola la percentuale sul venduto. */
  totalAmount: number;
  /** Incassato al netto dell'IVA. */
  collectedAmount: number;
  readOnly?: boolean;
}

interface Venditore {
  id: string;
  first_name: string;
  last_name: string;
  commission_type: string;
  commission_value: number;
  compensation_mode?: CompensationMode | null;
}

/** Quello che si sta scrivendo: si salva solo col pulsante, non a ogni tasto. */
interface Bozza {
  tipo: string;
  valore: string;
  decurtazione: string;
  prevista: string | null;
  quando: string;
}

type Modifica = Partial<Pick<OrderSalesperson,
  "commission_type" | "commission_value" | "deduction_amount" | "is_paid" | "paid_date" | "payment_expected_date" | "quando_si_paga">>;

const testoNumero = (n: number | null | undefined) => String(n ?? 0).replace(".", ",");
const giorno = (d: Date) => format(d, "yyyy-MM-dd");
/** Campo vuoto = zero; testo illeggibile o negativo = null. */
const leggi = (testo: string): number | null => {
  if (!testo.trim()) return 0;
  const n = parseDecimalITStrict(testo);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const COMMISSION_LEDGER_LABELS: Record<string, string> = {
  base: "Base calcolata",
  base_adjustment: "Ricalcolo base",
  deduction: "Decurtazione",
  deduction_adjustment: "Variazione decurtazione",
  payment_marked: "Pagamento segnato",
  payment_reopened: "Pagamento riaperto",
  payment_expected_updated: "Scadenza aggiornata",
  rule_changed: "Regola modificata",
  manual_bonus: "Bonus manuale",
  manual_malus: "Malus manuale",
  manual_adjustment: "Rettifica manuale",
  ai_adjustment: "Rettifica AI",
  system_note: "Nota sistema",
};

function ledgerAmount(entry: CommissionLedgerEntry): number {
  const amount = Number(entry.amount_delta ?? 0);
  return Number.isFinite(amount) ? amount : 0;
}

export function OrderCommissions({ orderId, totalAmount, collectedAmount, readOnly = false }: OrderCommissionsProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const { effectiveCompany } = useAuth();
  const confirm = useConfirm();

  const [daPagare, setDaPagare] = useState<OrderSalesperson | null>(null);
  const [dataPagamento, setDataPagamento] = useState<Date>(new Date());
  const [importoPagamento, setImportoPagamento] = useState("");
  const [inModifica, setInModifica] = useState<string | null>(null);
  const [aggiungi, setAggiungi] = useState(false);
  const [venditoreId, setVenditoreId] = useState("");
  const [bozza, setBozza] = useState<Bozza | null>(null);

  const venditoriLetti = useQuery({
    queryKey: ["salespeople-active", effectiveCompany?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("salespeople")
        .select("id, first_name, last_name, commission_type, commission_value, compensation_mode")
        .eq("company_id", effectiveCompany!.id)
        .eq("is_active", true)
        .order("last_name");
      if (error) throw error;
      return data as Venditore[];
    },
    enabled: !!effectiveCompany?.id && aggiungi,
  });

  const { data: commercialiLetti, isLoading, isError: erroreLettura, refetch } = useCommercialiCommessa(orderId);
  const orderSalespeople = commercialiLetti ?? [];
  // Rilettura fallita con dati già letti: si resta su quelli, i pop-up aperti qui sotto non si smontano (18/12/2026).
  const isError = erroreLettura && !commercialiLetti;

  const { data: commissionLedger = [] } = useQuery({
    queryKey: queryKeys.orders.commissionLedger(orderId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("order_commission_ledger" as never)
        .select("id, order_salesperson_id, entry_type, amount_delta, balance_after, source, description, effective_date, created_at")
        .eq("order_id", orderId)
        .order("created_at", { ascending: false });
      if (error) {
        if (error.code === "42P01" || error.code === "PGRST205") return [];
        throw error;
      }
      return (data as unknown as CommissionLedgerEntry[]) ?? [];
    },
    enabled: !!orderId,
  });

  const movimentiPerVenditore = useMemo(() => {
    const gruppi = new Map<string, CommissionLedgerEntry[]>();
    commissionLedger.forEach((entry) => {
      gruppi.set(entry.order_salesperson_id, [...(gruppi.get(entry.order_salesperson_id) ?? []), entry]);
    });
    return gruppi;
  }, [commissionLedger]);

  // La provvigione è un costo: con lei cambiano margine, cassa e scadenze, non solo questo riquadro.
  const ricarica = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.orderSalespeople.byOrder(orderId) });
    void queryClient.invalidateQueries({ queryKey: ["oes-salespeople", orderId] });
    void queryClient.invalidateQueries({ queryKey: ["orders-commissions-overview"] });
    refreshFinancialQueries(queryClient);
  };

  const maturate = useProvvigioniMaturate(effectiveCompany?.id, orderId, orderSalespeople.some((sp) => !!sp.quando_si_paga && sp.quando_si_paga !== "contratto"));

  const paga = useMutation({
    mutationFn: async ({ id, importo, data }: { id: string; importo: number; data: string }) => {
      const { error } = await supabase.from("provvigioni_pagamenti")
        .insert({ company_id: effectiveCompany!.id, order_salesperson_id: id, importo, data });
      if (error) throw error;
    },
    onSuccess: () => { ricarica(); setDaPagare(null); toast.success(t("Pagamento registrato")); },
    onError: () => toast.error(t("Errore"), { description: t("Impossibile registrare il pagamento.") }),
  });

  // Si manda solo ciò che cambia: riscrivere tipo e valore farebbe ricalcolare l'importo anche segnando un pagamento.
  const aggiorna = useMutation({
    mutationFn: async ({ id, ...modifica }: Modifica & { id: string }) => {
      // Senza permesso il database non dà errore: aggiorna zero righe. Si chiede l'id per non dire «salvato» a vuoto.
      const { data, error } = await supabase.from("order_salespeople").update(modifica).eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("nessuna riga aggiornata");
    },
    onSuccess: () => {
      ricarica();
      chiudi();
      setDaPagare(null);
      toast.success(t("Provvigione aggiornata"));
    },
    onError: () => {
      toast.error(t("Errore"), { description: t("Impossibile aggiornare la provvigione.") });
    },
  });

  const assegna = useMutation({
    mutationFn: async (nuovo: { salesperson_id: string; commission_type: string; commission_value: number; commission_amount: number }) => {
      const { error } = await supabase.from("order_salespeople").insert({ order_id: orderId, ...nuovo });
      if (error) throw error;
    },
    onSuccess: () => {
      ricarica();
      chiudi();
      toast.success(t("Commerciale aggiunto"));
    },
    onError: () => toast.error(t("Errore nell'aggiunta del commerciale")),
  });

  const rimuovi = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("order_salespeople").delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("nessuna riga rimossa");
    },
    onSuccess: () => {
      ricarica();
      toast.success(t("Commerciale rimosso"));
    },
    onError: () => toast.error(t("Errore nella rimozione del commerciale")),
  });

  function chiudi() {
    setInModifica(null);
    setAggiungi(false);
    setVenditoreId("");
    setBozza(null);
  }

  const lorda = (tipo: string, valore: number, compensationMode?: string | null) => calculateCommissionGross({
    commissionType: tipo, commissionValue: valore, compensationMode, totalAmount, collectedAmount,
  });

  /** «5% sul venduto»: la regola, non solo il suo nome. */
  const regola = (tipo: string, valore: number, compensationMode?: string | null) => {
    if (compensationMode === "fixed_only") return t("solo fisso");
    if (tipo === "fixed") return t("Importo fisso");
    if (tipo === "percentage_sold") return t("{n}% sul venduto", { n: testoNumero(valore) });
    if (tipo === "percentage_collected") return t("{n}% sull'incassato", { n: testoNumero(valore) });
    return tipo;
  };

  const netto = (sp: OrderSalesperson) => calculateStoredCommissionNet(sp.commission_amount, sp.deduction_amount);
  const situazione = (sp: OrderSalesperson) => situazioneProvvigione(sp, maturate.quota(sp));
  const totale = orderSalespeople.reduce((somma, sp) => somma + netto(sp), 0);
  const totaleDaPagare = orderSalespeople.reduce((somma, sp) => somma + situazione(sp).resta, 0);

  const valore = bozza ? leggi(bozza.valore) : null;
  const decurtazione = bozza ? leggi(bozza.decurtazione) : null;
  const pagamento = leggi(importoPagamento);
  const inPagamento = daPagare && situazione(daPagare);
  const pagamentoValido = !!inPagamento && pagamento !== null && pagamento > 0 && pagamento <= inPagamento.resta;
  const percentualeAlta = bozza?.tipo !== "fixed" && (valore ?? 0) > 100;
  const bozzaValida = valore !== null && decurtazione !== null && !percentualeAlta;

  if (isLoading) {
    return (
      <Card className="rounded-2xl p-3 shadow-none sm:px-4">
        <TestataSezione livello="h3" icona={<UserCheck />} titolo={t("Provvigioni Venditori")}
          azioni={<Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />} />
      </Card>
    );
  }

  if (isError) {
    return <p role="alert" className="rounded-lg border bg-background p-3 text-sm">
      {t("Commerciali e provvigioni non disponibili.")} <button type="button" className="underline" onClick={() => void refetch()}>{t("Riprova")}</button>
    </p>;
  }

  return (
    <>
      <Card className="rounded-2xl shadow-none">
        <div className="p-3 sm:px-4">
          {/* Telefono: senza commerciali il riquadro è una riga sola (titolo e «Aggiungi»). */}
          <TestataSezione livello="h3" icona={<UserCheck />} titolo={t("Provvigioni Venditori")}
            sotto={orderSalespeople.length === 0 && <span className="max-sm:hidden">{t("Nessun commerciale assegnato a questa commessa.")}</span>}
            azioni={!readOnly && (
              <Button variant="outline" size="sm" onClick={() => { chiudi(); setAggiungi(true); }}>
                <Plus className="h-4 w-4" /><span className="max-sm:hidden">{t("Aggiungi Commerciale")}</span><span className="sm:hidden">{t("Aggiungi")}</span>
              </Button>
            )} />
        </div>

        {orderSalespeople.length > 0 && (
          <ul className="divide-y border-t">
            {orderSalespeople.map(rigaVenditore)}
          </ul>
        )}

        {orderSalespeople.length > 1 && (
          <dl className="flex flex-wrap items-baseline justify-end gap-x-6 gap-y-1 border-t px-4 py-3 text-sm sm:px-4">
            <div className="flex items-baseline gap-2">
              <dt className="text-muted-foreground">{t("Da pagare")}</dt>
              <dd className="tabular-nums">{formatCurrency(totaleDaPagare)}</dd>
            </div>
            <div className="flex items-baseline gap-2">
              <dt className="text-muted-foreground">{t("Totale Provvigioni")}</dt>
              <dd className="font-semibold tabular-nums">{formatCurrency(totale)}</dd>
            </div>
          </dl>
        )}
      </Card>

      <Dialog open={!!daPagare} onOpenChange={(aperto) => { if (!aperto) setDaPagare(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Data pagamento provvigione")}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center gap-4 py-4">
            {daPagare && (
              <p className="text-sm text-muted-foreground">
                {t("Provvigione di")}{" "}
                <span className="font-medium text-foreground">{nome(daPagare)} · {formatCurrency(netto(daPagare))}</span>
              </p>
            )}
            {inPagamento && (
              <div className="w-full space-y-1.5">
                <Label htmlFor="importo-provvigione" className="text-xs">{t("Importo pagato")}</Label>
                <Input id="importo-provvigione" inputMode="decimal" value={importoPagamento} aria-invalid={!pagamentoValido}
                  onChange={(e) => setImportoPagamento(e.target.value)} />
                <p className={cn("text-xs", pagamentoValido ? "text-muted-foreground" : "text-destructive")}>
                  {pagamentoValido ? t("Da pagare {importo}. Puoi pagarla anche in più volte.", { importo: formatCurrency(inPagamento.resta) })
                    : t("Scrivi un importo fino a {importo}.", { importo: formatCurrency(inPagamento.resta) })}
                </p>
                {pagamentoValido && pagamento > inPagamento.pagabile && (
                  <p role="alert" className="text-xs text-orange-800 dark:text-orange-300">
                    {t("Maturati finora {importo}: il resto è un anticipo.", { importo: formatCurrency(inPagamento.pagabile) })}
                  </p>
                )}
              </div>
            )}
            <Calendar
              mode="single"
              selected={dataPagamento}
              onSelect={(date) => date && setDataPagamento(date)}
              disabled={(date) => date > new Date()}
              autoFocus
              className="pointer-events-auto p-3"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDaPagare(null)}>{t("Annulla")}</Button>
            <Button
              disabled={aggiorna.isPending || paga.isPending || !pagamentoValido}
              onClick={() => {
                if (!daPagare || !inPagamento || !pagamentoValido || pagamento === null) return;
                if (siSegnaPagata(daPagare.commission_type, pagamento, inPagamento.resta)) aggiorna.mutate({ id: daPagare.id, is_paid: true, paid_date: giorno(dataPagamento) });
                else paga.mutate({ id: daPagare.id, importo: pagamento, data: giorno(dataPagamento) });
              }}
            >
              {t("Conferma pagamento")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {finestraAggiungi()}
    </>
  );

  function nome(sp: OrderSalesperson) {
    return `${sp.salesperson.first_name} ${sp.salesperson.last_name}`.trim();
  }

  function rigaVenditore(sp: OrderSalesperson) {
    const movimenti = movimentiPerVenditore.get(sp.id) ?? [];
    const soloFisso = sp.salesperson.compensation_mode === "fixed_only";
    const daImpostare = !soloFisso && !sp.is_paid && Number(sp.commission_value) === 0;
    const { pagato, resta, maturato, pagabile } = situazione(sp);
    const pagamenti = sp.pagamenti ?? [];
    const conRegola = !!sp.quando_si_paga && sp.quando_si_paga !== "contratto";
    const inRitardo = !sp.is_paid && !!sp.payment_expected_date && sp.payment_expected_date < giorno(new Date());
    // Una provvigione pagata resta la cifra versata: se poi il venduto cambia, lo si dice.
    const adesso = sp.is_paid && sp.commission_type === "percentage_sold"
      ? calculateStoredCommissionNet(lorda(sp.commission_type, sp.commission_value, sp.salesperson.compensation_mode), sp.deduction_amount)
      : null;
    const dataLunga = (iso: string) => format(new Date(iso), "d MMMM yyyy", { locale: dateFnsCampo() });

    return (
      <li key={sp.id} className="px-4 py-3 sm:px-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1 basis-40">
            <p className="font-medium">{nome(sp)}</p>
            <p className="text-sm text-muted-foreground">
              {regola(sp.commission_type, sp.commission_value, sp.salesperson.compensation_mode)}
              {Number(sp.deduction_amount) > 0 && <> · {t("Decurtazione")} {formatCurrency(sp.deduction_amount)}</>}
            </p>
            {daImpostare && <p className="text-sm text-orange-800 dark:text-orange-300">{t("Provvigione a zero: imposta la percentuale o l'importo.")}</p>}
            {adesso !== null && Math.abs(adesso - netto(sp)) > 0.01 && (
              <p className="text-sm text-orange-800 dark:text-orange-300">
                {t("Col venduto di adesso sarebbe {importo}. Per ricalcolarla, annulla il pagamento.", { importo: formatCurrency(adesso) })}
              </p>
            )}
            {conRegola && !sp.is_paid && (
              <p className="text-sm text-muted-foreground">
                {t(QUANDO_SI_PAGA[sp.quando_si_paga as QuandoSiPaga] ?? "")} · {maturate.quota(sp) === undefined
                  ? t(maturate.nonLetta ? "Maturato non disponibile" : "Caricamento…")
                  : t("Maturati {importo}", { importo: formatCurrency(maturato) })}
              </p>
            )}
            {!sp.is_paid && sp.payment_expected_date && (
              <p className={cn("text-sm", inRitardo ? "text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>
                {t("Pagamento previsto il {data}", { data: dataLunga(sp.payment_expected_date) })}
              </p>
            )}
          </div>

          <div className="text-right">
            <p className="text-lg font-semibold tabular-nums">{formatCurrency(netto(sp))}</p>
            <p className={cn("flex items-center justify-end gap-1 text-xs", sp.is_paid ? "text-green-700" : "text-muted-foreground")}>
              {sp.is_paid && <Check className="h-3 w-3" />}
              {sp.is_paid ? (sp.paid_date ? t("Pagata il {data}", { data: dataLunga(sp.paid_date) }) : t("Pagata"))
                : pagato > 0 ? (resta > 0 ? t("Pagati {pagato} · restano {resta}", { pagato: formatCurrency(pagato), resta: formatCurrency(resta) }) : t("Pagata finora"))
                : t(conRegola && pagabile <= 0 ? "Da maturare" : "Da pagare")}
            </p>
          </div>

          {!readOnly && (
            <div className="flex items-center gap-1 max-sm:w-full max-sm:justify-end">
              {resta > 0 && (
                <Button variant="outline" size="sm" onClick={() => { setDataPagamento(new Date()); setImportoPagamento(testoNumero(pagabile > 0 ? pagabile : resta)); setDaPagare(sp); }}>
                  {t("Segna pagata")}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={t("Azioni sulla provvigione di {nome}", { nome: nome(sp) })}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => {
                    setBozza({
                      tipo: sp.commission_type, valore: testoNumero(sp.commission_value),
                      decurtazione: testoNumero(sp.deduction_amount), prevista: sp.payment_expected_date,
                      quando: sp.quando_si_paga || "contratto",
                    });
                    setInModifica(sp.id);
                  }}>
                    <Pencil className="mr-2 h-4 w-4" />{t("Modifica")}
                  </DropdownMenuItem>
                  {/* Pagata in più volte: si annulla un pagamento alla volta, dall'elenco sotto. */}
                  {sp.is_paid && pagamenti.length <= 1 && (
                    <DropdownMenuItem onSelect={() => aggiorna.mutate({ id: sp.id, is_paid: false, paid_date: null })}>
                      <Undo2 className="mr-2 h-4 w-4" />{t("Annulla pagamento")}
                    </DropdownMenuItem>
                  )}
                  {/* Pagata non si toglie: sparirebbero anche cifra e data. Prima si annulla il pagamento. */}
                  {pagato === 0 && !sp.is_paid && (
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => void chiediRimozione(sp)}>
                      <Trash2 className="mr-2 h-4 w-4" />{t("Rimuovi")}
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </div>

        {(pagamenti.length > 1 || (!sp.is_paid && pagamenti.length > 0)) && (
          <div className="mt-2"><PagamentiProvvigione pagamenti={pagamenti} readOnly={readOnly} onTolto={ricarica} /></div>
        )}

        {!readOnly && inModifica === sp.id && bozza && (
          <form className="mt-3 space-y-3 rounded-lg bg-muted/40 p-3" onSubmit={(e) => {
            e.preventDefault();
            if (!bozzaValida || valore === null || decurtazione === null) return;
            const modifica: Modifica = {};
            if (bozza.tipo !== sp.commission_type) modifica.commission_type = bozza.tipo;
            if (valore !== Number(sp.commission_value)) modifica.commission_value = valore;
            if (decurtazione !== Number(sp.deduction_amount)) modifica.deduction_amount = decurtazione;
            if (bozza.prevista !== sp.payment_expected_date) modifica.payment_expected_date = bozza.prevista;
            if (bozza.quando !== (sp.quando_si_paga || "contratto")) modifica.quando_si_paga = bozza.quando;
            if (Object.keys(modifica).length === 0) chiudi();
            else aggiorna.mutate({ id: sp.id, ...modifica });
          }}>
            {campiRegola(sp.id, sp.salesperson.compensation_mode, sp)}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={chiudi}>{t("Annulla")}</Button>
              <Button type="submit" size="sm" disabled={!bozzaValida || aggiorna.isPending}>{t("Salva")}</Button>
            </div>
          </form>
        )}

        {movimenti.length > 0 && (
          <Collapsible className="mt-1">
            <CollapsibleTrigger className="group flex items-center gap-1 py-1 text-xs text-muted-foreground hover:text-foreground">
              <ChevronDown className="h-3.5 w-3.5 transition-transform group-data-[state=open]:rotate-180" />
              {t("Movimenti ({n})", { n: movimenti.length })}
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ul className="max-h-56 space-y-1 overflow-y-auto py-1">
                {movimenti.map((entry) => {
                  const importo = ledgerAmount(entry);
                  const Icona = importo > 0 ? PlusCircle : importo < 0 ? MinusCircle : RotateCcw;
                  return (
                    <li key={entry.id} className="flex items-center gap-2 text-xs">
                      <Icona className={cn("h-3.5 w-3.5 shrink-0", importo > 0 ? "text-green-600" : importo < 0 ? "text-red-600" : "text-muted-foreground")} />
                      <span className="min-w-0 flex-1">
                        {entry.description || (COMMISSION_LEDGER_LABELS[entry.entry_type] ? t(COMMISSION_LEDGER_LABELS[entry.entry_type]) : t("Movimento"))}
                        <span className="ml-2 text-muted-foreground">{format(new Date(entry.created_at), "dd/MM/yy HH:mm", { locale: dateFnsCampo() })}</span>
                      </span>
                      {importo !== 0 && <span className="shrink-0 font-medium tabular-nums">{formatCurrency(importo)}</span>}
                    </li>
                  );
                })}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        )}
      </li>
    );
  }

  async function chiediRimozione(sp: OrderSalesperson) {
    const ok = await confirm({
      title: t("Rimuovere il venditore dalla commessa?"),
      description: t("La provvigione di {nome} verrà rimossa da questa commessa.", { nome: nome(sp) }),
      confirmLabel: t("Rimuovi"),
      variant: "destructive",
    });
    if (ok) rimuovi.mutate(sp.id);
  }

  /** Tipo e valore, uguali per chi si aggiunge e per chi si modifica; decurtazione e data solo in modifica. */
  function campiRegola(id: string, compensationMode: string | null | undefined, sp?: OrderSalesperson) {
    if (!bozza) return null;
    const fisso = bozza.tipo === "fixed";
    const cambia = (parte: Partial<Bozza>) => setBozza({ ...bozza, ...parte });
    // Regola non toccata: vale l'importo già calcolato dal database.
    const invariata = !!sp && bozza.tipo === sp.commission_type && valore === Number(sp.commission_value);
    const base = invariata ? Number(sp.commission_amount) : lorda(bozza.tipo, valore ?? 0, compensationMode);
    return (
      <>
        <div className={cn("grid gap-3", sp ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-2")}>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-tipo`} className="text-xs">{t("Tipo")}</Label>
            <Select value={bozza.tipo} onValueChange={(tipo) => cambia({ tipo })}>
              <SelectTrigger id={`${id}-tipo`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="percentage_sold">{t("% sul Venduto")}</SelectItem>
                <SelectItem value="percentage_collected">{t("% sull'Incassato")}</SelectItem>
                <SelectItem value="fixed">{t("Importo Fisso")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-valore`} className="text-xs">{fisso ? t("Importo (€)") : t("Percentuale (%)")}</Label>
            <Input id={`${id}-valore`} inputMode="decimal" value={bozza.valore}
              aria-invalid={valore === null || percentualeAlta} onChange={(e) => cambia({ valore: e.target.value })} />
          </div>
          {sp && (
            <>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-decurtazione`} className="text-xs">{t("Decurtazione (€)")}</Label>
                <Input id={`${id}-decurtazione`} inputMode="decimal" value={bozza.decurtazione}
                  aria-invalid={decurtazione === null} onChange={(e) => cambia({ decurtazione: e.target.value })} />
              </div>
              {!sp.is_paid && (
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-prevista`} className="text-xs">{t("Data pagamento prevista")}</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button id={`${id}-prevista`} type="button" variant="outline" className={cn("w-full justify-start px-3 font-normal", !bozza.prevista && "text-muted-foreground")}>
                        <CalendarIcon className="mr-2 h-4 w-4 shrink-0" />
                        <span className="truncate">{bozza.prevista ? format(new Date(bozza.prevista), "d MMM yyyy", { locale: dateFnsCampo() }) : t("Seleziona data prevista")}</span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={bozza.prevista ? new Date(bozza.prevista) : undefined}
                        onSelect={(date) => cambia({ prevista: date ? giorno(date) : null })}
                        autoFocus
                        className="pointer-events-auto p-3"
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              )}
            </>
          )}
        </div>
        {sp && !sp.is_paid && (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-quando`} className="text-xs">{t("Quando si paga")}</Label>
            <Select value={bozza.quando} onValueChange={(quando) => cambia({ quando })}>
              <SelectTrigger id={`${id}-quando`} className="sm:max-w-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(QUANDO_SI_PAGA).map(([v, testo]) => <SelectItem key={v} value={v}>{t(testo)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}
        {bozzaValida ? (
          <p className="text-sm text-muted-foreground">
            {t("Provvigione")}{" "}
            <span className="font-semibold tabular-nums text-foreground">{formatCurrency(calculateStoredCommissionNet(base, decurtazione))}</span>
            {bozza.tipo === "percentage_collected" && <> · {t("Cresce con gli incassi della commessa.")}</>}
          </p>
        ) : (
          <p role="alert" className="text-sm text-destructive">
            {percentualeAlta ? t("La percentuale non può superare 100.") : t("Scrivi un numero valido, per esempio 2,5.")}
          </p>
        )}
      </>
    );
  }

  function finestraAggiungi() {
    const venditori = venditoriLetti.data ?? [];
    const assegnati = new Set(orderSalespeople.map(sp => sp.salesperson_id));
    const liberi = venditori.filter(v => !assegnati.has(v.id));
    const scelto = liberi.find(v => v.id === venditoreId);
    const soloFisso = scelto?.compensation_mode === "fixed_only";
    return (
      <Dialog open={aggiungi} onOpenChange={(aperto) => { if (!aperto) chiudi(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Aggiungi Commerciale")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            {venditoriLetti.isError ? (
              <p role="alert" className="text-sm">
                {t("Commerciali e provvigioni non disponibili.")} <button type="button" className="underline" onClick={() => void venditoriLetti.refetch()}>{t("Riprova")}</button>
              </p>
            ) : !venditoriLetti.data ? (
              <p className="text-sm text-muted-foreground">{t("Caricamento…")}</p>
            ) : liberi.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {venditori.length === 0 ? t("Non c'è ancora nessun commerciale attivo.") : t("Tutti i commerciali sono già assegnati a questa commessa.")}{" "}
                <Link className="underline" to="/azienda/impostazioni/persone?tab=venditori">{t("Apri impostazioni")}</Link>
              </p>
            ) : (
              <Select value={venditoreId} onValueChange={(id) => {
                const v = liberi.find(x => x.id === id);
                setVenditoreId(id);
                if (v) setBozza({ tipo: v.commission_type, valore: testoNumero(v.commission_value), decurtazione: "0", prevista: null, quando: "contratto" });
              }}>
                <SelectTrigger aria-label={t("Commerciale")}>
                  <SelectValue placeholder={t("Seleziona commerciale")} />
                </SelectTrigger>
                <SelectContent>
                  {liberi.map(v => <SelectItem key={v.id} value={v.id}>{v.first_name} {v.last_name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            {scelto && (soloFisso
              ? <p className="text-sm text-muted-foreground">{t("Ha solo un compenso fisso: su questa commessa la provvigione è zero.")}</p>
              : campiRegola("nuovo", scelto.compensation_mode))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={chiudi}>{t("Annulla")}</Button>
            <Button
              disabled={!scelto || !bozza || !bozzaValida || assegna.isPending}
              onClick={() => {
                if (!scelto || !bozza || valore === null) return;
                assegna.mutate({
                  salesperson_id: scelto.id, commission_type: bozza.tipo, commission_value: valore,
                  commission_amount: lorda(bozza.tipo, valore, scelto.compensation_mode),
                });
              }}
            >
              {assegna.isPending && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}
              {t("Aggiungi")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
}
