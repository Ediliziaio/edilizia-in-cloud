/** Domande con la risposta attesa: si lanciano dopo ogni modifica, per vedere se la base di conoscenza regge ancora. */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Stato } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Pencil, Play, RefreshCw, Trash2 } from "lucide-react";

interface QaPair {
  id: string;
  question: string;
  expected_answer: string;
  must_cite_doc_ids: string[] | null;
  forbidden_phrases: string[] | null;
  category: string | null;
  min_similarity: number;
  last_status: "never_run" | "ok" | "ko" | "stale" | "error";
  last_run_at: string | null;
  last_run_details: Record<string, unknown> | null;
  enabled: boolean;
  created_at: string;
}

const ESITI: Record<QaPair["last_status"], { nome: string; tono: TonoNumero }> = {
  ok:        { nome: "Superata", tono: "buono" },
  ko:        { nome: "Fallita", tono: "critico" },
  error:     { nome: "Errore", tono: "attenzione" },
  never_run: { nome: "Mai provata", tono: "spento" },
  stale:     { nome: "Da rifare", tono: "spento" },
};

export function KbQaTestsTab() {
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const [editPair, setEditPair] = useState<QaPair | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [running, setRunning] = useState(false);

  const { data: pairs, isLoading, error } = useQuery({
    queryKey: ["admin-kb-qa-pairs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_kb_qa_pairs")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as QaPair[];
    },
  });

  const runAllMutation = useMutation({
    mutationFn: async () => {
      setRunning(true);
      const { data, error } = await supabase.functions.invoke("kb-qa-test-runner", {
        body: { run_all: true, top_k: 5 },
      });
      if (error) throw error;
      return data as {
        results: Array<{ qa_pair_id: string; status: string; question: string }>;
        summary: { total: number; ok: number; ko: number; error: number; pass_rate: number };
      };
    },
    onSuccess: (data) => {
      const s = data.summary;
      toast.success(`Superate ${s.ok} domande su ${s.total} (${s.pass_rate}%)`, {
        description: s.ko + s.error > 0 ? `${s.ko} fallite, ${s.error} errori` : "Tutte superate",
      });
      queryClient.invalidateQueries({ queryKey: ["admin-kb-qa-pairs"] });
    },
    onError: (e) => toast.error("Le prove non sono partite", { description: String(e) }),
    onSettled: () => setRunning(false),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("ai_kb_qa_pairs").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Domanda eliminata");
      queryClient.invalidateQueries({ queryKey: ["admin-kb-qa-pairs"] });
    },
  });

  const summary = pairs ? {
    total: pairs.length,
    ok: pairs.filter((p) => p.last_status === "ok").length,
    ko: pairs.filter((p) => p.last_status === "ko").length,
    error: pairs.filter((p) => p.last_status === "error").length,
    never_run: pairs.filter((p) => p.last_status === "never_run").length,
  } : null;

  const passRate = summary && summary.total > 0
    ? Math.round((summary.ok / summary.total) * 100)
    : null;

  return (
    <>
      <ComandiPagina
        azioni={
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => runAllMutation.mutate()} disabled={running || !pairs?.length}>
            {running ? <RefreshCw aria-hidden="true" className="animate-spin" /> : <Play aria-hidden="true" />}{running ? "Prova in corso…" : "Prova tutte"}
          </Button>
        }
        nuovo={{ etichetta: "Nuova domanda", breve: "Nuova", onClick: () => setShowCreate(true) }}
      />
      {error && <Avviso critico>Non riesco a leggere le domande: {(error as Error).message}</Avviso>}
      {!!summary?.total && (
        <NumeriPagina numeri={[
          { nome: "Domande", valore: summary.total },
          { nome: "Superate", valore: summary.ok },
          { nome: "Fallite", valore: summary.ko, tono: summary.ko > 0 ? "critico" : "neutro" },
          { nome: "Errori", valore: summary.error, tono: summary.error > 0 ? "attenzione" : "neutro" },
          { nome: "Mai provate", valore: summary.never_run },
          { nome: "Riuscita", valore: passRate !== null ? `${passRate}%` : "—", tono: passRate && passRate >= 80 ? "neutro" : passRate && passRate >= 50 ? "attenzione" : "critico" },
        ]} />
      )}

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
          ) : !pairs?.length ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{error ? "Elenco non disponibile." : "Nessuna domanda di prova. Creane una per controllare che le risposte restino giuste."}</p>
          ) : (
            <ElencoTabella
              nome="Domande di prova"
              righe={pairs}
              chiave={(p) => p.id}
              colonne={[
                { titolo: "Domanda", cella: (p) => p.question, classe: "max-w-80 truncate xl:max-w-md", suggerimento: (p) => p.question },
                { titolo: "Esito", cella: (p) => <Stato tono={ESITI[p.last_status].tono}>{ESITI[p.last_status].nome}</Stato>, telefono: "destra" },
                { titolo: "Risposta attesa", cella: (p) => <TestoLungo testo={p.expected_answer} />, telefono: "intera" },
                { titolo: "Categoria", cella: (p) => p.category || "—" },
                { titolo: "Documenti da citare", numero: true, cella: (p) => p.must_cite_doc_ids?.length || "—" },
                { titolo: "Frasi vietate", numero: true, cella: (p) => p.forbidden_phrases?.length || "—" },
                { titolo: "Provata", cella: (p) => p.last_run_at ? new Date(p.last_run_at).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) : "—" },
              ]}
              comandi={(p) => (
                <>
                  <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Modifica la domanda" onClick={() => setEditPair(p)}><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 text-destructive"
                    aria-label="Elimina la domanda"
                    onClick={async () => {
                      if (await confirm({
                        title: `Eliminare il Q&A "${p.question.slice(0, 50)}…"?`,
                        confirmLabel: "Elimina",
                        variant: "destructive",
                      })) {
                        deleteMutation.mutate(p.id);
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            />
          )}
        </CardContent>
      </Card>

      {(editPair || showCreate) && (
        <QaPairDialog
          pair={editPair}
          onClose={() => {
            setEditPair(null);
            setShowCreate(false);
          }}
          onSaved={() => {
            queryClient.invalidateQueries({ queryKey: ["admin-kb-qa-pairs"] });
            setEditPair(null);
            setShowCreate(false);
          }}
        />
      )}
    </>
  );
}

function QaPairDialog({
  pair,
  onClose,
  onSaved,
}: {
  pair: QaPair | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [question, setQuestion] = useState(pair?.question ?? "");
  const [expectedAnswer, setExpectedAnswer] = useState(pair?.expected_answer ?? "");
  const [category, setCategory] = useState(pair?.category ?? "");
  const [forbiddenPhrasesText, setForbiddenPhrasesText] = useState(
    (pair?.forbidden_phrases ?? []).join("\n")
  );
  const [minSimilarity, setMinSimilarity] = useState(String(pair?.min_similarity ?? 0.30));

  const saveMutation = useMutation({
    mutationFn: async () => {
      const forbidden = forbiddenPhrasesText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean);

      const payload = {
        question,
        expected_answer: expectedAnswer,
        category: category || null,
        forbidden_phrases: forbidden,
        min_similarity: Number(minSimilarity) || 0.30,
        enabled: true,
      };

      if (pair) {
        const { error } = await supabase
          .from("ai_kb_qa_pairs")
          .update(payload)
          .eq("id", pair.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("ai_kb_qa_pairs").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(pair ? "Domanda aggiornata" : "Domanda creata");
      onSaved();
    },
    onError: (e) => toast.error("Errore salvataggio", { description: String(e) }),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{pair ? "Modifica domanda" : "Nuova domanda di prova"}</DialogTitle>
          <DialogDescription>
            La domanda viene cercata nella base di conoscenza. È superata se tra i primi brani trovati c'è uno dei
            documenti attesi e non compare nessuna frase vietata.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label className="text-xs">Domanda *</Label>
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Es: Qual è l'aliquota IVA standard?"
            />
          </div>
          <div>
            <Label className="text-xs">Risposta attesa (serve a te, per confronto) *</Label>
            <Textarea
              value={expectedAnswer}
              onChange={(e) => setExpectedAnswer(e.target.value)}
              placeholder="Es: L'aliquota IVA standard in Italia è 22%."
              rows={3}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="text-xs">Categoria</Label>
              <Input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="Es: fiscale"
              />
            </div>
            <div>
              <Label className="text-xs">Somiglianza minima (da 0 a 1)</Label>
              <Input
                type="number"
                step="0.05"
                min="0"
                max="1"
                value={minSimilarity}
                onChange={(e) => setMinSimilarity(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label className="text-xs">Frasi vietate (una per riga)</Label>
            <Textarea
              value={forbiddenPhrasesText}
              onChange={(e) => setForbiddenPhrasesText(e.target.value)}
              placeholder="Una frase per riga&#10;Es: 20%&#10;Es: aliquota ridotta"
              rows={3}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              Se una di queste compare nei brani trovati, la prova fallisce.
            </p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Annulla
          </Button>
          <Button onClick={() => saveMutation.mutate()} disabled={!question.trim() || !expectedAnswer.trim()}>
            {pair ? "Salva" : "Crea"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
