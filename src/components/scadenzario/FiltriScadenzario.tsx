import { useId } from "react";
import { Filter, X } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { GRUPPI_METODO } from "@/lib/finance/metodoScadenza";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { numeroConSegno } from "@/lib/parseDecimalIT";
import { SceltaEntitaScadenzario, type OpzioneEntita } from "./SceltaEntitaScadenzario";

export interface ValoriFiltriScadenzario {
  periodo: string;
  dal: string;
  al: string;
  metodo: string;
  fornitore: OpzioneEntita | null;
  commessa: OpzioneEntita | null;
  /** Dentro «Altri filtri»: importo da/a (testo del campo), solo con note, solo con documento. */
  importoMin: string;
  importoMax: string;
  soloNote: boolean;
  soloDocumento: boolean;
}
export type AltriFiltriScadenzario = Pick<ValoriFiltriScadenzario, "importoMin" | "importoMax" | "soloNote" | "soloDocumento">;
export const ALTRI_FILTRI_VUOTI: AltriFiltriScadenzario = { importoMin: "", importoMax: "", soloNote: false, soloDocumento: false };
/** «12,5» o «12.5» → 12.5, «1.250» → 1250; vuoto o illeggibile → null (il filtro non si applica). */
export const importoDaTesto = (t: string): number | null => {
  const n = numeroConSegno(t);
  return Number.isNaN(n) ? null : n;
};
interface Props {
  valore: ValoriFiltriScadenzario;
  companyId: string;
  cambia: (patch: Partial<ValoriFiltriScadenzario>) => void;
  azzera: () => void;
}
const attivo = (v: string) => !!v && v !== "all";
const dataIt = (d: string) => d.split("-").reverse().join("/");

/** Quanti filtri «extra» sono accesi: sono quelli che il riepilogo del database non conosce. */
export const nFiltriPannello = (v: Partial<AltriFiltriScadenzario>) =>
  Number(importoDaTesto(v.importoMin ?? "") !== null) + Number(importoDaTesto(v.importoMax ?? "") !== null) + Number(!!v.soloNote) + Number(!!v.soloDocumento);
export const nFiltriSoloElenco = (v: Pick<ValoriFiltriScadenzario, "metodo" | "fornitore" | "commessa"> & Partial<AltriFiltriScadenzario>) =>
  Number(attivo(v.metodo)) + Number(!!v.fornitore) + Number(!!v.commessa) + nFiltriPannello(v);

/** I campi di «Altri filtri»: stessi sul computer (tendina) e sul telefono (pannello). */
export function CampiAltriFiltriScadenzario({ valore: v, cambia, compatto }: Pick<Props, "valore" | "cambia"> & { compatto: boolean }) {
  const t = useT();
  const id = useId();
  return <div className={cn("space-y-3", compatto && "p-3")}>
    <div className={cn("grid gap-2", compatto ? "min-[380px]:grid-cols-2" : "grid-cols-2")}>
      <div className="min-w-0 space-y-1"><Label htmlFor={id + "-min"}>{t("Importo da (€)")}</Label>
        <CampoNumeroIT id={id + "-min"} leggi={numeroConSegno} placeholder="0" testo={v.importoMin} onTesto={importoMin => cambia({ importoMin })} /></div>
      <div className="min-w-0 space-y-1"><Label htmlFor={id + "-max"}>{t("Importo fino a (€)")}</Label>
        <CampoNumeroIT id={id + "-max"} leggi={numeroConSegno} testo={v.importoMax} onTesto={importoMax => cambia({ importoMax })} /></div>
    </div>
    {([["soloNote", "Solo con note"], ["soloDocumento", "Solo con fattura o costo collegato"]] as const).map(([campo, testo]) => (
      <label key={campo} className={cn("flex items-center gap-2 text-sm", compatto && "min-h-11")}>
        <Checkbox checked={v[campo]} onCheckedChange={c => cambia({ [campo]: c === true })} />{t(testo)}
      </label>
    ))}
  </div>;
}

/** Da–A del periodo: scriverne una passa al periodo personalizzato. */
export function DateDelPeriodo({ dal, al, cambia, className }: { dal: string; al: string; cambia: (dal: string, al: string) => void; className?: string }) {
  const t = useT();
  return <span className={cn("flex items-center gap-1", className)}>
    <Input aria-label={t("Da")} type="date" value={dal} max={al || undefined} onChange={e => cambia(e.target.value, al)} className="h-9 min-w-0 flex-1 px-2 text-xs max-md:h-10" />
    <span className="text-xs text-muted-foreground">–</span>
    <Input aria-label={t("A")} type="date" value={al} min={dal || undefined} onChange={e => cambia(dal, e.target.value)} className="h-9 min-w-0 flex-1 px-2 text-xs max-md:h-10" />
  </span>;
}

/** Fornitore e cantiere in vista; modalità, importo, note e documento dentro «Filtri». Il periodo non sta qui. */
export function FiltriScadenzario({ valore: v, companyId, cambia }: Pick<Props, "valore" | "companyId" | "cambia">) {
  const t = useT();
  const id = useId();
  const accesi = nFiltriPannello(v) + Number(attivo(v.metodo));
  return <>
    <SceltaEntitaScadenzario tipo="fornitore" companyId={companyId} valore={v.fornitore} onScegli={fornitore => cambia({ fornitore })} />
    <SceltaEntitaScadenzario tipo="cantiere" companyId={companyId} valore={v.commessa} onScegli={commessa => cambia({ commessa })} />
    <Popover><PopoverTrigger asChild><Button variant="outline" size="sm" aria-label={t("Altri filtri")} className={cn("h-8 gap-1.5 px-2.5 text-xs", accesi > 0 && "border-primary/50")}><Filter className="h-3.5 w-3.5" />{t("Filtri")}{accesi > 0 && ` (${accesi})`}</Button></PopoverTrigger>
      <PopoverContent className="w-80 max-w-[90vw] space-y-3" align="end">
        <p className="text-sm font-semibold">{t("Filtra le scadenze")}</p>
        <div className="space-y-1"><Label htmlFor={id}>{t("Modalità di pagamento")}</Label>
          <Select value={v.metodo || "all"} onValueChange={metodo => cambia({ metodo: metodo === "all" ? "" : metodo })}>
            <SelectTrigger id={id} aria-label={t("Modalità di pagamento")}><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="all">{t("Tutte le modalità")}</SelectItem>
              {GRUPPI_METODO.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
            </SelectContent>
          </Select></div>
        <CampiAltriFiltriScadenzario valore={v} cambia={cambia} compatto={false} />
      </PopoverContent>
    </Popover>
  </>;
}

export function FiltriScadenzarioAttivi({ valore: v, cambia, azzera }: Pick<Props, "valore" | "cambia" | "azzera">) {
  const t = useT();
  const filtri = [
    ...(v.periodo === "custom" && (v.dal || v.al) ? [{ nome: v.dal && v.al
      ? t("Dal {dal} al {al}", { dal: dataIt(v.dal), al: dataIt(v.al) })
      : v.dal ? t("Dal {dal} in poi", { dal: dataIt(v.dal) })
      : t("Fino al {al}", { al: dataIt(v.al) }), rimuovi: () => cambia({ periodo: "", dal: "", al: "" }) }] : []),
    ...(v.fornitore ? [{ nome: `${t("Fornitore")}: ${v.fornitore.label}`, rimuovi: () => cambia({ fornitore: null }) }] : []),
    ...(v.commessa ? [{ nome: `${t("Cantiere")}: ${v.commessa.label}`, rimuovi: () => cambia({ commessa: null }) }] : []),
    ...(importoDaTesto(v.importoMin) !== null ? [{ nome: t("Da {importo} €", { importo: v.importoMin }), rimuovi: () => cambia({ importoMin: "" }) }] : []),
    ...(importoDaTesto(v.importoMax) !== null ? [{ nome: t("Fino a {importo} €", { importo: v.importoMax }), rimuovi: () => cambia({ importoMax: "" }) }] : []),
    ...(v.soloNote ? [{ nome: t("Con note"), rimuovi: () => cambia({ soloNote: false }) }] : []),
    ...(v.soloDocumento ? [{ nome: t("Con fattura o costo"), rimuovi: () => cambia({ soloDocumento: false }) }] : []),
    ...(attivo(v.metodo) ? [{ nome: `${t("Pagamento")}: ${GRUPPI_METODO.find(m => m.value === v.metodo)?.label ?? v.metodo}`, rimuovi: () => cambia({ metodo: "" }) }] : []),
  ];
  if (!filtri.length) return null;
  return <div className="flex flex-wrap items-center gap-1.5">
    {filtri.map(f => <Button key={f.nome} variant="secondary" size="sm" className="h-7 max-w-[260px] gap-1 text-xs" aria-label={t("Rimuovi filtro {nome}", { nome: String(f.nome ?? "") })} onClick={f.rimuovi}><span className="truncate">{f.nome}</span><X className="h-3 w-3 shrink-0" /></Button>)}
    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={azzera}>{t("Reimposta")}</Button>
  </div>;
}
