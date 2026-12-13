import { unitaCompatibili } from '@/lib/prezzario/confronto';
import { identitaVoceProgressiva, progressioneIniziale, statoConValore, type ProgressioneVoce } from './progressioneVoce';
import type { ProvenienzaPrezzo } from './provenienzaPrezzo';
interface RigaPrezzo {
 id:string;analisi_riga_id?:string|null;descrizione:string;quantita:number|null;unita_misura:string;prezzo_unitario:number|null;
 costo_materiali?:number|null;costo_manodopera?:number|null;progressione_dati?:ProgressioneVoce|null;provenienza_prezzo?:ProvenienzaPrezzo|null;
 listino_voce_id?:string|null;fonte?:string|null;
}
interface SceltaPrezzo {
 unita_misura:string;sourceUnit?:string|null;prezzo_unitario:number|null;
 progressione_dati?:ProgressioneVoce|null;provenienza_prezzo?:ProvenienzaPrezzo|null;listino_voce_id?:string|null;fonte?:string|null;
}
export type ErroreSostituzionePrezzo='selezione'|'assente'|'unita'|'prezzo';
/** An explicit price-source replacement, not a row insertion or an automatic material equivalence. */
export function sostituisciPrezzoDaListino<T extends RigaPrezzo>(voci:readonly T[],target:string,scelte:readonly SceltaPrezzo[]):{voci:T[];errore?:undefined}|{errore:ErroreSostituzionePrezzo;voci?:undefined}{
 if(scelte.length!==1)return{errore:'selezione'};
 const index=voci.findIndex(v=>identitaVoceProgressiva(v)===target);if(index<0)return{errore:'assente'};
 const current=voci[index],picked=scelte[0];
 const sourceUnit=picked.sourceUnit===undefined?(picked.provenienza_prezzo?.reference?.unit??picked.unita_misura):picked.sourceUnit;
 if(!unitaCompatibili(current.unita_misura,sourceUnit))return{errore:'unita'};
 if(picked.prezzo_unitario!==null&&(!Number.isFinite(picked.prezzo_unitario)||picked.prezzo_unitario<0))return{errore:'prezzo'};
 const snapshot=picked.provenienza_prezzo?structuredClone(picked.provenienza_prezzo):null;
 const sourceOpen=!statoConValore(picked.progressione_dati?.vendita)||(snapshot?.origin==='catalogue'&&snapshot.reference?.price===null&&!picked.progressione_dati);
 const price=sourceOpen?null:picked.prezzo_unitario;
 if(snapshot)snapshot.manualOverride=snapshot.manualOverride||!!(snapshot.reference&&price!==null&&price!==snapshot.reference.price);
 const progress=structuredClone(current.progressione_dati??progressioneIniziale({quantita:current.quantita,vendita:current.prezzo_unitario}));
 progress.vendita=price===null?{stato:'da_definire'}:structuredClone(picked.progressione_dati?.vendita??{stato:'confermato'});
 const replacement={...current,prezzo_unitario:price,progressione_dati:progress,provenienza_prezzo:snapshot,listino_voce_id:picked.listino_voce_id??null,fonte:picked.fonte??null};
 return{voci:voci.map((v,i)=>i===index?replacement:v)};
}
