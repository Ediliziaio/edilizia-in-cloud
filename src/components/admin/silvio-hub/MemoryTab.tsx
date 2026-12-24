/** Memoria degli assistenti del team: fatti, preferenze, decisioni ed errori da evitare, uno per riga. */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Brain, Pencil, Save, Trash2 } from "lucide-react";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { AvvisoInRiga } from "@/components/shared/AvvisoInRiga";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";

interface PersonaOption {
  persona_key: string;
  display_name: string;
}

interface PersonaMemory {
  id: string;
  persona_key: string;
  memory_type: "fact" | "preference" | "decision" | "pattern" | "avoid";
  content: string;
  source: string | null;
  confidence: number | null;
  enabled: boolean;
  hits_count: number;
  last_used_at: string | null;
  expires_at: string | null;
  created_at: string;
  learning_document_id?: string | null;
  learning_review_id?: string | null;
}

const TIPI: Record<PersonaMemory["memory_type"], string> = {
  fact: "Fatto",
  preference: "Preferenza",
  decision: "Decisione",
  pattern: "Pratica vincente",
  avoid: "Da evitare",
};

export function MemoryTab() {
  const queryClient = useQueryClient();
  const [selectedPersona, setSelectedPersona] = useState<string>("all");
  const [showAddForm, setShowAddForm] = useState(false);
  const [newType, setNewType] = useState<PersonaMemory["memory_type"]>("fact");
  const [newContent, setNewContent] = useState("");
  const [newPersonaKey, setNewPersonaKey] = useState<string>("");
  const [modifica, setModifica] = useState<{ id: string; testo: string } | null>(null);
  const confirm = useConfirm();

  const personasQuery = useQuery({
    queryKey: ["silvio-personas-list"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_admin_personas")
        .select("persona_key, display_name")
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as PersonaOption[];
    },
  });

  const memoryQuery = useQuery({
    queryKey: ["silvio-persona-memory", selectedPersona],
    queryFn: async () => {
      let q = supabase
        .from("silvio_persona_memory")
        .select("*")
        .order("hits_count", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(200);
      if (selectedPersona !== "all") q = q.eq("persona_key", selectedPersona);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as PersonaMemory[];
    },
  });

  // Totale ESATTO (head count): la lista è cappata a 200 e "N memorie"
  // sul campione mentiva oltre quella soglia.
  const totalQuery = useQuery({
    queryKey: ["silvio-persona-memory-count", selectedPersona],
    queryFn: async () => {
      let q = supabase
        .from("silvio_persona_memory")
        .select("id", { count: "exact", head: true });
      if (selectedPersona !== "all") q = q.eq("persona_key", selectedPersona);
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  });

  const addMutation = useMutation({
    mutationFn: async () => {
      if (!newPersonaKey || !newContent.trim())
        throw new Error("Compila tutti i campi");
      const { error } = await supabase.from("silvio_persona_memory").insert({
        persona_key: newPersonaKey,
        memory_type: newType,
        content: newContent.trim(),
        source: "florin_explicit",
        confidence: 1.0,
        enabled: true,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Memoria aggiunta");
      setNewContent("");
      setShowAddForm(false);
      queryClient.invalidateQueries({ queryKey: ["silvio-persona-memory"] });
    },
    onError: (e) => toast.error("Errore", { description: String(e) }),
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      const { error } = await supabase
        .from("silvio_persona_memory")
        .update({ enabled })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["silvio-persona-memory"] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, content }: { id: string; content: string }) => {
      const { error } = await supabase
        .from("silvio_persona_memory")
        .update({ content, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Memoria aggiornata");
      queryClient.invalidateQueries({ queryKey: ["silvio-persona-memory"] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("silvio_persona_memory")
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Memoria eliminata");
      queryClient.invalidateQueries({ queryKey: ["silvio-persona-memory"] });
    },
  });

  const personas = personasQuery.data ?? [];
  const memories = memoryQuery.data ?? [];

  const totale = totalQuery.data ?? memories.length;
  // Le memorie nate dai voti si correggono in Apprendimento; quelle mai verificate non si usano nelle risposte.
  const daApprendimento = (m: PersonaMemory) => m.source === "feedback_loop" || !!m.learning_document_id;
  const daVerificare = (m: PersonaMemory) => daApprendimento(m) && (!m.learning_document_id || !m.learning_review_id);

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Nuova memoria", breve: "Nuova", onClick: () => setShowAddForm((v) => !v) }} />
      <BarraElenco label="Filtra le memorie" destra={
        <p className="flex h-8 items-center text-xs text-muted-foreground">{totale} memorie{totale > 200 ? " (prime 200 mostrate)" : ""}</p>
      }>
        <Select value={selectedPersona} onValueChange={setSelectedPersona}>
          <SelectTrigger aria-label="Assistente" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti gli assistenti</SelectItem>
            {personas.map((p) => <SelectItem key={p.persona_key} value={p.persona_key}>{p.display_name}</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>

      {showAddForm && (
        <Riquadro titolo="Nuova memoria">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Assistente</Label>
              <Select value={newPersonaKey} onValueChange={setNewPersonaKey}>
                <SelectTrigger aria-label="Assistente della memoria"><SelectValue placeholder="Scegli…" /></SelectTrigger>
                <SelectContent>
                  {personas.map((p) => <SelectItem key={p.persona_key} value={p.persona_key}>{p.display_name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Tipo</Label>
              <Select value={newType} onValueChange={(v) => setNewType(v as PersonaMemory["memory_type"])}>
                <SelectTrigger aria-label="Tipo di memoria"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(TIPI).map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="nuova-memoria" className="text-xs">Contenuto</Label>
            <Textarea
              id="nuova-memoria"
              placeholder="Es: ARPU Pro = €127/mese. Lead industriali rispondono meglio a linguaggio tecnico."
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              rows={3}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => { setShowAddForm(false); setNewContent(""); }}>Annulla</Button>
            <Button size="sm" variant="outline" onClick={() => addMutation.mutate()} disabled={addMutation.isPending || !newPersonaKey || !newContent.trim()}>
              <Save className="mr-1 h-4 w-4" />Salva
            </Button>
          </div>
        </Riquadro>
      )}

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {memoryQuery.isLoading ? (
            <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
          ) : memories.length === 0 ? (
            <StatoVuoto icona={Brain} titolo="Nessuna memoria" testo="Aggiungi la prima per arricchire le risposte di Silvio." />
          ) : (
            <ElencoTabella
              nome="Memorie degli assistenti"
              righe={memories}
              chiave={(m) => m.id}
              classeRiga={(m) => !m.enabled && "text-muted-foreground"}
              colonne={[
                { titolo: "Assistente", cella: (m) => personas.find((p) => p.persona_key === m.persona_key)?.display_name ?? m.persona_key },
                { titolo: "Tipo", cella: (m) => <Stato tono={m.memory_type === "avoid" ? "attenzione" : "neutro"}>{TIPI[m.memory_type]}</Stato>, telefono: "destra" },
                {
                  titolo: "Contenuto", telefono: "intera",
                  cella: (m) => modifica?.id === m.id ? (
                    <div className="space-y-1.5 whitespace-normal md:min-w-96">
                      <Textarea aria-label="Testo della memoria" value={modifica.testo} onChange={(e) => setModifica({ id: m.id, testo: e.target.value })} rows={3} className="text-sm" />
                      <div className="flex justify-end gap-1.5">
                        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setModifica(null)}>Annulla</Button>
                        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => { updateMutation.mutate({ id: m.id, content: modifica.testo }); setModifica(null); }}>Salva</Button>
                      </div>
                    </div>
                  ) : <TestoLungo testo={m.content} className="max-md:whitespace-normal md:max-w-72 xl:max-w-lg" />,
                },
                { titolo: "Origine", cella: (m) => m.source ?? "—" },
                { titolo: "Usi", numero: true, cella: (m) => m.hits_count },
                {
                  titolo: "Verifica",
                  cella: (m) => daApprendimento(m) ? (
                    <AvvisoInRiga testo={daVerificare(m) ? "Da verificare" : "Da Apprendimento"}>
                      {daVerificare(m)
                        ? "Memoria automatica storica non verificata: conservata, ma non usata nelle risposte. Verifica l'esempio nella scheda di apprendimento."
                        : "Usata solo se la fonte e l'approvazione restano valide. Modifica o revoca la regola nella scheda di apprendimento."}
                    </AvvisoInRiga>
                  ) : "—",
                },
              ]}
              comandi={(m) => (
                <>
                  <Switch checked={!daVerificare(m) && m.enabled} disabled={daVerificare(m)} onCheckedChange={(enabled) => toggleMutation.mutate({ id: m.id, enabled })} aria-label="Attiva memoria" />
                  <Button size="icon" variant="ghost" className="h-7 w-7" disabled={daApprendimento(m)} title="Modifica" aria-label="Modifica" onClick={() => setModifica({ id: m.id, testo: m.content })}><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button size="icon" variant="ghost" className="h-7 w-7 text-red-700" disabled={daApprendimento(m)} title="Elimina" aria-label="Elimina"
                    onClick={async () => {
                      if (await confirm({ title: "Eliminare questa memoria?", confirmLabel: "Elimina", variant: "destructive" })) deleteMutation.mutate(m.id);
                    }}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </>
              )}
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
