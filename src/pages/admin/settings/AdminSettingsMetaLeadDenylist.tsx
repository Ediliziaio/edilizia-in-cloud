import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Plus, Trash2, Filter, Loader2 } from "lucide-react";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { it } from "date-fns/locale";

interface DenylistRow {
  id: string;
  pattern: string;
  label: string | null;
  is_active: boolean;
  created_at: string;
  created_by: string | null;
}

export default function AdminSettingsMetaLeadDenylist() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [newPattern, setNewPattern] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DenylistRow | null>(null);

  // meta_lead_import_denylist è una tabella nuova non ancora nei tipi generati:
  // accesso via client non tipato, i risultati sono validati da DenylistRow.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = supabase as any;

  const { data: rows = [], isLoading } = useQuery<DenylistRow[]>({
    queryKey: queryKeys.admin.metaLeadDenylist,
    queryFn: async () => {
      const { data, error } = await sb
        .from("meta_lead_import_denylist")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as DenylistRow[];
    },
  });

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.metaLeadDenylist });

  const addMutation = useMutation({
    mutationFn: async () => {
      const pattern = newPattern.trim().toLowerCase();
      if (!pattern) throw new Error("Pattern richiesto");
      if (pattern.length < 3) throw new Error("Pattern troppo corto (min 3 caratteri): rischi di escludere lead legittimi");
      const { error } = await sb.from("meta_lead_import_denylist").insert({
        pattern,
        label: newLabel.trim() || null,
        created_by: user?.id ?? null,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Pattern aggiunto alla denylist");
      setNewPattern("");
      setNewLabel("");
      invalidate();
    },
    onError: (e: Error) => {
      if (e.message?.toLowerCase().includes("duplicate")) {
        toast.error("Questo pattern è già in denylist");
      } else {
        toast.error(e.message || "Errore nell'aggiunta");
      }
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      const { error } = await sb
        .from("meta_lead_import_denylist")
        .update({ is_active })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => invalidate(),
    onError: (e: Error) => toast.error(e.message || "Errore nell'aggiornamento"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await sb
        .from("meta_lead_import_denylist")
        .delete()
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Pattern rimosso dalla denylist");
      setDeleteTarget(null);
      invalidate();
    },
    onError: (e: Error) => toast.error(e.message || "Errore nella rimozione"),
  });

  const stats = useMemo(
    () => ({ total: rows.length, active: rows.filter((r) => r.is_active).length }),
    [rows],
  );

  const canAdd = newPattern.trim().length >= 3;

  return (
    <PaginaAzienda titolo="Filtro Lead Meta" icona={Filter}>
      <p className="text-xs text-muted-foreground">
        Campagne Facebook/Instagram Lead Ads da NON importare nel CRM (es. campagne di reclutamento venditori). Un lead è
        scartato se nome campagna, adset o annuncio contiene uno di questi pattern. Il confronto è per sottostringa, senza
        distinzione maiuscole/minuscole. La modifica è attiva sui prossimi lead entro pochi minuti (webhook e recupero storico).
      </p>

      <NumeriPagina titolo="Pattern esclusi dall'import" icona={Filter} numeri={[
        { nome: "Totali", valore: stats.total },
        { nome: "Attivi", valore: stats.active, spiega: "Applicati all'import" },
      ]} />

      <Card>
        <CardContent className="space-y-2 p-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (canAdd) addMutation.mutate();
            }}
            className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_1fr_auto]"
          >
            <div className="space-y-1">
              <Label htmlFor="pattern-nuovo" className="text-xs">Pattern (parola chiave)</Label>
              <Input id="pattern-nuovo" className="h-8 text-xs" value={newPattern} onChange={(e) => setNewPattern(e.target.value)} placeholder="es. venditor" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pattern-etichetta" className="text-xs">Etichetta (opzionale)</Label>
              <Input id="pattern-etichetta" className="h-8 text-xs" value={newLabel} onChange={(e) => setNewLabel(e.target.value)} placeholder="es. Reclutamento venditori" />
            </div>
            <Button type="submit" size="sm" className="h-8" disabled={!canAdd || addMutation.isPending}>
              {addMutation.isPending ? <Loader2 className="animate-spin" /> : <Plus />}
              Aggiungi
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">
            Usa parole chiave brevi e specifiche del reclutamento (es. <code>venditor</code>, <code>candidat</code>,{" "}
            <code>lavora con noi</code>). Evita pattern generici che potrebbero combaciare con campagne clienti reali.
          </p>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : rows.length > 0 ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Pattern</TableHead>
                  <TableHead>Etichetta</TableHead>
                  <TableHead>Attivo</TableHead>
                  <TableHead>Aggiunto il</TableHead>
                  <TableHead><span className="sr-only">Rimuovi</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((item) => (
                  <TableRow key={item.id} className={cn("whitespace-nowrap", !item.is_active && "text-muted-foreground")}>
                    <TableCell className="font-mono text-xs">{item.pattern}</TableCell>
                    <TableCell className="max-w-80 truncate text-muted-foreground" title={item.label ?? undefined}>{item.label || "—"}</TableCell>
                    <TableCell>
                      <Switch
                        checked={item.is_active}
                        onCheckedChange={(v) => toggleMutation.mutate({ id: item.id, is_active: v })}
                        aria-label={item.is_active ? `Disattiva ${item.pattern}` : `Attiva ${item.pattern}`}
                      />
                    </TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">
                      {format(new Date(item.created_at), "dd/MM/yyyy HH:mm", { locale: it })}
                    </TableCell>
                    <TableCell className="py-1 text-right">
                      <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Rimuovi ${item.pattern}`} onClick={() => setDeleteTarget(item)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <StatoVuoto icona={Filter} titolo="Nessun pattern" testo="Con la lista vuota l'import applica comunque i pattern di reclutamento di default (fallback nel codice dell'edge)." />
          )}
        </CardContent>
      </Card>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rimuovere il pattern dalla denylist?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && (
                <>
                  Stai per rimuovere <code className="font-mono">{deleteTarget.pattern}</code>
                  {deleteTarget.label && <> <em>({deleteTarget.label})</em></>}. I lead che lo
                  contengono torneranno a essere importati.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
              className="bg-destructive text-destructive-foreground"
            >
              Rimuovi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PaginaAzienda>
  );
}
