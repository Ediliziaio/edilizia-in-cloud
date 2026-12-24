/**
 * WhatsApp Locale — gestione REGOLE automatiche.
 *
 * Ogni regola: trigger sul testo in arrivo (parole chiave / primo contatto /
 * fuori orario) → azioni (auto-risposta, tag, notifica email, blocco). Le regole
 * si applicano a un numero specifico o a tutti. Valutate per priorità nel webhook.
 */

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Dato, RigaScheda, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, Zap } from "lucide-react";

interface RuleRow {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  number_id: string | null;
  match_type: string;
  match_keywords: string[];
  only_first_contact: boolean;
  only_outside_hours: boolean;
  reply_text: string | null;
  add_tags: string[];
  notify_email: string | null;
  block: boolean;
}

interface NumberOpt { id: string; display_name: string | null; numero: string | null }

const MATCH_LABELS: Record<string, string> = {
  any: "Qualsiasi messaggio",
  contains: "Contiene",
  equals: "È esattamente",
  starts_with: "Inizia con",
};

function emptyDraft(): Partial<RuleRow> {
  return {
    name: "Nuova regola", enabled: true, priority: 100, number_id: null,
    match_type: "contains", match_keywords: [], only_first_contact: false, only_outside_hours: false,
    reply_text: "", add_tags: [], notify_email: "", block: false,
  };
}

export default function RulesManager({ numbers }: { numbers: NumberOpt[] }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Partial<RuleRow> | null>(null);

  const rulesQuery = useQuery({
    queryKey: ["openwa", "rules"],
    queryFn: async () => {
      // Solo le regole generali: quelle di una campagna si gestiscono dalla
      // campagna (Marketing → WhatsApp Locale → Campagne → Quando risponde).
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("openwa_rules")
        .select("*")
        .is("campagna_id", null)
        .order("priority", { ascending: true });
      if (error) throw error;
      return (data ?? []) as RuleRow[];
    },
  });
  const rules = rulesQuery.data ?? [];

  const numberLabel = (id: string | null) => {
    if (!id) return "Tutti i numeri";
    const n = numbers.find((x) => x.id === id);
    return n ? (n.display_name || n.numero || "Numero") : "Numero rimosso";
  };

  const saveRule = useMutation({
    mutationFn: async (draft: Partial<RuleRow>) => {
      const payload = {
        name: draft.name?.trim() || "Regola",
        enabled: draft.enabled ?? true,
        priority: Number(draft.priority) || 100,
        number_id: draft.number_id || null,
        match_type: draft.match_type || "contains",
        match_keywords: draft.match_keywords ?? [],
        only_first_contact: draft.only_first_contact ?? false,
        only_outside_hours: draft.only_outside_hours ?? false,
        reply_text: draft.reply_text?.trim() || null,
        add_tags: draft.add_tags ?? [],
        notify_email: draft.notify_email?.trim() || null,
        block: draft.block ?? false,
      };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const table = (supabase as any).from("openwa_rules");
      const { error } = draft.id
        ? await table.update(payload).eq("id", draft.id)
        : await table.insert(payload);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Regola salvata");
      setEditing(null);
      queryClient.invalidateQueries({ queryKey: ["openwa", "rules"] });
    },
    onError: () => toast.error("Salvataggio regola non riuscito"),
  });

  const toggleRule = useMutation({
    mutationFn: async ({ id, enabled }: { id: string; enabled: boolean }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from("openwa_rules").update({ enabled }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["openwa", "rules"] }),
    onError: (e: Error) => toast.error("Regola non aggiornata", { description: e.message }),
  });

  const deleteRule = useMutation({
    mutationFn: async (id: string) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from("openwa_rules").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Regola eliminata");
      queryClient.invalidateQueries({ queryKey: ["openwa", "rules"] });
    },
    onError: (e: Error) => toast.error("Regola non eliminata", { description: e.message }),
  });

  function actionsSummary(r: RuleRow): string {
    const parts: string[] = [];
    if (r.block) parts.push("Blocca");
    if (r.reply_text) parts.push("Risponde");
    if (r.add_tags?.length) parts.push(`Tag: ${r.add_tags.join(", ")}`);
    if (r.notify_email) parts.push("Notifica");
    return parts.join(" · ") || "Nessuna azione";
  }

  return (
    <>
      <Riquadro
        titolo="Regole automatiche"
        icona={Zap}
        nota={rules.length > 0 && `${rules.length}, in ordine di priorità`}
        destra={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => setEditing(emptyDraft())}><Plus aria-hidden="true" /> Nuova regola</Button>}
        tabella
        inAttesa={rulesQuery.isLoading}
        errore={rulesQuery.isError && "Le regole non sono state lette. Ricarica la pagina."}
        piede="Quando arriva un messaggio si applicano le regole attive: risposta automatica, tag, notifica o blocco. Valgono per tutte le chat; cosa fare quando risponde il destinatario di una campagna si decide dentro la campagna."
      >
        {rules.length === 0 ? (
          <p className="px-3 py-3 text-sm text-muted-foreground">Nessuna regola. Creane una per automatizzare le risposte.</p>
        ) : (
          <Table>
            <TableHeader className="max-md:sr-only">
              <TableRow><TableHead>Regola</TableHead><TableHead>Numero</TableHead><TableHead>Quando il messaggio</TableHead><TableHead>Cosa fa</TableHead><TableHead>Attiva</TableHead><TableHead><span className="sr-only">Azioni</span></TableHead></TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((r) => {
                const quando = `${MATCH_LABELS[r.match_type]}${r.match_type !== "any" && r.match_keywords?.length ? ` “${r.match_keywords.join(", ")}”` : ""}`;
                return (
                  <RigaScheda key={r.id}>
                    <TableCell className="max-w-60 truncate font-medium max-md:col-span-2" title={r.name}>{r.name}</TableCell>
                    <Dato nome="Numero" className="max-w-48 truncate max-md:col-span-2">{numberLabel(r.number_id)}</Dato>
                    <Dato nome="Quando" className="max-w-72 truncate max-md:col-span-2 max-md:whitespace-normal" title={quando}>{quando}</Dato>
                    <Dato nome="Cosa fa" className={cn("max-w-60 truncate max-md:col-span-2 max-md:whitespace-normal", r.block && "text-destructive")} title={actionsSummary(r)}>{actionsSummary(r)}</Dato>
                    <Dato nome="Attiva"><Switch className="align-middle" aria-label={`Regola ${r.name} attiva`} checked={r.enabled} onCheckedChange={(v) => toggleRule.mutate({ id: r.id, enabled: v })} /></Dato>
                    <TableCell className="md:w-px">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Modifica la regola ${r.name}`} title="Modifica" onClick={() => setEditing(r)}><Pencil className="h-4 w-4" /></Button>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Elimina la regola ${r.name}`} title="Elimina" onClick={() => { if (window.confirm("Eliminare questa regola?")) deleteRule.mutate(r.id); }}><Trash2 className="h-4 w-4" /></Button>
                      </div>
                    </TableCell>
                  </RigaScheda>
                );
              })}
            </TableBody>
          </Table>
        )}
      </Riquadro>

      {editing && (
        <RuleEditorDialog
          draft={editing}
          numbers={numbers}
          onClose={() => setEditing(null)}
          onSave={(d) => saveRule.mutate(d)}
          saving={saveRule.isPending}
        />
      )}
    </>
  );
}

function RuleEditorDialog({
  draft, numbers, onClose, onSave, saving,
}: {
  draft: Partial<RuleRow>;
  numbers: NumberOpt[];
  onClose: () => void;
  onSave: (d: Partial<RuleRow>) => void;
  saving: boolean;
}) {
  const [d, setD] = useState<Partial<RuleRow>>(draft);
  const [keywordsText, setKeywordsText] = useState((draft.match_keywords ?? []).join(", "));
  const [tagsText, setTagsText] = useState((draft.add_tags ?? []).join(", "));
  const set = (patch: Partial<RuleRow>) => setD((prev) => ({ ...prev, ...patch }));

  function submit() {
    onSave({
      ...d,
      match_keywords: keywordsText.split(",").map((k) => k.trim()).filter(Boolean),
      add_tags: tagsText.split(",").map((t) => t.trim()).filter(Boolean),
    });
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{draft.id ? "Modifica regola" : "Nuova regola"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Nome</Label>
            <Input value={d.name ?? ""} onChange={(e) => set({ name: e.target.value })} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Si applica a</Label>
              <Select value={d.number_id ?? "all"} onValueChange={(v) => set({ number_id: v === "all" ? null : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tutti i numeri</SelectItem>
                  {numbers.map((n) => (
                    <SelectItem key={n.id} value={n.id}>{n.display_name || n.numero || "Numero"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Priorità (più basso = prima)</Label>
              <Input type="number" value={String(d.priority ?? 100)} onChange={(e) => set({ priority: Number(e.target.value) })} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Quando il messaggio…</Label>
            <Select value={d.match_type ?? "contains"} onValueChange={(v) => set({ match_type: v })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.entries(MATCH_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {d.match_type !== "any" && (
            <div className="space-y-1.5">
              <Label>Parole chiave (separate da virgola)</Label>
              <Input placeholder="es. prezzo, preventivo, info" value={keywordsText} onChange={(e) => setKeywordsText(e.target.value)} />
              <p className="text-[11px] text-muted-foreground">
                Maiuscole, accenti e punteggiatura non contano. Una parola vale solo intera («no» non scatta dentro «buongiorno»).
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={d.only_first_contact ?? false} onCheckedChange={(v) => set({ only_first_contact: v })} />
              Solo al primo messaggio
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={d.only_outside_hours ?? false} onCheckedChange={(v) => set({ only_outside_hours: v })} />
              Solo fuori orario
            </label>
          </div>

          <div className="rounded-lg border p-3 space-y-3">
            <p className="text-sm font-semibold">Azioni</p>
            <label className="flex items-center gap-2 text-sm">
              <Switch checked={d.block ?? false} onCheckedChange={(v) => set({ block: v })} />
              Blocca/ignora (spam) — ferma ogni altra azione
            </label>
            {!d.block && (
              <>
                <div className="space-y-1.5">
                  <Label>Risposta automatica (opzionale)</Label>
                  <Textarea
                    rows={2}
                    placeholder="Ciao! {Grazie per il messaggio|Ti rispondiamo a breve}."
                    value={d.reply_text ?? ""}
                    onChange={(e) => set({ reply_text: e.target.value })}
                  />
                  <p className="text-[11px] text-muted-foreground">Puoi variare il testo con {"{opzione1|opzione2}"} (anti-blocco).</p>
                </div>
                <div className="space-y-1.5">
                  <Label>Aggiungi tag al contatto (opzionale)</Label>
                  <Input placeholder="es. interessato, da-richiamare" value={tagsText} onChange={(e) => setTagsText(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Notifica email (opzionale)</Label>
                  <Input type="email" placeholder="team@tuodominio.it" value={d.notify_email ?? ""} onChange={(e) => set({ notify_email: e.target.value })} />
                </div>
              </>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Annulla</Button>
          <Button onClick={submit} disabled={saving}>{saving ? "Salvataggio…" : "Salva regola"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
