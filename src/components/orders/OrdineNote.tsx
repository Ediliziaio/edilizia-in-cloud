import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { StickyNote, Loader2, Pencil, Plus } from "lucide-react";
import {
  QuoteCard,
  QuotePrimaryButton,
} from "@/components/marketing/preventivi/ui/builderUI";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface OrdineNoteProps {
  notes: string | null;
  isEditing: boolean;
  editedNotes: string;
  isSaving: boolean;
  onEdit: () => void;
  onSave: () => void;
  onCancel: () => void;
  onNotesChange: (value: string) => void;
}

export function OrdineNote({
  notes,
  isEditing,
  editedNotes,
  isSaving,
  onEdit,
  onSave,
  onCancel,
  onNotesChange,
}: OrdineNoteProps) {
  const t = useT();
  return (
    <QuoteCard
      title={t("Note interne")}
      icon={<StickyNote className="h-4 w-4" />}
      action={
        !isEditing ? (
          <Button type="button" variant="outline" size="sm" onClick={onEdit}>
            {notes?.trim() ? <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" /> : <Plus className="mr-1 h-4 w-4" aria-hidden="true" />}
            {notes?.trim() ? t("Modifica") : t("Aggiungi nota")}
          </Button>
        ) : null
      }
    >
      {isEditing ? (
        <div className="space-y-3">
          <Textarea
            value={editedNotes}
            onChange={(e) => onNotesChange(e.target.value)}
            rows={4}
            placeholder={t("Aggiungi note interne...")}
            className="text-sm border-slate-200 focus-visible:ring-orange-500"
          />
          <div className="flex gap-2">
            <QuotePrimaryButton size="sm" onClick={onSave} disabled={isSaving}>
              {isSaving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {t("Salvataggio...")}
                </>
              ) : (
                t("Salva")
              )}
            </QuotePrimaryButton>
            <Button
              size="sm"
              variant="outline"
              onClick={onCancel}
              className="text-xs"
            >
              {t("Annulla")}
            </Button>
          </div>
        </div>
      ) : (
        <p dir="auto" className="text-sm text-slate-600 whitespace-pre-wrap">
          {notes || (
            <span className="text-muted-foreground italic">{t("Nessuna nota interna")}</span>
          )}
        </p>
      )}
    </QuoteCard>
  );
}
