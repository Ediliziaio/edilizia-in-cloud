import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";
import { Inbox } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dato, RigaScheda, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

interface RigaCasella {
  id: string; email: string; status: string; last_sent_at: string | null;
  inviate: number; risposte: number; positive: number; bounce: number;
}
interface RigaGruppo { gruppo: string; inviate: number; risposte: number; bounce: number }
interface Recapito { per_casella: RigaCasella[]; per_gruppo_mx: RigaGruppo[]; calcolato_il: string }

const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toLocaleString("it-IT", { maximumFractionDigits: 1 })}%` : "—");

/**
 * Recapito a finestra mobile di 7 giorni. Senza pixel («stile umano») la
 * risposta è l'unico segnale vero di inbox; il bounce l'unico segnale vero di
 * lista sporca. Risposte e bounce sono attribuiti alla casella e al server di
 * destinazione dell'ultimo invio, così si vede subito quale casella o quale
 * provider (Google, Microsoft, Aruba…) sta andando male.
 */
export function OutreachRecapito({ companyId }: { companyId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["outreach-recapito-7g", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("outreach_recapito_7g" as never, { p_company: companyId } as never);
      if (error) throw error;
      return data as unknown as Recapito;
    },
    staleTime: 5 * 60_000,
  });

  const caselle = (data?.per_casella ?? []).filter((c) => c.inviate > 0 || c.risposte > 0 || c.bounce > 0);
  const gruppi = data?.per_gruppo_mx ?? [];

  return (
    <div className="space-y-3">
      <Riquadro tabella titolo="Recapito, ultimi 7 giorni" icona={Inbox} inAttesa={isLoading} vuoto={!isLoading && caselle.length === 0 && "Nessun invio negli ultimi 7 giorni."}
        piede="Senza pixel la risposta è l'unico segnale vero di inbox, il bounce l'unico segnale di lista sporca. Sopra il 3% di bounce una casella va fermata; sotto l'1% di risposte su 100+ invii si sta parlando allo spam.">
        <Table>
          <TableHeader className="max-md:sr-only">
            <TableRow>
              <TableHead>Casella</TableHead><TableHead className="text-right">Inviate</TableHead><TableHead className="text-right">Risposte</TableHead><TableHead className="text-right">Interessati</TableHead><TableHead className="text-right">Bounce</TableHead><TableHead>Ultimo invio</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {caselle.map((c) => (
              <RigaScheda key={c.id}>
                <TableCell className="max-w-72 truncate font-medium max-md:col-span-2" title={c.email}>{c.email}</TableCell>
                <Dato nome="Inviate" className="text-right tabular-nums">{c.inviate}</Dato>
                <Dato nome="Risposte" className={cn("text-right tabular-nums", c.inviate >= 100 && c.risposte / c.inviate < 0.01 && "text-orange-700 dark:text-orange-300")}>{c.risposte} · {pct(c.risposte, c.inviate)}</Dato>
                <Dato nome="Interessati" className="text-right tabular-nums">{c.positive}</Dato>
                <Dato nome="Bounce" className={cn("text-right tabular-nums", c.inviate > 0 && c.bounce / c.inviate > 0.03 && "font-medium text-destructive")}>{c.bounce} · {pct(c.bounce, c.inviate)}</Dato>
                <Dato nome="Ultimo invio">{c.last_sent_at ? formatDistanceToNow(new Date(c.last_sent_at), { addSuffix: true, locale: it }) : "mai"}</Dato>
              </RigaScheda>
            ))}
          </TableBody>
        </Table>
      </Riquadro>
      {gruppi.length > 0 && (
        <Riquadro tabella titolo="Recapito per server di destinazione">
          <Table>
            <TableHeader><TableRow><TableHead>Gruppo MX</TableHead><TableHead className="text-right">Inviate</TableHead><TableHead className="text-right">Risposte</TableHead><TableHead className="text-right">Bounce</TableHead></TableRow></TableHeader>
            <TableBody>
              {gruppi.map((g) => (
                <TableRow key={g.gruppo}>
                  <TableCell>{g.gruppo}</TableCell>
                  <TableCell className="text-right tabular-nums">{g.inviate}</TableCell>
                  <TableCell className="text-right tabular-nums">{g.risposte} · {pct(g.risposte, g.inviate)}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", g.inviate > 0 && g.bounce / g.inviate > 0.03 && "font-medium text-destructive")}>{g.bounce} · {pct(g.bounce, g.inviate)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Riquadro>
      )}
    </div>
  );
}
