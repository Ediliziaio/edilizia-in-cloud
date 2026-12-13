import { testoRicerca } from '@/lib/conversazioni/aziendali';
export function RicercaEvidenziata({testo,query}:{testo:string;query:string}) {
 const q=testoRicerca(query);if(!q)return <>{testo}</>;
 const parts=[];let cursor=0;
 // Do not trim source text: positions must correspond to the displayed string.
 const source=testo.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it');let index=source.indexOf(q);
 while(index>=0){parts.push(testo.slice(cursor,index));parts.push(<mark key={index} className="rounded bg-amber-100 px-0.5 text-inherit">{testo.slice(index,index+q.length)}</mark>);cursor=index+q.length;index=source.indexOf(q,cursor);}
 parts.push(testo.slice(cursor));return <>{parts}</>;
}
