import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
import { useMemo, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { ReferenceThumb } from "@/components/render/ReferenceThumb";
import { fotoCampioneFinitura } from "@/lib/planimetrie/campioniFoto";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { conPrezziProposti, type FontiPrezzi } from "@/lib/planimetrie/prezziProposti";
import { PAVIMENTI_STANZA } from "../../../../shared/planimetrie/finiture";
import { eAmbienteInterno } from "../../../../shared/planimetrie/modello";
import type { LocaleVista, Planimetria } from "./adattatore";

export type PassaggioCosti = {
  blocco?: string;
  continua: (destinazione: "studio" | "computo") => void;
};

type Props = {
  documento: Planimetria;
  variante: string;
  locali: LocaleVista[];
  iniziale?: string;
  costi?: PassaggioCosti;
  fonti?: FontiPrezzi;
  applica: (locale: LocaleVista, materiale: string) => void;
  chiudi: () => void;
};

export function InterventiGuidati({documento, variante, locali, iniziale, costi, fonti, applica, chiudi}: Props) {
  const t = useT();
  const nomi = nomiAmbienti(locali);
  const stanze = locali.filter(eAmbienteInterno);
  const [id, setId] = useState(iniziale);
  const stanza = stanze.find(l=>l.id===id) ?? stanze[0];
  const [scelta, scegli] = useState("");
  const campione = PAVIMENTI_STANZA.find(p=>p.id===scelta);
  const studio = useMemo(()=>costi && documento.livelli.some(l=>l.proposte.some(p=>p.id===variante))
    ? studioVariante(documento,variante) : null,[documento,variante,costi]);
  const sospeso = studio && (studio.scalaIncerta || studio.sovrapposti.length || studio.bagniDaRivedere.length || studio.cucineDaRivedere.length);
  const modifica = !!campione && campione.descrizione !== stanza?.finiture?.pavimento;
  const avanti = (dest: "studio" | "computo") => {
    if (!costi || costi.blocco || modifica) return;
    chiudi();
    costi.continua(dest);
  };
  return <Dialog open onOpenChange={v=>{if(!v)chiudi();}}>
    <DialogContent className="max-h-[92dvh] w-[calc(100%-1rem)] max-w-xl overflow-auto rounded-2xl p-5">
      <DialogHeader className="text-left">
        <DialogTitle>{t("Interventi sul progetto")}</DialogTitle>
        <DialogDescription>{t("Le modifiche riguardano il progetto. La pianta di oggi rimane invariata.")}</DialogDescription>
      </DialogHeader>
      {stanza && <section className="space-y-3">
        <label className="block text-sm font-medium">{t("Dove vuoi cambiare il pavimento?")}
          <select value={stanza.id} className="mt-1 h-11 w-full rounded-md border bg-background px-2"
            onChange={e=>{setId(e.target.value); scegli("");}}>
            {stanze.map(l=><option key={l.id} value={l.id}>{nomi.get(l.id)} · {l.stimata ? "≈ " : ""}{l.mq.toLocaleString("it-IT",{maximumFractionDigits:2})} m²</option>)}
          </select>
        </label>
        {stanza.finiture?.pavimento && <p className="text-xs text-muted-foreground">{t("Finitura della stanza")} · {stanza.finiture.pavimento}</p>}
        <div className="grid max-h-[30dvh] grid-cols-2 gap-2 overflow-auto p-1 sm:grid-cols-3">
          {PAVIMENTI_STANZA.map(p=>{
            const foto = fotoCampioneFinitura(p,"pavimento");
            return <button key={p.id} type="button" aria-pressed={scelta===p.id}
              className="relative rounded-lg border p-1.5 text-left text-xs hover:border-primary aria-pressed:border-orange-200 dark:aria-pressed:border-orange-500/40 aria-pressed:bg-primary/5"
              onClick={()=>scegli(scelta===p.id ? "" : p.id)}>
              <span className="mb-1 block h-14 overflow-hidden rounded" style={{backgroundColor:p.colore}} aria-hidden="true">
                {foto && <ReferenceThumb photo={foto} alt=""/>}
              </span>
              {p.nome}
              {scelta===p.id && <Check className="absolute right-2 top-2 size-5 rounded-full bg-primary p-1 text-primary-foreground"/>}
            </button>;
          })}
        </div>
        {campione && <p className="text-sm" role="status">{campione.descrizione}</p>}
        {modifica && <p className="text-xs text-muted-foreground">{t("Questa scelta sostituisce la finitura della stanza. Ricontrolla i prezzi e le misure già confermate.")}</p>}
        <Button type="button" className="w-full" disabled={!modifica} onClick={()=>{
          if(campione) { applica(stanza,campione.descrizione); scegli(""); }
        }}>{campione && !modifica ? t("Finitura già presente") : t("Applica il pavimento al progetto")}</Button>
      </section>}
      {costi && studio && studio.righe.length>0 && <section className="space-y-2 border-t pt-3 text-sm">
        <p className="font-semibold">{t("Lavorazioni della variante")} · {studio.righe.length}</p>
        <p>{t("Da misurare")} · {studio.righe.filter(r=>r.quantita===null).length} · {t("Da quotare")} · {(fonti ? conPrezziProposti(studio.righe,fonti) : studio.righe).filter(r=>r.prezzo?.unita!==r.unita).length}</p>
        {!!sospeso && <p className="text-orange-800">{t("Verifica scala, contorni e spostamenti nello studio prima del computo.")}</p>}
        {costi.blocco && <p role="status">{t(costi.blocco)}</p>}
        {!modifica && <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={!!costi.blocco} onClick={()=>avanti("studio")}>{t("Salva e verifica i costi")} <ArrowRight/></Button>
          {!sospeso && <Button type="button" variant="outline" disabled={!!costi.blocco} onClick={()=>avanti("computo")}>{t("Salva e apri il computo")}</Button>}
        </div>}
      </section>}
      <Button type="button" variant="outline" onClick={chiudi}>{t("Torna alla pianta")}</Button>
    </DialogContent>
  </Dialog>;
}
