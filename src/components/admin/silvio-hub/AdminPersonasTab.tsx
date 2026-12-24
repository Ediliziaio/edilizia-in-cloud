/**
 * Gli assistenti che Silvio chiama in causa nella chat interna (tabella silvio_admin_personas): elenco e scheda di
 * modifica. Le loro memorie stanno nella scheda «Memoria Admin».
 */
import { useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface AdminPersona {
  persona_key: string;
  display_name: string;
  short_label: string | null;
  emoji: string | null;
  mission: string | null;
  scope_topics: string[] | null;
  forbidden_topics: string[] | null;
  system_prompt_addendum: string | null;
  example_questions: string[] | null;
  recommended_model: string | null;
  required_role: string | null;
  enabled: boolean;
  sort_order: number;
  motto: string | null;
  handoff_to: string[] | null;
  panel_partners: string[] | null;
  debate_opponent: string | null;
}

export function AdminPersonasTab() {
  const queryClient = useQueryClient();
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<AdminPersona>>({});

  const personasQuery = useQuery({
    queryKey: ["silvio-admin-personas"],
    queryFn: async (): Promise<AdminPersona[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("silvio_admin_personas")
        .select("*")
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return (data ?? []) as AdminPersona[];
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (patch: Partial<AdminPersona> & { persona_key: string }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from("silvio_admin_personas")
        .update({
          display_name: patch.display_name,
          short_label: patch.short_label,
          emoji: patch.emoji,
          mission: patch.mission,
          motto: patch.motto,
          system_prompt_addendum: patch.system_prompt_addendum,
          scope_topics: patch.scope_topics,
          forbidden_topics: patch.forbidden_topics,
          example_questions: patch.example_questions,
          handoff_to: patch.handoff_to,
          panel_partners: patch.panel_partners,
          debate_opponent: patch.debate_opponent,
          recommended_model: patch.recommended_model,
          enabled: patch.enabled,
          sort_order: patch.sort_order,
          updated_at: new Date().toISOString(),
        })
        .eq("persona_key", patch.persona_key);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Assistente aggiornato");
      queryClient.invalidateQueries({ queryKey: ["silvio-admin-personas"] });
      setEditingKey(null);
      setDraft({});
    },
    onError: (e) => {
      toast.error("Errore salvataggio", {
        description: messaggioErrore(e),
      });
    },
  });

  const toggleEnabledMutation = useMutation({
    mutationFn: async (params: { key: string; enabled: boolean }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from("silvio_admin_personas")
        .update({ enabled: params.enabled, updated_at: new Date().toISOString() })
        .eq("persona_key", params.key);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["silvio-admin-personas"] });
    },
  });

  function startEdit(persona: AdminPersona) {
    setEditingKey(persona.persona_key);
    setDraft({ ...persona });
  }

  function cancelEdit() {
    setEditingKey(null);
    setDraft({});
  }

  function saveEdit() {
    if (!editingKey) return;
    saveMutation.mutate({ persona_key: editingKey, ...draft });
  }

  // Un campo per riga o separato da virgole; si pulisce alla scrittura.
  const arrayFromText = (text: string): string[] =>
    text
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);

  if (personasQuery.isLoading) return <Skeleton className="h-64 w-full" />;

  const personas = personasQuery.data ?? [];
  const attive = personas.filter((p) => p.enabled).length;
  type CampoTesto = "display_name" | "short_label" | "emoji" | "motto" | "mission" | "system_prompt_addendum" | "debate_opponent" | "recommended_model";
  type CampoElenco = "scope_topics" | "forbidden_topics" | "example_questions" | "handoff_to" | "panel_partners";
  const testo = (campo: CampoTesto) => ({ id: `persona-${campo}`, value: draft[campo] ?? "", onChange: (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [campo]: e.target.value })) });
  const elenco = (campo: CampoElenco, separatore: string) => ({ id: `persona-${campo}`, value: (draft[campo] ?? []).join(separatore), onChange: (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [campo]: arrayFromText(e.target.value) })) });

  return (
    <>
      <p className="px-1 text-xs text-muted-foreground">{personas.length} assistenti, {attive} attivi.</p>
      <Card className="overflow-hidden">
        <CardContent className="p-0">
          <ElencoTabella
            nome="Assistenti del team"
            righe={personas}
            chiave={(p) => p.persona_key}
            classeRiga={(p) => !p.enabled && "text-muted-foreground"}
            colonne={[
              { titolo: "Nome", cella: (p) => p.display_name },
              { titolo: "Ruolo", cella: (p) => p.short_label || "—", telefono: "destra" },
              { titolo: "Cosa fa", cella: (p) => <TestoLungo testo={p.mission} />, telefono: "intera" },
              { titolo: "Argomenti", cella: (p) => <TestoLungo testo={p.scope_topics?.join(", ")} className="md:max-w-72" />, telefono: "no" },
              { titolo: "Motto", cella: (p) => <TestoLungo testo={p.motto} className="md:max-w-56" />, telefono: "no" },
              { titolo: "Codice", cella: (p) => p.persona_key, telefono: "no" },
            ]}
            comandi={(p) => (
              <>
                <Switch checked={p.enabled} aria-label={`${p.display_name} attivo`} onCheckedChange={(c) => toggleEnabledMutation.mutate({ key: p.persona_key, enabled: c })} />
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Modifica ${p.display_name}`} onClick={() => startEdit(p)}><Pencil className="h-3.5 w-3.5" /></Button>
              </>
            )}
          />
        </CardContent>
      </Card>

      <Dialog open={!!editingKey} onOpenChange={(o) => !o && cancelEdit()}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Modifica: {personas.find((p) => p.persona_key === editingKey)?.display_name} <span className="text-xs font-normal text-muted-foreground">{editingKey}</span></DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Campo per="display_name" nome="Nome"><Input {...testo("display_name")} /></Campo>
              <Campo per="short_label" nome="Ruolo"><Input {...testo("short_label")} placeholder="es. CFO, CMO, COO..." /></Campo>
              <Campo per="emoji" nome="Simbolo"><Input {...testo("emoji")} maxLength={4} /></Campo>
            </div>
            <Campo per="motto" nome="Motto (una riga)"><Input {...testo("motto")} placeholder="Es. 'Cassa prima di tutto'" /></Campo>
            <Campo per="mission" nome="Cosa fa"><Textarea {...testo("mission")} rows={2} placeholder="Cosa fa questo assistente quando Silvio lo attiva..." /></Campo>
            <Campo per="system_prompt_addendum" nome="Istruzioni aggiuntive"><Textarea {...testo("system_prompt_addendum")} rows={6} className="text-xs" placeholder="Linee guida aggiunte alle istruzioni di base quando questo assistente è attivo..." /></Campo>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Campo per="scope_topics" nome="Argomenti (uno per riga)"><Textarea {...elenco("scope_topics", "\n")} rows={4} className="text-xs" /></Campo>
              <Campo per="forbidden_topics" nome="Argomenti vietati"><Textarea {...elenco("forbidden_topics", "\n")} rows={4} className="text-xs" /></Campo>
            </div>
            <Campo per="example_questions" nome="Domande di esempio (una per riga)"><Textarea {...elenco("example_questions", "\n")} rows={3} className="text-xs" /></Campo>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Campo per="handoff_to" nome="Passa la parola a (codici)"><Input {...elenco("handoff_to", ",")} placeholder="marco,sofia" className="text-xs" /></Campo>
              <Campo per="panel_partners" nome="Lavora insieme a"><Input {...elenco("panel_partners", ",")} placeholder="beatrice,marco" className="text-xs" /></Campo>
              <Campo per="debate_opponent" nome="Si confronta con"><Input {...testo("debate_opponent")} placeholder="es. tommaso" className="text-xs" /></Campo>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Campo per="recommended_model" nome="Modello consigliato"><Input {...testo("recommended_model")} placeholder="anthropic/claude-3-5-sonnet" className="text-xs" /></Campo>
              <Campo per="sort_order" nome="Ordine"><Input id="persona-sort_order" type="number" value={draft.sort_order ?? 0} onChange={(e) => setDraft((d) => ({ ...d, sort_order: parseInt(e.target.value) || 0 }))} /></Campo>
              <div className="flex items-center gap-2 sm:pt-5">
                <Switch id="persona-attiva" checked={draft.enabled ?? true} onCheckedChange={(c) => setDraft((d) => ({ ...d, enabled: c }))} />
                <Label htmlFor="persona-attiva" className="text-xs">Attivo</Label>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={cancelEdit}>Annulla</Button>
            <Button size="sm" onClick={saveEdit} disabled={saveMutation.isPending}>Salva</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Campo({ per, nome, children }: { per: string; nome: string; children: ReactNode }) {
  return <div className="space-y-1"><Label htmlFor={`persona-${per}`} className="text-xs">{nome}</Label>{children}</div>;
}
