// MP05-FIX — SuperAdmin editor markup per task_kind.

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Loader2 } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "sonner";

interface MarkupRow {
  id: string;
  task_kind: string;
  markup_multiplier: number;
  min_charge_eur: number;
  display_label: string;
  description: string | null;
  enabled: boolean;
  // per_model_markup (migration 20270512000200): righe per-modello + cap.
  model_pattern: string | null;
  markup_max: number | null;
}

export function AdminMarkupConfigTab() {
  const qc = useQueryClient();

  const { data: rows, isLoading } = useQuery({
    queryKey: ["admin", "pricing-markup"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_pricing_markup")
        .select("*")
        .order("markup_multiplier", { ascending: false });
      if (error) throw error;
      return (data ?? []) as MarkupRow[];
    },
  });

  const updateMut = useMutation({
    mutationFn: async (row: { id: string } & Partial<MarkupRow>) => {
      const { id, ...updates } = row;
      const { error } = await supabase
        .from("ai_pricing_markup")
        .update(updates)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "pricing-markup"] });
      toast.success("Markup aggiornato");
    },
    onError: (e: Error) => toast.error(`Errore: ${e.message}`),
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <>
      <p className="text-xs text-muted-foreground">
        Il markup è <strong>moltiplicativo</strong>: ×3 significa costo reale × 3 = prezzo fatturato. Una chiamata che costa
        $0,01 con markup ×3 e tasso 0,92 scala €0,0276 dai crediti dell'azienda.
      </p>
      <Card className="overflow-hidden"><CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow className="whitespace-nowrap">
              <TableHead>Compito</TableHead>
              <TableHead>Codice</TableHead>
              <TableHead>Modello</TableHead>
              <TableHead className="text-right">Cap</TableHead>
              <TableHead className="text-right">Markup (×)</TableHead>
              <TableHead className="text-right">Margine teorico</TableHead>
              <TableHead className="text-right" title="Quanto paga l'azienda per una chiamata che costa €0,01">Esempio su €0,01</TableHead>
              <TableHead>Attivo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(rows ?? []).map((r) => (
              <TableRow key={r.id} className="whitespace-nowrap">
                <TableCell>
                  <div className="font-medium">{r.display_label}</div>
                  {r.description && <div className="max-w-80 truncate text-xs text-muted-foreground" title={r.description}>{r.description}</div>}
                </TableCell>
                <TableCell className="text-muted-foreground">{r.task_kind}</TableCell>
                <TableCell className="max-w-48 truncate text-muted-foreground" title={r.model_pattern ?? undefined}>{r.model_pattern ?? "—"}</TableCell>
                <TableCell className="text-right tabular-nums">{r.markup_max != null ? `×${r.markup_max}` : "—"}</TableCell>
                <TableCell className="text-right">
                  <Input
                    type="number"
                    step="0.1"
                    min="1"
                    // Il DB ha CHECK markup_max >= markup_multiplier: senza il
                    // clamp l'update falliva con errore constraint criptico.
                    max={r.markup_max ?? 20}
                    aria-label={`Markup ${r.display_label}`}
                    className="ml-auto h-8 w-20 text-right tabular-nums"
                    defaultValue={r.markup_multiplier}
                    onBlur={(e) => {
                      const val = Number(e.target.value);
                      const cap = r.markup_max ?? 20;
                      if (val !== r.markup_multiplier && val >= 1 && val <= cap) {
                        updateMut.mutate({ id: r.id, markup_multiplier: val });
                      } else if (val > cap) {
                        toast.error(`Markup oltre il cap ×${cap} per questa riga (limite DB)`);
                      }
                    }}
                  />
                </TableCell>
                <TableCell className="text-right tabular-nums">{(((r.markup_multiplier - 1) / r.markup_multiplier) * 100).toFixed(1)}%</TableCell>
                <TableCell className="text-right tabular-nums">€{(0.01 * 0.92 * r.markup_multiplier).toFixed(5)}</TableCell>
                <TableCell><Switch checked={r.enabled} onCheckedChange={(enabled) => updateMut.mutate({ id: r.id, enabled })} aria-label={`Abilita markup ${r.task_kind}`} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>
    </>
  );
}
