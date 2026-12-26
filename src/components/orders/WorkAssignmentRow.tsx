import { useRef, useState, type ReactNode } from "react";
import { Building2, Loader2, Pencil, Trash2, UserRound } from "lucide-react";
import { toast } from "sonner";
import type { ExecutorOption, PhaseAssignment } from "@/hooks/useOrderWorkPhases";
import { dipendentiCosti } from "@/lib/authorization/consultazioniAccess";
import { consultazioneNegata } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { parseAssignmentAmount, formatAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import { assignmentName } from "@/lib/orders/teamWorkPlan";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { conIva, origineCostoDitta } from "@/lib/orders/costoDitta";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { OfficeSelect } from "./OfficeSelect";

export type AssignmentPatch = Partial<Pick<PhaseAssignment,
  "cost_preventivo" | "cost_consuntivo" | "hours" | "is_paid" | "paid_date" | "phase_id" | "notes" | "costo_origine" | "ce_contratto_id">>;

// «1.140,00 €» come nel resto della commessa (formatCurrency), non «1140,00 €».
const eur = { format: formatCurrency };

/**
 * Elenco di persone e ditte di una fase (06/10/2026): un riquadro solo, una
 * riga per assegnazione e i due costi in colonna sotto la loro intestazione,
 * invece di un riquadro per persona con i costi ripetuti in ognuno.
 */
export function ElencoAssegnazioni({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  const t = useT();
  const { canEditOrders, canViewCosts } = usePermissions();
  return (
    <div className="divide-y overflow-hidden rounded-xl border">
      {canViewCosts && !compact && (
        <div aria-hidden="true" className="flex items-center gap-3 bg-muted/40 px-3 py-1.5 text-[11px] font-medium text-muted-foreground max-sm:hidden">
          <span className="flex-1 pl-10">{t("Persona o ditta")}</span>
          <span className="w-28 text-right">{t("Costo previsto")}</span>
          <span className="w-28 text-right">{t("Costo consuntivo")}</span>
          {canEditOrders && <span className="w-8" />}
        </div>
      )}
      {children}
    </div>
  );
}

interface Props {
  assignment: PhaseAssignment;
  employees: ExecutorOption[];
  externalTeams: ExecutorOption[];
  phases: { id: string; name: string }[];
  onUpdate: (patch: AssignmentPatch) => Promise<unknown>;
  onDelete: () => Promise<unknown>;
  compact?: boolean;
  /**
   * Quanto valgono le voci della lavorazione (quantità × costo). A una ditta senza costo previsto lo si
   * propone in un clic: prima la scheda diceva «750 €» in alto e «0 €» sulla ditta, senza dire perché.
   */
  previstoVoci?: number;
}

export function WorkAssignmentRow({ assignment: a, employees, externalTeams, phases, onUpdate, onDelete, compact = false, previstoVoci = 0 }: Props) {
  const tr = useT();
  const permessi = usePermissions();
  const { canEditOrders, canViewCosts: costiGenerali, canManagePayments, canManagePurchasing, canViewPersone, canViewSubappaltatori, canViewSubappaltatoriAmministrazione } = permessi;
  const canViewEmployees = dipendentiCosti(permessi, "tariffe");
  const internal = a.executor_type === "interno";
  const canViewCosts = costiGenerali && (!internal || !consultazioneNegata(permessi, "can_view_costs.3"));
  // Note, costi e pagamento della persona sono di «Costi e Personale», come nel database
  // (14/11/2026): chi ha solo «Modifica commesse» sposta la persona di fase o la toglie.
  const vedePersonale = !consultazioneNegata(permessi, 'can_view_costs.3') && !consultazioneNegata(permessi, 'can_view_costs.2') && (!!canViewCosts || !!canManagePurchasing) && (!!canViewEmployees || !!canViewPersone);
  const puoDatiEconomici = internal ? vedePersonale : !!canViewCosts;
  // La ditta su una fase si modifica solo con «Costi» (regola di order_external_teams).
  const puoGestire = !!canEditOrders && (internal || !!canViewCosts);
  const name = assignmentName(a, employees, externalTeams);
  // Chi è al lavoro vede la commessa nell'app nei giorni della fase: qui si
  // vede subito chi l'app non ce l'ha.
  const persona = internal ? employees.find(e => e.id === a.employee_id) : undefined;
  const senzaApp = !!persona && !persona.campoUserId;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const initial = useRef(a);
  const abilitaContratti = !internal && canViewCosts && canViewSubappaltatori && canViewSubappaltatoriAmministrazione;
  const [draft, setDraft] = useState({ contratto: "", phase: "", notes: "", hours: "", budget: "", cost: "", paid: false });
  const startEditing = () => {
    initial.current = a;
    setDraft({ contratto: a.ce_contratto_id ?? "", phase: a.phase_id ?? "", notes: a.notes ?? "", hours: a.hours == null ? "" : String(a.hours),
      budget: String(a.cost_preventivo), cost: String(a.cost_consuntivo), paid: a.is_paid });
    setError("");
    setOpen(true);
  };
  const save = async () => {
    if (!puoGestire || busy) return;
    const budget = parseAssignmentAmount(draft.budget);
    const cost = parseAssignmentAmount(draft.cost);
    const hours = parseAssignmentAmount(draft.hours, 6);
    if ((canViewCosts && (budget === null || cost === null)) || (internal && hours === null)) {
      setError(tr("Inserisci importi e ore validi, maggiori o uguali a zero."));
      return;
    }
    // Only changed fields: editing an operational note must not overwrite costs
    // or hours refreshed by an approved field report in the meantime.
    const patch: AssignmentPatch = {};
    const base = initial.current;
    if ((draft.phase || null) !== base.phase_id) patch.phase_id = draft.phase || null;
    if (puoDatiEconomici && (draft.notes.trim() || null) !== base.notes) patch.notes = draft.notes.trim() || null;
    const newHours = draft.hours.trim() ? hours : null;
    if (abilitaContratti && a.commessaDitta && draft.contratto !== (base.ce_contratto_id ?? "")) {
      patch.ce_contratto_id = draft.contratto || null;
    }
    if (internal && newHours !== base.hours) patch.hours = newHours;
    if (puoDatiEconomici && canViewCosts && budget !== base.cost_preventivo) patch.cost_preventivo = budget!;
    if (puoDatiEconomici && canViewCosts && cost !== base.cost_consuntivo) patch.cost_consuntivo = cost!;
    if (puoDatiEconomici && canViewCosts && canManagePayments && draft.paid !== base.is_paid) {
      patch.is_paid = draft.paid;
      patch.paid_date = draft.paid ? new Date().toLocaleDateString("en-CA") : null;
    }
    if (!Object.keys(patch).length) { setOpen(false); return; }
    setBusy(true);
    try { await onUpdate(patch); setOpen(false); }
    // Il motivo vero (anche il permesso che manca) al posto di un «riprova» che non aiuta.
    catch (e) { setError(tr("{motivo} I dati inseriti sono conservati.", { motivo: e instanceof Error && e.message ? e.message : tr("Salvataggio non riuscito.") })); }
    finally { setBusy(false); }
  };

  const sforato = a.cost_preventivo > 0 && a.cost_consuntivo > a.cost_preventivo;
  const propostaVoci = !internal && canViewCosts && a.cost_preventivo <= 0 && previstoVoci > 0;
  // Il previsto della ditta si salva IVA compresa con la sua aliquota (0 in reverse charge), come «Assegna ditte e costi».
  const ivaDitta = Number(a.vat_rate) || 0;
  const previstoVociSalvato = conIva(previstoVoci, ivaDitta);
  // Previsto scritto a mano diverso dalle voci della lavorazione (Dimora, 31/10/2026): resta quello scritto,
  // perché è il prezzo concordato con la ditta; un pallino rosso dice che le voci danno un altro numero.
  const scartoVoci = previstoVociSalvato - a.cost_preventivo;
  const diversoDalleVoci = !internal && canViewCosts && a.cost_preventivo > 0 && previstoVoci > 0
    && a.costo_origine !== "preventivo" && Math.abs(scartoVoci) > Math.max(1, previstoVociSalvato * 0.01);
  const usaVoci = async () => {
    if (busy) return;
    setBusy(true);
    try { await onUpdate({ cost_preventivo: previstoVociSalvato, costo_origine: "preventivo" }); }
    catch (e) { toast.error(e instanceof Error && e.message ? e.message : tr("Costo previsto non salvato. Riprova.")); }
    finally { setBusy(false); }
  };
  // Una riga dell'elenco (ElencoAssegnazioni): chi è, che cosa fa, i due costi
  // nelle colonne dell'intestazione, la matita per gestirla.
  return <div className="flex items-start gap-3 px-3 py-2 sm:py-1.5">
    <span aria-hidden="true" className={"mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground"}>
      {internal ? <UserRound className="h-3.5 w-3.5" /> : <Building2 className="h-3.5 w-3.5" />}
    </span>
    <div className="min-w-0 flex-1 sm:flex sm:min-h-8 sm:flex-wrap sm:items-center sm:gap-x-3 [&>*:nth-child(n+3)]:basis-full">
      <p className="break-words text-[13px] font-medium">{name}
        {diversoDalleVoci && <Popover>
          <PopoverTrigger asChild>
            <button type="button" aria-label={tr("Il costo previsto è diverso dalle voci della lavorazione")} title={tr("Diverso dalle voci della lavorazione")}
              className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full align-middle hover:bg-red-50">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-red-600" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 text-sm">
            <p className="font-medium">{tr("Diverso dalle voci della lavorazione")}</p>
            <dl className="mt-2 space-y-1 tabular-nums">
              <div className="flex justify-between"><dt className="text-muted-foreground">{tr("Previsto scritto")}</dt><dd>{eur.format(a.cost_preventivo)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">{tr("Voci a listino")}</dt><dd>{eur.format(previstoVociSalvato)}</dd></div>
              <div className="flex justify-between font-medium"><dt>{tr("Differenza")}</dt><dd className={scartoVoci > 0 ? "text-emerald-700" : "text-red-700"}>{scartoVoci > 0 ? "+" : "-"}{eur.format(Math.abs(scartoVoci))}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">
              {scartoVoci > 0 ? tr("Il prezzo concordato con la ditta è sotto il listino.") : tr("Il prezzo concordato con la ditta è sopra il listino.")} {tr("Resta quello scritto: è quello che conta nei conti. Se le voci hanno quantità o unità sbagliate, la differenza viene da lì.")}
            </p>
            {canEditOrders && <Button size="sm" variant="outline" className="mt-2 h-7 text-xs" disabled={busy} onClick={usaVoci}>{tr("Usa {importo} delle voci", { importo: eur.format(previstoVociSalvato) })}</Button>}
          </PopoverContent>
        </Popover>}
      </p>
      {/* Testo che va a capo da sé: niente puntini rimasti soli in fondo alla riga */}
      <p className="text-xs text-muted-foreground">
        <span>{internal ? tr("Dipendente") : (a.executor_kind ?? externalTeams.find(t => t.id === a.external_team_id)?.kind) === "interna" ? tr("Squadra interna") : tr("Ditta esterna")}</span>
        {a.executor_inactive && <span> · {tr("storico, non attivo")}</span>}
        {internal && <> · <span>{compact && a.hours == null ? tr("Ore da rilevare") : tr("{n} h registrate", { n: a.hours ?? 0 })}</span></>}
        {senzaApp && <> · <span className="font-medium text-orange-800 dark:text-orange-300"><span className="sm:hidden">{tr("senza app")}</span><span className="max-sm:hidden">{tr("senza app: non vede la commessa")}</span></span></>}
        {!internal && canViewCosts && <span className="max-sm:hidden"> · {a.is_paid ? tr("pagamento registrato") : tr("pagamento da registrare")}</span>}
      </p>
      {!internal && canViewCosts && origineCostoDitta(a) && <p className="mt-0.5 text-[11px] text-muted-foreground">{origineCostoDitta(a)}</p>}
      {propostaVoci && <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-orange-800 dark:text-orange-300">
        <span>{tr("Senza costo previsto: le voci della lavorazione valgono {importo}.", { importo: eur.format(previstoVoci) })}</span>
        {canEditOrders && <Button size="sm" variant="outline" className="tap-compact h-7 px-2 text-xs" disabled={busy} onClick={usaVoci}>
          {busy && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}{tr("Usa {importo}", { importo: eur.format(previstoVociSalvato) })}{ivaDitta > 0 ? ` ${tr("(IVA {aliquota}% inclusa)", { aliquota: ivaDitta })}` : ""}
        </Button>}
        {canEditOrders && <span className="text-muted-foreground">{tr("o scrivilo con la matita")}</span>}
      </p>}
      {a.notes && (compact ? <details className="mt-1 text-xs text-muted-foreground"><summary className="cursor-pointer">{tr("Note assegnazione")}</summary><p className="mt-1 whitespace-pre-wrap break-words">{a.notes}</p></details> : <p className="mt-0.5 whitespace-pre-wrap break-words text-xs text-muted-foreground">{a.notes}</p>)}
    </div>
    {canViewCosts && !compact && <>
      <span className="w-28 shrink-0 self-start text-right text-[13px] leading-8 tabular-nums max-sm:hidden">
        <span className="sr-only">{tr("Costo previsto")} </span>{eur.format(a.cost_preventivo)}
      </span>
      <span className={cn("w-28 shrink-0 self-start text-right text-[13px] leading-8 tabular-nums max-sm:hidden", sforato && "font-medium text-rose-700")}>
        <span className="sr-only">{tr("Costo consuntivo")} </span>{eur.format(a.cost_consuntivo)}
      </span>
    </>}
    {puoGestire && <Button size="icon" variant="ghost" onClick={startEditing} aria-label={tr("Gestisci {nome}", { nome: name })} title={tr("Gestisci")} className="tap-compact h-8 w-8 shrink-0 text-muted-foreground">
      <Pencil className="h-4 w-4" />
    </Button>}
    <Dialog open={open} onOpenChange={v => { if (!busy) setOpen(v); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader><DialogTitle>{tr("Gestisci assegnazione")}</DialogTitle><DialogDescription>{name} · {internal ? tr("Dipendente interno") : tr("Ditta esterna")}</DialogDescription></DialogHeader>
        <div className="space-y-4">
          <label className="block space-y-1.5 text-sm font-medium">{tr("Lavorazione")}
            <OfficeSelect label={tr("Lavorazione assegnata")} value={draft.phase} onValueChange={v => setDraft({ ...draft, phase: v })} disabled={busy}
              options={[{ value: "", label: tr("Intera commessa · senza fase") }, ...phases.map(p => ({ value: p.id, label: p.name }))]} />
          </label>
          {open && abilitaContratti && a.commessaDitta && (
            <ContrattoIncarico contesto={a.commessaDitta} value={draft.contratto} disabled={busy}
              onChange={contratto => setDraft({ ...draft, contratto })} />
          )}
          {puoDatiEconomici ? <div className="space-y-1.5"><Label htmlFor={`notes-${a.id}`}>{tr("Attività e accordi")}</Label>
            <Textarea id={`notes-${a.id}`} value={draft.notes} disabled={busy} rows={3} onChange={e => setDraft({ ...draft, notes: e.target.value })} />
          </div> : <p className="text-xs text-muted-foreground">{tr("Note e costi della persona li scrive chi ha il permesso «Costi e Personale».")}</p>}
          {internal && <div className="space-y-1.5"><Label htmlFor={`hours-${a.id}`}>{tr("Ore registrate")}</Label>
            <Input id={`hours-${a.id}`} type="text" inputMode="decimal" autoComplete="off" value={draft.hours} disabled={busy} onChange={e => setDraft({ ...draft, hours: e.target.value })} />
            <p className="text-xs text-muted-foreground">{tr("Rettifica manuale del totale. Non ricalcola automaticamente il costo e non sostituisce i rapportini.")}</p>
          </div>}
          {canViewCosts && puoDatiEconomici && <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">{tr("Costi e registrazione pagamento")}</summary>
            <div className="mt-3 space-y-3">
              <p className="text-xs text-muted-foreground">{internal ? tr("Il costo imputato alla commessa è distinto dal pagamento dello stipendio.") : tr("Il costo dell'affidamento è distinto dalle ore lavorate e dall'approvazione dei rapportini.")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><Label htmlFor={`budget-${a.id}`}>{tr("Costo previsto €")}</Label><Input id={`budget-${a.id}`} type="text" inputMode="decimal" autoComplete="off" value={draft.budget} disabled={busy} onChange={e => setDraft({ ...draft, budget: e.target.value })} onBlur={() => setDraft(current => ({ ...current, budget: formatAssignmentAmount(current.budget) }))} /></div>
                <div><Label htmlFor={`cost-${a.id}`}>{tr("Costo consuntivo €")}</Label><Input id={`cost-${a.id}`} type="text" inputMode="decimal" autoComplete="off" value={draft.cost} disabled={busy} onChange={e => setDraft({ ...draft, cost: e.target.value })} onBlur={() => setDraft(current => ({ ...current, cost: formatAssignmentAmount(current.cost) }))} /></div>
              </div>
              {canManagePayments && <label className="flex items-center gap-2 text-sm"><Switch checked={draft.paid} disabled={busy} onCheckedChange={paid => setDraft({ ...draft, paid })} />{tr("Pagamento registrato")}</label>}
              <p className="text-xs text-muted-foreground">{tr("Conserva la registrazione economica esistente; non esegue un pagamento bancario.")}</p>
            </div>
          </details>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter className="gap-2 sm:justify-between">
          <AlertDialog><AlertDialogTrigger asChild><Button variant="ghost" disabled={busy} className="text-destructive"><Trash2 className="mr-1 h-4 w-4" />{tr("Rimuovi")}</Button></AlertDialogTrigger>
            <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{tr("Rimuovere questa assegnazione?")}</AlertDialogTitle>
              <AlertDialogDescription>{tr("Verrà eliminata la riga di manodopera di {nome}, inclusi i costi registrati su questa riga. L'accesso all'app Campo si gestisce separatamente. Per cambiare lavorazione usa invece il campo Lavorazione.", { nome: name })}</AlertDialogDescription>
            </AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel><AlertDialogAction onClick={async () => {
              setBusy(true); try { await onDelete(); setOpen(false); } catch (e) { setError(e instanceof Error && e.message ? e.message : tr("Assegnazione non rimossa. Riprova.")); } finally { setBusy(false); }
            }}>{tr("Rimuovi assegnazione")}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
          </AlertDialog>
          <div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setOpen(false)}>{tr("Annulla")}</Button><Button disabled={busy} onClick={save}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}{tr("Salva modifiche")}</Button></div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </div>;
}

// Montato solo nel dialogo della ditta. Un unico candidato non implica
// che il consuntivo della squadra e i SAL descrivano lo stesso lavoro.
function ContrattoIncarico({ contesto, value, disabled, onChange }: {
  contesto: NonNullable<PhaseAssignment["commessaDitta"]>;
  value: string;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  const { azienda, ordine, ditta } = contesto;
  const contratti = useQuery({
    queryKey: ["contratti-incarico", azienda, ordine, ditta],
    queryFn: async () => {
      const { data, error } = await supabase.from("contratti_subappalto")
        .select("id,numero_contratto,descrizione_lavori,stato,scheda:subappaltatori_sicurezza!inner(campo_subappaltatore_id)")
        .eq("company_id", azienda).eq("order_id", ordine).neq("stato", "annullato")
        .eq("scheda.company_id", azienda).eq("scheda.order_id", ordine)
        .eq("scheda.campo_subappaltatore_id", ditta).order("numero_contratto");
      if (error) throw error;
      return data;
    },
  });
  if (contratti.isPending) return <p role="status">Verifica contratti…</p>;
  if (contratti.isError) return <p role="alert">Contratti non disponibili. Il collegamento resta invariato.</p>;
  if (!contratti.data.length && !value) return null;
  const opzioni = contratti.data.map(c => ({
    value: c.id, label: [c.numero_contratto, c.descrizione_lavori, c.stato].filter(Boolean).join(" · "),
  }));
  if (value && !opzioni.some(o => o.value === value)) opzioni.push({ value, label: "Contratto da verificare" });
  return (
    <label className="block space-y-1.5 text-sm">
      Contratto di subappalto
      <OfficeSelect label="Contratto di subappalto" value={value} onValueChange={onChange} disabled={disabled}
        options={[{ value: "", label: "Nessun collegamento manuale" }, ...opzioni]} />
      <span className="block text-xs text-muted-foreground">
        Collega solo se la squadra svolge lo stesso lavoro dei SAL. Il costo comune verrà contato una sola volta.
      </span>
    </label>
  );
}
