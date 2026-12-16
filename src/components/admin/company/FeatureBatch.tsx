import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { toast } from "sonner";
export type BatchRow = {
  key: string;
  name: string;
  state: string;
  id: string | null;
  updated: string | null;
};
const actions = {
  enable: "Attiva",
  disable: "Disattiva",
  trial: "Prova 30 giorni",
  reset: "Ripristina piano",
};
type Action = keyof typeof actions;
export function FeatureBatch({
  companyId,
  companyName,
  rows,
  clear,
  refresh,
}: {
  companyId: string;
  companyName: string;
  rows: BatchRow[];
  clear: () => void;
  refresh: () => void;
}) {
  const [review, setReview] = useState<{
    action: Action;
    items: BatchRow[];
  } | null>(null);
  const [reason, setReason] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      if (!review || !reason.trim()) throw new Error("Indica il motivo");
      const { data, error } = await supabase.rpc(
        "admin_feature_batch_v1" as never,
        {
          p_company: companyId,
          p_action: review.action,
          p_reason: reason.trim(),
          p_items: review.items.map(({ key, id, updated }) => ({
            key,
            id,
            updated,
          })),
        } as never,
      );
      if (error)
        throw new Error(
          error.code === "PGRST202"
            ? "Salvataggio multiplo non installato su questo database."
            : error.message,
        );
      if (Number(data) !== review.items.length)
        throw new Error("Verifica lo stato prima di riprovare.");
    },
    onSuccess: () => {
      refresh();
      clear();
      setReview(null);
      setReason("");
      toast.success("Funzionalità aggiornate");
    },
    onError: () => refresh(),
  });
  if (!rows.length && !review) return null;
  return (
    <div className="flex flex-wrap gap-2 items-center rounded-md bg-muted p-2 text-xs">
      <strong>{rows.length} selezionate</strong>
      {(Object.keys(actions) as Action[]).map((action) => (
        <Button
          key={action}
          size="sm"
          variant="outline"
          disabled={rows.length > 100 || save.isPending}
          onClick={() => {
            save.reset();
            setReview({ action, items: rows });
          }}
        >
          {actions[action]}
        </Button>
      ))}
      <Button size="sm" variant="ghost" onClick={clear}>
        Deseleziona
      </Button>
      {rows.length > 100 && "Massimo 100 righe per volta"}
      <Dialog
        open={!!review}
        onOpenChange={(open) => {
          if (!open && !save.isPending) {
            setReview(null);
            setReason("");
          }
        }}
      >
        {review && (
          <DialogContent className="max-h-[85dvh] overflow-auto">
            <DialogTitle>
              {actions[review.action]} · {companyName}
            </DialogTitle>
            <DialogDescription>
              {review.action === "reset"
                ? "Rimuove le personalizzazioni, inclusi prezzi e limiti. Si applicheranno il piano e le regole generali."
                : review.action === "trial"
                  ? "Accesso pieno per 30 giorni, poi torna la configurazione di base. Si applicano i normali costi di utilizzo."
                  : "La modifica sostituisce la disponibilità e rimuove la scadenza. Conserva limiti, prezzi e note."}
            </DialogDescription>
            <ul className="divide-y text-sm">
              {review.items.map((r) => (
                <li key={r.key} className="flex justify-between gap-4 py-2">
                  <span>{r.name}</span>
                  <span>
                    {r.state} → {actions[review.action]}
                  </span>
                </li>
              ))}
            </ul>
            {review.action === "trial" && review.items.some((r) => r.id) && (
              <p role="alert">
                La prova richiede righe senza personalizzazioni precedenti.
              </p>
            )}
            <label>
              Motivazione
              <textarea
                className="w-full border rounded p-2 bg-background"
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {save.error && <p role="alert">{save.error.message}</p>}
            <div className="flex gap-2 justify-end">
              <Button
                variant="outline"
                disabled={save.isPending}
                onClick={() => {
                  setReview(null);
                  setReason("");
                }}
              >
                Annulla
              </Button>
              <Button
                disabled={
                  !reason.trim() ||
                  save.isPending ||
                  (review.action === "trial" && review.items.some((r) => r.id))
                }
                onClick={() => save.mutate()}
              >
                Conferma {review.items.length} modifiche
              </Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
