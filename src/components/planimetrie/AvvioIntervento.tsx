import { ReferenceThumb } from "@/components/render/ReferenceThumb";
import { fotoCampioneFinitura } from "@/lib/planimetrie/campioniFoto";
import { useState } from "react";
import { Bath, Building2, CookingPot, Grid2X2, House, PanelsTopLeft, PencilRuler, Ruler, Trees } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { StanzaGuidata } from "./editor/StanzaGuidata";
import { PAVIMENTI_STANZA } from "../../../shared/planimetrie/finiture";
import { avvioStanza } from "@/lib/planimetrie/avvioStanza";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import type { ModoNuovaPianta } from "@/lib/planimetrie/render/percorsi";

export const interventi = [
  ["casa","Casa completa",House,"documento","Importa la pianta di ogni piano. Controlla la scala prima di modificare i locali."],
  ["bagno","Bagno",Bath,"sopralluogo","Misura i lati interni e annota porta, finestra, sanitari e scarichi."],
  ["cucina","Cucina",CookingPot,"sopralluogo","Rileva pareti, aperture e posizione degli attacchi."],
  ["serramenti","Serramenti",PanelsTopLeft,"sopralluogo","Raccogli larghezza, altezza e davanzale di ogni apertura."],
  ["pavimenti","Pavimenti e rivestimenti",Grid2X2,"documento","Parti da una stanza o importa la pianta per lavorare su più ambienti."],
  ["nuova","Nuova costruzione",Building2,"disegno","Disegna la geometria. Dopo il salvataggio configura la nuova costruzione nella scheda della pianta."],
  ["esterni","Esterni",Trees,"documento","Importa il perimetro del lotto e delimita le aree esterne nell’editor."],
  ["libero","Progetto libero",PencilRuler,"disegno","Parti dal disegno oppure scegli come inserire le misure."],
] as const satisfies readonly (readonly [string,string,typeof Bath,ModoNuovaPianta,string])[];
export type Intervento = typeof interventi[number];

export function AvvioIntervento({scelta,cambia,apri}:{
  scelta?: Intervento;
  cambia:(id:string)=>void;
  apri:(doc:Planimetria)=>void;
}) {
  const t=useT();
  const [misure,mostra]=useState(false);
  const [campioni,seleziona]=useState<string[]>([]);
  const [sfrido,imposta]=useState("10");
  const [errore,segnala]=useState("");
  const id=scelta?.[0];
  const stanza=id==="bagno" || id==="cucina" || id==="pavimenti";
  const valore=/^\d{1,3}([.,]\d{1,2})?$/.test(sfrido.trim())?Number(sfrido.replace(",",".")):NaN;
  const valido=!campioni.length || (valore>=0 && valore<=100);
  return <section aria-label={t("Tipo di intervento")} className="space-y-3">
    <h2 className="text-base font-semibold">{t("Che lavoro è?")} <span className="text-sm font-normal text-muted-foreground">{t("Facoltativo")}</span></h2>
    <div className="flex flex-wrap gap-2">
      {interventi.map(([chiave,nome,Icona])=><button type="button" key={chiave} aria-pressed={chiave===id}
        onClick={()=>cambia(chiave)}
        className="flex h-9 items-center gap-2 rounded-lg border bg-card px-3 text-sm font-medium hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-orange-200 dark:aria-pressed:border-orange-500/40 aria-pressed:bg-primary/5">
        <Icona aria-hidden="true" className="size-4 text-primary"/>{t(nome)}
      </button>)}
    </div>
    {scelta && <div className="space-y-3 rounded-xl border bg-muted/30 p-4">
      <p className="text-sm">{t(scelta[4])}</p>
      {stanza && <>
        <details open={id==="pavimenti"}>
          <summary className="cursor-pointer text-sm font-medium">{t("Confronta fino a tre pavimenti")} · {campioni.length}/3</summary>
          <p className="my-2 text-xs text-muted-foreground">{t("Solo per la stanza da misure. Ogni scelta crea una variante modificabile. I prezzi si inseriscono nello studio.")}</p>
          <div className="grid max-h-44 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-3">
            {PAVIMENTI_STANZA.map(c=>{
              const foto=fotoCampioneFinitura(c,"pavimento");
              return <label key={c.id} className="flex cursor-pointer items-center gap-2 rounded-md bg-background p-2 text-sm">
              <input type="checkbox" checked={campioni.includes(c.id)} disabled={campioni.length>=3&&!campioni.includes(c.id)}
                onChange={e=>seleziona(e.target.checked?[...campioni,c.id]:campioni.filter(v=>v!==c.id))}/>
              <span className="size-10 shrink-0 overflow-hidden rounded border" style={{backgroundColor:c.colore}}>{foto && <ReferenceThumb photo={foto} alt=""/>}</span>{t(c.nome)}
            </label>})}
          </div>
          {campioni.length>0 && <label className="mt-2 flex items-center gap-2 text-sm">{t("Sfrido sulla fornitura (%)")}
            <input className="w-20 rounded border bg-background p-2" value={sfrido} inputMode="decimal" aria-invalid={!valido} onChange={e=>imposta(e.target.value)}/>
          </label>}
        </details>
        {!valido && <p role="alert">{t("Inserisci uno sfrido da 0 a 100%.")}</p>}
        <Button disabled={!valido} onClick={()=>mostra(true)}><Ruler/>{t("Parti da due misure")}</Button>
      </>}
    </div>}
    {misure && <StanzaGuidata prima tipoIniziale={id==="bagno"||id==="cucina"?id:"altro"} errore={errore}
      chiudi={()=>{mostra(false);segnala("");}} aggiungi={(x,y,nome,tipo)=>{
        try { apri(avvioStanza(x,y,nome,tipo,campioni,valore)); }
        catch(e){segnala(t(e instanceof Error?e.message:"Controlla le misure."));}
      }}/>}
  </section>;
}
