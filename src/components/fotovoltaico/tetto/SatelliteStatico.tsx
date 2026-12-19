import {useSatelliteFv} from "./useSatelliteFv";
import type {PosizioneMappaFv} from "../../../../supabase/functions/_shared/fvMappa";
export function SatelliteStatico({centro,zoom}:{centro:PosizioneMappaFv;zoom:number}){
  const foto=useSatelliteFv(centro,zoom);
  return foto.url ? <img alt="Google Maps · Satellite statico" draggable={false} src={foto.url}
    className="pointer-events-none absolute left-1/2 top-1/2 max-w-none -translate-x-1/2 -translate-y-1/2"
    style={{width:640,height:440}}/> :
    <span role="status" className="absolute left-2 top-2 text-xs">{foto.errore || "Caricamento satellite…"}</span>;
}
