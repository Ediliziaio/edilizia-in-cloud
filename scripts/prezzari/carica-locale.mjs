/**
 * Carica nel SOLO laboratorio locale, come bozze, i prezzari letti da `leggi-fonti.py`
 * e le tariffe di manodopera del Ministero. Rilanciabile: sostituisce solo le proprie righe.
 * Uso: node scripts/prezzari/carica-locale.mjs <cartella dei JSON>
 */
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {loadNativeRuntime,assertNativeIsolation,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const leggi=n=>JSON.parse(readFileSync(`${process.argv[2]}/${n}.json`,'utf8'));
const t=s=>s===null||s===undefined?'\\N':String(s).replaceAll('\\','\\\\').replaceAll('\t',' ').replaceAll('\n',' ').replaceAll('\r',' ');
const q=s=>`'${String(s).replaceAll("'","''")}'`;
const FONTI=[
 {n:'sisma',id:'d4000000-0000-4000-a000-000000000001',regione:'Centro Italia · Cratere sisma 2016',versione:'decreto 584/2026',nome:'Prezzario unico cratere sisma 2026',url:'https://sisma2016.gov.it/puc-2026/'},
 {n:'anas',id:'d4000000-0000-4000-a000-000000000002',regione:'ANAS · Strade',versione:'Rev. 1',nome:'Listino prezzi ANAS 2026 Rev. 1',url:'https://www.stradeanas.it/it/elenco-prezzi'},
 {n:'rfi',id:'d4000000-0000-4000-a000-000000000003',regione:'RFI · Ferrovie',versione:'2026',nome:'Tariffe RFI 2026',url:'https://www.rfi.it/it/fornitori-e-gare/regole-e-documentazione/tariffe-di-prestazioni-e-lavori.html'},
];
for(const f of FONTI){
 const voci=leggi(f.n),cap=new Map();
 for(const x of voci)if(!cap.has(x.cap))cap.set(x.cap,{id:randomUUID(),ordine:cap.size});
 const capitoli=[...cap].map(([nome,c])=>{const m=nome.match(/^(\S+) - (.+)$/);return[c.id,f.id,m?m[1]:nome,m?m[2]:nome,0,c.ordine].map(t).join('\t');});
 const righe=voci.map((x,i)=>[f.id,cap.get(x.cap).id,x.codice,x.descrizione,x.um,x.prezzo,x.man,i].map(t).join('\t'));
 nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='120s';
DELETE FROM public.prezzario_fonte WHERE id='${f.id}';
INSERT INTO public.prezzario_fonte(id,regione,anno,nome,stato,versione,url_fonte,note) VALUES('${f.id}',${q(f.regione)},2026,${q(f.nome)},'bozza',${q(f.versione)},${q(f.url)},'Licenza non indicata sul sito: chiedere conferma prima di pubblicare.');
COPY public.prezzario_capitolo(id,fonte_id,codice,titolo,livello,ordine) FROM STDIN;
${capitoli.join('\n')}
\\.
COPY public.prezzario_voce(fonte_id,capitolo_id,codice,descrizione,unita_misura,prezzo,incidenza_manodopera_pct,ordine) FROM STDIN;
${righe.join('\n')}
\\.
COMMIT;`);
 console.log(f.nome,voci.length,'voci in bozza');
}
// Province: il Ministero scrive il nome per esteso e a volte ne unisce più d'una.
const SIGLE={Abruzzo:{"L'AQUILA":'AQ',CHIETI:'CH',PESCARA:'PE',TERAMO:'TE'},Basilicata:{MATERA:'MT',POTENZA:'PZ'},Calabria:{COSENZA:'CS',CATANZARO:'CZ',CROTONE:'KR','REGGIO CALABRIA':'RC','VIBO VALENTIA':'VV'},Campania:{AVELLINO:'AV',BENEVENTO:'BN',CASERTA:'CE',NAPOLI:'NA',SALERNO:'SA'},'Emilia-Romagna':{BOLOGNA:'BO','FORLÌ-CESENA':'FC',FERRARA:'FE',MODENA:'MO',PIACENZA:'PC',PARMA:'PR',RAVENNA:'RA','REGGIO EMILIA':'RE',RIMINI:'RN'},'Friuli-Venezia Giulia':{GORIZIA:'GO',PORDENONE:'PN',TRIESTE:'TS',UDINE:'UD'},Lazio:{FROSINONE:'FR',LATINA:'LT',RIETI:'RI',ROMA:'RM',VITERBO:'VT'},Liguria:{GENOVA:'GE',IMPERIA:'IM','LA SPEZIA':'SP',SAVONA:'SV'},Lombardia:{BERGAMO:'BG',BRESCIA:'BS',COMO:'CO',CREMONA:'CR',LECCO:'LC','MILANO LODI MONZA-BRIANZA':'MI LO MB',MANTOVA:'MN',PAVIA:'PV',SONDRIO:'SO',VARESE:'VA'},Marche:{ANCONA:'AN','ASCOLI PICENO':'AP',FERMO:'FM',MACERATA:'MC','PESARO E URBINO':'PU'},Molise:{'CAMPOBASSO ISERNIA':'CB IS'},Piemonte:{ALESSANDRIA:'AL',ASTI:'AT',BIELLA:'BI',CUNEO:'CN',NOVARA:'NO',TORINO:'TO','VERBANO-CUSIO-OSSOLA':'VB',VERCELLI:'VC'},Puglia:{'BARI E BAT':'BA BT',BRINDISI:'BR',FOGGIA:'FG',LECCE:'LE',TARANTO:'TA'},Sardegna:{CAGLIARI:'CA',NUORO:'NU',ORISTANO:'OR',SASSARI:'SS'},Sicilia:{AGRIGENTO:'AG',CALTANISSETTA:'CL',CATANIA:'CT',ENNA:'EN',MESSINA:'ME',PALERMO:'PA',RAGUSA:'RG',SIRACUSA:'SR',TRAPANI:'TP'},Toscana:{AREZZO:'AR',FIRENZE:'FI',GROSSETO:'GR',LIVORNO:'LI',LUCCA:'LU','MASSA-CARRARA':'MS',PISA:'PI',PRATO:'PO',PISTOIA:'PT',SIENA:'SI'},'Trentino-Alto Adige':{BOLZANO:'BZ',TRENTO:'TN'},Umbria:{PERUGIA:'PG',TERNI:'TR'},"Valle d'Aosta":{AOSTA:'AO'},Veneto:{BELLUNO:'BL',PADOVA:'PD',ROVIGO:'RO',TREVISO:'TV',VENEZIA:'VE',VICENZA:'VI',VERONA:'VR'}};
const QUAL=['comune','qualificato','specializzato','quarto_livello'],FONTE='Ministero del Lavoro, D.D. 40 del 13/05/2026',righe=[];
for(const m of leggi('manodopera')){
 const trovate=Object.entries(SIGLE).filter(([,p])=>p[m.provincia]);
 if(trovate.length!==1)throw new Error('Provincia non riconosciuta: '+m.provincia);
 for(const s of trovate[0][1][m.provincia].split(' '))m.costi.forEach((c,i)=>righe.push(`(${q(trovate[0][0])},'${s}',2026,'${QUAL[i]}',${c},${q(FONTE)})`));
}
nativeSql(v,`BEGIN;DELETE FROM public.manodopera_tariffa WHERE fonte=${q(FONTE)};INSERT INTO public.manodopera_tariffa(regione,provincia,anno,qualifica,costo_orario,fonte) VALUES ${righe.join(',')};COMMIT;`);
console.log('Manodopera:',righe.length,'tariffe,',righe.length/4,'province');
