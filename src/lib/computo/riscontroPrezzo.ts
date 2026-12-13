import type {QuoteChatReference} from '../../../supabase/functions/_shared/quoteConversation';
import type {VoceEditor} from './editorNativo';
import {problemiAbbinamento} from './abbinaPrezzi';

/** Solo caratteristiche letterali della fonte: nessuna sintesi tecnica inventata. */
export function caratteristichePrezzo(description:string){
 const facts:string[]=[];
 const ip=/\bIP\s*(\d{2,3}(?:\s*\/\s*\d{2})?)/i.exec(description);if(ip)facts.push(`IP ${ip[1]}`);
 const diameter=/\bdiam(?:etro)?\.?(?:\s+esterno)?\s*(?:di\s*)?mm\s*(\d+(?:[.,]\d+)?)/i.exec(description);
 const diameterSuffix=/\bdiam(?:etro)?\.?(?:\s+esterno)?\s*(?:di\s*)?(\d+(?:[.,]\d+)?)\s*(mm|cm)\b/i.exec(description);
 if(diameter)facts.push(`Diametro ${diameter[1]} mm`);else if(diameterSuffix)facts.push(`Diametro ${diameterSuffix[1]} ${diameterSuffix[2]}`);
 const modules=/\b(\d+)\s*mod(?:uli|\.)?/i.exec(description);if(modules)facts.push(`${modules[1]} moduli`);
 const dim=/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)(?:\s*[x×]\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm)\b/i.exec(description);
 const pref=/\b(mm|cm)\s+(\d+)\s*[x×]\s*(\d+)(?:\s*[x×]\s*(\d+))?/i.exec(description);
 if(dim)facts.push(`${[dim[1],dim[2],dim[3]].filter(Boolean).join(' × ')} ${dim[4]}`);
 else if(pref)facts.push(`${[pref[2],pref[3],pref[4]].filter(Boolean).join(' × ')} ${pref[1]}`);
 if(/sotto\s*traccia/i.test(description))facts.push('Sottotraccia');else if(/a incasso|da incasso/i.test(description))facts.push('A incasso');else if(/a vista|in vista/i.test(description))facts.push('A vista');else if(/(?:posa|fissare|montaggio|installazione) (?:a|al) (?:parete|muro)|da parete|fissat[aoie].{0,6}(?:a parete|al muro)/i.test(description))facts.push('A parete');
 if(/fornitura|fornit[aoie]\b/i.test(description)&&/posa|post[aoie]\s+in\s+opera|installazion/i.test(description))facts.push('Fornitura e posa');
 if(/compres[aoe]?\s+(?:la\s+)?chiusura/i.test(description))facts.push('Chiusura tracce compresa');
 return facts;
}
export function titoloPropostaPrezzo(description:string){
 if(/^quadro elettrico/i.test(description))return 'Quadro elettrico';
 if(/^(?:scatola|cassetta) di derivazione/i.test(description))return description.match(/^(?:scatola|cassetta) di derivazione/i)![0];
 if(/^tubi flessibili/i.test(description))return /impianti elettrici/i.test(description)?'Tubo flessibile per impianti elettrici':'Tubo flessibile';
 if(/^esecuzione di tracce/i.test(description))return /tracce in muratura/i.test(description)?'Esecuzione di tracce in muratura':'Esecuzione di tracce';
 const title=description.split(/\.\s+(?=[A-ZÀ-Ú])|—/)[0].trim();return title.length>135?title.slice(0,132)+'…':title;
}
export function richiestaChiarimentoPrezzi(row:VoceEditor,refs:QuoteChatReference[]=[]){
 const candidates=refs.slice(0,3).map(r=>({codice:r.code,fonte:r.sourceName,prezzo:r.price,unita:r.unit,caratteristiche:caratteristichePrezzo(r.description),differenze:problemiAbbinamento(row,r).slice(0,3)}));
 const before=`Verifica questa lavorazione del computo senza modificarla: ${JSON.stringify({descrizione:row.descrizione.slice(0,650),descrizioneParziale:row.descrizione.length>650,capitolo:row.capitolo.slice(0,120),quantita:row.quantita,unita:row.unita,prezzoAttuale:row.prezzo})}. Usa la fonte già selezionata. Alcuni riscontri effettivamente letti nel listino (non equivalenze approvate): `;
 const after='. Spiega la differenza tra richiesta e alternative usando i dati presenti, senza richiedere quelli già noti. Fai una sola domanda tecnica prioritaria e indica il prossimo passo per completare la voce. Non scegliere implicitamente materiali, posa, dimensioni, unità o dotazioni. Non inventare codici o prezzi e non cambiare quantità né altre voci.';
 while(candidates.length&&(before+JSON.stringify(candidates)+after).length>3000)candidates.pop();
 return before+JSON.stringify(candidates)+after;
}
