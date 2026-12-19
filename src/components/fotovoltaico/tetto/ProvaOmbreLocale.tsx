import {pianoDaMappaFv} from "./mappaGeometria";
import {disponiModuliAutomaticamente} from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
const origine={lat:45.4863,lng:9.2045};
const indirizzo="Piazza Duca d’Aosta 1, Milano";
const base=pianoDaMappaFv({versione:1,origine,ricerca:{indirizzo,posizione:origine},distanzaOstacoli:.3,falde:[{id:"sud",nome:"Sud",punti:[{x:-6,y:-4},{x:6,y:-4},{x:6,y:4},{x:-6,y:4}],azimut:180,inclinazione:5,inclinazioneStimata:true}]},{corto:1.13,lungo:1.75,stimato:false});
const pts=base.falde[0].punti;
base.ostacoli=[{id:"camino",tipo:"impianto",x:Math.min(...pts.map(p=>p.x))+5.4,y:Math.min(...pts.map(p=>p.y))+3.3,w:1.2,h:1.2}];
const piano=disponiModuliAutomaticamente(base,24,false,"sud");
export const posaMilano=piano;
