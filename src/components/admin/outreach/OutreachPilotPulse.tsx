/**
 * Polso del motore nella tab Oggi: quanto può spedire ogni brand, quanto ha
 * spedito, quali caselle hanno un problema e a che punto sono le campagne
 * attive. Una riga per brand: con 91 caselle una scheda ciascuna rendeva la
 * pagina alta tredici schermi. L'elenco completo si apre dalla riga.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, Route } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { capacitaPool, inviateOggi, tettoOggi, type CasellaCapacita } from "./capacitaOutreach";
import { useCampagneRiepilogo } from "./campagne/useCampagneOutreach";
import { numero } from "./campagne/campagneFasi";

interface Casella extends CasellaCapacita {
  id: string;
  email: string;
  bounce_count: number | null;
  complaint_count: number | null;
}

/** Cosa non va nella casella, in parole; vuoto = tutto bene. Stesse soglie della scheda Deliverability. */
function problemi(c: Casella): string[] {
  return [
    c.connection_status === "error" && "non si collega",
    (c.complaint_count ?? 0) >= 1 && `${c.complaint_count} ${c.complaint_count === 1 ? "reclamo" : "reclami"}`,
    (c.bounce_count ?? 0) >= 5 && `${c.bounce_count} rimbalzi`,
  ].filter(Boolean) as string[];
}

export function OutreachPilotPulse({ companyId }: { companyId: string }) {
  const riepilogo = useCampagneRiepilogo(companyId);
  const q = useQuery({
    queryKey: ["outreach-pilot-pulse", companyId],
    refetchInterval: 60_000,
    queryFn: async () => {
      const [caselle, domini, brand] = await Promise.all([
        supabase.from("outreach_sender_accounts")
          .select("id,email,status,connection_status,brand_id,sending_domain_id,daily_cap_target,warmup_base,warmup_step,warmup_day,daily_sent,daily_sent_date,bounce_count,complaint_count")
          .eq("company_id", companyId).in("status", ["active", "warming"]).order("email"),
        supabase.from("outreach_sending_domains").select("id,daily_cap").eq("company_id", companyId),
        supabase.from("outreach_brands").select("id,name,status").eq("company_id", companyId).order("name"),
      ]);
      const errore = caselle.error ?? domini.error ?? brand.error;
      if (errore) throw errore;
      return { caselle: (caselle.data ?? []) as Casella[], domini: domini.data ?? [], brand: brand.data ?? [] };
    },
  });

  if (q.isPending) return <div className="h-40 animate-pulse rounded-xl border border-border bg-card" />;
  if (q.isError) {
    return (
      <Card><CardContent role="alert" className="flex flex-wrap items-center gap-3 p-4 text-sm">
        Caselle momentaneamente indisponibili.
        <Button size="sm" variant="outline" onClick={() => void q.refetch()}>Riprova</Button>
      </CardContent></Card>
    );
  }
  const { caselle, domini, brand } = q.data;
  const gruppi = [...brand, { id: "", name: "Senza brand", status: "active" }]
    .map((b) => ({ ...b, caselle: caselle.filter((c) => (c.brand_id ?? "") === b.id) }))
    .filter((b) => b.caselle.length > 0);
  const campagne = (riepilogo.data ?? []).filter((c) => c.stato === "active" && c.iscritti > 0);
  if (gruppi.length === 0 && campagne.length === 0) return null;

  return (
    <Card>
      <CardHeader className="px-4 py-3 sm:px-5">
        <CardTitle className="flex items-center gap-2 text-base">
          <Route className="h-4 w-4 text-primary" aria-hidden="true" /> Caselle e campagne attive
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-0 pb-3">
        <ul className="divide-y border-y">
          {gruppi.map((b) => {
            const fermo = b.status === "paused" || b.status === "archived";
            const cap = capacitaPool(b.caselle, domini);
            const inviate = b.caselle.reduce((s, c) => s + inviateOggi(c), 0);
            const malate = b.caselle.filter((c) => problemi(c).length > 0);
            return (
              <li key={b.id || "senza"}>
                <details className="group px-4 py-2.5 sm:px-5">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 text-sm [&::-webkit-details-marker]:hidden">
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate font-medium">{b.name}</span>
                    {fermo && <span className="text-xs text-muted-foreground">brand in pausa</span>}
                    {malate.length > 0 && <span className="text-xs font-medium text-amber-700 dark:text-amber-400">{malate.length} da controllare</span>}
                    <span className="text-xs text-muted-foreground">{b.caselle.length} {b.caselle.length === 1 ? "casella" : "caselle"}</span>
                    <span className="text-xs tabular-nums text-muted-foreground"><strong className="text-foreground">{numero(inviate)}</strong> su {numero(cap)} oggi</span>
                  </summary>
                  <ul className="mt-2 max-h-80 divide-y overflow-y-auto border-t text-xs sm:ml-7">
                    {[...b.caselle].sort((x, y) => problemi(y).length - problemi(x).length).map((c) => {
                      const p = problemi(c);
                      return (
                        <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5">
                          <span className="min-w-0 flex-1 basis-48 truncate" title={c.email}>{c.email}</span>
                          {p.length > 0 && <span className="font-medium text-amber-700 dark:text-amber-400">{p.join(" · ")}</span>}
                          <span className="text-muted-foreground">riscaldamento, giorno {c.warmup_day}</span>
                          <span className="w-12 text-right tabular-nums">{inviateOggi(c)}/{tettoOggi(c)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
        {campagne.length > 0 && (
          <div className="space-y-2 px-4 sm:px-5">
            {campagne.map((c) => (
              <div key={c.sequence_id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="min-w-0 flex-1 basis-48 truncate font-medium" title={c.nome}>{c.nome}</span>
                <Progress value={c.iscritti ? (c.contattati / c.iscritti) * 100 : 0} className="h-1.5 w-24" />
                <span className="text-xs tabular-nums text-muted-foreground">
                  {numero(c.contattati)} di {numero(c.iscritti)} contattati · {numero(c.risposte)} {c.risposte === 1 ? "risposta" : "risposte"}
                </span>
              </div>
            ))}
            <Link to="/admin/marketing?tab=pipeline" className="inline-block text-xs font-medium text-primary hover:underline">Vedi a che email è ogni contatto</Link>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
