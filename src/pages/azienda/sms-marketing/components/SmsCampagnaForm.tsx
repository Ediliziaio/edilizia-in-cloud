/**
 * Form multi-step per la creazione di una campagna SMS.
 * Step 1: Nome + Mittente
 * Step 2: Messaggio
 * Step 3: Destinatari (tag + contatore live)
 * Step 4: Pianificazione + Conferma con stima costo
 */
import { useState, useEffect, useCallback } from "react";
import { ChevronRight, ChevronLeft, Loader2, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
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
import { SmsMittenteInput } from "./SmsMittenteInput";
import { SmsMessaggioEditor } from "./SmsMessaggioEditor";
import { useSmsCampagne } from "@/hooks/useSmsCampagne";
import { calcolaPartiSms } from "@/lib/sms-utils";
import type { SmsCampagnaFormData, SmsCampagnaTipo } from "@/types/sms-marketing";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const COSTO_PER_SMS_EUR = 0.05; // stima Brevo ~0.05€/SMS

const TOTAL_STEPS = 4;

interface SmsCampagnaFormProps {
  onSuccess: () => void;
  onCancel: () => void;
}

interface FormErrors {
  nome?: string;
  mittente?: string;
  messaggio?: string;
  destinatari?: string;
  programmata_per?: string;
}

const defaultForm: SmsCampagnaFormData = {
  nome: "",
  messaggio: "",
  mittente: "",
  tipo: "immediata",
  programmata_per: null,
  filtro_tags: [],
};

export function SmsCampagnaForm({ onSuccess, onCancel }: SmsCampagnaFormProps) {
  const tr = useT();
  const { create, avvia, countDestinatari, isCreating, isAvviando, canPrepare, canSend, native } = useSmsCampagne();
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<SmsCampagnaFormData>(defaultForm);
  const [errors, setErrors] = useState<FormErrors>({});
  const [tagsInput, setTagsInput] = useState("");
  const [nDestinatari, setNDestinatari] = useState<number | null>(null);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const isSaving = isCreating || isAvviando;

  const set = <K extends keyof SmsCampagnaFormData>(key: K, val: SmsCampagnaFormData[K]) =>
    setForm((f) => ({ ...f, [key]: val }));

  // Aggiorna contatore destinatari in step 3
  useEffect(() => {
    if (step !== 3) return;
    const tags = tagsInput.split(",").map((t) => t.trim()).filter(Boolean);
    let cancelled = false;
    countDestinatari(tags).then((n) => { if (!cancelled) setNDestinatari(n); });
    return () => { cancelled = true; };
  }, [step, tagsInput, countDestinatari]);

  const validateStep = useCallback((): boolean => {
    const newErrors: FormErrors = {};
    if (step === 1) {
      if (!form.nome.trim()) newErrors.nome = tr("Il nome della campagna è obbligatorio");
      if (!form.mittente.trim()) newErrors.mittente = tr("Il mittente è obbligatorio");
      else if (!/^[A-Za-z0-9]{1,11}$/.test(form.mittente)) newErrors.mittente = tr("Solo lettere e numeri, max 11 caratteri");
    }
    if (step === 2) {
      if (!form.messaggio.trim()) newErrors.messaggio = tr("Il messaggio è obbligatorio");
    }
    if (step === 3) {
      if (nDestinatari !== null && nDestinatari <= 0) {
        newErrors.destinatari = tr("Nessun destinatario valido con consenso SMS. Modifica filtri o contatti.");
      }
    }
    if (step === 4) {
      if (form.tipo === "pianificata") {
        if (!form.programmata_per) {
          newErrors.programmata_per = tr("Se pianifichi l'invio devi indicare data e ora.");
        } else if (new Date(form.programmata_per).getTime() <= Date.now() + 60_000) {
          newErrors.programmata_per = tr("La data di invio deve essere futura.");
        }
      }
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [step, form, nDestinatari]);

  const handleNext = () => {
    if (!validateStep()) return;
    if (step < TOTAL_STEPS) setStep((s) => s + 1);
    else setShowConfirm(true);
  };

  const handleConfirmAvvia = async () => {
    if (!canPrepare || isConfirming || isSaving) return;
    try {
      setIsConfirming(true);
      const tags = tagsInput.split(",").map((t) => t.trim()).filter(Boolean);
      const data = { ...form, filtro_tags: tags };
      const campagna = await create(data);
      if (canSend && campagna && form.tipo === "immediata") await avvia(campagna.id);
      setShowConfirm(false);
      onSuccess();
    } finally {
      setIsConfirming(false);
    }
  };

  const smsInfo = calcolaPartiSms(form.messaggio);
  const stimaCosto = (nDestinatari ?? 0) * smsInfo.parti * COSTO_PER_SMS_EUR;
  const canConfirm = (nDestinatari ?? 0) > 0 && !!form.messaggio.trim();

  return (
    <div className="space-y-6">
      {/* Indicatore step */}
      <div className="flex items-center gap-1">
        {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
          <div
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors ${
              i + 1 <= step ? "bg-primary" : "bg-muted"
            }`}
          />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{tr("Passo {step} di {totale}", { step, totale: TOTAL_STEPS })}</p>

      {/* Step 1: Nome + Mittente */}
      {step === 1 && (
        <div className="space-y-4">
          <h3 className="font-semibold">{tr("Dettagli campagna")}</h3>
          <div className="space-y-1">
            <Label htmlFor="nome-campagna" className="text-sm font-medium">{tr("Nome campagna *")}</Label>
            <Input
              id="nome-campagna"
              value={form.nome}
              onChange={(e) => set("nome", e.target.value)}
              placeholder={tr("Es: Promozione estate 2025")}
              className={errors.nome ? "border-destructive" : ""}
            />
            {errors.nome && <p className="text-xs text-destructive">{errors.nome}</p>}
          </div>
          <SmsMittenteInput value={form.mittente} onChange={(v) => set("mittente", v)} error={errors.mittente} />
        </div>
      )}

      {/* Step 2: Messaggio */}
      {step === 2 && (
        <div className="space-y-4">
          <h3 className="font-semibold">{tr("Messaggio SMS")}</h3>
          <SmsMessaggioEditor value={form.messaggio} onChange={(v) => set("messaggio", v)} error={errors.messaggio} />
        </div>
      )}

      {/* Step 3: Destinatari */}
      {step === 3 && (
        <div className="space-y-4">
          <h3 className="font-semibold">{tr("Destinatari")}</h3>
          <div className="space-y-1">
            <Label className="text-sm font-medium">{tr("Filtra per tag (vuoto = tutti)")}</Label>
            <Input
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="clienti, vip, cantiere-roma"
            />
            <p className="text-xs text-muted-foreground">{tr("Separati da virgola. Lascia vuoto per inviare a tutti i contatti con consenso.")}</p>
          </div>
          <div className="flex items-center gap-2 p-3 rounded-lg bg-muted/30">
            <span className="text-sm text-muted-foreground">{tr("Destinatari stimati:")}</span>
            <Badge variant="secondary" className="text-sm font-bold">
              {nDestinatari === null ? "..." : nDestinatari.toLocaleString(intlCampo())}
            </Badge>
          </div>
          {errors.destinatari && <p className="text-xs text-destructive">{errors.destinatari}</p>}
        </div>
      )}

      {/* Step 4: Pianificazione */}
      {step === 4 && (
        <div className="space-y-4">
          <h3 className="font-semibold">{tr("Pianificazione")}</h3>
          <div className="flex gap-2">
            {((native && canSend ? ["immediata", "pianificata"] : ["immediata"]) as SmsCampagnaTipo[]).map((t) => (
              <Button
                key={t}
                type="button"
                variant={form.tipo === t ? "default" : "outline"}
                size="sm"
                onClick={() => set("tipo", t)}
              >
                {t === "immediata" ? tr("Invia subito") : tr("Pianifica")}
              </Button>
            ))}
          </div>
          {form.tipo === "pianificata" && (
            <div className="space-y-1">
              <Label className="text-sm">{tr("Data e ora di invio")}</Label>
              <Input
                type="datetime-local"
                value={form.programmata_per?.slice(0, 16) ?? ""}
                onChange={(e) => set("programmata_per", e.target.value ? new Date(e.target.value).toISOString() : null)}
                className={errors.programmata_per ? "border-destructive" : ""}
              />
              {errors.programmata_per && <p className="text-xs text-destructive">{errors.programmata_per}</p>}
            </div>
          )}
          {/* Riepilogo */}
          <div className="rounded-lg border p-4 space-y-2 bg-muted/10">
            <p className="text-sm font-medium">{tr("Riepilogo campagna")}</p>
            <div className="text-xs text-muted-foreground space-y-1">
              <div className="flex justify-between"><span>{tr("Nome:")}</span><span className="font-medium text-foreground">{form.nome}</span></div>
              <div className="flex justify-between"><span>{tr("Mittente:")}</span><span className="font-medium text-foreground">{form.mittente}</span></div>
              <div className="flex justify-between"><span>{tr("Destinatari:")}</span><span className="font-medium text-foreground">{(nDestinatari ?? 0).toLocaleString(intlCampo())}</span></div>
              <div className="flex justify-between"><span>{tr("SMS per destinatario:")}</span><span className="font-medium text-foreground">{smsInfo.parti} ({smsInfo.tipoCharset})</span></div>
              <div className="flex justify-between"><span>{tr("Stima costo:")}</span><span className="font-medium text-foreground">~{new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(stimaCosto)}</span></div>
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <p className="font-medium">{tr("Checklist invio sicuro")}</p>
                <p>{tr("Verranno considerati solo contatti del tenant corrente con consenso SMS, non in opt-out e con numero deduplicato.")}</p>
                {form.tipo === "pianificata" && <p>{tr("La campagna verra' salvata come pianificata: non parte subito da questo form.")}</p>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Navigazione */}
      <div className="flex justify-between pt-2">
        <Button type="button" variant="outline" onClick={step === 1 ? onCancel : () => setStep((s) => s - 1)} disabled={isSaving}>
          {step === 1 ? tr("Annulla") : <><ChevronLeft className="h-4 w-4 mr-1" />{tr("Indietro")}</>}
        </Button>
        <Button type="button" onClick={handleNext} disabled={!canPrepare || isSaving}>
          {isSaving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
          {step < TOTAL_STEPS ? <><span>{tr("Avanti")}</span><ChevronRight className="h-4 w-4 ml-1" /></> : <><Send className="h-4 w-4 mr-1" />{tr(canSend ? "Avvia campagna" : "Salva come bozza")}</>}
        </Button>
      </div>

      {/* Conferma modale */}
      <AlertDialog open={showConfirm} onOpenChange={setShowConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr(canSend ? "Avviare la campagna SMS?" : "Salva come bozza")}</AlertDialogTitle>
            <AlertDialogDescription>
              {!canSend ? tr("Salva come bozza") : form.tipo === "immediata"
                ? tr("Verranno inviati SMS a {n} contatti.", { n: (nDestinatari ?? 0).toLocaleString(intlCampo()) })
                : tr("La campagna verra' programmata per {data}.", { data: new Date(form.programmata_per ?? "").toLocaleString(intlCampo()) })}<br />
              {tr("SMS stimati: {n}.", { n: ((nDestinatari ?? 0) * smsInfo.parti).toLocaleString(intlCampo()) })}<br />
              {tr("Costo stimato: ~{costo}.", { costo: new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", useGrouping: "always" }).format(stimaCosto) })}<br />
              {canSend && (form.tipo === "immediata" ? tr("L'azione non puo' essere interrotta una volta avviata.") : tr("L'invio reale sara' gestito dalla pianificazione."))}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmAvvia} disabled={!canPrepare || !canConfirm || isConfirming || isSaving}>
              {(isConfirming || isSaving) ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Send className="h-4 w-4 mr-2" />}
              {!canSend ? tr("Salva come bozza") : form.tipo === "immediata" ? tr("Conferma e invia") : tr("Conferma pianificazione")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
