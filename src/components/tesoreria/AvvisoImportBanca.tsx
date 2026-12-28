import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Clock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Perché l'elenco dei movimenti è vuoto (12/12/2026).
 *
 * Paving Stone aveva un conto collegato, il saldo aggiornato ogni giorno e zero
 * movimenti: la banca rifiutava la lettura dei movimenti (`upstream_error`) e
 * l'unico segno del guasto era un toast che spariva. La pagina diceva soltanto
 * «Nessun movimento con questi filtri», cioè la frase che si dice quando i filtri
 * sono troppo stretti — e il titolare cercava il difetto dalla parte sbagliata.
 *
 * Qui si legge quello che la sincronizzazione ha lasciato scritto: il messaggio
 * sulla connessione e l'ultimo giro in `bank_sync_logs`. Senza collegamenti, o con
 * un collegamento che sta lavorando bene, non si mostra niente.
 */
/**
 * Dal 28/12/2026 il guasto si vede anche con i movimenti in elenco (`soloGuasti`, sopra la tabella):
 * chi guarda movimenti fermi da giorni deve sapere di quale banca sono e da quando non arrivano.
 */
export function AvvisoImportBanca({ companyId, soloGuasti = false }: { companyId: string; soloGuasti?: boolean }) {
  const tr = useT();
  const { data } = useQuery({
    queryKey: ["tesoreria", "stato-import-banca", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data: connessioni, error } = await supabase
        .from("bank_connections")
        .select("id, institution_name, status, error_message, last_sync_at")
        .eq("company_id", companyId)
        .eq("status", "linked");
      if (error) throw error;
      if (!connessioni?.length) return null;
      const { data: giri, error: erroreGiri } = await supabase
        .from("bank_sync_logs")
        .select("connection_id, status, error_message, started_at")
        .eq("company_id", companyId)
        .order("started_at", { ascending: false })
        .limit(20);
      if (erroreGiri) throw erroreGiri;
      const ultimo = new Map<string, { status: string; error_message: string | null; started_at: string }>();
      for (const g of giri ?? []) {
        if (g.connection_id && !ultimo.has(g.connection_id)) {
          ultimo.set(g.connection_id, { status: g.status, error_message: g.error_message, started_at: g.started_at });
        }
      }
      return connessioni.map((c) => ({ ...c, ultimo: ultimo.get(c.id) ?? null }));
    },
  });

  if (!data?.length) return null;
  const guasti = data.filter((c) => c.error_message || c.ultimo?.status === "error");
  const vuoti = soloGuasti ? [] : data.filter((c) => !c.error_message && c.ultimo?.status === "empty");
  const daMostrare = soloGuasti ? guasti : [];
  if (!daMostrare.length && !vuoti.length) return null;
  const quando = (v: string | null | undefined) => (v ? new Date(v).toLocaleString() : "—");

  return (
    <div className={soloGuasti ? "space-y-2" : "mx-auto mt-4 max-w-xl space-y-2 text-left"}>
      {daMostrare.map((c) => (
        <div key={c.id} className="flex gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-xs">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div>
            <p className="font-medium text-destructive">
              {tr("L'ultimo aggiornamento dei movimenti non è riuscito.")}
            </p>
            <p className="mt-1 text-muted-foreground">
              {c.institution_name} · {c.error_message || c.ultimo?.error_message}
            </p>
            <p className="text-muted-foreground">
              {tr("Ultimo tentativo: {valore}", { valore: quando(c.ultimo?.started_at ?? c.last_sync_at) })}
              {c.last_sync_at && <> · {tr("Ultimo aggiornamento riuscito: {valore}", { valore: quando(c.last_sync_at) })}</>}
            </p>
            <p className="mt-1">{tr("Mancano solo i movimenti nuovi di questa banca: quelli già in elenco restano. Riprova da «Aggiorna movimenti» nella scheda «Conti e banche».")}</p>
          </div>
        </div>
      ))}
      {vuoti.map((c) => (
        <div key={c.id} className="flex gap-2 rounded-md border bg-muted/40 p-3 text-xs">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div>
            <p className="font-medium">{tr("Il conto è collegato ma la banca non ha ancora dato nessun movimento.")}</p>
            <p className="mt-1 text-muted-foreground">
              {c.institution_name} · {tr("Ultimo aggiornamento: {valore}", { valore: quando(c.last_sync_at) })}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}
