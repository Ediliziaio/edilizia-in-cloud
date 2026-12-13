/**
 * RicorrentiDialog — le spese ricorrenti dell'azienda, in un posto solo.
 *
 * Prima "Genera ricorrenti" era un bottone cieco: non vedevi quali voci
 * fossero ricorrenti, né cosa avrebbe creato. Qui: l'elenco delle voci madri
 * (con cadenza, prossima scadenza e peso mensile), l'interruttore per la
 * generazione automatica del 1° del mese, e la generazione manuale con esito.
 *
 * Le occorrenze generate nascono "once": la voce ricorrente resta una sola.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { Repeat, CalendarClock, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrency } from "@/lib/formatters";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

import { useRicorrenzeCosti } from "@/hooks/useRicorrenzeCosti";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import {
  RECURRENCE_LABELS as CADENZA_LABEL,
  recurrenceMultiplier,
} from "@/lib/forecastTypes";

export function RicorrentiDialog({
  open,
  onOpenChange,
  companyId,
  onGenerated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  companyId: string | undefined;
  onGenerated: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [generating, setGenerating] = useState(false);

  const query = useRicorrenzeCosti(companyId, open);
  const voci = query.data?.voci ?? [];
  const totaleMensile = query.data?.mensile ?? 0;
  const conAuto = voci.filter((v) => v.recurrence_auto && v.prossima).length;
  const [salvando, attendi] = useState(false);
  const toggleAuto = async (voce: (typeof voci)[number], value: boolean) => {
    if (!companyId || salvando || generating) return;
    attendi(true);
    try {
      const { error } = await supabase
        .from("company_costs")
        .update({ recurrence_auto: value })
        .eq("id", voce.id)
        .eq("company_id", companyId)
        .eq("recurrence_auto", voce.recurrence_auto)
        .is("annullato_il", null)
        .select("id")
        .single();
      if (error) {
        toast({
          title: t("Errore nel salvataggio"),
          description: error.message,
          variant: "destructive",
        });
        return;
      }
      refreshFinancialQueries(queryClient);
    } finally {
      await query.refetch();
      attendi(false);
    }
  };

  const generaOra = async () => {
    if (generating || salvando || !companyId || !conAuto) return;
    setGenerating(true);
    try {
      const { data: result, error } = await supabase.functions.invoke(
        "generate-recurring-costs",
        {
          body: { company_id: companyId },
        },
      );
      if (error) throw error;
      if (result?.success !== true)
        throw new Error("Generazione non completata.");
      const created = result.created;
      refreshFinancialQueries(queryClient);
      toast(
        created > 0
          ? {
              title: t("Create {created} nuove scadenze", {
                created: String(created ?? ""),
              }),
              description: t("Le trovi nella lista Spese, tra i previsti."),
            }
          : {
              title: t("Niente da creare"),
              description: t("Nessuna nuova scadenza nel periodo."),
            },
      );
      onGenerated();
    } catch (err) {
      toast({
        title: t("Errore nella generazione"),
        description:
          err instanceof Error
            ? err.message
            : t("Riprova tra qualche istante."),
        variant: "destructive",
      });
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Repeat className="h-4 w-4 text-orange-600" />{" "}
            {t("Spese ricorrenti")}
          </DialogTitle>
          <DialogDescription>
            {t(
              "Solo le voci con auto attivo generano scadenze per il mese corrente e i due successivi. Le altre restano stime nel previsionale.",
            )}
          </DialogDescription>
        </DialogHeader>

        {query.isError ? (
          <Button onClick={() => void query.refetch()}>
            Dati non disponibili. Riprova
          </Button>
        ) : query.isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : voci.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-muted-foreground">
            {t(
              "Nessuna spesa ricorrente. Quando crei un costo, scegli ricorrenza “Mensile” (o trimestrale, o annuale): da lì in poi le prossime scadenze nascono da sole.",
            )}
          </div>
        ) : (
          <>
            <div className="max-h-[50vh] space-y-1.5 overflow-y-auto pr-1">
              {voci.map((v) => (
                <div
                  key={v.id}
                  className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{v.name}</p>
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>
                        {v.recurrence === "weekly"
                          ? "Settimanale"
                          : (CADENZA_LABEL[v.recurrence] ?? v.recurrence)}
                      </span>
                      {v.prossima ? (
                        <span className="flex items-center gap-1">
                          <CalendarClock className="h-3 w-3" />
                          {t("prossima {data}", {
                            data: format(new Date(v.prossima), "d MMM yyyy", {
                              locale: dateFnsCampo(),
                            }),
                          })}
                        </span>
                      ) : (
                        <Badge
                          variant="outline"
                          className="h-4 px-1 text-[10px]"
                        >
                          {t("terminata")}
                        </Badge>
                      )}
                      {v.category && (
                        <span className="truncate">· {v.category}</span>
                      )}
                    </p>
                  </div>
                  <div className="text-right text-sm font-semibold tabular-nums">
                    {formatCurrency(v.amount)}
                    {v.recurrence !== "monthly" && (
                      <p className="text-[11px] font-normal text-muted-foreground">
                        ≈{" "}
                        {formatCurrency(
                          v.amount * recurrenceMultiplier(v.recurrence),
                        )}
                        /mese
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col items-center gap-0.5 pl-1">
                    <Switch
                      checked={v.recurrence_auto}
                      disabled={
                        salvando ||
                        generating ||
                        (!v.prossima && !v.recurrence_auto)
                      }
                      onCheckedChange={(val) => toggleAuto(v, val)}
                      aria-label={t("Generazione automatica per {name}", {
                        name: String(v.name ?? ""),
                      })}
                    />
                    <span className="text-[10px] text-muted-foreground">
                      {t("auto")}
                    </span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
              <p className="text-sm text-muted-foreground">
                {t("{n} voci · valgono", { n: query.data?.attive ?? 0 })}{" "}
                <strong className="text-foreground">
                  {t("{importo}/mese", {
                    importo: formatCurrency(totaleMensile),
                  })}
                </strong>
                {conAuto > 0 && (
                  <span>
                    {" "}
                    {t("· {conAuto} in automatico", {
                      conAuto: String(conAuto ?? ""),
                    })}
                  </span>
                )}
              </p>
              <Button
                size="sm"
                onClick={generaOra}
                disabled={generating || salvando || !conAuto}
                className="gap-1.5"
              >
                {generating ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Repeat className="h-4 w-4" />
                )}
                {generating
                  ? t("Generazione...")
                  : t("Genera per le voci automatiche")}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
