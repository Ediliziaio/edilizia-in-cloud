/** Le novità che gli utenti leggono in «Cosa c'è di nuovo» (da loro la lettura resta in memoria cinque minuti). */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Loader2, Pencil, Sparkles, Trash2 } from "lucide-react";
import type { ChangelogEntry } from "@/hooks/useChangelog";

const CATEGORIES = [
  { value: "feature", label: "Nuova funzione", emoji: "✨" },
  { value: "improvement", label: "Miglioramento", emoji: "🚀" },
  { value: "fix", label: "Bug fix", emoji: "🐛" },
  { value: "security", label: "Sicurezza", emoji: "🔒" },
  { value: "announcement", label: "Avviso", emoji: "📢" },
] as const;

/** La lettura prende tutte le colonne; `ChangelogEntry` è quella degli utenti, che le bozze non le vedono. */
type Novita = ChangelogEntry & { is_published?: boolean };

interface FormState {
  id?: string;
  title: string;
  body_md: string;
  category: ChangelogEntry["category"];
  emoji: string;
  is_pinned: boolean;
  is_published: boolean;
  cta_url: string;
  cta_label: string;
}

const EMPTY_FORM: FormState = {
  title: "",
  body_md: "",
  category: "improvement",
  emoji: "🚀",
  is_pinned: false,
  is_published: true,
  cta_url: "",
  cta_label: "",
};

export default function AdminChangelog() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<FormState | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const { data: entries = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-changelog"],
    queryFn: async (): Promise<Novita[]> => {
      const { data, error } = await supabase
        .from("platform_changelog_entries")
        .select("*")
        .order("is_pinned", { ascending: false })
        .order("published_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as Novita[];
    },
  });

  const save = useMutation({
    mutationFn: async (form: FormState) => {
      const payload = {
        title: form.title.trim(),
        body_md: form.body_md.trim(),
        category: form.category,
        emoji: form.emoji.trim() || null,
        is_pinned: form.is_pinned,
        is_published: form.is_published,
        cta_url: form.cta_url.trim() || null,
        cta_label: form.cta_label.trim() || null,
        published_by: user?.id ?? null,
      };
      if (form.id) {
        const { error } = await supabase
          .from("platform_changelog_entries")
          .update(payload)
          .eq("id", form.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("platform_changelog_entries")
          .insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(editing?.id ? "Novità aggiornata" : "Novità pubblicata");
      queryClient.invalidateQueries({ queryKey: ["admin-changelog"] });
      queryClient.invalidateQueries({ queryKey: ["platform-changelog"] });
      setEditing(null);
    },
    onError: (e: Error) => toast.error("Errore", { description: e.message }),
  });

  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("platform_changelog_entries")
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Novità eliminata");
      queryClient.invalidateQueries({ queryKey: ["admin-changelog"] });
      queryClient.invalidateQueries({ queryKey: ["platform-changelog"] });
      setDeletingId(null);
    },
  });

  const apri = (e: Novita) => setEditing({
    id: e.id,
    title: e.title,
    body_md: e.body_md,
    category: e.category,
    emoji: e.emoji ?? "",
    is_pinned: e.is_pinned,
    is_published: e.is_published ?? true,
    cta_url: e.cta_url ?? "",
    cta_label: e.cta_label ?? "",
  });

  return (
    <PaginaAzienda titolo="Novità" icona={Sparkles} nuovo={{ etichetta: "Nuova voce", breve: "Nuova", onClick: () => setEditing(EMPTY_FORM) }}>
      <p className="text-xs text-muted-foreground">
        Gli utenti le vedono in «Cosa c&apos;è di nuovo»: prima quelle in evidenza, poi le più recenti. Le bozze restano nascoste.
      </p>
      {isError ? (
        <Avviso critico azioni={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => void refetch()}>Riprova</Button>}>Non riesco a leggere le novità.</Avviso>
      ) : isLoading ? (
        <div className="flex justify-center py-12"><Loader2 aria-label="Caricamento" className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {entries.length === 0 ? <StatoVuoto icona={Sparkles} titolo="Nessuna novità" testo="Crea la prima!" /> : (
              <ElencoTabella<Novita>
                nome="Novità"
                righe={entries}
                chiave={(e) => e.id}
                colonne={[
                  { titolo: "Titolo", classe: "max-w-md truncate", suggerimento: (e) => e.title, cella: (e) => `${e.emoji ?? "✨"} ${e.title}` },
                  { titolo: "Stato", telefono: "destra", cella: (e) => e.is_published ? <Stato tono="buono">Pubblicata</Stato> : <Stato tono="spento">Bozza</Stato> },
                  { titolo: "In evidenza", cella: (e) => e.is_pinned ? "Sì" : "—" },
                  { titolo: "Categoria", cella: (e) => CATEGORIES.find((c) => c.value === e.category)?.label ?? e.category },
                  { titolo: "Data", cella: (e) => new Date(e.published_at).toLocaleDateString("it-IT") },
                ]}
                comandi={(e) => (
                  <>
                    <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Modifica ${e.title}`} title="Modifica" onClick={() => apri(e)}>
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" aria-label={`Elimina ${e.title}`} title="Elimina" onClick={() => setDeletingId(e.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )}
              />
            )}
          </CardContent>
        </Card>
      )}

      <Dialog open={editing !== null} onOpenChange={(v) => !v && setEditing(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing?.id ? "Modifica voce" : "Nuova voce"}</DialogTitle>
            <DialogDescription>
              Markdown supportato: <code>**bold**</code>, <code>`code`</code>,{" "}
              <code>[link](url)</code>, riga vuota = nuovo paragrafo.
            </DialogDescription>
          </DialogHeader>

          {editing && (
            <div className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="cl-title">Titolo</Label>
                <Input
                  id="cl-title"
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  placeholder="Es. Demo Mode: prova tutte le funzioni"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="cl-cat">Categoria</Label>
                  <Select
                    value={editing.category}
                    onValueChange={(v) => {
                      const cat = CATEGORIES.find((c) => c.value === v);
                      setEditing({
                        ...editing,
                        category: v as ChangelogEntry["category"],
                        emoji: cat?.emoji ?? editing.emoji,
                      });
                    }}
                  >
                    <SelectTrigger id="cl-cat">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CATEGORIES.map((c) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.emoji} {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="cl-emoji">Emoji</Label>
                  <Input
                    id="cl-emoji"
                    value={editing.emoji}
                    onChange={(e) => setEditing({ ...editing, emoji: e.target.value })}
                    maxLength={4}
                    placeholder="✨"
                  />
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="cl-body">Descrizione (Markdown)</Label>
                <Textarea
                  id="cl-body"
                  rows={6}
                  value={editing.body_md}
                  onChange={(e) => setEditing({ ...editing, body_md: e.target.value })}
                  placeholder="Cosa è cambiato in 2-3 frasi. Usa **bold** per i punti chiave."
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="grid gap-2">
                  <Label htmlFor="cl-url">Indirizzo del pulsante (facoltativo)</Label>
                  <Input
                    id="cl-url"
                    value={editing.cta_url}
                    onChange={(e) => setEditing({ ...editing, cta_url: e.target.value })}
                    placeholder="/azienda/render"
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="cl-cta">Testo del pulsante</Label>
                  <Input
                    id="cl-cta"
                    value={editing.cta_label}
                    onChange={(e) => setEditing({ ...editing, cta_label: e.target.value })}
                    placeholder="Scopri"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <Label htmlFor="cl-pin" className="text-sm">In evidenza</Label>
                  <p className="text-xs text-muted-foreground">
                    In cima alla lista
                  </p>
                </div>
                <Switch
                  id="cl-pin"
                  checked={editing.is_pinned}
                  onCheckedChange={(v) => setEditing({ ...editing, is_pinned: v })}
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div>
                  <Label htmlFor="cl-pub" className="text-sm">Pubblicato</Label>
                  <p className="text-xs text-muted-foreground">
                    {editing.is_published ? "La vedono tutti gli utenti di tutte le aziende" : "Bozza: la vede solo il team"}
                  </p>
                </div>
                <Switch
                  id="cl-pub"
                  checked={editing.is_published}
                  onCheckedChange={(v) => setEditing({ ...editing, is_published: v })}
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>
              Annulla
            </Button>
            <Button
              onClick={() => editing && save.mutate(editing)}
              disabled={save.isPending || !editing?.title?.trim() || !editing?.body_md?.trim()}
            >
              {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editing?.id ? "Salva modifiche" : editing?.is_published ? "Pubblica" : "Salva bozza"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deletingId !== null} onOpenChange={(v) => !v && setDeletingId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare definitivamente?</AlertDialogTitle>
            <AlertDialogDescription>
              La novità verrà rimossa per tutti gli utenti. L&apos;azione è irreversibile.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingId && del.mutate(deletingId)}
              className="bg-destructive text-destructive-foreground"
            >
              Elimina
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PaginaAzienda>
  );
}
