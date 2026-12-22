import type { ReactNode } from "react";
import { Check, CircleDashed, EyeOff, FileText, Layers, ListOrdered, Lock, Plus, Ruler } from "lucide-react";
import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { BozzaComputo } from "@/lib/computo/editorNativo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const formati = [
  ["cliente", "Preventivo cliente", "Impaginato per il cliente: capitoli, voci e totale.", "Preventivo cliente", FileText],
  ["tecnico", "Computo dettagliato con prezzi e misure", "Come PriMus: righe di misura, riporti e riepilogo.", "Computo dettagliato", Ruler],
  ["senza-prezzi", "Computo senza prezzi", "Le quantità per chiedere offerte, senza importi.", "Senza prezzi", EyeOff],
  ["riepilogo", "Riepilogo per capitoli", "Sintesi dei capitoli con il loro importo, più le sezioni attivate.", "Per capitoli", Layers],
  ["elenco-prezzi", "Elenco prezzi unitari", "Ogni voce col prezzo in cifre e in lettere, senza quantità.", "Elenco prezzi", ListOrdered],
] as const;

/** Il formato scelto a colpo d'occhio, nel passo Documento: una riga di bottoni, con la spiegazione solo di quello scelto. */
export function ComputoFormatoSchede({ value, onChange, disabled }: {
  value: BozzaComputo["formatoPdf"]; onChange: (value: BozzaComputo["formatoPdf"]) => void; disabled?: boolean;
}) {
  const t = useT();
  const scelto = value ?? "cliente";
  return <div>
    <div role="radiogroup" aria-label={t("Documento PDF")} className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 sm:grid-cols-5">
      {formati.map(([v, titolo, , breve, Icona]) => <button key={v} type="button" role="radio" aria-checked={scelto === v} aria-label={t(titolo)} title={t(titolo)} disabled={disabled} onClick={() => onChange(v)}
        className={cn("flex min-w-0 flex-col items-center gap-1 rounded-md px-1 py-2 text-center text-xs leading-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:cursor-not-allowed disabled:opacity-60",
          scelto === v ? "bg-white font-semibold text-foreground shadow-sm" : "text-slate-600 hover:bg-white/60")}>
        <Icona aria-hidden="true" className={cn("h-[18px] w-[18px]", scelto === v ? "text-orange-600" : "text-slate-400")} />{t(breve)}
      </button>)}
    </div>
    <p className="mt-1.5 text-xs text-muted-foreground">{t(formati.find(([v]) => v === scelto)![2])}</p>
  </div>;
}

/** Una parte del documento da accendere o spegnere con un tocco. Altezza fissa: sul telefono index.css azzera la minima degli interruttori. */
export function ComputoEtichetta({ label, nome, accesa, vuota, bloccata, disabled, title, dettaglio, onChange }: {
  label: string;
  /** Il nome letto dagli screen reader, quando il testo da solo non basta. */
  nome?: string;
  accesa: boolean;
  /** Accesa ma senza contenuto: non uscirà. */
  vuota?: boolean;
  /** Il formato o il modello non la ammettono. */
  bloccata?: boolean;
  disabled?: boolean; title?: string; dettaglio?: string; onChange: (value: boolean) => void;
}) {
  const Icona = bloccata ? Lock : !accesa ? Plus : vuota ? CircleDashed : Check;
  return <button type="button" role="switch" aria-checked={accesa} aria-label={nome ?? label} title={title} disabled={disabled || bloccata} onClick={() => onChange(!accesa)}
    className={cn("inline-flex h-10 max-w-full items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 focus-visible:ring-offset-1 disabled:cursor-not-allowed sm:h-8",
      bloccata ? "border-transparent bg-slate-100 text-slate-500" : !accesa ? "border-slate-200 bg-white text-slate-500 hover:border-slate-400 hover:text-foreground"
        : vuota ? "border-dashed border-slate-300 bg-white text-slate-600 hover:border-orange-300" : "border-orange-200 bg-orange-50 text-slate-900 hover:border-orange-400")}>
    <Icona aria-hidden="true" className={cn("h-3.5 w-3.5 shrink-0", accesa && !vuota && !bloccata ? "text-orange-600" : "text-slate-400")} />
    <span className="truncate">{label}</span>{dettaglio && <span className="shrink-0 tabular-nums text-xs text-muted-foreground">{dettaglio}</span>}
  </button>;
}

export function ComputoFormatoSelect({ value, onChange, disabled, id, label }: {
  value: BozzaComputo["formatoPdf"]; onChange: (value: BozzaComputo["formatoPdf"]) => void;
  disabled?: boolean; id?: string; label: string;
}) {
  const t = useT();
  return <Select value={value ?? "cliente"} onValueChange={value => onChange(value as BozzaComputo["formatoPdf"])} disabled={disabled}>
    <SelectTrigger id={id} aria-label={label} className="min-w-0 bg-white text-left"><SelectValue /></SelectTrigger>
    <SelectContent className="max-w-[calc(100vw-2rem)]">
      {formati.map(([value, title, descrizione]) => <SelectItem key={value} value={value} title={t(descrizione)} className="py-2.5 data-[state=checked]:bg-blue-50 data-[state=checked]:text-blue-950"><span className="whitespace-normal">{t(title)}</span></SelectItem>)}
    </SelectContent>
  </Select>;
}

export function ComputoOpzione({ label, checked, disabled, onChange }: {
  label: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void;
}) {
  return <label className={`flex min-h-11 cursor-pointer items-center justify-between gap-4 border-b py-2 text-sm last:border-0 ${disabled ? "cursor-not-allowed text-muted-foreground" : "text-foreground"}`}>
    <span className="min-w-0">{label}</span>
    <Switch aria-label={label} checked={checked} disabled={disabled} onCheckedChange={onChange} />
  </label>;
}

/** Una riga dei riquadri del passo Documento: il nome a sinistra, le scelte accanto. */
export function ComputoGruppo({ id, titolo, conta, children }: { id?: string; titolo: string; conta?: string; children: ReactNode }) {
  return <section id={id} tabIndex={id ? -1 : undefined} aria-label={titolo} className="grid scroll-mt-40 gap-x-4 gap-y-2 px-3 py-3 focus:outline-none sm:grid-cols-[5.5rem_minmax(0,1fr)]">
    <h3 className="text-sm font-semibold sm:pt-1.5">{titolo}{conta && <span className="ml-1.5 text-xs font-normal tabular-nums text-muted-foreground sm:ml-0 sm:block">{conta}</span>}</h3>
    <div className="min-w-0">{children}</div>
  </section>;
}

/** Una scelta sola fra poche, in una riga. */
export function ComputoScelta<T extends string>({ label, value, opzioni, disabled, onChange }: {
  label: string; value: T; opzioni: readonly (readonly [T, string])[]; disabled?: boolean; onChange: (value: T) => void;
}) {
  return <div role="radiogroup" aria-label={label} className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-slate-100 p-1">
    {opzioni.map(([v, nome]) => <button key={v} type="button" role="radio" aria-checked={value === v} disabled={disabled} onClick={() => onChange(v)}
      className={cn("h-9 rounded-md px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:cursor-not-allowed disabled:opacity-60 sm:h-7",
        value === v ? "bg-white font-semibold text-foreground shadow-sm" : "text-slate-600 hover:bg-white/60")}>{nome}</button>)}
  </div>;
}
