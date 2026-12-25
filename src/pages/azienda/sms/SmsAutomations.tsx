/**
 * Le regole SMS scritte qui prima di «Automazioni». Nessuna funzione del server legge `sms_automations`: non partono
 * mai, qualunque cosa dica l'interruttore. Gli SMS automatici li manda il passo «Invia SMS» dei flussi, quindi qui si
 * leggono, si correggono e si tolgono, ma non se ne creano altre (25/12/2026).
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, Pencil, Trash2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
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
import { useSmsAutomations } from "@/hooks/useSmsAutomations";
import { SmsSkeletonLoader } from "@/components/sms/SmsSkeletonLoader";
import { SmsAutomationForm } from "./SmsAutomationForm";
import type { SmsAutomation, SmsAutomationFormData } from "@/types/sms";
import { fraseRegolaSms } from "./fraseRegolaSms";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function SmsAutomations() {
  const t = useT();
  const { automations, isLoading, update, isUpdating, toggleAttiva, remove } =
    useSmsAutomations();

  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<SmsAutomation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SmsAutomation | null>(null);

  const handleFormSubmit = (data: SmsAutomationFormData) => {
    if (editTarget) {
      update(
        { id: editTarget.id, formData: data },
        { onSuccess: () => { setFormOpen(false); setEditTarget(null); } }
      );
    }
  };

  const handleEdit = (a: SmsAutomation) => {
    setEditTarget(a);
    setFormOpen(true);
  };

  const handleDelete = () => {
    if (deleteTarget) {
      remove(deleteTarget.id);
      setDeleteTarget(null);
    }
  };

  return (
    <>
      <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-200">
        <p className="flex min-w-0 flex-1 basis-80 gap-2">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t("Le regole di questa scheda non mandano SMS, nemmeno se accese. Gli SMS automatici si creano in Automazioni, col passo «Invia SMS».")}
        </p>
        <Button asChild size="sm"><Link to="/azienda/automazioni">{t("Vai ad Automazioni")}</Link></Button>
      </div>
      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4">
              <SmsSkeletonLoader rows={4} variant="cards" />
            </div>
          ) : automations.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t("Nessuna regola SMS in questa scheda.")}</p>
          ) : (
            <div className="divide-y">
              {automations.map((a) => (
                <div key={a.id} className="flex items-start gap-4 px-4 py-4 hover:bg-muted/40 transition-colors">
                  {/* Toggle */}
                  <div className="mt-0.5">
                    <Switch
                      checked={a.attiva}
                      onCheckedChange={(v) => toggleAttiva({ id: a.id, attiva: v })}
                      aria-label={a.attiva ? t("Disattiva automazione") : t("Attiva automazione")}
                    />
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{a.nome}</p>
                    <p className="mt-0.5 text-[13px]">{fraseRegolaSms(a, t)}</p>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">«{a.template_body}»</p>
                  </div>

                  {/* Azioni */}
                  <div className="flex gap-1.5 shrink-0">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => handleEdit(a)}
                      title={t("Modifica")}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive"
                      onClick={() => setDeleteTarget(a)}
                      title={t("Elimina")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Form dialog */}
      <SmsAutomationForm
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditTarget(null); }}
        onSubmit={handleFormSubmit}
        isPending={isUpdating}
        defaultValues={editTarget}
      />

      {/* Delete confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Elimina automazione")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Sei sicuro di voler eliminare l'automazione \"{nome}\"? Questa azione non può essere annullata.", { nome: deleteTarget?.nome ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDelete}
            >
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
