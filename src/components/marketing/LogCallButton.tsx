/**
 * LogCallButton — registra MANUALMENTE una chiamata su un contatto/opportunità,
 * senza centralino. Scrive una riga strutturata in `call_logs` (letta da
 * UnifiedContactTimeline e — dopo l'aggiunta — da ContactActivityRegister), così
 * "quante volte ho chiamato" diventa contabile e l'esito resta tracciato.
 *
 * Esito "Da richiamare" + data → oltre alla nota, se è passato `opportunityId`
 * imposta la PROSSIMA AZIONE dell'opportunità (next_action/next_action_date),
 * che è la worklist già usata dalla diagnosi venditori e dai report CRM.
 */
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PhoneOutgoing } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Codici outcome + etichetta IT. Allineati a UnifiedContactTimeline/ContactActivityRegister. */
export const CALL_OUTCOMES: { value: string; label: string }[] = [
  { value: "answered", label: "Risposto" },
  { value: "no_answer", label: "Non risposto" },
  { value: "busy", label: "Occupato" },
  { value: "wrong_number", label: "Numero errato" },
  { value: "callback", label: "Da richiamare" },
];

/** dd/mm/yyyy da una stringa "YYYY-MM-DD" senza passare per Date (no UTC drift). */
function formatItDate(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return y && m && d ? `${d}/${m}/${y}` : ymd;
}

interface Props {
  companyId?: string | null;
  contactId?: string | null;
  userId?: string | null;
  /** Se presente, su "Da richiamare" + data imposta la prossima azione dell'opportunità. */
  opportunityId?: string | null;
  className?: string;
  onLogged?: () => void;
}

export function LogCallButton({ companyId, contactId, userId, opportunityId, className, onLogged }: Props) {
  const t = useT();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState("answered");
  const [notes, setNotes] = useState("");
  const [callbackDate, setCallbackDate] = useState("");
  const [duration, setDuration] = useState("");
  const [saving, setSaving] = useState(false);

  const isCallback = outcome === "callback";
  const todayLocal = new Date().toLocaleDateString("sv-SE", {timeZone:"Europe/Rome"}); // YYYY-MM-DD locale, per il min

  const reset = () => {
    setOutcome("answered");
    setNotes("");
    setDuration("");
    setCallbackDate("");
  };

  const handleSave = async () => {
    if (!companyId || !userId) {
      toast.error(t("Sessione non valida: riprova ad accedere."));
      return;
    }
    if (saving || (isCallback && (!callbackDate || callbackDate < todayLocal))) return;
    if (!Number.isInteger(Number(duration)) || Number(duration)<0 || Number(duration)>86400) {
      toast.error(t("Indica la durata in secondi, da 0 a 86400."));
      return;
    }
    setSaving(true);

    const richiamoLine = isCallback && callbackDate ? `Richiamare il ${formatItDate(callbackDate)}` : "";
    const finalNotes = [richiamoLine, notes.trim()].filter(Boolean).join(" — ") || null;

    const { error } = await supabase.from("call_logs").insert({
      company_id: companyId,
      contact_id: contactId ?? null,
      user_id: userId,
      ...(opportunityId && { commercial_opportunity_id: opportunityId }),
      outcome,
      notes: finalNotes,
      richiamo_il: isCallback && callbackDate ? callbackDate : null,
      started_at: new Date().toISOString(),
      duration_sec: Number(duration),
    });
    if (error) {
      setSaving(false);
      toast.error(t("Non sono riuscito a registrare la chiamata. Riprova."));
      return;
    }

    // Worklist: su "Da richiamare" + data, imposta la prossima azione dell'opportunità.
    let missedAction = false;
    if (opportunityId && isCallback && callbackDate) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const result = await (supabase as any)
        .from("marketing_opportunities")
        .update({ next_action: "Richiamare (tel)", next_action_date: callbackDate })
        .eq("id", opportunityId)
        .eq("company_id", companyId).eq("status", "open").select("id").maybeSingle();
      missedAction = !!result.error || !result.data;
    }

    setSaving(false);
    if (missedAction) toast.warning(t("Richiamo salvato nella coda. Verifica la prossima azione dell’opportunità, che non è stata aggiornata."));
    else toast.success(isCallback && callbackDate ? t("Chiamata registrata · richiamo pianificato") : t("Chiamata registrata"));
    // Le due timeline del contatto: UnifiedContactTimeline (["unified_call_logs"])
    // e ContactActivityRegister (["reg-calls"]).
    queryClient.invalidateQueries({
      predicate: (q) => {
        const k = q.queryKey?.[0];
        // marketing-opportunities: se sopra abbiamo scritto next_action sulla
        // opportunità, kanban/worklist mostravano il valore stale per 2 minuti.
        return (
          k === "unified_call_logs" ||
          k === "centralino-registro" ||
          k === "reg-calls" ||
          k === "opp-telefonate" ||
          // Il database scrive la chiamata anche fra le note del contatto (trigger chiamata_nelle_note).
          k === "marketing_contact_notes" ||
          k === "unified_notes" ||
          k === "reg-notes" ||
          k === "marketing-contacts" ||
          k === "marketing-opportunities" ||
          k === "callcenter-coda" ||
          k === "callcenter-numeri"
        );
      },
    });
    onLogged?.();
    setOpen(false);
    reset();
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={className}
        onClick={() => setOpen(true)}
        disabled={!contactId}
        aria-label={t("Registra chiamata")}
        title={contactId ? t("Registra una chiamata fatta a questo contatto") : t("Contatto non disponibile")}
      >
        <PhoneOutgoing className="h-4 w-4 sm:mr-1.5" />
        <span className="hidden sm:inline">{t("Registra chiamata")}</span>
      </Button>

      <Dialog open={open} onOpenChange={(o) => !saving && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Registra chiamata")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("Esito")}</Label>
              <Select value={outcome} onValueChange={setOutcome}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CALL_OUTCOMES.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <label className="block text-xs font-medium">{t("Durata in secondi (facoltativa)")}
              <input className="mt-1 h-9 w-full rounded-md border bg-background px-2" type="number" min="0" max="86400" value={duration} onChange={e=>setDuration(e.target.value)} />
            </label>
            {isCallback && (
              <div className="space-y-1.5">
                <Label className="text-xs font-medium">{t("Richiamami il")}</Label>
                <input
                  required type="date"
                  value={callbackDate}
                  min={todayLocal}
                  onChange={(e) => setCallbackDate(e.target.value)}
                  aria-label={t("Data richiamo")}
                  className="h-9 w-full rounded-md border border-slate-200 px-2 text-sm text-slate-700"
                />
                {opportunityId && (
                  <p className="text-[11px] text-muted-foreground">
                    {t("Imposterà la “prossima azione” dell’opportunità a questa data.")}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs font-medium">{t("Nota (opzionale)")}</Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("Cosa è emerso dalla chiamata…")}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
              {t("Annulla")}
            </Button>
            <Button type="button" onClick={handleSave} disabled={saving || (isCallback && (!callbackDate || callbackDate < todayLocal))}>
              {saving ? t("Salvo…") : t("Salva chiamata")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default LogCallButton;
