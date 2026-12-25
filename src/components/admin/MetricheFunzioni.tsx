import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { ServerCog } from "lucide-react";

interface Metriche {
  totalCalls: number; totalErrors: number; totalPaymentBlocks: number; avgLatency: number;
  byFunction: Array<{ name: string; calls: number; errors: number; avgLatency: number }>;
}
const db = supabase as unknown as {
  rpc: (name: string) => Promise<{ data: Metriche | null; error: unknown }>;
};

/** I totali sono aggregati sul server, prima di limitare la tabella delle funzioni. */
export function MetricheFunzioni() {
  const q = useQuery({
    queryKey: ["admin-edge-perf"], staleTime: 60_000, refetchInterval: 60_000, retry: false,
    queryFn: async () => {
      const { data, error } = await db.rpc("admin_metriche_funzioni_24h");
      if (error) throw error;
      if (!data || !Number.isFinite(data.totalCalls) || !Number.isFinite(data.totalErrors)
        || !Number.isFinite(data.totalPaymentBlocks) || !Number.isFinite(data.avgLatency)
        || !Array.isArray(data.byFunction)) throw new Error("Metriche non disponibili");
      return data;
    },
  });
  if (q.isError) return <div role="alert" className="rounded-lg border border-destructive/30 p-4 space-y-2">
    <p>Non riesco a caricare le metriche. I valori non sono disponibili.</p>
    <Button variant="outline" size="sm" disabled={q.isFetching} onClick={() => void q.refetch()}>Riprova metriche</Button>
  </div>;
  if (!q.data) return <p role="status" className="p-4 text-sm text-muted-foreground">Carico le metriche delle ultime 24 ore…</p>;
  const m = q.data;
  const n = (v: number) => v.toLocaleString("it-IT");
  return <div className="space-y-3">
    <ComandiPagina azioni={<BottoneAggiorna onClick={() => void q.refetch()} inCorso={q.isFetching} />} />
    <NumeriPagina titolo="Funzioni server" icona={ServerCog} numeri={[
      { nome: "Chiamate (24h)", valore: n(m.totalCalls) },
      { nome: "Risposte non riuscite", valore: n(m.totalErrors) },
      { nome: "Blocchi per pagamento o credito", valore: n(m.totalPaymentBlocks) },
      { nome: "Latenza media", valore: `${n(m.avgLatency)} ms` },
    ]} />
    <p className="text-xs text-muted-foreground">
      Totali di tutte le chiamate misurate nelle ultime 24 ore. I blocchi per pagamento o credito sono compresi nelle risposte non riuscite e richiedono uno sblocco dell'azienda.
    </p>
    <Card className="overflow-hidden"><CardContent className="p-0">
      {m.byFunction.length === 0
        ? <StatoVuoto icona={ServerCog} titolo="Nessun dato nelle ultime 24 ore" />
        : <ElencoTabella nome="Funzioni con latenza maggiore" righe={m.byFunction} chiave={(f) => f.name} colonne={[
          { titolo: "Funzioni con latenza maggiore", cella: (f) => f.name, classe: "font-mono text-xs" },
          { titolo: "Chiamate", cella: (f) => n(f.calls), numero: true },
          { titolo: "Risposte non riuscite", cella: (f) => n(f.errors), numero: true },
          { titolo: "Latenza media", cella: (f) => <span className={f.avgLatency > 2000 ? "font-medium text-destructive" : undefined}>{n(f.avgLatency)} ms</span>, numero: true },
        ]} />}
    </CardContent></Card>
  </div>;
}
