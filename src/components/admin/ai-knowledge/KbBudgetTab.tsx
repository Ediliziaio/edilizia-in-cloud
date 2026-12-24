/** Quanto pesa la base di conoscenza, categoria per categoria, e quanto costa ricalcolarla tutta (`v_kb_token_budget`). */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface BudgetRow {
  category: string;
  n_docs: number;
  total_chars: number;
  estimated_tokens: number;
  reembed_cost_usd: number;
  embeddings_size_mb: number;
  avg_hits: number | null;
  max_hits: number | null;
  n_orphaned: number;
  n_expired: number;
}

const fmtNum = (v: number, decimali = 0) => new Intl.NumberFormat("it-IT", { minimumFractionDigits: decimali, maximumFractionDigits: decimali }).format(v);

export function KbBudgetTab() {
  const { data: rows, isLoading, error } = useQuery({
    queryKey: ["admin-kb-budget"],
    refetchInterval: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("v_kb_token_budget")
        .select("*");
      if (error) throw error;
      return (data ?? []) as BudgetRow[];
    },
  });

  const totals = rows ? {
    n_docs: rows.reduce((s, r) => s + r.n_docs, 0),
    estimated_tokens: rows.reduce((s, r) => s + r.estimated_tokens, 0),
    reembed_cost_usd: rows.reduce((s, r) => s + Number(r.reembed_cost_usd), 0),
    embeddings_size_mb: rows.reduce((s, r) => s + Number(r.embeddings_size_mb), 0),
    n_orphaned: rows.reduce((s, r) => s + r.n_orphaned, 0),
    n_expired: rows.reduce((s, r) => s + r.n_expired, 0),
  } : null;

  // Cambio indicativo, solo per dare un'idea in euro.
  const usdEur = 0.92;

  return (
    <>
      {error && <Avviso critico>Non riesco a leggere la spesa: {(error as Error).message}</Avviso>}
      <NumeriPagina inAttesa={isLoading} numeri={totals ? [
        { nome: "Documenti", valore: fmtNum(totals.n_docs) },
        { nome: "Token", valore: fmtNum(totals.estimated_tokens), spiega: "Stimati: circa uno ogni 4 caratteri" },
        { nome: "Ricalcolo completo", valore: `${fmtNum(totals.reembed_cost_usd, 3)} $`, spiega: `Una tantum, circa ${fmtNum(totals.reembed_cost_usd * usdEur, 3)} €, col modello text-embedding-3-small (0,02 $ per milione di token)` },
        { nome: "Spazio", valore: `${fmtNum(totals.embeddings_size_mb, 1)} MB`, spiega: "Occupato nel database dagli indici di ricerca" },
      ] : []} />
      {totals && (totals.n_orphaned > 0 || totals.n_expired > 0) && (
        <Avviso>
          {totals.n_orphaned > 0 && <p>{totals.n_orphaned} documenti non sono mai stati usati: senza, il ricalcolo costerebbe circa {fmtNum(totals.n_orphaned * (totals.reembed_cost_usd / Math.max(totals.n_docs, 1)), 4)} $ in meno.</p>}
          {totals.n_expired > 0 && <p>{totals.n_expired} documenti sono scaduti.</p>}
        </Avviso>
      )}
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? <Skeleton className="m-4 h-48" /> : !rows?.length ? (
            <p className="p-6 text-center text-sm text-muted-foreground">La base di conoscenza è vuota.</p>
          ) : (
            <ElencoTabella
              nome="Spesa per categoria"
              righe={rows}
              chiave={(r) => r.category}
              colonne={[
                { titolo: "Categoria", cella: (r) => r.category },
                { titolo: "Documenti", numero: true, cella: (r) => fmtNum(r.n_docs) },
                { titolo: "Token", numero: true, cella: (r) => fmtNum(r.estimated_tokens) },
                { titolo: "Ricalcolo", numero: true, cella: (r) => `${fmtNum(Number(r.reembed_cost_usd), 4)} $` },
                { titolo: "MB", numero: true, cella: (r) => fmtNum(Number(r.embeddings_size_mb), 2) },
                { titolo: "Usi in media", numero: true, cella: (r) => r.avg_hits !== null ? fmtNum(Number(r.avg_hits), 1) : "—" },
                { titolo: "Mai usati", numero: true, cella: (r) => r.n_orphaned > 0 ? <span className="text-orange-700">{r.n_orphaned}</span> : 0 },
                { titolo: "Scaduti", numero: true, cella: (r) => r.n_expired > 0 ? <span className="text-red-700">{r.n_expired}</span> : 0 },
              ]}
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
