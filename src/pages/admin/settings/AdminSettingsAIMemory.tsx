/** Quello che Silvio ricorda di ogni azienda: fatti singoli e sintesi delle conversazioni. Solo super admin. */
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Valori } from "@/components/admin/ai-shared/Pezzi";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { jsonPayload } from "@/lib/jsonPayload";
import { Pencil, RefreshCw, Trash2 } from "lucide-react";

interface BrainFact {
  id: string;
  company_id: string;
  fact_key: string;
  fact_value: unknown;
  source: string;
  confidence: number;
  notes: string | null;
  updated_at: string;
}

interface ChatSummary {
  id: string;
  company_id: string;
  user_id: string;
  period_start: string;
  period_end: string;
  summary: string;
  topics: string[] | null;
  messages_count: number;
  created_at: string;
}

interface CompanyMini { id: string; name: string }

const ORIGINI: Record<string, string> = {
  manual: "Scritto a mano",
  auto_chat: "Dalle chat",
  auto: "Automatico",
  chat: "Da una conversazione",
};

const giorno = (d: string) => new Date(d).toLocaleDateString("it-IT");
const valoreLeggibile = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v, null, 2);

export default function AdminSettingsAIMemory() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("");
  const [editingFact, setEditingFact] = useState<BrainFact | null>(null);
  const [factSearch, setFactSearch] = useState("");
  const [vista, setVista] = useState<"facts" | "summaries">("facts");

  const { data: companies } = useQuery({
    queryKey: ["admin_silvio_memory_companies"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("id, name")
        .order("name");
      if (error) throw error;
      return (data ?? []) as unknown as CompanyMini[];
    },
  });

  const { data: facts, isLoading: factsLoading, error: factsError } = useQuery({
    queryKey: ["admin_silvio_brain_facts", selectedCompanyId],
    queryFn: async () => {
      if (!selectedCompanyId) return [];
      const { data, error } = await supabase
        .from("ai_brain_facts")
        .select("id, company_id, fact_key, fact_value, source, confidence, notes, updated_at")
        .eq("company_id", selectedCompanyId)
        .order("confidence", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as BrainFact[];
    },
    enabled: !!selectedCompanyId,
  });

  const { data: summaries, isLoading: summariesLoading, error: summariesError } = useQuery({
    queryKey: ["admin_silvio_chat_summaries", selectedCompanyId],
    queryFn: async () => {
      if (!selectedCompanyId) return [];
      const { data, error } = await supabase
        .from("ai_brain_chat_summaries")
        .select("id, company_id, user_id, period_start, period_end, summary, topics, messages_count, created_at")
        .eq("company_id", selectedCompanyId)
        .order("period_end", { ascending: false })
        .limit(30);
      if (error) throw error;
      return (data ?? []) as unknown as ChatSummary[];
    },
    enabled: !!selectedCompanyId,
  });

  const filteredFacts = useMemo(() => {
    return (facts ?? []).filter(f =>
      !factSearch ||
      f.fact_key.toLowerCase().includes(factSearch.toLowerCase()) ||
      JSON.stringify(f.fact_value).toLowerCase().includes(factSearch.toLowerCase())
    );
  }, [facts, factSearch]);

  const extractMut = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("silvio-memory-extract", {
        body: { mode: "all", lookback_hours: 168 },
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (result) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = result as any;
      toast.success(`Memoria aggiornata: ${r.processed} su ${r.total_targets}, ${r.facts_added_total} fatti nuovi`);
      qc.invalidateQueries({ queryKey: ["admin_silvio_brain_facts"] });
      qc.invalidateQueries({ queryKey: ["admin_silvio_chat_summaries"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleGlobalExtraction = async () => {
    const confirmed = await confirm({
      title: "Avviare l'estrazione globale della memoria Silvio su tutte le aziende?",
      description: "Operazione costosa: puo generare chiamate AI, durare diversi minuti e aggiornare fatti usati nei prompt.",
      confirmLabel: "Avvia",
    });
    if (!confirmed) return;
    extractMut.mutate();
  };

  const deleteFactMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("ai_brain_facts").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Fatto eliminato");
      qc.invalidateQueries({ queryKey: ["admin_silvio_brain_facts"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const errore = factsError ?? summariesError;
  const mostraFatti = vista === "facts";

  return (
    <>
      <ComandiPagina altre={[{ etichetta: extractMut.isPending ? "Aggiorno la memoria…" : "Aggiorna la memoria di tutte le aziende", icona: RefreshCw, onSelect: () => void handleGlobalExtraction(), disabled: extractMut.isPending }]} />
      <Riquadro
        titolo="Memoria di Silvio"
        nota="La usa per rispondere sapendo con chi parla. Le aziende non la vedono."
        pieno
        azioni={
          <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId}>
            <SelectTrigger aria-label="Azienda della memoria" className={`${TENDINA_STATO_BARRA} sm:w-56`}><SelectValue placeholder="Scegli l'azienda" /></SelectTrigger>
            <SelectContent>{(companies ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        }
      >
        {!selectedCompanyId ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">Scegli un'azienda per vedere che cosa ricorda Silvio.</p>
        ) : (
          <>
            {errore && <Avviso critico className="m-3">Non riesco a leggere la memoria: {(errore as Error).message}</Avviso>}
            <div className="space-y-2.5 px-3 py-2.5 sm:px-4">
              <Valori voci={[
                { nome: "Fatti", valore: facts?.length ?? "—" },
                { nome: "Molto sicuri", valore: (facts ?? []).filter((f) => f.confidence >= 0.9).length, spiega: "Sicurezza dal 90% in su" },
                { nome: "Trovati da sola", valore: (facts ?? []).filter((f) => f.source.startsWith("auto")).length },
                { nome: "Sintesi", valore: summaries?.length ?? "—", spiega: "Le ultime 30" },
              ]} />
              <BarraElenco label="Filtra la memoria" destra={
                <VisteElenco<string> label="Memoria" valore={vista} onCambia={(id) => setVista(id as typeof vista)}
                  viste={[{ id: "facts", nome: "Fatti" }, { id: "summaries", nome: "Sintesi" }]} />
              }>
                {mostraFatti && <CampoRicerca etichetta="Cerca nei fatti" placeholder="Nome o valore…" valore={factSearch} onCambia={setFactSearch} />}
              </BarraElenco>
            </div>
            <div className="border-t">
              {(mostraFatti ? factsLoading : summariesLoading) ? (
                <div className="space-y-2 p-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
              ) : mostraFatti ? (
                !filteredFacts.length ? <p className="p-6 text-center text-sm text-muted-foreground">{factsError ? "Elenco non disponibile." : factSearch ? "Nessun fatto con questa ricerca." : "Nessun fatto per questa azienda."}</p> : (
                  <ElencoTabella
                    nome="Fatti ricordati"
                    righe={filteredFacts}
                    chiave={(f) => f.id}
                    colonne={[
                      { titolo: "Fatto", cella: (f) => f.fact_key, classe: "max-w-64 truncate", suggerimento: (f) => f.fact_key },
                      { titolo: "Valore", cella: (f) => <TestoLungo testo={valoreLeggibile(f.fact_value)} />, telefono: "intera" },
                      { titolo: "Origine", cella: (f) => ORIGINI[f.source] ?? f.source },
                      { titolo: "Sicurezza", numero: true, cella: (f) => `${Math.round(f.confidence * 100)}%` },
                      { titolo: "Note", cella: (f) => f.notes || "—", classe: "max-w-56 truncate", suggerimento: (f) => f.notes },
                      { titolo: "Aggiornato", cella: (f) => giorno(f.updated_at) },
                    ]}
                    comandi={(f) => (
                      <>
                        <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Modifica ${f.fact_key}`} onClick={() => setEditingFact(f)}><Pencil className="h-3.5 w-3.5" /></Button>
                        <Button
                          size="icon" variant="ghost" className="h-7 w-7 text-destructive" aria-label={`Elimina ${f.fact_key}`}
                          onClick={async () => { if (await confirm({ title: `Eliminare "${f.fact_key}"?`, confirmLabel: "Elimina", variant: "destructive" })) deleteFactMut.mutate(f.id); }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                  />
                )
              ) : !summaries?.length ? <p className="p-6 text-center text-sm text-muted-foreground">{summariesError ? "Elenco non disponibile." : "Nessuna sintesi per questa azienda."}</p> : (
                <ElencoTabella
                  nome="Sintesi delle conversazioni"
                  righe={summaries}
                  chiave={(s) => s.id}
                  colonne={[
                    { titolo: "Periodo", cella: (s) => `${giorno(s.period_start)} - ${giorno(s.period_end)}` },
                    { titolo: "Sintesi", cella: (s) => <TestoLungo testo={s.summary} className="xl:max-w-2xl" />, telefono: "intera" },
                    { titolo: "Messaggi", numero: true, cella: (s) => s.messages_count },
                    { titolo: "Argomenti", cella: (s) => s.topics?.join(", ") || "—", classe: "max-w-72 truncate", suggerimento: (s) => s.topics?.join(", ") },
                  ]}
                />
              )}
            </div>
          </>
        )}
      </Riquadro>

      {editingFact && (
        <EditFactDialog fact={editingFact} onClose={() => setEditingFact(null)} />
      )}
    </>
  );
}

function EditFactDialog({ fact, onClose }: { fact: BrainFact; onClose: () => void }) {
  const qc = useQueryClient();
  const [valueText, setValueText] = useState(JSON.stringify(fact.fact_value, null, 2));
  const [notes, setNotes] = useState(fact.notes ?? "");

  const mut = useMutation({
    mutationFn: async () => {
      let parsed: unknown;
      try { parsed = JSON.parse(valueText); }
      catch { parsed = valueText; }
      const { error } = await supabase
        .from("ai_brain_facts")
        .update({ fact_value: jsonPayload(parsed), notes: notes || null, source: "manual", confidence: 1.0 })
        .eq("id", fact.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Fatto aggiornato");
      qc.invalidateQueries({ queryKey: ["admin_silvio_brain_facts"] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{fact.fact_key}</DialogTitle>
          <DialogDescription>Quello che scrivi qui vale come sicuro al 100% e risulta scritto a mano.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="fatto-valore">Valore</Label>
            <Textarea id="fatto-valore" rows={6} value={valueText} onChange={(e) => setValueText(e.target.value)} className="font-mono text-xs" />
          </div>
          <div>
            <Label htmlFor="fatto-note">Note</Label>
            <Input id="fatto-note" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Facoltative" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button onClick={() => mut.mutate()} disabled={mut.isPending}>
            {mut.isPending ? "Salvo…" : "Salva"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
