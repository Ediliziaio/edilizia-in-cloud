import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Avviso } from "@/components/admin/crm-dashboard/Riquadro";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Send } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";
import { outreachRpc } from "./outreachRpc";

type Giro = { at: string; esito: Record<string, unknown> | null; errore: string | null };
interface StatoCoda {
  pronti: number;
  programmati: number;
  in_pausa: number;
  da_verificare: number;
  inviati_oggi: number;
  falliti_oggi: number;
  prossimo: string | null;
  campagne: {
    sequenza_id: string | null; sequenza: string | null; brand: string | null;
    motivo: string | null; n: number; pronti: number; prima_data: string | null;
  }[];
}
const data = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "medium", timeStyle: "short" });

export function OutreachQueueStatus({ companyId }: { companyId: string }) {
  const q = useQuery({
    queryKey: ["outreach-queue-status", companyId],
    refetchInterval: 30_000,
    queryFn: () => outreachRpc<StatoCoda>("outreach_stato_coda", { p_company: companyId }),
  });
  const giri = useQuery({
    queryKey: ["outreach-ultimi-giri", companyId],
    refetchInterval: 30_000,
    queryFn: async () => {
      // L'ultimo giro di OGNI funzione: con un elenco unico degli ultimi 40 il
      // warm-up, che gira di rado, spariva dietro i giri delle altre due.
      const ultimi: Record<string, Giro> = {};
      await Promise.all(NOMI_GIRI.map(async ([funzione]) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data: r, error } = await (supabase as any).from("outreach_runs")
          .select("started_at,esito,errore").eq("funzione", funzione)
          .order("started_at", { ascending: false }).limit(1).maybeSingle();
        if (error) throw error;
        if (r) ultimi[funzione] = { at: r.started_at, esito: r.esito, errore: r.errore };
      }));
      return ultimi;
    },
  });
  const d = q.data;

  const n = (v: number) => v.toLocaleString("it-IT");

  return (
    <section aria-label="Stato degli invii" className="space-y-2">
      {q.isError || (q.isSuccess && !d) ? (
        <Avviso ruolo="alert" azione={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => void q.refetch()}>Riprova</Button>}>Coda invii momentaneamente indisponibile.</Avviso>
      ) : (
        <NumeriPagina titolo="Stato degli invii" icona={Send} inAttesa={!d} numeri={[
          { nome: "Pronti ora", valore: n(d?.pronti ?? 0), spiega: "Soggetti a orari e capacità" },
          { nome: "Programmati", valore: n(d?.programmati ?? 0), dettaglio: d?.prossimo ? `dal ${data.format(new Date(d.prossimo))}` : undefined },
          { nome: "In pausa", valore: n(d?.in_pausa ?? 0), tono: d?.in_pausa ? "attenzione" : undefined },
          { nome: "Inviati oggi", valore: n(d?.inviati_oggi ?? 0) },
          ...(d?.da_verificare ? [{ nome: "Da verificare", valore: n(d.da_verificare), tono: "attenzione" as const }] : []),
          ...(d?.falliti_oggi ? [{ nome: "Falliti oggi", valore: n(d.falliti_oggi), tono: "critico" as const }] : []),
        ]} />
      )}
      {giri.isError ? <p className="px-1 text-xs text-muted-foreground">Registro degli ultimi giri indisponibile.</p> : giri.data && <UltimiGiri giri={giri.data} />}
      {!!d?.campagne.length && (
        <details className="overflow-hidden rounded-xl border bg-card">
          <summary className="cursor-pointer px-3 py-2 text-[13px] font-medium">Dettaglio per campagna</summary>
          <Table className="border-t text-[13px]">
            <TableHeader>
              <TableRow><TableHead>Campagna</TableHead><TableHead>Brand</TableHead><TableHead className="text-right">In coda</TableHead><TableHead className="text-right">Pronti</TableHead><TableHead>Prossima data</TableHead><TableHead>Perché è ferma</TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {d.campagne.map((c) => (
                <TableRow key={JSON.stringify([c.sequenza_id, c.brand, c.motivo])}>
                  <TableCell className="max-w-80 truncate font-medium" title={c.sequenza ?? undefined}>{c.sequenza ?? "Invii singoli"}</TableCell>
                  <TableCell>{c.brand || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{n(c.n)}</TableCell>
                  <TableCell className="text-right tabular-nums">{n(c.pronti)}</TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">{c.prima_data ? data.format(new Date(c.prima_data)) : "—"}</TableCell>
                  <TableCell>{c.motivo || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </details>
      )}
    </section>
  );
}

const NOMI_GIRI: Array<[string, string]> = [["outreach-dispatch", "Invii"], ["outreach-imap-poll", "Risposte"], ["outreach-warmup", "Riscaldamento"]];
function UltimiGiri({ giri }: { giri: Record<string, { at: string; esito: Record<string, unknown> | null; errore: string | null }> }) {
  const righe = NOMI_GIRI.map(([k, label]) => ({ label, g: giri[k] })).filter((r) => r.g);
  if (righe.length === 0) return null;
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 px-1 text-xs text-muted-foreground">
      <span className="font-medium text-foreground">Ultimo giro:</span>
      {righe.map(({ label, g }) => {
        let quando: string;
        try { quando = formatDistanceToNow(new Date(g.at), { addSuffix: true, locale: it }); } catch { quando = g.at; }
        const e = g.esito ?? {};
        const dettaglio = [
          e.sent != null ? `${e.sent} inviate` : null,
          e.replies != null ? `${e.replies} risposte` : null,
          e.bounces ? `${e.bounces} bounce` : null,
          e.providerBlocked ? `BLOCCATO: ${String(e.providerBlocked).slice(0, 60)}` : null,
          Array.isArray(e.errors) && e.errors.length ? `${e.errors.length} errori` : null,
        ].filter(Boolean).join(", ");
        return (
          <span key={label} className={g.errore || e.providerBlocked ? "text-red-600" : ""}>
            {label} {quando}{dettaglio ? ` (${dettaglio})` : ""}{g.errore ? ` — ${g.errore.slice(0, 60)}` : ""}
          </span>
        );
      })}
    </p>
  );
}
