import { useState } from "react";
import { Button } from "@/components/ui/button";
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

function segnali(c: RigaCasella) {
  const bounce = c.inviate > 0 && c.bounce / c.inviate > 0.03;
  const pocheRisposte = c.inviate >= 100 && c.risposte / c.inviate < 0.01;
  return { bounce, pocheRisposte, verifica: bounce || pocheRisposte };
}

export function OutreachRecapito({ companyId }: { companyId: string }) {
  const [soloAvvisi, setSoloAvvisi] = useState(false);
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["outreach-recapito-7g", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("outreach_recapito_7g" as never, { p_company: companyId } as never);
      if (error || !data) throw error ?? new Error("Recapito non disponibile");
      return data as unknown as Recapito;
    },
    staleTime: 5 * 60_000,
  });

  const caselle = (data?.per_casella ?? []).filter((c) => c.inviate > 0 || c.risposte > 0 || c.bounce > 0);
  const avvisi = caselle.filter((c) => segnali(c).verifica);
  const filtrate = soloAvvisi && avvisi.length > 0;
  const gruppi = isError ? [] : data?.per_gruppo_mx ?? [];

  return (
    <div className="space-y-3">
      <Riquadro tabella titolo="Recapito, ultimi 7 giorni" icona={Inbox} inAttesa={isLoading}
        errore={isError && "Impossibile caricare i dati di recapito. Riprova tra poco."}
        vuoto={!isLoading && caselle.length === 0 && "Nessuna attività negli ultimi 7 giorni."}
        destra={<>
          {!isError && avvisi.length > 0 && (
            <Button size="sm" variant={filtrate ? "default" : "outline"} aria-pressed={filtrate}
              onClick={() => setSoloAvvisi(!filtrate)}>
              {filtrate ? "Mostra tutte" : `Da verificare (${avvisi.length})`}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={isFetching} onClick={() => void refetch()}>
            {isFetching ? "Aggiornamento…" : isError ? "Riprova" : "Aggiorna"}
          </Button>
        </>}
        piede="Sopra il 3% di bounce controlla gli indirizzi e i motivi di rifiuto. Sotto l’1% di risposte su almeno 100 invii verifica destinatari e messaggio. Poche risposte da sole non dimostrano che le email finiscano nello spam.">
        <Table>
          <TableHeader className="max-md:sr-only">
            <TableRow>
              <TableHead>Casella</TableHead><TableHead className="text-right">Inviate</TableHead><TableHead className="text-right">Risposte</TableHead><TableHead className="text-right">Interessati</TableHead><TableHead className="text-right">Bounce</TableHead><TableHead>Ultimo invio</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(filtrate ? avvisi : caselle).map((c) => {
              const { bounce, pocheRisposte } = segnali(c);
              return (
                <RigaScheda key={c.id}>
                  <TableCell className="max-w-72 truncate font-medium max-md:col-span-2" title={c.email}>
                    {c.email}
                    {bounce && <span className="block text-xs text-destructive">Bounce oltre il 3%</span>}
                    {pocheRisposte && <span className="block text-xs text-orange-700 dark:text-orange-300">Poche risposte</span>}
                  </TableCell>
                  <Dato nome="Inviate" className="text-right tabular-nums">{c.inviate}</Dato>
                  <Dato nome="Risposte" className={cn("text-right tabular-nums", pocheRisposte && "text-orange-700 dark:text-orange-300")}>{c.risposte} · {pct(c.risposte, c.inviate)}</Dato>
                  <Dato nome="Interessati" className="text-right tabular-nums">{c.positive}</Dato>
                  <Dato nome="Bounce" className={cn("text-right tabular-nums", bounce && "font-medium text-destructive")}>{c.bounce} · {pct(c.bounce, c.inviate)}</Dato>
                  <Dato nome="Ultimo invio">{c.last_sent_at ? formatDistanceToNow(new Date(c.last_sent_at), { addSuffix: true, locale: it }) : "mai"}</Dato>
                </RigaScheda>
              );
            })}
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
