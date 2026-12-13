/** Simulazione reale della vista «Pianifica» sul laboratorio locale (GoTrue + PostgREST + PostgreSQL veri).
 * Ricalca quello che fa la lavagna: salva la giornata (persone, mezzi, nota, lavorazione, orari), la rilegge,
 * sposta un cantiere su un altro giorno (salva_giorni + rimozione), sposta la squadra fra due cantieri,
 * pubblica e ricontrolla; poi i permessi: sola lettura, operaio, altra azienda, bloccato, versione vecchia.
 * Giorni di prova lontani (marzo 2027), cancellati alla fine. Nessun invio esterno. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';

const v=loadNativeRuntime();assertNativeIsolation(v);
const C='d2000000-0000-4000-a000-000000000002',ORIGIN='http://127.0.0.1:8086';
const G1='2027-03-15',G2='2027-03-16',FONTE='2026-12-10';
const sessioni={};
async function rpc(chi,nome,corpo){
 sessioni[chi]??=await nativeSession(v,chi);
 const r=await fetch(`${ORIGIN}/__os360/rest/v1/rpc/${nome}`,{method:'POST',headers:{apikey:v.anonKey??'',Authorization:'Bearer '+sessioni[chi].access_token,'Content-Type':'application/json','x-azienda-scheda':C},body:JSON.stringify(corpo)});
 const testo=await r.text();let dati=null;try{dati=JSON.parse(testo);}catch{dati=testo;}
 return {status:r.status,dati};
}
const ok=r=>{assert.ok(r.status<300,`atteso successo, ricevuto ${r.status}: ${JSON.stringify(r.dati).slice(0,300)}`);return r.dati;};
const rifiutata=(r,cosa)=>assert.ok(r.status>=400,`${cosa}: doveva essere rifiutata, invece ${r.status} ${JSON.stringify(r.dati).slice(0,200)}`);
const pulisci=()=>nativeSql(v,`DELETE FROM public.programmazione_giornate WHERE company_id='${C}' AND giorno IN ('${G1}','${G2}');`);
const esiti=[];const caso=async(nome,f)=>{try{await f();esiti.push({nome,esito:'OK'});console.log('OK  ',nome);}catch(e){esiti.push({nome,esito:'KO',errore:String(e.message??e).slice(0,400)});console.log('KO  ',nome,'\n     ',String(e.message??e).slice(0,400));}};

pulisci();
try{
 // Risorse vere dalla giornata dimostrativa: persone, mezzi e commessa già valide per l'azienda.
 const fonte=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:FONTE}));
 assert.ok(fonte.esiste&&fonte.interventi.length>=2,'serve la giornata dimostrativa del 10/12 con due cantieri');
 const [a,b]=fonte.interventi;
 const persone=[...new Set(fonte.interventi.flatMap(i=>i.persone))];
 const mezzi=[...new Set(fonte.interventi.flatMap(i=>i.mezzi))];
 const A={...a,id:randomUUID(),persone,capoId:persone[0]??null,mezzi,note:'Portare il trabattello, citofonare Rossi',inizio:'07:30',fine:'16:30'};
 const B={...b,id:randomUUID(),persone:[],capoId:null,mezzi:[],note:null,inizio:null,fine:null};
 let versione=0;

 await caso('salva la giornata con persone, mezzi, nota e orari',async()=>{
  versione=ok(await rpc('admin','programmazione_salva',{p_company_id:C,p_giorno:G1,p_interventi:[A,B],p_versione:0,p_completa:true}));
  assert.ok(Number.isInteger(versione)&&versione>0,'versione nuova');
 });
 await caso('la rilettura restituisce esattamente ciò che la lavagna ha scritto',async()=>{
  const g=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G1}));
  const x=g.interventi.find(i=>i.id===A.id);assert.ok(x,'cantiere A presente');
  assert.deepEqual([...x.persone].sort(),[...persone].sort());assert.deepEqual([...x.mezzi].sort(),[...mezzi].sort());
  assert.equal(x.note,A.note);assert.equal(x.inizio?.slice(0,5),'07:30');assert.equal(x.fine?.slice(0,5),'16:30');assert.equal(x.capoId,A.capoId);
  assert.equal(g.stato,'bozza');assert.equal(g.versione,versione);
 });
 await caso('sposta tutta la squadra da un cantiere all\'altro (capo compreso)',async()=>{
  const A2={...A,persone:[],capoId:null},B2={...B,persone,capoId:A.capoId};
  versione=ok(await rpc('admin','programmazione_salva',{p_company_id:C,p_giorno:G1,p_interventi:[A2,B2],p_versione:versione,p_completa:true}));
  const g=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G1}));
  assert.deepEqual(g.interventi.find(i=>i.id===A.id).persone,[]);assert.deepEqual([...g.interventi.find(i=>i.id===B.id).persone].sort(),[...persone].sort());
  assert.equal(g.interventi.find(i=>i.id===B.id).capoId,A.capoId);
  // e indietro, per i casi successivi
  versione=ok(await rpc('admin','programmazione_salva',{p_company_id:C,p_giorno:G1,p_interventi:[A,B],p_versione:versione,p_completa:true}));
 });
 await caso('una versione vecchia viene rifiutata (due persone sulla stessa giornata)',async()=>{
  rifiutata(await rpc('staff','programmazione_salva',{p_company_id:C,p_giorno:G1,p_interventi:[A],p_versione:versione-1,p_completa:true}),'salvataggio con versione superata');
  const g=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G1}));assert.equal(g.interventi.length,2,'nessuna perdita di dati');
 });
 await caso('sposta il cantiere A su un altro giorno: arriva là intero e lascia questo',async()=>{
  const verifica=ok(await rpc('admin','programmazione_verifica_giorni',{p_company_id:C,p_giornate:[{giorno:G2,interventi:[{...A,id:randomUUID()}]}]}));
  const esito=ok(await rpc('admin','programmazione_salva_giorni',{p_company_id:C,p_giornate:[{giorno:G2,interventi:[{...A,id:randomUUID()}]}],p_versioni:verifica.versioni,p_richiesta:randomUUID()}));
  assert.ok(esito.versioni);
  versione=ok(await rpc('admin','programmazione_salva',{p_company_id:C,p_giorno:G1,p_interventi:[B],p_versione:versione,p_completa:true}));
  const g1=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G1})),g2=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G2}));
  assert.equal(g1.interventi.length,1);assert.equal(g2.interventi.length,1);
  const spostato=g2.interventi[0];assert.equal(spostato.orderId,A.orderId);assert.equal(spostato.note,A.note);assert.deepEqual([...spostato.persone].sort(),[...persone].sort());assert.deepEqual([...spostato.mezzi].sort(),[...mezzi].sort());
 });
 await caso('ripetere lo stesso spostamento (rete interrotta) con la stessa richiesta non duplica',async()=>{
  const g2=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G2}));
  const giornate=[{giorno:G2,interventi:g2.interventi.map(i=>({...i,note:'Seconda nota'}))}];
  const verifica=ok(await rpc('admin','programmazione_verifica_giorni',{p_company_id:C,p_giornate:giornate}));const richiesta=randomUUID();
  ok(await rpc('admin','programmazione_salva_giorni',{p_company_id:C,p_giornate:giornate,p_versioni:verifica.versioni,p_richiesta:richiesta}));
  const ripetuta=await rpc('admin','programmazione_salva_giorni',{p_company_id:C,p_giornate:giornate,p_versioni:verifica.versioni,p_richiesta:richiesta});
  assert.ok(ripetuta.status<300,'la ripetizione identica è idempotente: '+JSON.stringify(ripetuta.dati).slice(0,200));
  const dopo=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G2}));assert.equal(dopo.interventi.length,1);assert.equal(dopo.interventi[0].note,'Seconda nota');
 });
 await caso('pubblica il giorno e lo segna come pubblicato',async()=>{
  const r=ok(await rpc('admin','programmazione_pubblica',{p_company_id:C,p_giorno:G2,p_versione:ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G2})).versione}));
  assert.ok(r&&typeof r==='object','esito della pubblicazione');
  const g=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G2}));assert.equal(g.stato,'pubblicata');assert.equal(g.modificata_dopo,false);
 });
 await caso('una modifica dopo la pubblicazione la segna «modificata dopo»',async()=>{
  const g=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G2}));
  ok(await rpc('admin','programmazione_salva',{p_company_id:C,p_giorno:G2,p_interventi:g.interventi.map(i=>({...i,inizio:'08:00'})),p_versione:g.versione,p_completa:true}));
  const d=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G2}));assert.equal(d.modificata_dopo,true);
 });
 for(const [chi,descr] of [['readonly','sola lettura'],['operaio','operaio'],['other_tenant','utente di un\'altra azienda'],['blocked','utente bloccato']]){
  await caso(`${descr}: non può salvare né spostare né pubblicare`,async()=>{
   const g=(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G1})).dati;
   rifiutata(await rpc(chi,'programmazione_salva',{p_company_id:C,p_giorno:G1,p_interventi:[],p_versione:g.versione,p_completa:true}),`${descr} salva`);
   rifiutata(await rpc(chi,'programmazione_salva_giorni',{p_company_id:C,p_giornate:[{giorno:G1,interventi:[]}],p_versioni:{[G1]:g.versione},p_richiesta:randomUUID()}),`${descr} sposta`);
   rifiutata(await rpc(chi,'programmazione_pubblica',{p_company_id:C,p_giorno:G1,p_versione:g.versione}),`${descr} pubblica`);
   const dopo=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G1}));assert.equal(dopo.interventi.length,1,'giornata intatta');
  });
 }
 await caso('sola lettura e altra azienda: la lettura segue i permessi',async()=>{
  const ro=await rpc('readonly','programmazione_leggi',{p_company_id:C,p_giorno:G1});
  const altra=await rpc('other_tenant','programmazione_leggi',{p_company_id:C,p_giorno:G1});
  rifiutata(altra,'altra azienda legge');
  esiti.push({nome:'nota: lettura dal profilo sola lettura',esito:ro.status<300?'consentita':'rifiutata ('+ro.status+')'});
 });
 await caso('una persona o un mezzo di un\'altra azienda non entra nella giornata',async()=>{
  const g=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G1}));
  const estraneo='e0000000-0000-4000-a000-0000000000ff';
  // Il database tiene solo persone, mezzi e subappaltatori dell'azienda: l'estraneo viene scartato, il resto resta.
  ok(await rpc('admin','programmazione_salva',{p_company_id:C,p_giorno:G1,p_interventi:g.interventi.map(i=>({...i,persone:[...i.persone,estraneo],mezzi:[...i.mezzi,estraneo]})),p_versione:g.versione,p_completa:true}));
  const d=ok(await rpc('admin','programmazione_leggi',{p_company_id:C,p_giorno:G1}));
  assert.ok(d.interventi.every(i=>!i.persone.includes(estraneo)&&!i.mezzi.includes(estraneo)),'estraneo scartato');
  assert.deepEqual(d.interventi.map(i=>i.persone.length),g.interventi.map(i=>i.persone.length),'le persone vere restano');
 });
}finally{
 pulisci();
 const rimaste=nativeSql(v,`SELECT count(*) FROM public.programmazione_giornate WHERE company_id='${C}' AND giorno IN ('${G1}','${G2}');`).trim();
 console.log('giorni di prova rimasti:',rimaste);
 writeFileSync('work/operations-os360/pianifica-simulazione.json',JSON.stringify({giorni:[G1,G2],esiti},null,2));
 const ko=esiti.filter(e=>e.esito==='KO');console.log(ko.length?`${ko.length} KO su ${esiti.length}`:`TUTTO OK (${esiti.length} casi)`);
 if(ko.length)process.exitCode=1;
}
