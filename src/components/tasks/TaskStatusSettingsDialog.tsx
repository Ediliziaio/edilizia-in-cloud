import { useState } from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { FinestraLavoro } from "@/components/attivita/FinestraLavoro";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { cn } from "@/lib/utils";
import {
  makeTaskStatusValue, TASK_STATUS_TONE_CLASSES, toneForStage,
  type TaskStatusDefinition, type TaskStatusStage, type TaskStatusTone,
} from "@/lib/taskStatuses";

/** «In attesa» non si sceglie: ci pensa il flusso, finché non si chiude l'attività precedente. */
const FASI: [TaskStatusStage, string][] = [["todo", "Da fare"], ["active", "Operativa"], ["review", "Revisione"], ["done", "Chiusura"]];
const COLORI: [TaskStatusTone, string][] = [["slate", "Neutro"], ["blue", "Blu"], ["amber", "Ambra"], ["emerald", "Verde"], ["violet", "Grigio"], ["rose", "Rosso"]];
const COLONNE = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2.25rem] items-center gap-2 px-4 sm:grid-cols-[minmax(0,1fr)_10rem_9rem_2.25rem]";

/** Gli stati seguono il lavoro: prima quelli da iniziare, in fondo quelli chiusi. Lo stesso ordine delle colonne in bacheca. */
const inOrdine = (righe: TaskStatusDefinition[]) => {
  const posto = (stage: TaskStatusStage) => FASI.findIndex(([fase]) => fase === stage);
  return [...righe].sort((a, b) => posto(a.stage) - posto(b.stage));
};

type Azioni = {
  statuses: TaskStatusDefinition[];
  onSave: (statuses: TaskStatusDefinition[]) => Promise<unknown>;
  onReset: () => Promise<unknown>;
};

export function TaskStatusSettingsDialog({ open, onOpenChange, ...azioni }: Azioni & { open: boolean; onOpenChange: (open: boolean) => void }) {
  return open ? <StatiAttivita {...azioni} chiudi={() => onOpenChange(false)} /> : null;
}

function StatiAttivita({ statuses, onSave, onReset, chiudi }: Azioni & { chiudi: () => void }) {
  const t = useT();
  const confirm = useConfirm();
  const [righe, setRighe] = useState(() => inOrdine(statuses));
  const [nuovo, setNuovo] = useState("");
  const [toccati, setToccati] = useState(false);
  const [invio, setInvio] = useState(false);

  const cambia = (value: string, campi: Partial<TaskStatusDefinition>) => {
    setToccati(true);
    setRighe(prima => {
      const dopo = prima.map(riga => riga.value !== value ? riga : {
        ...riga, ...campi,
        // Il colore segue la fase finché nessuno ne ha scelto uno.
        tone: campi.tone ?? (campi.stage && riga.tone === toneForStage(riga.stage) ? toneForStage(campi.stage) : riga.tone),
      });
      return campi.stage ? inOrdine(dopo) : dopo;
    });
  };
  /** Un nome scritto e non ancora aggiunto conta lo stesso: chi preme «Salva» non deve riscriverlo. */
  const conNuovo = () => {
    const label = nuovo.trim();
    return label ? inOrdine([...righe, { value: makeTaskStatusValue(label, righe.map(r => r.value)), label, stage: "active", tone: "violet", order: 0 }]) : righe;
  };
  const daSalvare = toccati || !!nuovo.trim();
  const errore = righe.some(r => !r.label.trim()) ? t("Scrivi il nome di ogni stato.")
    : righe.some(r => r.stage === "done") ? "" : t("Serve almeno uno stato di chiusura");

  const manda = async (azione: () => Promise<unknown>, fatto: string) => {
    setInvio(true);
    try {
      await azione();
      toast.success(fatto);
      chiudi();
    } catch (e) {
      setInvio(false);
      toast.error(t("Stati non salvati"), { description: messaggioErrore(e) });
    }
  };
  const salva = () => {
    if (!daSalvare) return chiudi();
    const stati = conNuovo().map((r, i) => ({ ...r, label: r.label.trim(), shortLabel: r.label.trim(), order: (i + 1) * 10 }));
    return void manda(() => onSave(stati), t("Stati aggiornati"));
  };
  const ripristina = async () => {
    if (await confirm({
      title: t("Ripristinare gli stati iniziali?"),
      description: t("Spariscono gli stati aggiunti dall’azienda e tornano i nomi di partenza. Le attività restano dove sono."),
      confirmLabel: t("Ripristina"), variant: "destructive",
    })) await manda(onReset, t("Stati ripristinati"));
  };
  const esci = async () => {
    if (invio) return;
    if (!daSalvare || await confirm({
      title: t("Uscire senza salvare?"), description: t("Le modifiche agli stati andranno perse."),
      confirmLabel: t("Esci senza salvare"), cancelLabel: t("Continua a modificare"), variant: "destructive",
    })) chiudi();
  };

  return <FinestraLavoro stretta titolo={t("Stati delle attività")} chiudi={() => { void esci(); }} piede={<>
    <Button type="button" variant="ghost" size="sm" disabled={invio} onClick={() => { void ripristina(); }}><RotateCcw aria-hidden className="me-1.5 size-4" />{t("Ripristina")}</Button>
    <p role="status" className="ms-auto text-xs text-destructive">{errore}</p>
    <Button type="button" size="sm" disabled={invio || !!errore} onClick={salva}>{t("Salva")}</Button>
  </>}>
    <p className="px-4 py-3 text-sm text-muted-foreground">{t("Valgono per tutta l’azienda. La fase dice se l’attività è da iniziare, in lavorazione, in revisione o chiusa.")}</p>
    <div aria-hidden className={cn(COLONNE, "border-y bg-muted/40 py-1.5 text-xs text-muted-foreground max-sm:hidden")}>
      <span>{t("Nome")}</span><span>{t("Fase")}</span><span>{t("Colore")}</span><span />
    </div>
    <div className="divide-y">
      {righe.map(riga => <div key={riga.value} role="group" aria-label={riga.label} className={cn(COLONNE, "py-1.5")}>
        <Input aria-label={t("Nome")} value={riga.label} maxLength={40} aria-invalid={!riga.label.trim()} disabled={invio}
          onChange={e => cambia(riga.value, { label: e.target.value })} className={cn("h-9", riga.locked ? "max-sm:col-span-3" : "max-sm:col-span-2")} />
        {riga.stage === "blocked" ? <span className="px-3 text-sm text-muted-foreground max-sm:col-start-1 max-sm:row-start-2" title={t("Stato gestito dal flusso di lavoro commessa")}>{t("In attesa")}</span>
          : <Select value={riga.stage} disabled={invio} onValueChange={stage => cambia(riga.value, { stage: stage as TaskStatusStage })}>
            <SelectTrigger aria-label={t("Fase")} className="h-9 max-sm:col-start-1 max-sm:row-start-2"><SelectValue /></SelectTrigger>
            <SelectContent>{FASI.map(([value, nome]) => <SelectItem key={value} value={value}>{t(nome)}</SelectItem>)}</SelectContent>
          </Select>}
        <Select value={riga.tone} disabled={invio} onValueChange={tone => cambia(riga.value, { tone: tone as TaskStatusTone })}>
          <SelectTrigger aria-label={t("Colore")} className="h-9 max-sm:col-span-2 max-sm:col-start-2 max-sm:row-start-2"><SelectValue /></SelectTrigger>
          <SelectContent>{COLORI.map(([value, nome]) => <SelectItem key={value} value={value}>
            <span className="flex items-center gap-2"><span aria-hidden className={cn("size-2.5 rounded-full", TASK_STATUS_TONE_CLASSES[value].dot)} />{t(nome)}</span>
          </SelectItem>)}</SelectContent>
        </Select>
        {/* Gli stati base servono alle automazioni: si rinominano ma non si eliminano. */}
        {!riga.locked && <Button type="button" variant="ghost" size="icon" disabled={invio} aria-label={t("Elimina {nome}", { nome: riga.label })}
          className="size-9 text-muted-foreground hover:text-destructive max-sm:col-start-3 max-sm:row-start-1"
          onClick={() => { setToccati(true); setRighe(prima => prima.filter(r => r.value !== riga.value)); }}><Trash2 aria-hidden className="size-4" /></Button>}
      </div>)}
      <form className="flex items-center gap-2 px-4 py-2" onSubmit={e => { e.preventDefault(); if (nuovo.trim()) { setRighe(conNuovo()); setNuovo(""); setToccati(true); } }}>
        <Input aria-label={t("Nuovo stato")} placeholder={t("Es. Bloccata, Da validare, In attesa cliente")} value={nuovo} maxLength={40} disabled={invio} onChange={e => setNuovo(e.target.value)} className="h-9" />
        <Button type="submit" variant="outline" size="sm" className="h-9 shrink-0 max-sm:w-9 max-sm:px-0" aria-label={t("Aggiungi stato")} disabled={invio || !nuovo.trim()}><Plus aria-hidden className="size-4 sm:me-1.5" /><span className="max-sm:hidden">{t("Aggiungi stato")}</span></Button>
      </form>
    </div>
  </FinestraLavoro>;
}
