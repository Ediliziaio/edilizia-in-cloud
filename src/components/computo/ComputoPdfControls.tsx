import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { BozzaComputo } from "@/lib/computo/editorNativo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const formati = [
  ["cliente", "Preventivo cliente", "Impaginato per il cliente: capitoli, voci e totale."],
  ["tecnico", "Computo dettagliato con prezzi e misure", "Come PriMus: righe di misura, riporti e riepilogo."],
  ["senza-prezzi", "Computo senza prezzi", "Le quantità per chiedere offerte, senza importi."],
  ["riepilogo", "Riepilogo per capitoli", "Sintesi dei capitoli con il loro importo, più le sezioni attivate."],
  ["elenco-prezzi", "Elenco prezzi unitari", "Ogni voce col prezzo in cifre e in lettere, senza quantità."],
] as const;

/** Il formato scelto a colpo d'occhio, nel passo Documento. */
export function ComputoFormatoSchede({ value, onChange, disabled }: {
  value: BozzaComputo["formatoPdf"]; onChange: (value: BozzaComputo["formatoPdf"]) => void; disabled?: boolean;
}) {
  const t = useT();
  const scelto = formati.find(([v]) => v === (value ?? "cliente"));
  return <div className="space-y-1.5">
    <div role="radiogroup" aria-label={t("Documento PDF")} className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(130px,1fr))]">
      {formati.map(([v, titolo, testo]) => <button key={v} type="button" role="radio" aria-checked={scelto?.[0] === v} disabled={disabled} title={t(testo)} onClick={() => onChange(v)}
        className={`min-h-12 rounded-lg border px-2.5 py-1.5 text-left text-sm font-medium leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400 disabled:cursor-not-allowed disabled:opacity-60 ${scelto?.[0] === v ? "border-orange-400 bg-orange-50 text-slate-900 ring-1 ring-orange-300" : "border-slate-200 bg-white text-slate-700 hover:border-orange-200"}`}>{t(titolo)}</button>)}
    </div>
    {scelto && <p aria-live="polite" className="text-xs text-muted-foreground">{t(scelto[2])}</p>}
  </div>;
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
