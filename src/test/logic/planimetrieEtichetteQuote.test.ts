import { expect, it } from 'vitest';
import { nuovaPlanimetria } from '../../../shared/planimetrie/modello';
import { vistaDaPlanimetria } from '@/lib/planimetrie/esporta/adattatore';
import { costruisciScena, larghezzaTesto, type Testo } from '@/lib/planimetrie/esporta/scena';

it('le etichette della stanza evitano una quota manuale anche senza arredi e senza cambiare geometria',()=>{
 const d=nuovaPlanimetria(),stato=d.livelli[0].fatto;
 stato.locali=[{id:'locale',nome:'Locale',destinazione:'studio',altezza:270,origine:'rilevata',contorno:[{x:0,y:0},{x:600,y:0},{x:600,y:600},{x:0,y:600}]}];
 const prima=vistaDaPlanimetria(d,{modo:'fatto'}),opzioni={scala:100,quoteAutomatiche:false,etichetteCompatte:true},t=costruisciScena(prima,opzioni).primitive.find(p=>p.tipo==='testo'&&p.testo==='Locale') as Testo;
 // Il testo della quota verrà stampato esattamente nella posizione iniziale del nome.
 const y=t.posizione.y+19;
 const vista={...prima,quote:[{id:'quota',p1:{x:t.posizione.x-50,y},p2:{x:t.posizione.x+50,y},scostamento:0,testo:'100',origine:'rilevata' as const}]},snapshot=structuredClone(vista);
 const scena=costruisciScena(vista,opzioni),nome=scena.primitive.find(p=>p.tipo==='testo'&&p.testo==='Locale') as Testo,quota=scena.primitive.find(p=>p.tipo==='testo'&&p.layer==='QUOTE') as Testo;
 expect(quota.posizione).toEqual(t.posizione);
 const dx=Math.abs(nome.posizione.x-quota.posizione.x),dy=Math.abs(nome.posizione.y-quota.posizione.y),minX=(larghezzaTesto(nome.testo,nome.altezzaMm*10)+larghezzaTesto(quota.testo,quota.altezzaMm*10))/2,minY=(nome.altezzaMm+quota.altezzaMm)*7;
 expect(dx>minX||dy>minY).toBe(true);expect(vista).toEqual(snapshot);expect(nome.posizione).not.toEqual(t.posizione);
});
