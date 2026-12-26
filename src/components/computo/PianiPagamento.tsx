import { ChevronDown, PencilLine, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Rata } from "@/lib/computo/economiaComputo";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type PianoPagamento = { chiave: string; nome: string; rate: () => Rata[] };

const COLORI = ["#f97316", "#2563eb", "#0d9488", "#0ea5e9", "#16a34a", "#64748b"];
export const coloreRata = (k: number) => COLORI[k % COLORI.length];

/** Quanto pesa ogni rata, in percento: quelle a misura si dividono il resto, quelle senza quota nota restano a zero. */
function pesiRate(rate: Rata[], percentuali?: (number | null)[]): number[] {
  const fisse = rate.map((r, k) => r.base === "avanzamento" ? null : Math.max(0, percentuali ? percentuali[k] ?? 0 : Number(r.percentuale.replace(",", ".")) || 0));
  const aMisura = fisse.filter(n => n === null).length;
  const resto = Math.max(0, 100 - fisse.reduce<number>((t, n) => t + (n ?? 0), 0));
  return fisse.map(n => n ?? resto / aMisura);
}

/** Il piano a colpo d'occhio: un tratto per rata, tratteggiato se lo decide il SAL, vuoto se è ancora da distribuire. */
export function BarraRate({ rate, percentuali, className = "h-2" }: { rate: Rata[]; percentuali?: (number | null)[]; className?: string }) {
  const pesi = pesiRate(rate, percentuali);
  // Una rata in euro senza il totale non si sa quanto pesa: meglio niente barra che una barra sbagliata.
  if (rate.some((x, k) => x.base === "importo" && !pesi[k])) return null;
  const base = Math.max(100, pesi.reduce((t, n) => t + n, 0));
  return <span aria-hidden="true" className={`flex w-full gap-0.5 overflow-hidden rounded-full bg-slate-100 ${className}`}>
    {rate.map((r, k) => pesi[k] > 0 && <span key={r.id} title={r.descrizione} className="h-full" style={{ width: `${pesi[k] / base * 100}%`,
      background: r.base === "avanzamento" ? `repeating-linear-gradient(135deg, ${coloreRata(k)} 0 4px, ${coloreRata(k)}66 4px 8px)` : coloreRata(k) }} />)}
  </span>;
}

const VISIBILI = 4;
/** Un piano pronto con lo stesso nome di uno dell'azienda non si ripete: vale quello dell'azienda. */
const nonRipetuti = (miei: PianoPagamento[], pronti: PianoPagamento[]) => pronti.filter(p => !miei.some(m => m.nome.trim().toLowerCase() === p.nome.trim().toLowerCase()));

type Scelta = { miei: PianoPagamento[] | null; pronti: PianoPagamento[]; onScegli: (piano: PianoPagamento) => void };

/** Nessuna rata: si parte da un piano (prima quelli dell'azienda) o si scrive a mano. Una riga di pulsanti, il resto a richiesta. */
export function SceltaPiano({ miei, pronti, onScegli, onAMano }: Scelta & { onAMano: () => void }) {
  const t = useT();
  const [tutti, setTutti] = useState(false);
  if (!miei) return <div className="h-10 animate-pulse rounded-md bg-slate-100 lg:h-9" aria-hidden="true" />;
  const piani = [...miei, ...nonRipetuti(miei, pronti)];
  const visti = tutti ? piani : piani.slice(0, VISIBILI);
  return <div className="flex flex-wrap gap-1.5">
    {visti.map(piano => { const rate = piano.rate(); return <Button key={piano.chiave} type="button" size="sm" variant="outline" className="h-10 max-w-full gap-2 px-3 text-xs lg:h-9"
      title={rate.map(r => r.descrizione).join(" · ")} onClick={() => onScegli(piano)}>
      <span className="w-9 shrink-0 empty:hidden"><BarraRate rate={rate} className="h-1.5" /></span><span className="truncate">{piano.nome}</span>
    </Button>; })}
    {piani.length > VISIBILI && <Button type="button" size="sm" variant="ghost" className="h-10 text-xs lg:h-9" aria-expanded={tutti} onClick={() => setTutti(v => !v)}>{tutti ? t("Mostra meno") : t("Altri piani ({n})", { n: piani.length - VISIBILI })}</Button>}
    <Button type="button" size="sm" variant="ghost" className="h-10 text-xs lg:h-9" onClick={onAMano}><PencilLine className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />{t("Scrivi le rate a mano")}</Button>
  </div>;
}

/** Con le rate già scritte il piano si cambia da qui, senza occupare la pagina. */
export function CambiaPiano({ miei, pronti, onScegli, onTogli }: Scelta & { onTogli: () => void }) {
  const t = useT();
  const voce = (piano: PianoPagamento) => <DropdownMenuItem key={piano.chiave} onSelect={() => onScegli(piano)}><span className="truncate">{piano.nome}</span></DropdownMenuItem>;
  return <DropdownMenu>
    <DropdownMenuTrigger asChild disabled={!miei}><Button type="button" size="sm" variant="outline" className="h-9 text-xs lg:h-8">{t("Cambia piano")}<ChevronDown className="ml-1 h-4 w-4" aria-hidden="true" /></Button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="max-h-80 w-64 overflow-y-auto">
      {!!miei?.length && <><DropdownMenuLabel className="text-xs text-muted-foreground">{t("I modi di pagare della tua azienda")}</DropdownMenuLabel>{miei.map(voce)}<DropdownMenuSeparator /></>}
      <DropdownMenuLabel className="text-xs text-muted-foreground">{t("Piani pronti")}</DropdownMenuLabel>{nonRipetuti(miei ?? [], pronti).map(voce)}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={onTogli} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />{t("Togli tutte le rate")}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
