import { useEffect, useRef } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Muro, Pianta } from "./adattatore";
import { scriviMetri } from "./misure";
import { apertureSulTratto, type TrattoParete } from "./trattiParete";

/** Quale pezzo di parete togliere: i tratti vanno da incrocio a incrocio e hanno lo stesso numero che si legge sulla pianta. */
export function SceltaTrattoParete({ pianta, muro, tratti, nomiVani, onIndica, onScegli, onAnnulla }: {
  pianta: Pianta;
  muro: Muro;
  tratti: TrattoParete[];
  nomiVani: ReadonlyMap<string, string>;
  /** Il tratto su cui si sta (mouse o tastiera): si accende sulla pianta. */
  onIndica: (indice: number | null) => void;
  /** `null` = tutta la parete. */
  onScegli: (tratto: TrattoParete | null) => void;
  onAnnulla: () => void;
}) {
  const t = useT();
  const riquadro = useRef<HTMLElement>(null);
  const piuTratti = tratti.length > 1;
  // Il fuoco sul riquadro, non su un bottone: un Invio di troppo non demolisce niente.
  useEffect(() => { riquadro.current?.focus({ preventScroll: true }); }, []);
  return <section ref={riquadro} role="dialog" aria-label={t("Scegli il tratto da demolire")} tabIndex={-1} className="space-y-2 outline-none"
    onKeyDown={e => { if (e.key === "Escape") { e.preventDefault(); onAnnulla(); } }}>
    <h3 className="text-sm font-semibold">{t("Scegli il tratto da demolire")}</h3>
    {piuTratti && <p className="text-xs text-muted-foreground">{t("I numeri sono quelli segnati sulla pianta.")}</p>}
    {tratti.map((tratto, i) => {
      const aperture = apertureSulTratto(pianta, muro.id, tratto);
      const attraversa = aperture.some(a => a.posizione - a.larghezza / 2 < tratto.da - .01 || a.posizione + a.larghezza / 2 > tratto.a + .01);
      return <div key={tratto.da} className="space-y-1.5 rounded-md border p-2 text-xs"
        onMouseEnter={() => onIndica(i)} onMouseLeave={() => onIndica(null)} onFocus={() => onIndica(i)} onBlur={() => onIndica(null)}>
        <p className="flex items-center gap-2">
          {piuTratti && <span className="grid size-5 shrink-0 place-items-center rounded-full border border-orange-600 text-[11px] font-semibold text-orange-800 dark:text-orange-300">{i + 1}</span>}
          <span className="font-medium">{scriviMetri(tratto.a - tratto.da)} m</span>
        </p>
        {aperture.length > 0 && <p>{t("Aperture coinvolte")} · {aperture.map(a => nomiVani.get(a.id) ?? a.tipo).join(", ")}</p>}
        {attraversa && <p>{t("Un’apertura attraversa il limite del tratto.")}</p>}
        <Button type="button" size="sm" variant="outline" className="h-auto min-h-9 w-full whitespace-normal" disabled={attraversa || muro.bloccato}
          onClick={() => onScegli(tratto)}>{t(aperture.length ? "Demolisci tratto e aperture elencate" : "Demolisci solo questo tratto")}</Button>
      </div>;
    })}
    <div className="flex flex-wrap gap-2">
      {piuTratti && <Button type="button" size="sm" variant="outline" disabled={muro.bloccato} onClick={() => onScegli(null)}><Eraser /> {t("Demolisci tutta la parete")}</Button>}
      <Button type="button" size="sm" variant="ghost" onClick={onAnnulla}>{t("Annulla")}</Button>
    </div>
  </section>;
}
