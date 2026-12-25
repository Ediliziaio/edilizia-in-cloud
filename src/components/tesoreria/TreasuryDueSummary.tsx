import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarClock } from "lucide-react";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { formatTreasuryCurrency as money } from "@/lib/treasury";
import type { MeseScadenze, ScadenzarioSummary } from "@/hooks/useScadenzario";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
export function TreasuryDueSummary({ company }: { company: string }) {
  const t = useT();
  // La stessa lettura dello Scadenzario: la vecchia get_scadenzario_summary non divide gli scaduti
  // fra incassi e pagamenti, e qui i due riquadri dicevano sempre «Non disponibile» (24/12/2026).
  const q = useQuery({
    queryKey: [...queryKeys.scadenzario.summary(company), null],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("scadenzario_totali" as never, {
        p_company_id: company,
        p_date_from: null,
        p_date_to: null,
        p_includi_senza_data: true,
        p_solo_senza_data: false,
        p_anno: null,
      } as never);
      if (error) throw error;
      return data as unknown as { riepilogo: ScadenzarioSummary; mesi: MeseScadenze[] | null };
    },
    select: (d) => d.riepilogo,
    enabled: !!company,
    staleTime: 60_000,
  });
  if (q.isPending)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {t("Caricamento scadenze…")}
      </p>
    );
  if (q.isError)
    return (
      <div role="alert" className="rounded-xl border p-4 text-sm">
        {t("Scadenze non disponibili.")}{" "}
        <button
          className="text-primary underline"
          onClick={() => void q.refetch()}
        >
          {t("Riprova")}
        </button>
      </div>
    );
  const s = q.data;
  const voce = (nome: string, v: number | null | undefined, vista: string, tono?: "fare" | "urgente") => (
    <Dato nome={nome} tono={tono} to={`/azienda/scadenzario?vista=${vista}&periodo=all`}
      valore={v === undefined ? t("Non disponibile") : v === null ? "—" : formatEuroRiquadro(v)}
      spiega={v === null ? t("Importi non visibili con i tuoi permessi") : v === undefined ? undefined : money(v)} />
  );
  return (
    <FasciaNumeri label={t("Scadenze e impegni")} titolo={t("Scadenze")} icona={CalendarClock}
      nota={t("Tutta l’azienda · importi ancora aperti in scadenzario, separati dai saldi bancari.")}
      destra={<Link to="/azienda/scadenzario" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline">{t("Apri scadenzario")}<ArrowRight className="h-3 w-3" /></Link>}>
      {voce(t("Da incassare"), s.entrate_previste, "da_incassare")}
      {voce(t("Incassi scaduti"), s.scadute_entrata_amount, "scadute", "fare")}
      {voce(t("Da pagare"), s.uscite_previste, "da_pagare")}
      {voce(t("Pagamenti scaduti"), s.scadute_uscita_amount, "scadute", "urgente")}
    </FasciaNumeri>
  );
}
