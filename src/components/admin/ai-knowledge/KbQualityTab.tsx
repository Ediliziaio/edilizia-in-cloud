/** I brani della base di conoscenza con un problema (`v_kb_quality_alerts`): scaduti, mai verificati, mai usati… */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Stato } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

interface QualityAlert {
  id: string;
  chunk_id: string;
  title: string | null;
  category: string | null;
  category_path: string | null;
  content_length: number;
  estimated_tokens: number;
  alert_type: string;
  severity: "critical" | "warning" | "info" | "ok";
  hits_count: number | null;
  last_used_at: string | null;
  last_verified_at: string | null;
  valid_until: string | null;
  avg_retrieval_similarity: number | null;
}

const PROBLEMI: Record<string, { nome: string; perche: string }> = {
  expired:          { nome: "Scaduto",       perche: "La data di validità è passata: l'AI potrebbe dire cose vecchie" },
  stale_unverified: { nome: "Da verificare", perche: "Mai verificato, o non rivisto da più di 180 giorni" },
  orphaned:         { nome: "Mai usato",     perche: "Nessuno lo trova da più di 30 giorni: forse si può togliere" },
  too_short:        { nome: "Troppo corto",  perche: "Meno di 100 caratteri: l'AI fatica a trovarlo" },
  too_long:         { nome: "Troppo lungo",  perche: "Più di 8.000 caratteri: meglio dividerlo" },
  low_similarity:   { nome: "Poco preciso",  perche: "Somiglia poco alle domande per cui viene trovato: va riscritto o tolto" },
};

const TONI: Record<QualityAlert["severity"], TonoNumero> = { critical: "critico", warning: "attenzione", info: "neutro", ok: "buono" };

export function KbQualityTab() {
  const [tipo, setTipo] = useState("all");
  const { data: alerts, isLoading, error } = useQuery({
    queryKey: ["admin-kb-quality"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("v_kb_quality_alerts")
        .select("*")
        .neq("alert_type", "ok")
        .limit(500);
      if (error) throw error;
      // severity è TEXT: l'ORDER BY testuale metteva "warning" > "info" >
      // "critical" → i critici finivano in fondo ed erano i primi tagliati
      // dal limit. Ordina per rank reale lato client.
      const rank: Record<string, number> = { critical: 3, warning: 2, info: 1 };
      return ((data ?? []) as QualityAlert[]).sort(
        (a, b) => (rank[b.severity] ?? 0) - (rank[a.severity] ?? 0),
      );
    },
  });

  const byType = (alerts ?? []).reduce<Record<string, number>>((acc, a) => {
    acc[a.alert_type] = (acc[a.alert_type] ?? 0) + 1;
    return acc;
  }, {});

  const critical = alerts?.filter((a) => a.severity === "critical").length ?? 0;
  const warning = alerts?.filter((a) => a.severity === "warning").length ?? 0;
  const info = alerts?.filter((a) => a.severity === "info").length ?? 0;

  const visti = (alerts ?? []).filter((a) => tipo === "all" || a.alert_type === tipo);
  const quanti = alerts?.length ?? 0;

  return (
    <>
      {error && <Avviso critico>Non riesco a leggere i problemi: {(error as Error).message}</Avviso>}
      <NumeriPagina inAttesa={isLoading} numeri={[
        { nome: "Da sistemare", valore: quanti, spiega: quanti === 500 ? "Mostrati i primi 500" : undefined },
        { nome: "Gravi", valore: critical, tono: critical > 0 ? "critico" : "neutro" },
        { nome: "Da guardare", valore: warning, tono: warning > 0 ? "attenzione" : "neutro" },
        { nome: "Minori", valore: info },
      ]} />
      {quanti > 0 && (
        <BarraElenco label="Filtra i problemi" destra={<p className="flex h-8 items-center text-xs text-muted-foreground">{visti.length} brani</p>}>
          <Select value={tipo} onValueChange={setTipo}>
            <SelectTrigger aria-label="Problema" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutti i problemi</SelectItem>
              {Object.entries(byType).map(([t, n]) => <SelectItem key={t} value={t}>{PROBLEMI[t]?.nome ?? t} ({n})</SelectItem>)}
            </SelectContent>
          </Select>
        </BarraElenco>
      )}
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? <Skeleton className="m-4 h-48" /> : visti.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{error ? "Elenco non disponibile." : "Nessun problema: tutti i brani sono in buono stato."}</p>
          ) : (
            <ElencoTabella
              nome="Brani da sistemare"
              righe={visti}
              chiave={(a) => `${a.id}-${a.alert_type}`}
              colonne={[
                { titolo: "Documento", cella: (a) => a.title || "(senza titolo)", classe: "max-w-80 truncate", suggerimento: (a) => a.title },
                { titolo: "Problema", cella: (a) => <Stato tono={TONI[a.severity]} title={PROBLEMI[a.alert_type]?.perche}>{PROBLEMI[a.alert_type]?.nome ?? a.alert_type}</Stato>, telefono: "destra" },
                { titolo: "Perché", cella: (a) => PROBLEMI[a.alert_type]?.perche ?? "—", telefono: "intera", classe: "max-w-72 truncate xl:max-w-md", suggerimento: (a) => PROBLEMI[a.alert_type]?.perche },
                { titolo: "Categoria", cella: (a) => a.category_path ?? "—" },
                { titolo: "Token", numero: true, cella: (a) => a.estimated_tokens.toLocaleString("it-IT") },
                { titolo: "Usi", numero: true, cella: (a) => a.hits_count ?? 0 },
                { titolo: "Somiglianza", numero: true, cella: (a) => a.avg_retrieval_similarity !== null ? `${(a.avg_retrieval_similarity * 100).toFixed(0)}%` : "—" },
                { titolo: "Scade", cella: (a) => a.valid_until ? new Date(a.valid_until).toLocaleDateString("it-IT") : "—" },
                { titolo: "Codice", cella: (a) => a.chunk_id, classe: "max-w-40 truncate text-xs text-muted-foreground", suggerimento: (a) => a.chunk_id, telefono: "no" },
              ]}
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
