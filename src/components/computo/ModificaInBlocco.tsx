// La barra delle voci scelte (25/12/2026): prezzi, IVA, capitolo, copia, eliminazione su tutte insieme.
// Sta al posto dei filtri, alta uguale, così la tabella sotto non si sposta. Ogni comando è un solo passo di «Annulla».
import { useMemo, useState } from "react";
import { Copy, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { calcolaVoceVeloce } from "@/lib/computo/calcoloVeloce";
import { formatEuro } from "@/lib/computo/computoStrutturato";
import { numeroEditor, type VoceEditor } from "@/lib/computo/editorNativo";
import { applicaInBlocco, type AzioneInBlocco } from "@/lib/computo/modificheVoci";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";

type Prezzo = "sconto" | "aumento" | "ricarico";
const LIMITE_PERCENTUALE: Record<Prezzo, number> = { sconto: 100, aumento: 1000, ricarico: 1000 };

const totaleScelte = (voci: readonly VoceEditor[], scelte: ReadonlySet<string>) =>
  voci.reduce((s, v) => (scelte.has(v.id) ? s + (calcolaVoceVeloce(v).importo ?? 0) : s), 0);

function CambiaPrezzi({ voci, scelte, vediCosti, onApplica }: { voci: VoceEditor[]; scelte: ReadonlySet<string>; vediCosti: boolean; onApplica: (azione: AzioneInBlocco) => void }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [tipo, setTipo] = useState<Prezzo>("sconto");
  const [testo, setTesto] = useState("");
  const percentuale = numeroEditor(testo);
  const valida = percentuale !== null && percentuale > 0 && percentuale <= LIMITE_PERCENTUALE[tipo];
  const prova = useMemo(() => (aperto && valida ? applicaInBlocco(voci, scelte, { tipo, percentuale: percentuale! }) : null), [aperto, valida, voci, scelte, tipo, percentuale]);
  const modi: [Prezzo, string][] = [["sconto", t("Sconto")], ["aumento", t("Aumento")], ...(vediCosti ? [["ricarico", t("Ricarico sul costo")] as [Prezzo, string]] : [])];
  return <Popover open={aperto} onOpenChange={setAperto}>
    <PopoverTrigger asChild><Button type="button" variant="outline" size="sm" className="h-8 px-2 text-xs max-md:h-10">{t("Cambia i prezzi")}</Button></PopoverTrigger>
    <PopoverContent align="start" className="w-80 space-y-3 p-3">
      <div role="radiogroup" aria-label={t("Come cambiare i prezzi")} className="flex gap-1">
        {modi.map(([id, nome]) => <button key={id} type="button" role="radio" aria-checked={tipo === id} onClick={() => setTipo(id)}
          className={cn("rounded-md px-2 py-1.5 text-xs", tipo === id ? "bg-orange-50 font-medium text-orange-800 dark:bg-orange-500/15 dark:text-orange-300" : "text-muted-foreground hover:bg-muted")}>{nome}</button>)}
      </div>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!prova?.toccate) return; onApplica({ tipo, percentuale: percentuale! }); setAperto(false); setTesto(""); }}>
        <div className="flex items-center gap-2">
          <Input autoFocus aria-label={t("Percentuale")} inputMode="decimal" maxLength={10} className="h-9 w-24 text-right tabular-nums" value={testo} onChange={(e) => setTesto(e.target.value)} />
          <span className="text-sm text-muted-foreground">%</span>
          <Button type="submit" size="sm" className="ml-auto h-9" disabled={!prova?.toccate}>{t("Applica")}</Button>
        </div>
        <p role="status" className="min-h-8 text-xs text-muted-foreground tabular-nums">
          {prova ? <>{t("Da {prima} € a {dopo} €", { prima: formatEuro(totaleScelte(voci, scelte)), dopo: formatEuro(totaleScelte(prova.voci, scelte)) })}
            {prova.saltate > 0 && <span className="block text-allerta-800">{tipo === "ricarico" ? t("Restano com'erano, perché manca il costo: {n}", { n: prova.saltate }) : t("Restano com'erano (senza prezzo, a percentuale o di sicurezza): {n}", { n: prova.saltate })}</span>}</>
            : tipo === "sconto" ? t("Abbassa i prezzi delle voci scelte. Gli oneri della sicurezza non si scontano.")
              : tipo === "aumento" ? t("Alza i prezzi delle voci scelte.") : t("Il prezzo diventa il costo della voce più la percentuale.")}
        </p>
      </form>
    </PopoverContent>
  </Popover>;
}

export function ModificaInBlocco({ voci, scelte, quanteVisibili, capitoli, ivaPreventivo, vediCosti, onTutte, onNessuna, onApplica, onFine }: {
  voci: VoceEditor[]; scelte: ReadonlySet<string>; quanteVisibili: number; capitoli: string[];
  /** L'aliquota del preventivo; assente quando l'IVA non si applica e quindi non si sceglie nemmeno qui. */
  ivaPreventivo?: string; vediCosti: boolean;
  onTutte: () => void; onNessuna: () => void; onApplica: (azione: AzioneInBlocco) => void; onFine: () => void;
}) {
  const t = useT();
  const quante = scelte.size, vuota = !quante;
  const comando = "h-8 px-2 text-xs max-md:h-10";
  return <div role="group" aria-label={t("Modifica le voci scelte")} className="flex min-w-0 items-center gap-1.5 overflow-x-auto max-md:[&>*]:shrink-0 md:flex-wrap">
    <span role="status" className="whitespace-nowrap text-xs font-medium tabular-nums">{quante === 1 ? t("1 voce scelta") : t("{n} voci scelte", { n: quante })}</span>
    <Button type="button" variant="ghost" size="sm" className={comando} onClick={quante < quanteVisibili ? onTutte : onNessuna}>{quante < quanteVisibili ? t("Scegli tutte") : t("Nessuna")}</Button>
    <fieldset disabled={vuota} className="contents">
      <CambiaPrezzi voci={voci} scelte={scelte} vediCosti={vediCosti} onApplica={onApplica} />
      {ivaPreventivo !== undefined && <Select value="" disabled={vuota} onValueChange={(a) => { if (a) onApplica({ tipo: "iva", aliquota: a === "preventivo" ? "" : a }); }}>
        <SelectTrigger aria-label={t("IVA delle voci scelte")} className="h-8 w-20 bg-card text-xs max-md:h-10"><SelectValue placeholder="IVA" /></SelectTrigger>
        <SelectContent><SelectItem value="preventivo">{t("Come il preventivo")} ({ivaPreventivo}%)</SelectItem>{["0", "4", "5", "10", "22"].map((a) => <SelectItem key={a} value={a}>{a}%</SelectItem>)}</SelectContent>
      </Select>}
      <Select value="" disabled={vuota} onValueChange={(capitolo) => { if (capitolo) onApplica({ tipo: "capitolo", capitolo }); }}>
        <SelectTrigger aria-label={t("Sposta le voci scelte nel capitolo")} className="h-8 w-36 bg-card text-xs max-md:h-10"><SelectValue placeholder={t("Sposta in…")} /></SelectTrigger>
        <SelectContent>{capitoli.map((c, n) => <SelectItem key={c} value={c}>{String(n + 1).padStart(2, "0")} · {c}</SelectItem>)}</SelectContent>
      </Select>
      <Button type="button" variant="outline" size="sm" className={comando} onClick={() => onApplica({ tipo: "duplica" })}><Copy className="mr-1 h-3.5 w-3.5" />{t("Duplica")}</Button>
      <Button type="button" variant="outline" size="sm" className={cn(comando, "text-red-700 dark:text-red-400")} onClick={() => onApplica({ tipo: "elimina" })}><Trash2 className="mr-1 h-3.5 w-3.5" />{t("Elimina")}</Button>
    </fieldset>
    <Button type="button" variant="ghost" size="sm" className={cn(comando, "md:ml-auto")} onClick={onFine}><X className="mr-1 h-3.5 w-3.5" />{t("Fine")}</Button>
  </div>;
}
