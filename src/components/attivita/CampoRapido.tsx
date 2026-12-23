import { useState, type KeyboardEvent, type ReactNode } from "react";
import { addDays, format, parseISO } from "date-fns";
import { Check, ChevronDown } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Field } from "@/lib/attivita/editSubtask";
import { matchesTask, taskToday } from "@/lib/attivita/workspace";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { TASK_STATUS_TONE_CLASSES, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { PRIORITY_CONFIG, PRIORITY_ORDER } from "@/lib/taskPriorities";
import { cn } from "@/lib/utils";

export type Option = { value: string; label: string; dot?: string };
export const etichetteCampo: Record<Field, string> = {
  assigned_to: "Cambia assegnatario", status: "Cambia stato",
  priority: "Cambia priorità", due_date: "Cambia scadenza",
};
export const PRIORITY_DOT: Record<string, string> = { urgente: "bg-destructive", alta: "bg-amber-500", normale: "bg-blue-500", bassa: "bg-slate-400" };
type Traduci = (testo: string) => string;
export const opzioniPriorita = (t: Traduci): Option[] => PRIORITY_ORDER.map(p => ({ value: p, label: t(PRIORITY_CONFIG[p].label), dot: PRIORITY_DOT[p] }));
/** Gli stati fra cui si può passare a mano: «In attesa» lo mette e lo toglie il sistema. */
export const opzioniStato = (statuses: TaskStatusDefinition[], t: Traduci): Option[] => statuses.filter(s => s.stage !== "blocked")
  .slice().sort((a, b) => a.order - b.order).map(s => ({ value: s.value, label: t(s.label), dot: (TASK_STATUS_TONE_CLASSES[s.tone] ?? TASK_STATUS_TONE_CLASSES.slate).dot }));
/** Su e giù scorrono le voci, come in un menu. Nel campo data restano sue: cambiano il giorno. */
function scorri(e: KeyboardEvent<HTMLDivElement>) {
  const campo = e.target instanceof HTMLInputElement ? e.target : null;
  if (e.key === "Enter" && campo) e.preventDefault();
  if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || campo?.type === "date") return;
  e.preventDefault();
  const voci = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
  const ora = voci.indexOf(e.target as HTMLButtonElement);
  const poi = e.key === "ArrowDown" ? ora + 1 : ora < 0 ? voci.length - 1 : ora - 1;
  voci[(poi + voci.length) % voci.length]?.focus();
}
const voce = "flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-start text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary/10";

/** Il contenuto della finestrella: un elenco da scegliere, oppure le date più usate e il calendario. */
export function FieldPicker({ field, current, options, save }: {
  field: Field; current: string; options: Option[]; save: (value: string) => void;
}) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [date, setDate] = useState(current.slice(0, 10));
  const results = options.filter(o => matchesTask(search, o.label));
  const oggi = parseISO(taskToday());
  // Lunedì prossimo: se oggi è lunedì, quello dopo.
  const lunedi = addDays(oggi, (8 - oggi.getDay()) % 7 || 7);
  const vicine: [string, Date][] = [["Oggi", oggi], ["Domani", addDays(oggi, 1)], ["Lunedì prossimo", lunedi], ["Tra una settimana", addDays(oggi, 7)]];
  return <div className="space-y-0.5" onKeyDown={scorri}>
    <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{t(etichetteCampo[field])}</p>
    {field === "due_date" ? <>
      {vicine.filter(([, giorno], i) => i < 2 || vicine.findIndex(v => v[1].getTime() === giorno.getTime()) === i).map(([nome, giorno]) => {
        const valore = format(giorno, "yyyy-MM-dd");
        return <button key={nome} type="button" className={voce} aria-pressed={current.slice(0, 10) === valore} onClick={() => save(valore)}>
          <span className="flex-1">{t(nome)}</span>
          <span aria-hidden className="text-xs tabular-nums text-muted-foreground">{format(giorno, "EEE d MMM", { locale: dateFnsCampo() })}</span>
        </button>;
      })}
      <div className="flex gap-1.5 border-t px-1 pt-2">
        <input type="date" aria-label={t("Scadenza")} className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={date} onChange={e => setDate(e.target.value)} />
        <button type="button" className="h-9 rounded-md border px-3 text-sm font-medium hover:bg-muted disabled:opacity-50"
          disabled={!date || date === current.slice(0, 10)} onClick={() => save(date)}>{t("Salva")}</button>
      </div>
      {current && <button type="button" className={cn(voce, "text-destructive")} onClick={() => save("")}>{t("Rimuovi data")}</button>}
    </> : <>
      {field === "assigned_to" && <input type="search" value={search} onChange={e => setSearch(e.target.value)}
        placeholder={t("Cerca una persona…")} aria-label={t("Cerca una persona")} className="mb-1 h-9 w-full rounded-md border bg-background px-2 text-sm" />}
      <div className="max-h-56 overflow-y-auto">
        {results.map(o => <button key={o.value} type="button" className={voce}
          aria-pressed={o.value === current} onClick={() => save(o.value)}>
          {o.dot && <span aria-hidden className={cn("size-2 shrink-0 rounded-full", o.dot)} />}
          <span className="flex-1 [overflow-wrap:anywhere]">{o.label}</span>
          {o.value === current && <Check aria-hidden size={15} className="shrink-0" />}
        </button>)}
        {!results.length && <p className="p-2 text-sm">{t("Nessun risultato")}</p>}
      </div>
    </>}
  </div>;
}

/** Una casella dell'elenco che si cambia con un clic, senza aprire la scheda. In sola lettura resta un testo. */
export function CampoRapido({ field, titolo, valore, opzioni = [], attivo, salva, hint, className, children }: {
  field: Field; titolo: string; valore: string; opzioni?: Option[]; attivo: boolean;
  salva: (value: string) => void; hint?: string; className?: string; children: ReactNode;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!attivo) return <span className={className} title={hint}>{children}</span>;
  const label = t(etichetteCampo[field]) + " · " + titolo;
  // `modal`: il clic fuori chiude e basta, senza aprire la riga che sta sotto.
  return <Popover modal open={open} onOpenChange={setOpen}>
    <PopoverTrigger asChild>
      <button type="button" aria-label={label} aria-description={hint} title={hint} onClick={e => e.stopPropagation()}
        className={cn("tap-compact -mx-1 min-h-7 rounded-md px-1 text-start hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted", className)}>{children}</button>
    </PopoverTrigger>
    <PopoverContent align="start" collisionPadding={12} aria-label={label} className="w-60 max-w-[calc(100vw-24px)] p-1.5" onClick={e => e.stopPropagation()}
      // Si parte dalla voce in uso, non dalla prima. Dove si cerca una persona resta il campo.
      onOpenAutoFocus={e => {
        const inUso = field !== "assigned_to" && (e.currentTarget as HTMLElement).querySelector<HTMLElement>("[aria-pressed=true]");
        if (inUso) { e.preventDefault(); inUso.focus(); }
      }}
      // In bacheca la casella sta dentro una scheda che si trascina: qui dentro il mouse serve solo a scegliere.
      onMouseDown={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()} onTouchStart={e => e.stopPropagation()}>
      <FieldPicker field={field} current={valore} options={opzioni} save={value => { setOpen(false); if (value !== valore.slice(0, field === "due_date" ? 10 : undefined)) salva(value); }} />
    </PopoverContent>
  </Popover>;
}

const NOMI: Record<Field, string> = { assigned_to: "Responsabile", status: "Stato", priority: "Priorità", due_date: "Scadenza" };
/** Lo stesso campo per tutte le righe scelte. */
export function CampoMultiplo({ field, quante, attivo, ...resto }: {
  field: Field; quante: number; attivo: boolean; opzioni?: Option[]; salva: (value: string) => void; hint?: string;
}) {
  const t = useT();
  return <CampoRapido field={field} titolo={t(quante === 1 ? "{n} selezionata" : "{n} selezionate", { n: quante })} valore="" attivo={attivo} {...resto}
    className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mx-0 h-8 flex-auto gap-1 px-3 text-xs max-sm:px-2 sm:flex-none", !attivo && "opacity-50")}>
    {t(NOMI[field])}<ChevronDown aria-hidden className="size-3.5 max-sm:hidden" />
  </CampoRapido>;
}
