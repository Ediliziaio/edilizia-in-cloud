/**
 * Spesa AI di oggi confrontata con ieri e con la media, e la salute di ogni modello (errori, tempi, riserve). Conta
 * il registro di TUTTE le chiamate (`ai_call_ledger`, anche fallite o ripetute): la tabella per azienda conta invece i
 * consumi registrati, quindi i due totali non coincidono per costruzione.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato, Valori } from "@/components/admin/ai-shared/Pezzi";

interface ModelRow {
  model: string;
  chiamate: number;
  errori: number;
  error_rate_pct: number | null;
  costo_eur: number;
  durata_media_ms: number;
  fallback_pct: number | null;
}
interface CostHealth {
  ok: boolean;
  finestra_giorni: number;
  spike: {
    oggi_eur: number;
    ieri_eur: number;
    media_7g_eur: number;
    delta_vs_media_pct: number | null;
    is_spike: boolean;
  };
  per_modello: ModelRow[];
  totali: { chiamate: number; errori: number; error_rate_pct: number | null; costo_eur: number };
}

const eur = (n: number) =>
  new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: Math.abs(n ?? 0) < 1 ? 4 : 2, useGrouping: "always" }).format(n ?? 0);

function useSaluteCosti() {
  return useQuery({
    queryKey: ["admin", "ai-cost-health", 14],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_ai_cost_health", { p_days: 14 } as never);
      if (error) throw error;
      return data as unknown as CostHealth;
    },
    staleTime: 60_000,
  });
}

const conSegno = (pct: number) => `${pct > 0 ? "+" : ""}${pct}%`;

/** In cima alla pagina, solo se oggi si sta spendendo molto più del solito. */
export function AvvisoPiccoSpesa() {
  const spike = useSaluteCosti().data?.spike;
  if (!spike?.is_spike) return null;
  return <Avviso critico>Spesa AI fuori dal normale: oggi {eur(spike.oggi_eur)}, contro {eur(spike.media_7g_eur)} di media negli ultimi 7 giorni{spike.delta_vs_media_pct != null && ` (${conSegno(spike.delta_vs_media_pct)})`}.</Avviso>;
}

export function AICostHealthPanel() {
  const { data, isLoading, isError } = useSaluteCosti();

  if (isLoading) return <Skeleton className="h-40 w-full" />;
  // Senza la lettura riuscita non si può dire che i costi siano sotto controllo.
  if (isError || !data?.ok) {
    return <Avviso>Impossibile caricare la salute costi AI{data && !data.ok ? " (risposta non valida)" : ""}. Riprova più tardi.</Avviso>;
  }

  const s = data.spike;
  const tot = data.totali;
  return (
    <Riquadro
      titolo="Spesa e salute per modello"
      nota={`Tutte le chiamate degli ultimi ${data.finestra_giorni} giorni, anche fallite o ripetute: il totale può essere diverso da quello per azienda.`}
      azioni={
        <Valori voci={[
          { nome: "Oggi", valore: eur(s.oggi_eur), tono: s.is_spike ? "critico" : "neutro" },
          { nome: "Ieri", valore: eur(s.ieri_eur) },
          { nome: "Media 7 giorni", valore: <>{eur(s.media_7g_eur)}{s.delta_vs_media_pct != null && <span className="ml-1 text-xs font-normal text-muted-foreground">({conSegno(s.delta_vs_media_pct)})</span>}</>, spiega: "Tra parentesi quanto oggi si scosta dalla media" },
          ...(tot?.error_rate_pct != null ? [
            { nome: "Chiamate", valore: tot.chiamate },
            { nome: "Errori", valore: `${tot.error_rate_pct}%` },
            { nome: "Costo", valore: eur(tot.costo_eur) },
          ] : []),
        ]} />
      }
      pieno
    >
      {!data.per_modello?.length ? <p className="px-4 py-4 text-sm text-muted-foreground">Nessuna chiamata AI nel periodo.</p> : (
        <ElencoTabella
          nome="Salute per modello"
          righe={data.per_modello}
          chiave={(m) => m.model}
          colonne={[
            { titolo: "Modello", cella: (m) => m.model },
            { titolo: "Chiamate", numero: true, cella: (m) => m.chiamate },
            { titolo: "Errori", numero: true, cella: (m) => { const er = m.error_rate_pct ?? 0; return <Stato tono={er >= 20 ? "critico" : er >= 5 ? "attenzione" : "neutro"}>{er}%{m.errori > 0 ? ` (${m.errori})` : ""}</Stato>; } },
            { titolo: "Costo", numero: true, cella: (m) => eur(m.costo_eur) },
            { titolo: "Tempo medio", numero: true, cella: (m) => m.durata_media_ms ? `${Math.round(m.durata_media_ms)} ms` : "—" },
            { titolo: "Dalla riserva", numero: true, cella: (m) => `${m.fallback_pct ?? 0}%` },
          ]}
        />
      )}
    </Riquadro>
  );
}
