import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useOrderLaborEconomics } from "@/hooks/useOrderLaborEconomics";
import { useParametriCostoPersonale } from "@/hooks/useParametriCostoPersonale";
import { Clock3 } from "lucide-react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { laborEconomics, laborAmount, plannedLaborCost, type LaborLedgerRow } from "@/lib/orders/laborEconomics";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

// Una sola assegnazione alla volta. Non usare le ore dei rapportini come piano.
export function BudgetManodopera({ orderId, riga, nome, tariffa, raggruppata }: {
  orderId: string; riga: LaborLedgerRow; nome: string; tariffa: number | null; raggruppata?: boolean;
}) {
  const t = useT();
  const client = useQueryClient();
  const { effectiveCompany } = useAuth();
  const [testo, scrivi] = useState(() => Number(riga.planned_hours) > 0 ? String(riga.planned_hours) : "");
  const [stato, imposta] = useState<"pronto" | "invio" | "errore" | "salvato">("pronto");
  const storica = laborAmount(riga.planned_hourly_rate);
  const prezzo = storica && storica > 0 ? storica : tariffa;
  const ore = /^\d+(?:[.,]\d{1,6})?$/.test(testo.trim()) ? laborAmount(testo.trim().replace(",", ".")) : null;
  const importo = plannedLaborCost(ore, prezzo);
  const invio = stato === "invio" || stato === "salvato";
  const salva = async () => {
    if (!effectiveCompany || invio || !ore || !prezzo || !importo || Number(riga.cost_preventivo) > 0) return;
    imposta("invio");
    try {
      // Aggiornamento condizionato allo stato letto. Nessuna rettifica del consuntivo.
      let richiesta = supabase.from("order_employees")
        .update({ planned_hours: ore, planned_hourly_rate: prezzo, cost_preventivo: importo })
        .eq("order_id", orderId).eq("id", riga.id).eq("employee_id", riga.employee_id);
      for (const campo of ["cost_preventivo", "planned_hours", "planned_hourly_rate", "phase_id"] as const) {
        const valore = riga[campo];
        richiesta = valore == null ? richiesta.is(campo, null) : richiesta.eq(campo, valore);
      }
      const { data, error } = await richiesta.select("id,planned_hours,planned_hourly_rate,cost_preventivo").single();
      if (error || !data || Number(data.planned_hours) !== ore || Number(data.planned_hourly_rate) !== prezzo ||
        Number(data.cost_preventivo) !== importo) throw new Error();
      imposta("salvato");
      refreshWorkQueries(client, orderId, effectiveCompany.id);
      void client.invalidateQueries({ queryKey: ["affidabilita-conto", effectiveCompany.id, orderId] });
      void client.invalidateQueries({ queryKey: ["order-labor-aggregate", orderId] });
    } catch {
      imposta("errore");
    }
  };
  return <div className="flex flex-wrap items-center gap-2 border-t py-2 text-xs">
    <div className="min-w-36 flex-1"><strong>{nome}</strong>
      {!raggruppata && <p className="text-muted-foreground">{riga.fase?.name || t("Senza lavorazione")}</p>}
    </div>
    {prezzo != null && prezzo > 0 ? <>
      <label className="flex items-center gap-2">{t("Ore previste")}
        <Input inputMode="decimal" className="h-9 w-20" value={testo} disabled={invio}
          onChange={e => { scrivi(e.target.value); imposta("pronto"); }} />
      </label>
      <span className="tabular-nums">× {formatCurrency(prezzo)}/h = <strong aria-live="polite">{importo ? formatCurrency(importo) : "—"}</strong></span>
      <Button type="button" size="sm" variant="outline" disabled={!importo || invio} onClick={salva}>
        {stato === "salvato" ? t("Salvato") : t("Salva previsto")}
      </Button>
      {stato === "errore" && <p className="w-full text-destructive" role="alert">{t("Salvataggio non confermato. Aggiorna i costi e verifica i permessi.")}</p>}
    </> : <span>{t("Imposta la tariffa in Personale e HR")}</span>}
  </div>;
}

type PianoProps = { orderId: string; ids: string[] };

export function OrePrevisteLavorazioni({ orderId, ids, aperto, cambia }: PianoProps & {
  aperto: boolean; cambia: (open: boolean) => void;
}) {
  const t = useT();
  return <Dialog open={aperto} onOpenChange={cambia}>
    <DialogTrigger asChild>
      <button type="button" className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-primary hover:underline">
        <Clock3 className="size-3.5" aria-hidden />{t("Ore previste")} · {t("Da completare")} ({ids.length})
      </button>
    </DialogTrigger>
    <DialogContent className="max-h-[85dvh] max-w-3xl overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{t("Lavorazioni")} · {t("Ore previste")}</DialogTitle>
        <DialogDescription>{t("Il costo previsto usa la tariffa pianificata o, se manca, quella della scheda. Le ore lavorate restano invariate.")}</DialogDescription>
      </DialogHeader>
      {aperto && <AssegnazioniDaCompletare orderId={orderId} ids={ids} />}
    </DialogContent>
  </Dialog>;
}

function AssegnazioniDaCompletare({ orderId, ids }: PianoProps) {
  const t = useT();
  const { employees, allowed, readRates } = useOrderLaborEconomics(orderId, true);
  const parametri = useParametriCostoPersonale(allowed && readRates);
  if (!allowed || !readRates) return <p>{t("Il dettaglio economico per persona e le tariffe sono riservati al personale autorizzato.")}</p>;
  if (employees.isError || parametri.isError) return <Button variant="outline" onClick={() => {
    void employees.refetch(); void parametri.refetch();
  }}>{t("Riprova")}</Button>;
  if (!employees.isSuccess || !parametri.isSuccess) return <p role="status">{t("Caricamento ore e costi…")}</p>;
  const persone = new Map(laborEconomics(employees.data, true, parametri.data).people.map(p => [p.id, p]));
  const gruppi = new Map<string | null, LaborLedgerRow[]>();
  const richieste = new Set(ids);
  for (const r of employees.data) {
    if (!richieste.has(r.id) || !r.employee || !persone.has(r.employee_id) ||
      (r.cost_preventivo !== null && laborAmount(r.cost_preventivo) !== 0)) continue;
    const fase = r.phase_id ?? null;
    const gruppo = gruppi.get(fase) ?? [];
    gruppo.push(r);
    gruppi.set(fase, gruppo);
    richieste.delete(r.id);
  }
  return <>
    {[...gruppi].sort(([a], [b]) => Number(!a) - Number(!b)).map(([fase, righe]) =>
      <section key={fase ?? "generali"}>
        <h3 className="mb-1 text-sm font-semibold">{fase ? righe[0].fase?.name || t("Da verificare") : t("Ore generali della commessa")}</h3>
        {righe.map(r => {
          const persona = persone.get(r.employee_id)!;
          return <BudgetManodopera key={[orderId, r.id, r.phase_id, r.planned_hours, r.planned_hourly_rate].join(":")}
            orderId={orderId} riga={r} raggruppata nome={persona.name} tariffa={persona.rate?.amount ?? null} />;
        })}
      </section>)}
    {richieste.size > 0 && <p role="status">{t("Da verificare")} ({richieste.size})</p>}
  </>;
}
