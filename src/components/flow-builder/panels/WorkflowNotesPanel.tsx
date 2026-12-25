import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const COLORI_NOTE = [
  { colore: "#dbeafe", nome: "Azzurro" }, { colore: "#dcfce7", nome: "Verde" }, { colore: "#ccfbf1", nome: "Verde acqua" },
  { colore: "#ffedd5", nome: "Arancio" }, { colore: "#f3f4f6", nome: "Grigio" },
];

interface Props {
  flowId: string;
}

export function WorkflowNotesPanel({ flowId }: Props) {
  const t = useT();
  const qc = useQueryClient();
  const [scritta, setNota] = useState<string | null>(null);
  const [salvata, setSalvata] = useState(false);

  const { data: flow } = useQuery({
    queryKey: ["flow-note", flowId],
    queryFn: async () => {
      const { data, error } = await (supabase as any)
        .from("automation_flows")
        .select("note, note_color")
        .eq("id", flowId)
        .single();
      if (error) throw error;
      return data as { note: string | null; note_color: string | null };
    },
    enabled: !!flowId,
  });
  const nota = scritta ?? flow?.note ?? "";

  const salvaNota = useMutation({
    mutationFn: async (val: string) => {
      const { error } = await (supabase as any)
        .from("automation_flows")
        .update({ note: val })
        .eq("id", flowId);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["flow-note", flowId] });
      setSalvata(true);
      setTimeout(() => setSalvata(false), 2000);
    },
  });

  const cambiaColore = useMutation({
    mutationFn: async (colore: string | null) => {
      const { error } = await (supabase as any)
        .from("automation_flows")
        .update({ note_color: colore })
        .eq("id", flowId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["flow-note", flowId] }),
  });

  return (
    <div className="flex-1 space-y-3 overflow-y-auto p-4">
      <p className="text-xs text-muted-foreground">{t("Un promemoria per chi lavora su questa automazione. Il cliente non lo vede.")}</p>
      <Textarea aria-label={t("Nota dell'automazione")} value={nota} onChange={(e) => setNota(e.target.value)} placeholder={t("Aggiungi una nota...")}
        rows={8} maxLength={5000} style={flow?.note_color ? { backgroundColor: flow.note_color, color: "#0f172a" } : undefined} className="text-sm" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex gap-1">
          {COLORI_NOTE.map(({ colore, nome }) => (
            <button key={colore} type="button" aria-label={t(nome)} title={t(nome)} aria-pressed={flow?.note_color === colore} style={{ backgroundColor: colore }}
              onClick={() => cambiaColore.mutate(flow?.note_color === colore ? null : colore)}
              className={`h-7 w-7 rounded-full border ${flow?.note_color === colore ? "ring-2 ring-ring ring-offset-1 ring-offset-background" : ""}`} />
          ))}
        </div>
        <Button size="sm" variant="outline" className="h-8 text-xs" disabled={salvaNota.isPending || nota === (flow?.note ?? "")} onClick={() => salvaNota.mutate(nota)}>{t("Salva nota")}</Button>
      </div>
      {(salvaNota.isError || cambiaColore.isError) && <p role="alert" className="text-xs text-destructive">{t("La nota non è stata salvata. Riprova.")}</p>}
      {salvata && <p role="status" className="text-xs text-muted-foreground">{t("Salvato!")}</p>}
    </div>
  );
}
