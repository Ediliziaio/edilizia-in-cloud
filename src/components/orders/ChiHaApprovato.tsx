/**
 * Chi ha approvato il rapportino e quando; se poi un altro l'ha corretto, il richiamo a riguardarlo (28/12/2026).
 * «Ricontrollato» scrive solo chi ha controllato e quando: stato, costo e rendiconto restano com'erano. Cosa è cambiato
 * lo dice lo storico delle modifiche, subito sotto nella stessa finestra.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { CheckCircle2, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useDecisioneRapportino } from "@/components/orders/DecisioneRapportino";
import type { RapportinoCompleto } from "@/hooks/useRapportiniMese";
import { supabase } from "@/integrations/supabase/client";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { refreshWorkQueries } from "@/lib/orders/refreshWorkQueries";

const quando = (d: string) => format(parseISO(d), "d MMM yyyy HH:mm", { locale: dateFnsCampo() });

export function ChiHaApprovato({ r, onFatto }: { r: RapportinoCompleto; onFatto?: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const { user, effectiveCompany } = useAuth();
  const { canApprove, puoDecidereSu } = useDecisioneRapportino(r.order_id);
  const segna = useMutation({
    mutationFn: async () => {
      if (!user || !effectiveCompany?.id || !r.updated_at) throw new Error(t("Sessione scaduta, riaccedi"));
      // Solo la versione che si sta guardando: se intanto è cambiato di nuovo, non si segna.
      const { data, error } = await supabase.from("campo_rapportini").update({ approvato_da: user.id, approvato_at: new Date().toISOString() })
        .eq("id", r.id).eq("company_id", effectiveCompany.id).eq("stato", "approvato").eq("updated_at", r.updated_at).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(t("Il rapportino è cambiato di nuovo: riaprilo e ricontrollalo."));
    },
    onSuccess: () => { toast.success(t("Rapportino ricontrollato")); refreshWorkQueries(qc, r.order_id, effectiveCompany?.id); onFatto?.(); },
    onError: (e) => toast.error(messaggioErrore(e, t("Non segnato: riprova."))),
  });
  if (!r.approvato_at) return null;
  const c = r.da_ricontrollare;
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-xs text-slate-600">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
        {r.approvatore ? t("Approvato da {nome} il {data}", { nome: r.approvatore, data: quando(r.approvato_at) }) : t("Approvato il {data}", { data: quando(r.approvato_at) })}
      </p>
      {c && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
          <span className="flex min-w-0 items-center gap-2"><RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
            {c.da ? t("Corretto da {nome} dopo l'approvazione, il {data}: riguardalo.", { nome: c.da, data: quando(c.il) }) : t("Corretto dopo l'approvazione, il {data}: riguardalo.", { data: quando(c.il) })}</span>
          {canApprove && puoDecidereSu(r.user_id) && <Button type="button" size="sm" disabled={segna.isPending} onClick={() => segna.mutate()}>
            {segna.isPending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}{t("Ricontrollato")}</Button>}
        </div>
      )}
    </div>
  );
}
