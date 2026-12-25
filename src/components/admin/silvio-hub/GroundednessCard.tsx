/**
 * GroundednessCard — quanto Silvio si appoggia davvero alle fonti che riceve.
 *
 * Legge `silvio_kb_citation_log`, scritto da silvio-chat a ogni turno in cui il
 * pre-RAG inietta dei chunk. Il segnale utile e' lo scarto tra "fonti fornite"
 * e "fonti citate": quando il modello riceve 6 chunk e non ne cita nessuno, la
 * risposta POTREBBE essere campata in aria — non e' una condanna (puo' aver
 * risposto bene a memoria), ma e' esattamente il posto dove andare a guardare.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Valori } from "@/components/admin/ai-shared/Pezzi";

interface CitationRow {
  id: string;
  persona_key: string | null;
  user_query: string | null;
  doc_ids: string[] | null;
  similarity_scores: number[] | null;
  used_in_response: boolean | null;
  created_at: string;
}

const GIORNI = 30;

export function GroundednessCard() {
  const { data, isLoading } = useQuery({
    queryKey: ["silvio-groundedness", GIORNI],
    refetchInterval: 60_000,
    queryFn: async () => {
      const da = new Date();
      da.setDate(da.getDate() - GIORNI);
      const { data, error } = await supabase
        .from("silvio_kb_citation_log")
        .select("id, persona_key, user_query, doc_ids, similarity_scores, used_in_response, created_at")
        .gte("created_at", da.toISOString())
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      return (data ?? []) as CitationRow[];
    },
  });

  if (isLoading) return <Skeleton className="h-40 w-full" />;

  const righe = data ?? [];
  const totale = righe.length;
  const senzaCitazioni = righe.filter((r) => r.used_in_response === false);
  // Percentuale calcolata solo se c'e' qualcosa da percentualizzare: su 0 turni
  // un "100% fondate" sarebbe una bugia gentile.
  const pctFondate = totale > 0
    ? Math.round(((totale - senzaCitazioni.length) / totale) * 100)
    : null;
  // Similarita' del chunk migliore per turno: se e' bassa, il RAG sta pescando
  // materiale poco pertinente e il problema e' la KB, non il modello.
  const simMigliori = righe
    .map((r) => Math.max(...(r.similarity_scores ?? [0])))
    .filter((n) => Number.isFinite(n) && n > 0);
  const simMedia = simMigliori.length
    ? simMigliori.reduce((a, b) => a + b, 0) / simMigliori.length
    : null;

  return (
    <Riquadro
      titolo="Risposte fondate sulle fonti"
      nota={`Ultimi ${GIORNI} giorni: quanti dei documenti passati a Silvio finiscono citati nella risposta. Una fonte non citata non vuol dire risposta sbagliata: vuol dire che vale la pena rileggerla.`}
      azioni={totale > 0 && (
        <Valori voci={[
          { nome: "Fonti citate", valore: `${pctFondate}%` },
          { nome: "Ignorate", valore: `${senzaCitazioni.length} su ${totale}`, tono: senzaCitazioni.length ? "attenzione" : "neutro", spiega: "Risposte con fonti fornite ma nessuna citata" },
          { nome: "Pertinenza media", valore: simMedia != null ? simMedia.toFixed(2).replace(".", ",") : "—", spiega: "Somiglianza del documento migliore tra quelli passati, da 0 a 1" },
        ]} />
      )}
      pieno
    >
      {totale === 0 ? (
        <p className="px-4 py-4 text-xs text-muted-foreground">
          Nessuna risposta con fonti registrata negli ultimi {GIORNI} giorni. Si contano solo le conversazioni nuove: le chat precedenti non sono ricostruibili.
        </p>
      ) : senzaCitazioni.length > 0 ? (
        <ElencoTabella
          nome="Risposte da rileggere"
          righe={senzaCitazioni.slice(0, 5)}
          chiave={(r) => r.id}
          colonne={[
            { titolo: "Da rileggere: fonti disponibili, nessuna citata", cella: (r) => <TestoLungo testo={r.user_query || "(domanda non registrata)"} className="md:max-w-72 xl:max-w-xl" /> },
            { titolo: "Fonti", numero: true, cella: (r) => r.doc_ids?.length ?? 0 },
            { titolo: "Data", cella: (r) => format(new Date(r.created_at), "d MMM", { locale: it }) },
          ]}
        />
      ) : null}
    </Riquadro>
  );
}
