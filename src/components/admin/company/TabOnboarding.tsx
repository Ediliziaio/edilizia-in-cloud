import { useState } from "react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { CheckCircle2, Circle, ListChecks, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useOnboardingTask, type OnboardingTask } from "@/hooks/useOnboardingTask";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { AvvisoScheda } from "./AvvisoScheda";
import { Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { CopiaModuloCantiere } from "@/components/admin/company/CopiaModuloCantiere";

interface TabOnboardingProps {
  companyId: string;
}

const STATI: Record<OnboardingTask["stato"], string> = { da_fare: "Da fare", in_corso: "In corso", completato: "Completato", saltato: "Saltato" };
const giorno = (d: string | null | undefined) => (d ? format(new Date(d), "dd/MM/yyyy", { locale: it }) : "—");

export function TabOnboarding({ companyId }: TabOnboardingProps) {
  const {
    tasks,
    isLoading,
    isError,
    error,
    aggiornaStato,
    creaTask,
    completionePct,
  } = useOnboardingTask(companyId);
  const [nuovoOpen, setNuovoOpen] = useState(false);
  const [nuovoTitolo, setNuovoTitolo] = useState("");
  const [nuovoDescrizione, setNuovoDescrizione] = useState("");
  const [nuovoScadenza, setNuovoScadenza] = useState("");

  const handleCreate = () => {
    if (!nuovoTitolo.trim()) return;
    creaTask.mutate(
      {
        titolo: nuovoTitolo.trim(),
        descrizione: nuovoDescrizione.trim() || undefined,
        scadenza: nuovoScadenza || undefined,
      },
      {
        onSuccess: () => {
          setNuovoTitolo("");
          setNuovoDescrizione("");
          setNuovoScadenza("");
          setNuovoOpen(false);
        },
      },
    );
  };

  const pending = tasks.filter(
    (t) => t.stato !== "completato" && t.stato !== "saltato",
  );
  const completed = tasks.filter(
    (t) => t.stato === "completato" || t.stato === "saltato",
  );

  const aggiungi = (nome: string) => <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setNuovoOpen(true)}><Plus />{nome}</Button>;
  const segna = (t: OnboardingTask, stato: OnboardingTask["stato"]) => aggiornaStato.mutate({ taskId: t.id, stato });
  const fatto = (t: OnboardingTask) => t.stato === "completato";
  const spunta = (t: OnboardingTask) => (
    <Button variant="ghost" size="icon" className="h-7 w-7" disabled={aggiornaStato.isPending} onClick={() => segna(t, fatto(t) ? "da_fare" : "completato")}
      title={fatto(t) ? "Riapri attività" : "Segna come completato"} aria-label={`${fatto(t) ? "Riapri" : "Completa"}: ${t.titolo}`}>
      {fatto(t) ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <Circle className="h-4 w-4 text-muted-foreground" />}
    </Button>
  );
  const stato = (t: OnboardingTask) => fatto(t) ? <span className="text-emerald-700 dark:text-emerald-400">Completato{t.completato_at && ` il ${giorno(t.completato_at)}`}</span> : (
    <Select value={t.stato} onValueChange={(v) => segna(t, v as OnboardingTask["stato"])} disabled={aggiornaStato.isPending}>
      <SelectTrigger aria-label={`Stato di ${t.titolo}`} className="h-7 w-32 text-xs"><SelectValue /></SelectTrigger>
      <SelectContent>{Object.entries(STATI).map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}</SelectContent>
    </Select>
  );

  return (
    <div className="space-y-3">
      {tasks.length > 0 && (
        <NumeriPagina titolo="Percorso" icona={ListChecks} numeri={[
          { nome: "Completamento onboarding", valore: `${completionePct}%` },
          { nome: "Completati", valore: `${tasks.filter(fatto).length} di ${tasks.length}` },
          { nome: "Da fare", valore: pending.length },
        ]} />
      )}

      {isError ? (
        // Errore ≠ lista vuota: un caricamento fallito non si racconta come «nessun task».
        <AvvisoScheda tono="errore">Impossibile caricare i task onboarding. {error instanceof Error ? error.message : "Errore sconosciuto"}</AvvisoScheda>
      ) : (
        <Riquadro titolo="Onboarding Playbook" nota="Task CS per questa azienda" destra={aggiungi("Aggiungi Task")}>
          {isLoading ? <SchedaInAttesa /> : tasks.length === 0 ? (
            <StatoVuoto icona={ListChecks} titolo="Nessun task onboarding per questa azienda"
              testo="I task si aggiungono a mano: nessuno viene creato in automatico alla registrazione" azione={aggiungi("Aggiungi il primo task")} />
          ) : (
            <TabellaScheda righe={[...pending, ...completed]} chiave={(t) => t.id} spenta={fatto}
              colonne={[
                { nome: "", cella: spunta, classe: "w-10 py-1" },
                { nome: "Attività", cella: (t) => t.titolo, classe: "max-w-72 truncate font-medium max-lg:max-w-40", title: (t) => t.titolo },
                { nome: "Descrizione", cella: (t) => t.descrizione || "—", classe: "max-w-md truncate text-muted-foreground max-lg:max-w-32", title: (t) => t.descrizione ?? undefined },
                { nome: "Assegnata a", cella: (t) => t.assegnato_a_nome || "—" },
                { nome: "Scadenza", cella: (t) => giorno(t.scadenza) },
                { nome: "Stato", cella: stato, classe: "py-1" },
              ]}
              telefono={(t) => (
                <div className="flex items-start gap-1">
                  {spunta(t)}
                  <div className="min-w-0 flex-1">
                    <p className={cn("font-medium", fatto(t) && "line-through")}>{t.titolo}</p>
                    {t.descrizione && <p className="text-xs text-muted-foreground">{t.descrizione}</p>}
                    <p className="text-xs text-muted-foreground">{[t.scadenza && `Scadenza: ${giorno(t.scadenza)}`, t.assegnato_a_nome, t.completato_at && `Completato il ${giorno(t.completato_at)}`].filter(Boolean).join(" · ")}</p>
                  </div>
                  {!fatto(t) && stato(t)}
                </div>
              )} />
          )}
        </Riquadro>
      )}

      {/* Affiancamento: il modulo di cantiere di un'altra impresa, copiato qui (lotto 7). */}
      <CopiaModuloCantiere companyId={companyId} />

      {/* Dialog nuovo task */}
      <Dialog open={nuovoOpen} onOpenChange={setNuovoOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Nuovo Task</DialogTitle>
            <DialogDescription>
              Aggiungi un task di onboarding manuale
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="task-titolo">
                Titolo <span className="text-destructive">*</span>
              </Label>
              <Input
                id="task-titolo"
                value={nuovoTitolo}
                onChange={(e) => setNuovoTitolo(e.target.value)}
                placeholder="Titolo del task"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-desc">Descrizione</Label>
              <Textarea
                id="task-desc"
                value={nuovoDescrizione}
                onChange={(e) => setNuovoDescrizione(e.target.value)}
                rows={2}
                className="resize-none"
                placeholder="Dettagli opzionali..."
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-scad">Scadenza</Label>
              <Input
                id="task-scad"
                type="date"
                value={nuovoScadenza}
                onChange={(e) => setNuovoScadenza(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNuovoOpen(false)}>
              Annulla
            </Button>
            <Button
              onClick={handleCreate}
              disabled={!nuovoTitolo.trim() || creaTask.isPending}
            >
              Aggiungi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
