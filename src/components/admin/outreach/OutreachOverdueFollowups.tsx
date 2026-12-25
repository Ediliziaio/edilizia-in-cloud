import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { cn } from "@/lib/utils";
import { AlarmClock } from "lucide-react";

/**
 * Follow-up scaduti — opportunità aperte con next_action_date nel passato.
 * Disciplina di vendita: ogni mattina lavora prima questi. Su
 * marketing_opportunities (esistente), nessuna migrazione.
 */

interface Overdue { id: string; name: string; next_action: string | null; next_action_date: string; value: number | null; }

const eur = (n: number) => new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(Math.round(n));

export function OutreachOverdueFollowups({ companyId }: { companyId: string }) {
  const [tutti, setTutti] = useState(false);
  const [todayMs] = useState(() => Date.now());
  const today = new Date(todayMs).toISOString().slice(0, 10);

  const LIST_CAP = 50;
  const q = useQuery({
    queryKey: ["overdue-followups", "outreach", companyId, today],
    staleTime: 60_000,
    queryFn: async () => {
      // `count: exact` col limit: `data` sono le prime 50 righe da mostrare, ma
      // `count` è il TOTALE reale delle scadute → il badge non si ferma a 50.
      const { data, error, count } = await supabase
        .from("marketing_opportunities")
        .select("id,name,next_action,next_action_date,value", { count: "exact" })
        // Solo le opportunità nate dall'outreach: in questa scheda le 160 dei
        // moduli Facebook o delle demo erano rumore («27 scaduti», 3 nostri).
        .eq("company_id", companyId).eq("status", "open").is("deleted_at", null).like("source", "outreach%")
        .not("next_action_date", "is", null).lt("next_action_date", today)
        .order("next_action_date", { ascending: true }).limit(LIST_CAP);
      if (error) throw error;
      return { rows: (data ?? []) as Overdue[], total: count ?? (data?.length ?? 0) };
    },
  });

  const rows = q.data?.rows ?? [];
  const total = q.data?.total ?? rows.length;
  const capped = total > rows.length; // ci sono più scadute di quelle mostrate
  const has = rows.length > 0;
  const daysOverdue = (d: string) => Math.max(0, Math.floor((todayMs - new Date(d).getTime()) / 86400000));

  const totalValue = rows.reduce((s, o) => s + (o.value ?? 0), 0);

  return (
    <Riquadro titolo={<>Follow-up scaduti{has && <span className="tabular-nums text-orange-700 dark:text-orange-300">({total})</span>}</>} icona={AlarmClock} nota="dall'outreach" tabella inAttesa={q.isPending}
      errore={q.isError && <>I follow-up sono momentaneamente indisponibili. <Button size="sm" variant="outline" className="ml-2" onClick={() => void q.refetch()}>Riprova</Button></>}
      vuoto={!has && "Nessun follow-up scaduto: sei in pari con le opportunità."}
      destra={has && totalValue > 0 && <span className="text-xs text-muted-foreground">{capped ? "≥ " : ""}{eur(totalValue)} a rischio{capped ? ` · primi ${rows.length}` : ""}</span>}>
      <Table>
        <TableHeader>
          <TableRow><TableHead>Opportunità</TableHead><TableHead className="max-sm:hidden">Prossima azione</TableHead><TableHead className="text-right">Valore</TableHead><TableHead className="text-right">Ritardo</TableHead></TableRow>
        </TableHeader>
        <TableBody>
          {(tutti ? rows : rows.slice(0, 6)).map((o) => {
            const giorni = daysOverdue(o.next_action_date);
            return (
              <TableRow key={o.id}>
                <TableCell className="w-1/2 max-w-0 truncate font-medium" title={o.name}>
                  <Link to={`/admin/marketing/opportunita?apri=${encodeURIComponent(o.id)}`} className="hover:text-primary hover:underline">{o.name}</Link>
                </TableCell>
                <TableCell className="w-1/2 max-w-0 truncate text-muted-foreground max-sm:hidden" title={o.next_action ?? undefined}>{o.next_action || "Nessuna azione descritta"}</TableCell>
                <TableCell className="text-right tabular-nums">{o.value ? eur(o.value) : "—"}</TableCell>
                <TableCell className={cn("text-right tabular-nums", giorni >= 7 ? "font-medium text-destructive" : giorni >= 3 && "text-orange-700 dark:text-orange-300")}>{giorni} {giorni === 1 ? "giorno" : "giorni"}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
      {rows.length > 6 && (
        <Button size="sm" variant="ghost" className="w-full rounded-none border-t text-xs" aria-expanded={tutti} onClick={() => setTutti(!tutti)}>
          {tutti ? "Mostra meno" : `Mostra altri ${rows.length - 6}`}
        </Button>
      )}
    </Riquadro>
  );
}
