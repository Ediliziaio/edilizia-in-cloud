import { usePaymentCommandRpc } from "@/hooks/usePaymentCommandRpc";
import { registerExpensePayment, reverseExpensePayments } from "@/lib/orders/expensePayments";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, addMonths, addQuarters, addYears, differenceInMonths } from "date-fns";
import { it } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { pretendiRigheToccate } from "@/lib/impostazioni/erroriPerUtente";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { toast } from "@/hooks/use-toast";
import { calculateNetFromGross } from "@/lib/vatUtils";
import { parseDecimalITStrict as parseCostDecimal } from "@/lib/parseDecimalIT";
import { queryKeys } from "@/lib/queryKeys";
import { logger } from "@/utils/logger";

const PAGAMENTO_ARTICOLO_NEGATO = "Il pagamento di un articolo della commessa lo segna chi ha il permesso «Modifica commesse». Chiedi al titolare dell'azienda di darti l'accesso.";
const PAGAMENTO_DITTA_NEGATO = "Il pagamento di una ditta della commessa lo segna chi ha i permessi «Modifica commesse» e «Costi». Chiedi al titolare dell'azienda di darti l'accesso.";

export interface CostFormData {
  name: string;
  cost_type: string;
  amount: string;
  category: string;
  recurrence: string;
  due_date: string;
  notes: string;
  order_id: string;
  supplier_id: string;
  vat_rate: string;
  is_gross: boolean;
  end_date: string;
  recurrence_auto: boolean;
  allocations?: Array<{ order_id: string; pct: number }>;
  /** Da cosa si conta la scadenza: data fattura, fine mese, consegna… */
  trigger_evento?: string;
  /** Giorni di dilazione dalla base ('30 gg data fattura'). */
  giorni_dilazione?: number;
  /** Giorni di anticipo dell'avviso "stanno per uscire i soldi". */
  giorni_preavviso?: number;
}

/** Conserva esplicitamente le condizioni salvate anche se si modifica solo il nome. */
export function condizioniCosto(costo: {
  allocations?: unknown;
  trigger_evento?: string | null;
  giorni_dilazione?: number | null;
  giorni_preavviso?: number | null;
}) {
  const raw: unknown = typeof costo.allocations === "string" ? JSON.parse(costo.allocations) : costo.allocations ?? [];
  if (!Array.isArray(raw)) throw new Error("Riparto non leggibile");
  const allocations = raw.map(v => {
    if (!v || typeof v.order_id !== "string" || !v.order_id.trim() || v.pct == null || !Number.isFinite(Number(v.pct))) {
      throw new Error("Riparto non leggibile");
    }
    return { order_id: String(v.order_id), pct: Number(v.pct) };
  });
  return {
    allocations,
    trigger_evento: costo.trigger_evento ?? "data_fissa",
    giorni_dilazione: costo.giorni_dilazione ?? 0,
    giorni_preavviso: costo.giorni_preavviso ?? 7,
  };
}

export const defaultFormData: CostFormData = {
  trigger_evento: "data_fissa",
  giorni_dilazione: 0,
  giorni_preavviso: 7,
  name: "",
  cost_type: "fixed",
  amount: "",
  category: "",
  // "once": la maggior parte dei costi registrati a mano sono spese singole
  // (F24 di marzo, una fornitura, una parcella). Col vecchio default "monthly"
  // chi non toccava il campo creava ricorrenze eterne senza volerlo.
  recurrence: "once",
  due_date: "",
  notes: "",
  order_id: "",
  supplier_id: "",
  vat_rate: "22",
  is_gross: false,
  end_date: "",
  recurrence_auto: false,
};

const VALID_COST_TYPES = new Set(["fixed", "variable"]);
const VALID_RECURRENCES = new Set(["once", "monthly", "quarterly", "yearly"]);

export { parseCostDecimal };

function isValidDateField(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return !Number.isNaN(new Date(`${value}T00:00:00`).getTime());
}

function normalizeAllocations(
  allocations: CostFormData["allocations"],
): Array<{ order_id: string; pct: number }> {
  const normalized: Array<{ order_id: string; pct: number }> = [];

  for (const allocation of allocations ?? []) {
    const pct = Number(allocation.pct);
    const orderId = allocation.order_id?.trim();

    if (!Number.isFinite(pct)) {
      throw new Error("Percentuale allocazione non valida.");
    }
    if (pct < 0 || pct > 100) {
      throw new Error("Le allocazioni devono essere comprese tra 0% e 100%.");
    }
    if (pct > 0 && !orderId) {
      throw new Error("Ogni allocazione maggiore di 0% deve avere un ordine collegato.");
    }
    if (pct > 0 && orderId) {
      normalized.push({ order_id: orderId, pct });
    }
  }

  const totalPct = normalized.reduce((sum, allocation) => sum + allocation.pct, 0);
  if (totalPct > 100) {
    throw new Error("Il totale delle allocazioni non può superare il 100%.");
  }

  return normalized;
}

export function validateCostFormData(data: CostFormData) {
  const name = data.name.trim();
  if (!name) throw new Error("La descrizione del costo è obbligatoria.");

  const amount = parseCostDecimal(data.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("L'importo deve essere maggiore di zero.");
  }

  const vatRate = parseCostDecimal(data.vat_rate);
  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) {
    throw new Error("L'aliquota IVA deve essere compresa tra 0% e 100%.");
  }

  const costType = VALID_COST_TYPES.has(data.cost_type) ? data.cost_type : "fixed";
  const recurrence = VALID_RECURRENCES.has(data.recurrence) ? data.recurrence : "once";

  if (!data.due_date || !isValidDateField(data.due_date)) {
    throw new Error("La data di scadenza è obbligatoria e deve essere valida.");
  }
  if (recurrence !== "once" && data.end_date) {
    if (!isValidDateField(data.end_date)) {
      throw new Error("La data fine contratto deve essere valida.");
    }
    if (new Date(`${data.end_date}T00:00:00`) < new Date(`${data.due_date}T00:00:00`)) {
      throw new Error("La data fine contratto non può precedere la prima scadenza.");
    }
  }

  return {
    name,
    amount,
    vatRate,
    costType,
    recurrence,
    dueDate: data.due_date,
    endDate: recurrence !== "once" ? data.end_date : "",
    allocations: normalizeAllocations(data.allocations),
  };
}

export function calculatePeriodsFromDates(dueDate: string, endDate: string, recurrence: string): number {
  if (!dueDate || !endDate) return 0;
  const start = new Date(dueDate);
  const end = new Date(endDate);
  if (end <= start) return 0;
  const diffM = differenceInMonths(end, start);
  if (recurrence === "monthly") return diffM + 1;
  if (recurrence === "quarterly") return Math.floor(diffM / 3) + 1;
  if (recurrence === "yearly") return (end.getFullYear() - start.getFullYear()) + 1;
  return 1;
}

function getNextDate(baseDate: Date, recurrence: string, offset: number): Date {
  if (recurrence === "monthly") return addMonths(baseDate, offset);
  if (recurrence === "quarterly") return addQuarters(baseDate, offset);
  if (recurrence === "yearly") return addYears(baseDate, offset);
  return baseDate;
}

export { getNextDate };

interface UseMutationsOptions {
  companyId: string | undefined;
  editingCostId: string | null;
  formRecurrence: string;
  onSaveSuccess: () => void;
  onPaySuccess: () => void;
}

export function useCompanyCostsMutations({
  companyId,
  editingCostId,
  formRecurrence,
  onSaveSuccess,
  onPaySuccess,
}: UseMutationsOptions) {
  const queryClient = useQueryClient();
  const paymentRpc=usePaymentCommandRpc(companyId);

  const invalidateCosts = () => {
    refreshFinancialQueries(queryClient);

  };

  const invalidateOrderItems = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.costs.orderItems(companyId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.cashflow.companyCosts(companyId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.cashflow.summary(companyId) });
  };

  const invalidateExtTeams = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.costs.externalTeams(companyId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.cashflow.companyCosts(companyId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.cashflow.summary(companyId) });
  };

  const invalidateCommissions = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.costs.commissions(companyId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.cashflow.companyCosts(companyId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.cashflow.summary(companyId) });
  };

  // Save (create/update) mutation
  const saveMutation = useMutation({
    mutationFn: async (data: CostFormData) => {
      const normalized = validateCostFormData(data);
      const vatRate = normalized.vatRate;
      let netAmount = normalized.amount;

      if (data.is_gross && vatRate > 0) {
        const { netAmount: net } = calculateNetFromGross(netAmount, vatRate);
        netAmount = net;
      }

      const basePayload = {
        company_id: companyId!,
        name: normalized.name,
        cost_type: normalized.costType,
        amount: netAmount,
        category: data.category || null,
        recurrence: normalized.recurrence,
        notes: data.notes || null,
        order_id: data.order_id && data.order_id !== "none" ? data.order_id : null,
        supplier_id: data.supplier_id && data.supplier_id !== "none" ? data.supplier_id : null,
        vat_rate: vatRate,
        recurrence_auto: normalized.recurrence !== "once" ? (data.recurrence_auto || false) : false,
        recurrence_end_date: normalized.endDate || null,
        allocations: normalized.allocations,
        // Termini di pagamento come dato: senza questi la scadenza resta
        // quella digitata e non segue la fattura del fornitore.
        trigger_evento: data.trigger_evento || 'data_fissa',
        giorni_dilazione: Number(data.giorni_dilazione) || 0,
        giorni_preavviso: Number.isFinite(Number(data.giorni_preavviso)) ? Number(data.giorni_preavviso) : 7,
      };

      if (editingCostId) {
        const { data: modificate, error } = await supabase.from("company_costs").update({ ...basePayload, due_date: normalized.dueDate }).eq("id", editingCostId).select("id");
        if (error) throw error;
        pretendiRigheToccate(modificate);

        // Generate missing future occurrences — bulk INSERT (1 query check + 1 INSERT)
        let additionalCreated = 0;
        if (normalized.recurrence !== "once" && normalized.endDate && normalized.dueDate) {
          const periods = calculatePeriodsFromDates(normalized.dueDate, normalized.endDate, normalized.recurrence);
          const baseDate = new Date(normalized.dueDate);
          const allDates: string[] = [];
          for (let i = 0; i < periods; i++) {
            const dateStr = format(getNextDate(baseDate, normalized.recurrence, i), "yyyy-MM-dd");
            if (dateStr !== normalized.dueDate) allDates.push(dateStr);
          }
          if (allDates.length > 0) {
            const { data: existing } = await supabase
              .from("company_costs")
              .select("due_date")
              .eq("company_id", companyId!)
              .eq("name", normalized.name)
              .in("due_date", allDates);
            const existingDates = new Set((existing || []).map((r: any) => r.due_date));
            const datesToInsert = allDates.filter(d => !existingDates.has(d));
            if (datesToInsert.length > 0) {
              // Le occorrenze nascono "once": la voce ricorrente e' UNA (quella
              // editata). Se ereditassero "monthly", il run-rate dei fissi le
              // conterebbe tutte come voci mensili piene (il xN delle demo).
              const { error: insertErr } = await supabase.from("company_costs").insert(
                datesToInsert.map(d => ({
                  ...basePayload, recurrence: "once", recurrence_auto: false,
                  recurrence_end_date: null as string | null, due_date: d, is_paid: false,
                }))
              );
              if (insertErr) throw insertErr;
              additionalCreated = datesToInsert.length;
            }
          }
        }

        return { created: 1 + additionalCreated, isEdit: true, additionalCreated };
      }

      const baseDate = new Date(normalized.dueDate);
      let created = 0;

      if (normalized.recurrence !== "once" && normalized.endDate && normalized.dueDate) {
        // Bulk path: genera tutte le date → 1 check duplicati → 1 INSERT
        const periods = calculatePeriodsFromDates(normalized.dueDate, normalized.endDate, normalized.recurrence);
        const allDates: string[] = [];
        for (let i = 0; i < (periods > 0 ? periods : 1); i++) {
          allDates.push(format(getNextDate(baseDate, normalized.recurrence, i), "yyyy-MM-dd"));
        }
        const { data: existing } = await supabase
          .from("company_costs")
          .select("due_date")
          .eq("company_id", companyId!)
          .eq("name", normalized.name)
          .in("due_date", allDates);
        const existingDates = new Set((existing || []).map((r: any) => r.due_date));
        const datesToInsert = allDates.filter(d => !existingDates.has(d));
        if (datesToInsert.length > 0) {
          // Solo la prima riga e' la voce ricorrente (la "madre"); le
          // occorrenze successive nascono "once", altrimenti ognuna conta
          // come costo mensile pieno nel run-rate dei fissi.
          const { error } = await supabase.from("company_costs").insert(
            datesToInsert.map(d => (d === allDates[0]
              ? { ...basePayload, due_date: d, is_paid: false }
              : { ...basePayload, recurrence: "once", recurrence_auto: false,
                  recurrence_end_date: null as string | null, due_date: d, is_paid: false }))
          );
          if (error) throw error;
          created = datesToInsert.length;
        }
      } else {
        // Single INSERT
        const { error } = await supabase.from("company_costs").insert({
          ...basePayload,
          due_date: normalized.dueDate,
          is_paid: false,
        });
        if (error) throw error;
        created = 1;
      }

      return { created, isEdit: false, periods: created, baseDate };
    },
    onSuccess: (result) => {
      invalidateCosts();
      onSaveSuccess();

      if (result.isEdit) {
        if (result.additionalCreated && result.additionalCreated > 0) {
          toast({ title: "Costo aggiornato", description: `Creati ${result.additionalCreated} nuovi costi ricorrenti` });
        } else {
          toast({ title: "Costo aggiornato" });
        }
      } else if (result.created > 1) {
        const baseDate = result.baseDate as Date;
        const lastDate = getNextDate(baseDate, formRecurrence, result.created - 1);
        toast({
          title: `Creati ${result.created} costi`,
          description: `Da ${format(baseDate, "MMM yyyy", { locale: it })} a ${format(lastDate, "MMM yyyy", { locale: it })}`,
        });
      } else {
        toast({ title: result.created > 0 ? "Costo aggiunto" : "Costo già esistente (duplicato ignorato)" });
      }
    },
    onError: (error) => {
      toast({
        title: "Errore nel salvataggio",
        description: error instanceof Error ? error.message : undefined,
        variant: "destructive",
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("company_costs").delete().eq("id", id).select("id");
      if (error) throw error;
      pretendiRigheToccate(data);
    },
    onSuccess: () => {
      invalidateCosts();
      toast({ title: "Costo eliminato" });
    },
    onError: (error) => {
      toast({ title: "Errore nell'eliminazione", description: messaggioErrore(error), variant: "destructive" });
    },
  });

  const deleteGroupMutation = useMutation({
    mutationFn: async (name: string) => {
      const { data, error } = await supabase
        .from("company_costs")
        .delete()
        .eq("company_id", companyId!)
        .eq("name", name)
        .select("id");
      if (error) throw error;
      return { name, count: data?.length || 0 };
    },
    onSuccess: (result) => {
      invalidateCosts();
      toast({ title: `Eliminati ${result.count} costi "${result.name}"` });
    },
    onError: () => {
      toast({ title: "Errore nell'eliminazione", variant: "destructive" });
    },
  });

  const bulkDeleteMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const { data, error } = await supabase.from("company_costs").delete().in("id", ids).select("id");
      if (error) throw error;
      pretendiRigheToccate(data);
      // Quelli davvero eliminati: alcuni possono restare perché protetti.
      return data.length;
    },
    onSuccess: (count) => {
      invalidateCosts();
      toast({ title: `Eliminati ${count} costi` });
    },
    onError: () => {
      toast({ title: "Errore nell'eliminazione", variant: "destructive" });
    },
  });

  // Una sola transazione server per stato, cassa e scadenze; storni tracciati.
  const paymentError = (error: Error) => {
    logger.error('Payment error:', error);
    toast({title:'Pagamento non registrato',description:error.message,variant:'destructive'});
  };
  const bulkMarkPaidMutation = useMutation({
    onSettled: () => refreshFinancialQueries(queryClient),
    mutationFn: async (ids: string[]) => {
      const {error} = await paymentRpc('registra_pagamenti_costi',{p_ids:ids,p_data:format(new Date(),'yyyy-MM-dd')});
      if(error) throw new Error(error.message);
      return ids.length;
    },
    onSuccess: count => toast({title:`${count} costi e contabilità aggiornati`}),
    onError: paymentError,
  });
  const bulkMarkUnpaidMutation = useMutation({
    onSettled: () => refreshFinancialQueries(queryClient),
    mutationFn: async (ids: string[]) => {
      const {error} = await paymentRpc('registra_pagamenti_costi',{p_ids:ids,p_storno:true});
      if(error) throw new Error(error.message);
      return ids.length;
    },
    onSuccess: count => toast({title:`${count} registrazioni stornate, storico conservato`}),
    onError: paymentError,
  });
  const markPaidMutation = useMutation({
    mutationFn: async ({id,date,paymentMethod}:{id:string;date:string;paymentMethod?:string}) => {
      await registerExpensePayment({costId:id,requestId:crypto.randomUUID(),date,method:paymentMethod},paymentRpc);
    },
    onSuccess: () => {invalidateCosts();onPaySuccess();toast({title:'Pagamento e contabilità aggiornati'});},
    onError: paymentError,
  });
  const markUnpaidMutation = useMutation({
    mutationFn: (id:string)=>reverseExpensePayments(id,paymentRpc),
    onSuccess: () => {invalidateCosts();toast({title:'Registrazione stornata, storico conservato'});},
    onError: paymentError,
  });

  const markOrderItemPaidMutation = useMutation({
    mutationFn: async ({ id, date, paymentType }: { id: string; date: string; paymentType?: "single" | "deposit" | "balance" }) => {
      let updateData: any;
      if (paymentType === "deposit") updateData = { deposit_paid: true, deposit_paid_date: date };
      else if (paymentType === "balance") updateData = { balance_paid: true, balance_paid_date: date };
      else updateData = { is_paid: true, paid_date: date };
      const { data: righe, error } = await supabase.from("order_items").update(updateData).eq("id", id).select("id");
      if (error) throw error;
      // Nessuna riga scritta: la regola del database non lo concede. Prima diceva «segnato come pagato».
      if (!righe?.length) throw new Error(PAGAMENTO_ARTICOLO_NEGATO);
    },
    onSuccess: () => {
      invalidateOrderItems();
      onPaySuccess();
      toast({ title: "Articolo segnato come pagato" });
    },
    onError: (error) => {
      logger.error("Payment error:", error);
      toast({ title: "Errore nel salvataggio del pagamento", description: (error as { message?: string } | null)?.message, variant: "destructive" });
    },
  });

  const markOrderItemUnpaidMutation = useMutation({
    mutationFn: async ({ id, paymentType }: { id: string; paymentType?: "single" | "deposit" | "balance" }) => {
      let updateData: any;
      if (paymentType === "deposit") updateData = { deposit_paid: false, deposit_paid_date: null };
      else if (paymentType === "balance") updateData = { balance_paid: false, balance_paid_date: null };
      else updateData = { is_paid: false, paid_date: null };
      const { data: righe, error } = await supabase.from("order_items").update(updateData).eq("id", id).select("id");
      if (error) throw error;
      // Nessuna riga scritta: la regola del database non lo concede. Prima diceva «segnato come pagato».
      if (!righe?.length) throw new Error(PAGAMENTO_ARTICOLO_NEGATO);
    },
    onSuccess: () => {
      invalidateOrderItems();
      toast({ title: "Articolo riportato a non pagato" });
    },
    onError: (error) => {
      logger.error("Payment error:", error);
      toast({ title: "Errore nel salvataggio del pagamento", description: (error as { message?: string } | null)?.message, variant: "destructive" });
    },
  });

  const markExtTeamPaidMutation = useMutation({
    mutationFn: async ({ id, date }: { id: string; date: string }) => {
      const { data: righe, error } = await supabase.from("order_external_teams").update({ is_paid: true, paid_date: date } as any).eq("id", id).select("id");
      if (error) throw error;
      // Nessuna riga scritta: la regola del database non lo concede. Prima diceva «segnato come pagato».
      if (!righe?.length) throw new Error(PAGAMENTO_DITTA_NEGATO);
    },
    onSuccess: () => {
      invalidateExtTeams();
      onPaySuccess();
      toast({ title: "Squadra esterna segnata come pagata" });
    },
    onError: (error) => {
      logger.error("Payment error:", error);
      toast({ title: "Errore nel salvataggio del pagamento", description: (error as { message?: string } | null)?.message, variant: "destructive" });
    },
  });

  const markExtTeamUnpaidMutation = useMutation({
    mutationFn: async (id: string) => {
      const { data: righe, error } = await supabase.from("order_external_teams").update({ is_paid: false, paid_date: null } as any).eq("id", id).select("id");
      if (error) throw error;
      // Nessuna riga scritta: la regola del database non lo concede. Prima diceva «segnato come pagato».
      if (!righe?.length) throw new Error(PAGAMENTO_DITTA_NEGATO);
    },
    onSuccess: () => {
      invalidateExtTeams();
      toast({ title: "Squadra esterna riportata a non pagata" });
    },
    onError: (error) => {
      logger.error("Payment error:", error);
      toast({ title: "Errore nel salvataggio del pagamento", description: (error as { message?: string } | null)?.message, variant: "destructive" });
    },
  });

  const markCommissionPaidMutation = useMutation({
    mutationFn: async ({ id, date }: { id: string; date: string }) => {
      const { error } = await supabase.from("order_salespeople").update({ is_paid: true, paid_date: date } as any).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateCommissions();
      onPaySuccess();
      toast({ title: "Provvigione segnata come pagata" });
    },
    onError: (error) => {
      logger.error("Payment error:", error);
      toast({ title: "Errore nel salvataggio del pagamento", description: (error as { message?: string } | null)?.message, variant: "destructive" });
    },
  });

  const markCommissionUnpaidMutation = useMutation({
    mutationFn: async (id: string) => {
      // «provvigione:pagamento»: una delle quote versate, si toglie solo quella.
      const pagamento = id.split(":")[1];
      const { error } = pagamento
        ? await supabase.from("provvigioni_pagamenti").delete().eq("id", pagamento)
        : await supabase.from("order_salespeople").update({ is_paid: false, paid_date: null } as any).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateCommissions();
      toast({ title: "Provvigione riportata a non pagata" });
    },
    onError: (error) => {
      logger.error("Payment error:", error);
      toast({ title: "Errore nel salvataggio del pagamento", description: (error as { message?: string } | null)?.message, variant: "destructive" });
    },
  });

  // CSV import handler
  const handleCostsImport = async (rows: Record<string, string>[]) => {
    if (!companyId) return { success: 0, errors: ["Azienda non trovata"] };
    let success = 0;
    const errors: string[] = [];
    const recurrenceMap: Record<string, string> = {
      "mensile": "monthly", "trimestrale": "quarterly", "annuale": "yearly",
      "una tantum": "once", "monthly": "monthly", "quarterly": "quarterly",
      "yearly": "yearly", "once": "once",
    };
    const typeMap: Record<string, string> = {
      "fisso": "fixed", "variabile": "variable", "fixed": "fixed", "variable": "variable",
    };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      try {
        if (!row.name?.trim()) { errors.push(`Riga ${i + 1}: Nome mancante`); continue; }
        const amount = parseCostDecimal(row.amount);
        if (isNaN(amount) || amount <= 0) { errors.push(`Riga ${i + 1}: Importo non valido`); continue; }
        if (!row.due_date?.trim()) { errors.push(`Riga ${i + 1}: Data scadenza mancante`); continue; }
        let dueDate = row.due_date.trim();
        if (dueDate.includes("/")) {
          const parts = dueDate.split("/");
          if (parts.length === 3) dueDate = `${parts[2]}-${parts[1].padStart(2, "0")}-${parts[0].padStart(2, "0")}`;
        }
        if (!isValidDateField(dueDate)) { errors.push(`Riga ${i + 1}: Data scadenza non valida`); continue; }
        const costType = typeMap[(row.cost_type || "").toLowerCase().trim()] || "fixed";
        const recurrence = recurrenceMap[(row.recurrence || "").toLowerCase().trim()] || "once";
        const { error } = await supabase.from("company_costs").insert({
          company_id: companyId, name: row.name.trim(), cost_type: costType, amount,
          category: row.category?.trim() || null, recurrence, due_date: dueDate,
          notes: row.notes?.trim() || null,
        });
        if (error) throw error;
        success++;
      } catch (err: any) {
        errors.push(`Riga ${i + 1}: ${err?.message || "Errore"}`);
      }
    }
    invalidateCosts();
    return { success, errors };
  };

  return {
    saveMutation,
    deleteMutation,
    deleteGroupMutation,
    bulkDeleteMutation,
    bulkMarkPaidMutation,
    bulkMarkUnpaidMutation,
    markPaidMutation,
    markUnpaidMutation,
    markOrderItemPaidMutation,
    markOrderItemUnpaidMutation,
    markExtTeamPaidMutation,
    markExtTeamUnpaidMutation,
    markCommissionPaidMutation,
    markCommissionUnpaidMutation,
    handleCostsImport,
  };
}
