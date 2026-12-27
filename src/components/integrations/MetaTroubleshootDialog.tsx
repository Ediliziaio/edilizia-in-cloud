/**
 * MetaTroubleshootDialog — "Risolvi problemi" per l'integrazione Meta
 * (stile GHL: elenco dei problemi tipici, ognuno con l'azione che lo risolve).
 *
 *  1. Autorizzazioni mancanti  → Ricollega con Facebook (ri-consenso permessi)
 *  2. Mancano alcune pagine    → Ricollega (il callback ripopola l'elenco pagine)
 *  3. Lead non sincronizzati   → backfill ultimi 15/30 giorni su tutti i moduli
 *     attivi (azione proxy "backfill-recent", idempotente: niente duplicati).
 */
import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Loader2, RefreshCw, KeyRound, LayoutList, Wrench } from "lucide-react";
import { toast } from "sonner";
import { format, subDays } from "date-fns";
import { useMetaIntegration } from "@/hooks/useMetaIntegration";
import type { Integration } from "@/types/integrations";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface MetaTroubleshootDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  integration: Integration | null;
  /** Apre il wizard Meta (per il ri-collegamento / aggiornare l'elenco pagine). */
  onReconnect: () => void;
}

export function MetaTroubleshootDialog({
  open,
  onOpenChange,
  integration,
  onReconnect,
}: MetaTroubleshootDialogProps) {
  const t = useT();
  const hook = useMetaIntegration(integration);
  // Finestre corte in cima: quasi sempre si recupera un buco di poche ore o
  // giorni. Le finestre lunghe servono dopo un guasto prolungato e vanno
  // scelte apposta: riportano dentro lead vecchi di settimane.
  const PERIODI = [
    { valore: "1", etichetta: t("Solo oggi") },
    { valore: "2", etichetta: t("Ieri e oggi") },
    { valore: "3", etichetta: t("Ultimi 3 giorni") },
    { valore: "7", etichetta: t("Ultimi 7 giorni") },
    { valore: "15", etichetta: t("Ultimi 15 giorni") },
    { valore: "30", etichetta: t("Ultimi 30 giorni") },
    { valore: "60", etichetta: t("Ultimi 60 giorni") },
    { valore: "90", etichetta: t("Ultimi 90 giorni") },
  ];
  const [days, setDays] = useState("3");
  const [syncing, setSyncing] = useState(false);
  // Si può recuperare da TUTTI i moduli attivi (predefinito) o da uno solo.
  const TUTTI = "__tutti__";
  const [formId, setFormId] = useState(TUTTI);
  const moduliAttivi = ((hook.forms ?? []) as Array<{ form_id: string; form_name: string; status: string; page_asset_id: string | null }>)
    .filter((f) => f.status === "active");
  // Il nome della pagina accanto al modulo: distingue due moduli con lo stesso
  // nome su pagine diverse (es. «Richiesta preventivo» su Green SOS e su Energia Più).
  const nomePagina = (pageAssetId: string | null) =>
    ((hook.assets ?? []) as Array<{ id: string; asset_name: string }>).find((a) => a.id === pageAssetId)?.asset_name ?? "";

  const handleBackfill = async () => {
    setSyncing(true);
    try {
      if (formId !== TUTTI) {
        // Un modulo solo: lo stesso recupero di «Importa i contatti passati»,
        // sulla finestra scelta (da oggi indietro di N giorni di calendario).
        const da = format(subDays(new Date(), Math.max(0, Number(days) - 1)), "yyyy-MM-dd");
        const res = await hook.callProxy("backfill-leads", { form_id: formId, mode: "since_date", since_date: da });
        const imported = Number(res?.imported ?? 0);
        const nome = moduliAttivi.find((f) => f.form_id === formId)?.form_name ?? "il modulo";
        if (imported === 0) {
          toast.success(t("Nessun lead da recuperare per «{nome}» in questo periodo.", { nome: String(nome ?? "") }));
        } else {
          toast.success(t("{imported} lead recuperati da «{nome}»: li trovi tra i contatti a breve.", { imported: String(imported ?? ""), nome: String(nome ?? "") }));
        }
        return;
      }
      const res = await hook.callProxy("backfill-recent", { days: Number(days) });
      const imported = Number(res?.imported ?? 0);
      const forms = Number(res?.forms ?? 0);
      if (forms === 0) {
        toast.info(t("Nessun modulo lead attivo: attiva prima i moduli dal wizard (Gestisci)."));
      } else if (imported === 0) {
        toast.success(t("Nessun lead da recuperare in questo periodo ({forms} moduli controllati).", { forms: String(forms ?? "") }));
      } else {
        toast.success(t("{imported} lead recuperati da {forms} moduli: li trovi tra i contatti a breve.", { imported: String(imported ?? ""), forms: String(forms ?? "") }));
      }
    } catch (err) {
      toast.error(t("Sincronizzazione non riuscita: {message}", { message: String((err as Error).message ?? "") }));
    } finally {
      setSyncing(false);
    }
  };

  const handleReconnect = () => {
    onOpenChange(false);
    onReconnect();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wrench className="h-4 w-4" />
            {t("Risoluzione problemi Facebook e Instagram")}
          </DialogTitle>
          <DialogDescription>{t("Qual è il problema che stai affrontando?")}</DialogDescription>
        </DialogHeader>

        <Accordion type="single" collapsible className="w-full">
          <AccordionItem value="permessi">
            <AccordionTrigger className="text-sm">
              <span className="flex items-center gap-2 text-left">
                <KeyRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                {t("Alcune funzionalità non funzionano (autorizzazioni mancanti)")}
              </span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {t("Se lead, commenti o inserzioni danno errore, probabilmente il collegamento è stato fatto senza tutti i permessi (o Meta li ha revocati). Rifai il collegamento e concedi tutte le autorizzazioni richieste.")}
              </p>
              <Button size="sm" onClick={handleReconnect}>{t("Ricollega con Facebook")}</Button>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem data-guide-id="integrazioni-meta-problemi-pagine" value="pagine">
            <AccordionTrigger className="text-sm">
              <span className="flex items-center gap-2 text-left">
                <LayoutList className="h-4 w-4 shrink-0 text-muted-foreground" />
                {t("Mancano alcune pagine")}
              </span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {t("Se una pagina non compare nell'elenco, rifai il collegamento: l'elenco viene aggiornato con tutte le pagine a cui il tuo account Facebook ha accesso. Se manca ancora, verifica sul Business Manager di avere il ruolo sulla pagina.")}
              </p>
              <Button size="sm" data-guide-id="integrazioni-meta-aggiorna-pagine" onClick={handleReconnect}>{t("Aggiorna elenco pagine")}</Button>
            </AccordionContent>
          </AccordionItem>

          <AccordionItem value="lead">
            <AccordionTrigger className="text-sm">
              <span className="flex items-center gap-2 text-left">
                <RefreshCw className="h-4 w-4 shrink-0 text-muted-foreground" />
                {t("I lead non vengono sincronizzati automaticamente")}
              </span>
            </AccordionTrigger>
            <AccordionContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {t("Prima di recuperare le richieste dei moduli, controlla le automazioni. Le richieste delle ultime 72 ore e quelle senza data valida possono attivare notifiche o messaggi automatici. Quelle più vecchie vengono registrate come recuperate, senza questi invii.")}
              </p>
              {moduliAttivi.length > 0 && (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">{t("Modulo")}</p>
                  <Select value={formId} onValueChange={setFormId}>
                    <SelectTrigger className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={TUTTI}>{t("Tutti i moduli attivi")}</SelectItem>
                      {moduliAttivi.map((f) => {
                        const pag = nomePagina(f.page_asset_id);
                        return (
                          <SelectItem key={f.form_id} value={f.form_id}>
                            {f.form_name}{pag ? ` — ${pag}` : ""}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex items-center gap-2">
                <Select value={days} onValueChange={setDays}>
                  <SelectTrigger data-guide-id="integrazioni-meta-recupero-periodo" className="w-44">
                    <SelectValue placeholder={t("Periodo")} />
                  </SelectTrigger>
                  <SelectContent>
                    {PERIODI.map((p) => (
                      <SelectItem key={p.valore} value={p.valore}>{p.etichetta}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button size="sm" data-guide-id="integrazioni-meta-recupero" onClick={handleBackfill} disabled={syncing || !integration}>
                  {syncing ? (
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  ) : (
                    <RefreshCw className="h-4 w-4 mr-2" />
                  )}
                  {t("Sincronizza lead")}
                </Button>
              </div>
              {!integration && (
                <p className="text-xs text-muted-foreground">
                  {t("Collega prima l'account Meta per usare questa funzione.")}
                </p>
              )}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </DialogContent>
    </Dialog>
  );
}
