/**
 * Polso del motore nella tab Oggi: quanto può spedire ogni brand, quanto ha
 * spedito, quali caselle hanno un problema e a che punto sono le campagne
 * attive. Una riga per brand: con 91 caselle una scheda ciascuna rendeva la
 * pagina alta tredici schermi. L'elenco completo si apre dalla riga.
 */
import { Fragment, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, Inbox, Route } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Avviso, Dato, RigaScheda, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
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
  const [aperto, setAperto] = useState<string | null>(null);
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

  if (q.isPending) return <div className="h-24 animate-pulse rounded-xl border bg-card" />;
  if (q.isError) {
    return <Avviso ruolo="alert" azione={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => void q.refetch()}>Riprova</Button>}>Caselle momentaneamente indisponibili.</Avviso>;
  }
  const { caselle, domini, brand } = q.data;
  const gruppi = [...brand, { id: "", name: "Senza brand", status: "active" }]
    .map((b) => ({ ...b, caselle: caselle.filter((c) => (c.brand_id ?? "") === b.id) }))
    .filter((b) => b.caselle.length > 0);
  const campagne = (riepilogo.data ?? []).filter((c) => c.stato === "active" && c.iscritti > 0);
  if (gruppi.length === 0 && campagne.length === 0) return null;

  return (
    <div className={cn("grid items-start gap-3", gruppi.length > 0 && campagne.length > 0 && "xl:grid-cols-2")}>
      {gruppi.length > 0 && (
        <Riquadro titolo="Caselle attive" icona={Inbox} tabella>
          <Table>
            <TableHeader className="max-md:sr-only">
              <TableRow>
                <TableHead>Brand</TableHead><TableHead className="text-right">Caselle</TableHead><TableHead className="text-right">Da controllare</TableHead><TableHead className="text-right">Inviate oggi</TableHead><TableHead className="text-right">Possibili oggi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {gruppi.map((b) => {
                const id = b.id || "senza";
                const fermo = b.status === "paused" || b.status === "archived";
                const malate = b.caselle.filter((c) => problemi(c).length > 0);
                const isOpen = aperto === id;
                return (
                  <Fragment key={id}>
                    <RigaScheda className="cursor-pointer" onClick={() => setAperto(isOpen ? null : id)}>
                      <TableCell className="max-md:col-span-2">
                        <button type="button" aria-expanded={isOpen} className="inline-flex max-w-full items-center gap-1.5 font-medium" onClick={(e) => { e.stopPropagation(); setAperto(isOpen ? null : id); }}>
                          <ChevronRight className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-90")} aria-hidden="true" />
                          <span className="truncate">{b.name}</span>{fermo && <span className="text-xs font-normal text-muted-foreground">brand in pausa</span>}
                        </button>
                      </TableCell>
                      <Dato nome="Caselle" className="text-right tabular-nums">{b.caselle.length}</Dato>
                      <Dato nome="Da controllare" className={cn("text-right tabular-nums", malate.length > 0 && "font-medium text-orange-700 dark:text-orange-300")}>{malate.length || "—"}</Dato>
                      <Dato nome="Inviate oggi" className="text-right font-medium tabular-nums">{numero(b.caselle.reduce((s, c) => s + inviateOggi(c), 0))}</Dato>
                      <Dato nome="Possibili oggi" className="text-right tabular-nums">{numero(capacitaPool(b.caselle, domini))}</Dato>
                    </RigaScheda>
                    {isOpen && (
                      <TableRow className="bg-muted/20 hover:bg-muted/20">
                        <TableCell colSpan={5} className="!p-0">
                          <ul className="max-h-80 divide-y overflow-y-auto text-xs">
                            {[...b.caselle].sort((x, y) => problemi(y).length - problemi(x).length).map((c) => {
                              const p = problemi(c);
                              return (
                                <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1.5 pl-9 pr-3">
                                  <span className="min-w-0 flex-1 basis-48 truncate" title={c.email}>{c.email}</span>
                                  {p.length > 0 && <span className="font-medium text-orange-700 dark:text-orange-300">{p.join(" · ")}</span>}
                                  <span className="text-muted-foreground">riscaldamento, giorno {c.warmup_day}</span>
                                  <span className="w-12 text-right tabular-nums">{inviateOggi(c)}/{tettoOggi(c)}</span>
                                </li>
                              );
                            })}
                          </ul>
                        </TableCell>
                      </TableRow>
                    )}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </Riquadro>
      )}
      {campagne.length > 0 && (
        <Riquadro titolo="Campagne attive" icona={Route} tabella destra={<>
          <Link to="/admin/marketing?tab=pipeline" className="text-xs font-medium text-primary hover:underline">Vedi a che email è ogni contatto</Link>
          <Link to="/admin/marketing?tab=statistiche" className="text-xs font-medium text-primary hover:underline" title="Risposte, rendimento per email e invii in programma, campagna per campagna">Statistiche</Link>
        </>}>
          <Table>
            <TableHeader className="max-md:sr-only">
              <TableRow><TableHead>Campagna</TableHead><TableHead className="text-right">Contattati</TableHead><TableHead className="text-right">Iscritti</TableHead><TableHead>Avanzamento</TableHead><TableHead className="text-right">Risposte</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {campagne.map((c) => (
                <RigaScheda key={c.sequence_id}>
                  <TableCell className="max-w-72 truncate font-medium max-md:col-span-2" title={c.nome}>{c.nome}</TableCell>
                  <Dato nome="Contattati" className="text-right tabular-nums">{numero(c.contattati)}</Dato>
                  <Dato nome="Iscritti" className="text-right tabular-nums">{numero(c.iscritti)}</Dato>
                  <TableCell className="max-md:self-center"><Progress value={c.iscritti ? (c.contattati / c.iscritti) * 100 : 0} className="h-1.5 w-24" /></TableCell>
                  <Dato nome="Risposte" className="text-right tabular-nums">{numero(c.risposte)}</Dato>
                </RigaScheda>
              ))}
            </TableBody>
          </Table>
        </Riquadro>
      )}
    </div>
  );
}
