import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useOrderLaborEconomics } from "@/hooks/useOrderLaborEconomics";
import { useParametriCostoPersonale } from "@/hooks/useParametriCostoPersonale";
import { Clock3, Check, Loader2 } from "lucide-react";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { laborEconomics, laborAmount, sumLaborAmounts, plannedLaborCost, type LaborLedgerRow } from "@/lib/orders/laborEconomics";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Voce = { riga: LaborLedgerRow; nome: string; tariffa: number | null };

async function salvaRiga(orderId: string, riga: LaborLedgerRow, ore: number, prezzo: number, importo: number) {
  // Se nel frattempo è cambiato il piano, il salvataggio della riga deve fallire.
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
}

type PianoProps = { orderId: string; ids: string[] };

export function OrePrevisteLavorazioni({ orderId, ids, aperto, cambia }: PianoProps & {
  aperto: boolean; cambia: (open: boolean) => void;
}) {
  const t = useT();
  const [invio, setInvio] = useState(false);
  return <Dialog open={aperto} onOpenChange={v => { if (!invio) cambia(v); }}>
    <DialogTrigger asChild>
      <button type="button" className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium text-primary hover:underline">
        <Clock3 className="size-3.5" aria-hidden />{t("Ore previste")} · {t("Da completare")} ({ids.length})
      </button>
    </DialogTrigger>
    <DialogContent struttura="contenuta" className="max-w-3xl gap-0 overflow-hidden p-0 sm:rounded-2xl">
      <DialogHeader className="space-y-2 px-4 pb-4 pt-5 sm:px-6">
        <DialogTitle className="flex items-center gap-2.5 pe-6">
          <span className="commessa-card-icon flex size-8 items-center justify-center rounded-lg bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-300"><Clock3 className="size-4" aria-hidden /></span>
          {t("Ore previste")} · {t("Manodopera")}
        </DialogTitle>
        <DialogDescription className="text-[13px] leading-5">{t("Il costo previsto usa la tariffa pianificata o, se manca, quella della scheda. Le ore lavorate restano invariate.")}</DialogDescription>
      </DialogHeader>
      {aperto && <AssegnazioniDaCompletare key={orderId} orderId={orderId} ids={ids} chiudi={() => cambia(false)} setInvio={setInvio} />}
    </DialogContent>
  </Dialog>;
}

type Azioni = { chiudi: () => void; setInvio: (valore: boolean) => void };

function AssegnazioniDaCompletare({ orderId, ids, ...azioni }: PianoProps & Azioni) {
  const t = useT();
  const { employees, allowed, readRates } = useOrderLaborEconomics(orderId, true);
  const parametri = useParametriCostoPersonale(allowed && readRates);
  if (!allowed || !readRates) return <p>{t("Il dettaglio economico per persona e le tariffe sono riservati al personale autorizzato.")}</p>;
  if (employees.isError || parametri.isError) return <Button variant="outline" onClick={() => {
    void employees.refetch(); void parametri.refetch();
  }}>{t("Riprova")}</Button>;
  if (!employees.isSuccess || !parametri.isSuccess) return <p className="p-5" role="status">{t("Caricamento ore e costi…")}</p>;
  const persone = new Map(laborEconomics(employees.data, true, parametri.data).people.map(p => [p.id, p]));
  const richieste = new Set(ids);
  const voci: Voce[] = [];
  for (const riga of employees.data) {
    const persona = persone.get(riga.employee_id);
    if (!richieste.has(riga.id) || !riga.employee || !persona ||
      (riga.cost_preventivo !== null && laborAmount(riga.cost_preventivo) !== 0)) continue;
    voci.push({ riga, nome: persona.name, tariffa: persona.rate?.amount ?? null });
    richieste.delete(riga.id);
  }
  voci.sort((a, b) => Number(!a.riga.phase_id) - Number(!b.riga.phase_id) ||
    (a.riga.fase?.name ?? "").localeCompare(b.riga.fase?.name ?? "", intlCampo()));
  return <BudgetManodopera orderId={orderId} voci={voci} mancanti={richieste.size} {...azioni} />;
}

const griglia = "grid items-center gap-x-3 gap-y-2 grid-cols-[5.5rem_1fr_1fr] sm:grid-cols-[minmax(0,1fr)_6rem_7rem_8rem]";

function calcola({ riga, nome, tariffa }: Voce, bozze: Record<string, string>) {
  const storica = laborAmount(riga.planned_hourly_rate);
  const prezzo = storica && storica > 0 ? storica : tariffa;
  // Una bozza vale solo per la persona, fase e tariffa mostrate al momento della modifica.
  const chiave = JSON.stringify([riga.id, riga.employee_id, riga.phase_id, riga.planned_hours, prezzo]);
  const testo = bozze[chiave] ?? (Number(riga.planned_hours) > 0 ? String(riga.planned_hours).replace(".", ",") : "");
  const ore = /^\d+(?:[.,]\d{1,6})?$/.test(testo.trim()) ? laborAmount(testo.trim().replace(",", ".")) : null;
  const importo = plannedLaborCost(ore, prezzo);
  return { riga, nome, prezzo, chiave, testo, ore, importo };
}

export function BudgetManodopera({ orderId, voci, mancanti = 0, chiudi, setInvio }: {
  orderId: string; voci: Voce[]; mancanti?: number;
} & Azioni) {
  const t = useT();
  const client = useQueryClient();
  const { effectiveCompany } = useAuth();
  const [bozze, scrivi] = useState<Record<string, string>>({});
  const [occupato, blocca] = useState(false);
  const [errori, segnala] = useState<string[]>([]);
  const [salvate, conferma] = useState<string[]>([]);
  const righe = voci.filter(v => !salvate.includes(v.riga.id)).map(v => calcola(v, bozze));
  const valide = righe.filter(v => v.ore && v.prezzo && v.prezzo > 0 && v.importo);
  const invalida = righe.some(v => Number(v.prezzo) > 0 && v.testo.trim() && !v.importo);
  const totale = sumLaborAmounts(valide.map(v => v.importo));
  const ore = valide.reduce((n, v) => n + (v.ore ?? 0), 0);
  const parziale = valide.length < righe.length + mancanti;
  const disabilitato = !effectiveCompany || occupato || invalida || !totale;
  const salva = async () => {
    if (!effectiveCompany || disabilitato) return;
    blocca(true);
    setInvio(true);
    const ok: string[] = [];
    const ko: string[] = [];
    try {
      // Ogni assegnazione mantiene il proprio controllo di concorrenza. Un nuovo tentativo
      // deve includere solo le righe non confermate.
      for (const { riga, ore, prezzo, importo } of valide) {
        if (!ore || !prezzo || !importo) continue;
        try {
          await salvaRiga(orderId, riga, ore, prezzo, importo);
          ok.push(riga.id);
        } catch {
          ko.push(riga.id);
        }
      }
      segnala(ko);
      if (ok.length) {
        conferma(prima => [...prima, ...ok]);
        refreshWorkQueries(client, orderId, effectiveCompany.id);
        void client.invalidateQueries({ queryKey: ["affidabilita-conto", effectiveCompany.id, orderId] });
        void client.invalidateQueries({ queryKey: ["order-labor-aggregate", orderId] });
        if (!ko.length) chiudi();
      }
    } finally {
      blocca(false);
      setInvio(false);
    }
  };

  return <form className="flex min-h-0 flex-col" onSubmit={e => { e.preventDefault(); void salva(); }}>
    <div className="min-h-0 overflow-y-auto overscroll-contain border-y">
      <div aria-hidden className={griglia + " sticky top-0 z-10 hidden border-b bg-muted px-6 py-2.5 text-xs font-medium text-muted-foreground sm:grid"}>
        <span>{t("Persona")} · {t("Lavorazione")}</span>
        <span className="text-center">{t("Ore previste")}</span>
        <span className="text-end">{t("Tariffa")}</span>
        <span className="text-end">{t("Costo previsto")}</span>
      </div>
      <div className="divide-y px-4 sm:px-6">
        {righe.map(({ riga, nome, prezzo, chiave, testo, importo }) => {
          const errata = !!testo.trim() && !importo;
          const fase = riga.phase_id ? riga.fase?.name || t("Da verificare") : t("Ore generali della commessa");
          const iniziali = nome.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join("").toUpperCase();
          return <div key={chiave} className={griglia + " py-3 text-sm tabular-nums"}>
            <div className="col-span-full flex min-w-0 items-center gap-2.5 sm:col-span-1">
              <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">{iniziali}</span>
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p id={"persona-" + riga.id} className="font-semibold">{nome}</p>
                <p id={"fase-" + riga.id} className="mt-0.5 text-xs text-muted-foreground">{fase}</p>
              </div>
            </div>
            {prezzo != null && prezzo > 0 ? <>
              <label className="min-w-0">
                <span className="mb-1 block text-xs text-muted-foreground sm:sr-only">{t("Ore previste")}</span>
                <span className="relative block">
                  <Input inputMode="decimal" autoComplete="off" className="h-10 rounded-lg ps-2 pe-6 text-end tabular-nums aria-[invalid=true]:border-destructive"
                    placeholder="—" value={testo} disabled={occupato} aria-invalid={errata}
                    aria-label={t("Ore previste")} aria-describedby={`persona-${riga.id} fase-${riga.id}`}
                    onChange={e => {
                      scrivi({ ...bozze, [chiave]: e.target.value });
                      segnala(errori.filter(id => id !== riga.id));
                    }} />
                  <span aria-hidden className="pointer-events-none absolute end-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">h</span>
                </span>
              </label>
              <div className="text-end text-[13px] text-muted-foreground">
                <span className="mb-1 block text-xs sm:hidden">{t("Tariffa")}</span>
                {formatCurrency(prezzo)}/h
              </div>
              <div className="text-end font-semibold [overflow-wrap:anywhere]">
                <span className="mb-1 block text-xs font-normal text-muted-foreground sm:hidden">{t("Costo previsto")}</span>
                {importo ? formatCurrency(importo) : <span className="text-muted-foreground">—</span>}
              </div>
              {errata && <p role="alert" className="col-span-full text-xs text-destructive">{t("Inserisci una quantità valida, maggiore di zero.")}</p>}
            </> : <p className="col-span-full text-xs text-muted-foreground sm:col-span-3 sm:text-end">{t("Imposta la tariffa in Personale e HR")}</p>}
            {errori.includes(riga.id) && <p role="alert" className="col-span-full text-xs text-destructive">{t("Salvataggio non confermato. Aggiorna i costi e verifica i permessi.")}</p>}
          </div>;
        })}
        {mancanti > 0 && <p className="py-2 text-sm" role="status">{t("Da verificare")} ({mancanti})</p>}
      </div>
    </div>
    <div aria-live="polite" className="flex flex-wrap items-center justify-between gap-2 bg-muted/60 px-4 py-3 text-xs text-muted-foreground sm:px-6">
      <span>{t("Righe")} <b className="text-foreground">{valide.length} / {righe.length + mancanti}</b></span>
      <div className="flex flex-wrap items-center gap-x-4 tabular-nums">
        <strong className="text-sm text-foreground">{ore.toLocaleString(intlCampo(), { maximumFractionDigits: 6 })} h</strong>
        <span className="border-s ps-4">{parziale ? t("Subtotale") : t("Totale previsto")} <strong className="ms-1 text-base text-foreground">{totale ? formatCurrency(totale) : "—"}</strong></span>
      </div>
    </div>
    <div className="flex shrink-0 justify-end gap-2 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
      <Button type="button" variant="outline" className="max-sm:min-h-11" disabled={occupato} onClick={chiudi}>{t("Annulla")}</Button>
      <Button type="submit" disabled={disabilitato} className="gap-2 max-sm:min-h-11">
        {occupato ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
        {occupato ? t("Salvataggio…") : t("Salva previsto")}
      </Button>
    </div>
  </form>;
}
