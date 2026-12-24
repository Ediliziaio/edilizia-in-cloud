/** Prova di ricerca: scrivi una domanda e vedi quali brani troverebbe l'AI (`kb-playground-query`). */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Loader2, Search } from "lucide-react";

interface SearchResult {
  chunk_id: string;
  doc_id: string;
  title: string;
  category: string | null;
  category_path: string | null;
  language?: string | null;
  content_preview: string;
  similarity: number;
  hits_count: number;
  last_used_at: string | null;
  last_verified_at: string | null;
  valid_until: string | null;
  is_expired: boolean;
  embedding_model: string;
  anti_patterns_count?: number;
  matched_via_fallback?: boolean;
}

interface SearchMeta {
  language: string | null;
  embed_model: string;
  embed_ms: number;
  total_ms: number;
}

const LANGUAGE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "auto", label: "Tutte le lingue" },
  { value: "it", label: "Italiano" },
  { value: "en", label: "Inglese" },
  { value: "es", label: "Spagnolo" },
  { value: "fr", label: "Francese" },
  { value: "de", label: "Tedesco" },
  { value: "pt", label: "Portoghese" },
  { value: "ro", label: "Rumeno" },
];

export function KbPlaygroundTab() {
  const [query, setQuery] = useState("");
  const [topK, setTopK] = useState(5);
  const [language, setLanguage] = useState<string>("auto");
  const [crossLangFallback, setCrossLangFallback] = useState<boolean>(false);
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const [duration, setDuration] = useState<number | null>(null);
  const [meta, setMeta] = useState<SearchMeta | null>(null);

  const searchMutation = useMutation({
    mutationFn: async () => {
      const t0 = Date.now();
      const reqBody: Record<string, unknown> = { query, top_k: topK, min_similarity: 0.20 };
      if (language !== "auto") {
        reqBody.language = language;
        reqBody.cross_lang_fallback = crossLangFallback;
      }
      const { data, error } = await supabase.functions.invoke("kb-playground-query", {
        body: reqBody,
      });
      if (error) throw error;
      setDuration(Date.now() - t0);
      return data as { results: SearchResult[]; meta: SearchMeta };
    },
    onSuccess: (data) => {
      setResults(data.results ?? []);
      setMeta(data.meta ?? null);
      if ((data.results ?? []).length === 0) {
        toast.info("Nessun brano trovato: prova a riscrivere la domanda");
      } else if ((data.results ?? []).some(r => r.matched_via_fallback)) {
        toast.info("Trovati in un'altra lingua", {
          description: "Nella lingua scelta non c'era niente: ecco i brani più simili in qualunque lingua.",
        });
      }
    },
    onError: (e) => {
      toast.error("Errore ricerca", { description: String(e) });
      setResults([]);
      setMeta(null);
    },
  });

  return (
    <>
      <Card className="space-y-2.5 p-3">
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (query.trim().length >= 3) searchMutation.mutate(); }}>
          <Input aria-label="Domanda di prova" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Es: come gestire un cliente moroso?" className="h-9 min-w-0 flex-[1_1_16rem]" />
          <Label htmlFor="kb-quanti" className="text-xs font-normal text-muted-foreground">Quanti brani</Label>
          <Input id="kb-quanti" type="number" min="1" max="20" value={topK} onChange={(e) => setTopK(Number(e.target.value) || 5)} className="h-9 w-16" />
          <Button type="submit" variant="outline" className="h-9" disabled={query.trim().length < 3 || searchMutation.isPending}>
            {searchMutation.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Search className="mr-1.5 h-4 w-4" />}Cerca
          </Button>
        </form>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Select value={language} onValueChange={setLanguage}>
            <SelectTrigger aria-label="Lingua" title="Oltre all'italiano e all'inglese si usa un modello più preciso e più caro (text-embedding-3-large)" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
            <SelectContent>{LANGUAGE_OPTIONS.map((l) => <SelectItem key={l.value} value={l.value}>{l.label}</SelectItem>)}</SelectContent>
          </Select>
          <div className="flex items-center gap-2">
            <Switch id="cross-lang" checked={crossLangFallback} onCheckedChange={setCrossLangFallback} disabled={language === "auto"} />
            <Label htmlFor="cross-lang" className="text-xs font-normal">Se non trova niente, cerca anche nelle altre lingue</Label>
          </div>
        </div>
      </Card>

      {results ? (
        <Riquadro titolo={<>Brani trovati <span className="font-normal text-muted-foreground">({results.length})</span></>} pieno
          nota={[
            results.length > 0 && `Il più simile al ${(results[0].similarity * 100).toFixed(1).replace(".", ",")}%`,
            duration !== null && `in ${duration} ms`,
            meta?.embed_model && `modello ${meta.embed_model}`,
            meta?.language && `lingua ${meta.language}`,
          ].filter(Boolean).join(", ")}>
          {results.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">La base di conoscenza non ha niente su questa domanda: riscrivila, oppure aggiungi un documento.</p>
          ) : (
            <ElencoTabella
              nome="Brani trovati"
              righe={results}
              chiave={(r) => r.chunk_id}
              colonne={[
                { titolo: "Documento", cella: (r) => r.title, classe: "max-w-72 truncate", suggerimento: (r) => `${r.title} (${r.chunk_id})` },
                { titolo: "Somiglianza", numero: true, telefono: "destra", cella: (r) => <Stato tono={r.similarity >= 0.7 ? "buono" : r.similarity >= 0.4 ? "neutro" : "attenzione"}>{(r.similarity * 100).toFixed(1).replace(".", ",")}%</Stato> },
                { titolo: "Brano", cella: (r) => <TestoLungo testo={r.content_preview} />, telefono: "intera" },
                { titolo: "Stato", cella: (r) => r.is_expired ? <Stato tono="critico">Scaduto</Stato> : r.last_verified_at ? `Verificato il ${new Date(r.last_verified_at).toLocaleDateString("it-IT")}` : <Stato tono="attenzione">Mai verificato</Stato> },
                { titolo: "Categoria", cella: (r) => r.category_path ?? "—" },
                { titolo: "Lingua", cella: (r) => r.language ? `${r.language}${r.matched_via_fallback ? " (non quella chiesta)" : ""}` : "—" },
                { titolo: "Usi", numero: true, cella: (r) => r.hits_count },
                { titolo: "Risposte da evitare", numero: true, cella: (r) => (r.anti_patterns_count ?? 0) > 0 ? <span className="text-orange-700">{r.anti_patterns_count}</span> : "—" },
                { titolo: "Modello", cella: (r) => r.embedding_model, telefono: "no" },
              ]}
            />
          )}
        </Riquadro>
      ) : !searchMutation.isPending && (
        <p className="px-1 py-6 text-center text-sm text-muted-foreground">Scrivi una domanda, per esempio «fatturazione elettronica» o «infortuni in cantiere»: qui vedi cosa troverebbe l'AI.</p>
      )}
    </>
  );
}
