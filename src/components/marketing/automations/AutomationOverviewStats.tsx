/**
 * I numeri del motore delle automazioni, in fascia (23/12/2026). «Flussi» e «Attivi» no: li danno già le pastiglie Tutte
 * e Accese. La cifra è arancione solo se ci sono errori da guardare; i passaggi falliti
 * ancora aperti stanno sotto, in rosso, e solo quando ce ne sono.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { AlertTriangle, CheckCircle2, Users, Zap, type LucideIcon } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  companyId: string;
}

const MS_DAY = 86400 * 1000;

export function AutomationOverviewStats({ companyId }: Props) {
  const t = useT();
  const { data, isLoading, error } = useQuery({
    queryKey: ["automation-overview-stats", companyId],
    queryFn: async () => {
      // Le finestre temporali si calcolano QUI: leggere l'orologio durante il
      // render e' impuro (e il lint di questo repo lo blocca).
      const day1Iso = new Date(Date.now() - MS_DAY).toISOString();
      const day7Iso = new Date(Date.now() - 7 * MS_DAY).toISOString();
      // Parallelizza tutte le count query — tutte head+count=exact per leggerezza.
      // I totali dei flussi non servono più: li danno le pastiglie dell'elenco.
      const [
        enrollmentsActive,
        logs24h,
        logs7d,
        logs7dSuccess,
        errors24h,
        unresolvedErrors,
      ] = await Promise.all([
        supabase.from("automation_enrollments").select("id", { count: "exact", head: true }).eq("company_id", companyId).in("status", ["active", "waiting"]),
        // «skipped» = passo rinviato (WhatsApp fuori fascia, numeri occupati):
        // non è un passaggio eseguito, e non deve abbassare le riuscite.
        supabase.from("automation_execution_log").select("id", { count: "exact", head: true }).eq("company_id", companyId).gte("created_at", day1Iso).neq("status", "skipped"),
        supabase.from("automation_execution_log").select("id", { count: "exact", head: true }).eq("company_id", companyId).gte("created_at", day7Iso).neq("status", "skipped"),
        supabase.from("automation_execution_log").select("id", { count: "exact", head: true }).eq("company_id", companyId).gte("created_at", day7Iso).in("status", ["success", "ok"]),
        // Il motore scrive status 'error' (CHECK: ok|success|error|skipped):
        // con "failed" la card Errori 24h restava a 0 anche con errori reali.
        supabase.from("automation_execution_log").select("id", { count: "exact", head: true }).eq("company_id", companyId).gte("created_at", day1Iso).eq("status", "error"),
        supabase.from("automation_dead_letter").select("id", { count: "exact", head: true }).eq("company_id", companyId).is("resolved_at", null),
      ]);
      for (const result of [enrollmentsActive, logs24h, logs7d, logs7dSuccess, errors24h, unresolvedErrors]) if (result.error) throw result.error;

      return {
        enrollmentsActive: enrollmentsActive.count ?? 0,
        runs24h: logs24h.count ?? 0,
        runs7d: logs7d.count ?? 0,
        runs7dSuccess: logs7dSuccess.count ?? 0,
        errors24h: errors24h.count ?? 0,
        unresolvedErrors: unresolvedErrors.count ?? 0,
      };
    },
    enabled: !!companyId,
    staleTime: 60 * 1000,
    refetchInterval: 30 * 1000,
  });

  // La cifra ha il suo posto: dalla frase tradotta si toglie il posto del numero.
  const nome = (frase: string) => t(frase, { n: "" }).replace(/^[%\s]+/, "").trim();

  if (error) return <p role="status" className="text-sm text-orange-700 dark:text-orange-300">{t("Statistiche non disponibili: impossibile verificare gli esiti.")}</p>;

  if (isLoading || !data) {
    const attese = ["{n} iscrizioni in corso", "{n} passaggi eseguiti nelle ultime 24 ore", "{n}% riusciti in 7 giorni", "{n} errori nelle ultime 24 ore"];
    return <FasciaNumeri>{attese.map((frase) => <Dato key={frase} nome={nome(frase)} valore={null} inAttesa />)}</FasciaNumeri>;
  }

  const successRate = data.runs7d > 0
    ? Math.round((data.runs7dSuccess / data.runs7d) * 100)
    : null;
  const n = (v: number) => v.toLocaleString(intlCampo());

  const riquadri: { icona: LucideIcon; valore: string; etichetta: string; titolo?: string; urgente?: boolean }[] = [
    { icona: Users, valore: n(data.enrollmentsActive), etichetta: nome(data.enrollmentsActive === 1 ? "{n} iscrizione in corso" : "{n} iscrizioni in corso") },
    {
      icona: Zap, valore: n(data.runs24h),
      etichetta: nome(data.runs24h === 1 ? "{n} passaggio eseguito nelle ultime 24 ore" : "{n} passaggi eseguiti nelle ultime 24 ore"),
      titolo: t("{n} in 7 giorni", { n: n(data.runs7d) }),
    },
    {
      icona: CheckCircle2, valore: successRate === null ? "—" : `${successRate}%`, etichetta: nome("{n}% riusciti in 7 giorni"),
      titolo: successRate === null ? undefined : t("{n} su {totale}", { n: n(data.runs7dSuccess), totale: n(data.runs7d) }),
    },
    {
      icona: AlertTriangle, urgente: data.errors24h > 0, valore: n(data.errors24h),
      etichetta: nome(data.errors24h === 1 ? "{n} errore nelle ultime 24 ore" : "{n} errori nelle ultime 24 ore"),
    },
  ];

  return (
    <div className="space-y-2">
      <FasciaNumeri>
        {riquadri.map(({ icona, valore, etichetta, titolo, urgente }) => <Dato key={etichetta} nome={etichetta} valore={valore} icona={icona} spiega={titolo} tono={urgente ? "fare" : undefined} />)}
      </FasciaNumeri>
      {data.unresolvedErrors > 0 && (
        <p className="flex items-center gap-1.5 text-sm font-medium text-destructive" title={t("Errori definitivi ancora aperti, anche precedenti agli ultimi 7 giorni. Nessun reinvio automatico.")}>
          <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
          {t(data.unresolvedErrors === 1 ? "{n} passaggio fallito da verificare" : "{n} passaggi falliti da verificare", { n: n(data.unresolvedErrors) })}
        </p>
      )}
    </div>
  );
}
