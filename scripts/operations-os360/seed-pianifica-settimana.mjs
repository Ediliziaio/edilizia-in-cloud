/** Una settimana di cantiere realistica per provare «Pianifica» (14–18 dicembre 2026), solo nel laboratorio locale.
 * 15 persone (3 squadre interne, operai sciolti, tecnici, magazziniere), una malattia, 2 subappaltatori,
 * 4 mezzi e 3 attrezzature, 6 commesse con lavorazioni e periodi diversi, squadre assegnate alle commesse,
 * 3 sopralluoghi, 2 assistenze, 2 ordini ai fornitori (uno da ritirare in magazzino, uno in cantiere).
 * Tutto ha il prefisso «SIM» e id che iniziano per e5170000: `node … --pulisci` cancella ogni cosa.
 * Inserito a trigger spenti (session_replication_role=replica): nessuna automazione o notifica parte. */
import {readFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSql,nativeToken} from '../../dev/operations-os360-local/native-runtime.mjs';

const v=loadNativeRuntime();assertNativeIsolation(v);
const C='d2000000-0000-4000-a000-000000000002',ADMIN='d2000000-0000-4000-a000-000000000010';
const id=n=>`e5170000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const q=s=>s==null?'null':"'"+String(s).replaceAll("'","''")+"'";
const GIORNI=['2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-21'];

const pulisci=`BEGIN;SET LOCAL session_replication_role=replica;
DELETE FROM public.programmazione_giornate WHERE company_id='${C}' AND giorno IN (${GIORNI.map(q).join(',')});
DELETE FROM public.campo_rapportini WHERE id::text LIKE 'e5170000%';
DELETE FROM public.ai_whatsapp_numbers WHERE id::text LIKE 'e5170000%';
DELETE FROM public.purchase_orders WHERE id::text LIKE 'e5170000%';
DELETE FROM public.suppliers WHERE id::text LIKE 'e5170000%';
DELETE FROM public.warehouses WHERE id::text LIKE 'e5170000%';
DELETE FROM public.tickets WHERE id::text LIKE 'e5170000%';
DELETE FROM public.surveys WHERE id::text LIKE 'e5170000%';
DELETE FROM public.squadre_commesse WHERE id::text LIKE 'e5170000%' OR squadra_id::text LIKE 'e5170000%';
DELETE FROM public.squadre_componenti WHERE squadra_id::text LIKE 'e5170000%';
DELETE FROM public.order_work_phases WHERE id::text LIKE 'e5170000%';
DELETE FROM public.hr_assenze_eventi WHERE id::text LIKE 'e5170000%';
DELETE FROM public.mezzi WHERE id::text LIKE 'e5170000%';
DELETE FROM public.external_teams WHERE id::text LIKE 'e5170000%';
DELETE FROM public.orders WHERE id::text LIKE 'e5170000%';
DELETE FROM public.hr_profili WHERE id::text LIKE 'e5170000%';
-- Le persone aggiunte al volo dalla lavagna nelle prove (nome «SIM …»).
DELETE FROM public.hr_profili WHERE company_id='${C}' AND nome LIKE 'SIM %';
COMMIT;`;

// Le foto si tolgono dall'API dello storage: il database rifiuta le cancellazioni dirette.
async function eliminaFoto(){
 const nomi=nativeSql(v,`SELECT bucket_id||'|'||name FROM storage.objects WHERE (bucket_id='campo-rapportini' AND name LIKE '${C}/e5170000-%/sim/%') OR (bucket_id='campo-foto' AND name LIKE '${C}/sim-settimana/%');`).trim().split('\n').filter(Boolean);
 for(const bucket of ['campo-rapportini','campo-foto']){
  const prefixes=nomi.filter(x=>x.startsWith(bucket+'|')).map(x=>x.slice(bucket.length+1));
  if(!prefixes.length)continue;
  const r=await fetch(`http://127.0.0.1:8086/__os360/storage/v1/object/${bucket}`,{method:'DELETE',headers:{Authorization:'Bearer '+nativeToken(v,'service_role'),apikey:nativeToken(v,'service_role'),'Content-Type':'application/json'},body:JSON.stringify({prefixes})});
  if(!r.ok)console.log('Foto non tolte',bucket,r.status);
 }
}
if(process.argv.includes('--pulisci')){await eliminaFoto();nativeSql(v,pulisci);console.log('Settimana SIM cancellata.');process.exit(0);}

// Persone: [n, nome, cognome, mansione, in cantiere, colore]
const persone=[
 [101,'Marco','Rossi','Capo squadra muratori',true,'#EA580C'],[102,'Luca','Bianchi','Muratore',true,'#F97316'],[103,'Ahmed','Benali','Manovale',true,'#FB923C'],
 [104,'Paolo','Verdi','Capo squadra tetti',true,'#16A34A'],[105,'Ion','Popescu','Lattoniere',true,'#22C55E'],[106,'Davide','Greco','Carpentiere',true,'#4ADE80'],
 [107,'Sergio','Neri','Capo squadra cappotti',true,'#2563EB'],[108,'Andrei','Ionescu','Posatore cappotto',true,'#3B82F6'],[109,'Matteo','Galli','Pittore',true,'#60A5FA'],
 [110,'Fabio','Conti','Idraulico',true,'#9333EA'],[111,'Karim','Haddad','Elettricista',true,'#A855F7'],
 [112,'Laura','Ferri','Geometra',false,'#0EA5E9'],[113,'Giulia','Moretti','Ingegnere',false,'#06B6D4'],
 [114,'Giorgio','Fontana','Magazziniere',true,'#78716C'],[115,'Simone','Riva','Gruista',true,'#DC2626'],
];
const squadre=[[201,'SIM Squadra Rossi','#EA580C',[101,102,103],101],[202,'SIM Squadra Verdi (tetti)','#16A34A',[104,105,106],104],[203,'SIM Squadra Neri (cappotti)','#2563EB',[107,108,109],107]];
const esterni=[[211,'SIM Elettrica Brambilla','#8B5CF6'],[212,'SIM Idraulica Sala','#14B8A6']];
const mezzi=[[301,'Fiat Ducato','furgone','FG123SM'],[302,'Ford Transit','furgone','FT456SM'],[303,'Iveco con gru','autocarro','IV789SM'],[304,'Piattaforma aerea 16 m','sollevamento',null],
 [311,'Trabattello','attrezzatura',null],[312,'Betoniera 350 l','attrezzatura',null],[313,'Demolitore Hilti','attrezzatura',null]];
// Commesse: [n, codice, cliente, descrizione, indirizzo, lat, lng, dal, al, ora]
const commesse=[
 [401,'SIM-01','Famiglia Colombo','Ristrutturazione appartamento','Via Washington 70, Milano',45.4655,9.1530,'2026-12-10','2026-12-24','07:30'],
 [402,'SIM-02','Condominio Le Querce','Rifacimento tetto','Via Borgazzi 120, Monza',45.5698,9.2580,'2026-12-14','2026-12-17','07:00'],
 [403,'SIM-03','Condominio Aurora','Cappotto termico facciata nord','Viale Gramsci 300, Sesto San Giovanni',45.5370,9.2340,'2026-12-14','2026-12-31','07:30'],
 [404,'SIM-04','Sig.ra Bruni','Rifacimento bagno','Via Padova 45, Milano',45.4930,9.2200,'2026-12-16','2026-12-18','08:00'],
 [405,'SIM-05','Studio Ferretti','Posa serramenti','Via Gorki 12, Cinisello Balsamo',45.5580,9.2150,'2026-12-17','2026-12-17','08:00'],
 [406,'SIM-06','Villa Sormani','Facciata e decorazioni','Corso Archinti 8, Lodi',45.3140,9.5030,'2026-12-21','2027-01-15','07:30'],
];
const fasi=[[501,401,'Demolizioni','completata',100],[502,401,'Impianti elettrici','in_corso',40],[503,401,'Massetti','da_iniziare',0],[504,401,'Intonaci','da_iniziare',0],
 [511,402,'Rimozione coppi','in_corso',60],[512,402,'Guaina e isolamento','da_iniziare',0],[513,402,'Lattoneria','da_iniziare',0],
 [521,403,'Ponteggio','completata',100],[522,403,'Incollaggio pannelli','in_corso',25],[523,403,'Rasatura','da_iniziare',0],
 [531,404,'Smontaggio sanitari','da_iniziare',0],[532,404,'Impianto idraulico','da_iniziare',0],[533,404,'Piastrelle','da_iniziare',0]];
// Squadre sulle commesse: [n, squadra, commessa, dal, al]
const assegnate=[[601,201,401,'2026-12-14','2026-12-24'],[602,202,402,'2026-12-14','2026-12-17'],[603,202,404,'2026-12-18','2026-12-18'],[604,203,403,'2026-12-14','2026-12-31']];

const sql=[`BEGIN;SET LOCAL session_replication_role=replica;`];
for(const [n,nome,cognome,mansione,cantiere,colore] of persone)
 // Telefoni finti (prefisso 333 0000…) per i capisquadra e alcuni operai: niente parte davvero dal laboratorio.
 sql.push(`INSERT INTO public.hr_profili(id,company_id,nome,cognome,mansione,lavora_in_cantiere,colore_avatar,attivo,telefono) VALUES('${id(n)}','${C}',${q(nome)},${q(cognome)},${q(mansione)},${cantiere},${q(colore)},true,${[101,102,104,107,110,111,112].includes(n)?q('+39 333 0000'+String(n)):'null'});`);
for(const [n,nome,colore,comp,capo] of squadre){
 sql.push(`INSERT INTO public.external_teams(id,company_id,name,color,kind,is_active) VALUES('${id(n)}','${C}',${q(nome)},${q(colore)},'interna',true);`);
 for(const p of comp)sql.push(`INSERT INTO public.squadre_componenti(company_id,squadra_id,hr_profilo_id) VALUES('${C}','${id(n)}','${id(p)}');`);
 sql.push(`UPDATE public.external_teams SET responsabile_hr_profilo_id='${id(capo)}' WHERE id='${id(n)}';`);
}
for(const [n,nome,colore] of esterni)sql.push(`INSERT INTO public.external_teams(id,company_id,name,color,kind,is_active,phone) VALUES('${id(n)}','${C}',${q(nome)},${q(colore)},'esterna',true,'+39 02 0000000');`);
for(const [n,nome,tipo,targa] of mezzi)sql.push(`INSERT INTO public.mezzi(id,company_id,nome,tipo,targa,stato,possesso,gestione,codice) VALUES('${id(n)}','${C}',${q('SIM '+nome)},${q(tipo)},${q(targa)},'in_servizio','proprieta','singola',${q('SIM-M'+n)});`);
for(const [n,codice,cliente,descr,ind,lat,lng,dal,al,ora] of commesse)
 sql.push(`INSERT INTO public.orders(id,company_id,order_code,client_name,description,work_description,work_address,indirizzo_lavori,work_lat,work_lng,work_start_date,work_end_date,work_start_time,workflow_kind,status) VALUES('${id(n)}','${C}',${q(codice)},${q(cliente)},${q(descr)},${q(descr)},${q(ind)},${q(ind)},${lat},${lng},'${dal}','${al}','${ora}','commessa','in_corso');`);
for(const [n,ord,nome,stato,perc] of fasi)sql.push(`INSERT INTO public.order_work_phases(id,company_id,order_id,name,status,percentuale,position) VALUES('${id(n)}','${C}','${id(ord)}',${q(nome)},${q(stato)},${perc},${n%10});`);
for(const [n,sq,ord,dal,al] of assegnate)sql.push(`INSERT INTO public.squadre_commesse(id,company_id,squadra_id,order_id,dal,al) VALUES('${id(n)}','${C}','${id(sq)}','${id(ord)}','${dal}','${al}');`);
// Ahmed in malattia martedì e mercoledì.
sql.push(`INSERT INTO public.hr_assenze_eventi(id,company_id,hr_profilo_id,tipo,data_inizio,data_fine,note) VALUES('${id(701)}','${C}','${id(103)}','malattia','2026-12-15','2026-12-16','SIM');`);
// Sopralluoghi (tecnici) e assistenze.
const tpl=nativeSql(v,`SELECT id FROM public.survey_templates WHERE company_id='${C}' OR company_id IS NULL ORDER BY name LIMIT 1;`).trim();
for(const [n,codice,ind,citta,quando,lat,lng] of [[801,'SIM-SOP-1','Via Lodi 3','Milano','2026-12-15T09:00:00+01:00',45.45,9.20],[802,'SIM-SOP-2','Via Roma 10','Rho','2026-12-16T14:30:00+01:00',45.53,9.04],[803,'SIM-SOP-3','Piazza Vittoria 1','Lodi','2026-12-18T10:00:00+01:00',45.31,9.50]])
 sql.push(`INSERT INTO public.surveys(id,company_id,template_id,code,mode,status,tipo,address,city,latitude,longitude,scheduled_at,technician_id,created_by) VALUES('${id(n)}','${C}','${tpl}',${q(codice)},'express','draft','tecnico',${q(ind)},${q(citta)},${lat},${lng},'${quando}','${ADMIN}','${ADMIN}');`);
for(const [n,oggetto,ind,quando,ore] of [[851,'SIM Perdita sottolavello','Via Melzo 22, Milano','2026-12-15T08:00:00+01:00',2],[852,'SIM Caldaia in blocco','Via Novara 140, Milano','2026-12-17T13:30:00+01:00',3]])
 sql.push(`INSERT INTO public.tickets(id,company_id,subject,status,tipo,priorita,fonte,indirizzo_intervento,data_intervento_prevista,durata_ore) VALUES('${id(n)}','${C}',${q(oggetto)},'aperto','intervento','alta','ufficio',${q(ind)},'${quando}',${ore});`);
// Magazzino e ordini ai fornitori.
sql.push(`INSERT INTO public.suppliers(id,company_id,name) VALUES('${id(901)}','${C}','SIM Edil Forniture');`);
sql.push(`INSERT INTO public.warehouses(id,company_id,name,address) VALUES('${id(911)}','${C}','SIM Magazzino Sesto','Via Fiume 5, Sesto San Giovanni');`);
sql.push(`INSERT INTO public.purchase_orders(id,company_id,supplier_id,oda_number,status,expected_delivery_date,order_id,delivery_warehouse_id) VALUES('${id(921)}','${C}','${id(901)}','SIM-ODA-1','confermato','2026-12-15','${id(401)}','${id(911)}');`);
sql.push(`INSERT INTO public.purchase_orders(id,company_id,supplier_id,oda_number,status,expected_delivery_date,order_id,delivery_address) VALUES('${id(922)}','${C}','${id(901)}','SIM-ODA-2','inviato','2026-12-16','${id(403)}','Viale Gramsci 300, Sesto San Giovanni');`);
// Rapportini dei giorni scorsi, con foto (dal repository, solo per provare la scheda Dettagli).
const FOTO=['facades/Facciata-In-Arenaria-Beige.webp','facades/Dettaglio-Macro-Dellintonaco-Graffiato.webp','exterior/Gradini-Esterni-Rivestiti-Stesso-Materiale-BN.webp','facades/Facciata-Clinker-Rosso-Scuro.webp'];
// Come l'app di cantiere: contenitore campo-rapportini, percorso azienda/commessa/…
const percorsi=FOTO.map((f,n)=>`${C}/${id(n===3?403:401)}/sim/foto-${n+1}.webp`);
const arr=a=>`ARRAY[${a.map(x=>q('campo-rapportini/'+x)).join(',')}]::text[]`;
for(const [n,ord,data,ore,descr,perc,foto,stato] of [
 [951,401,'2026-12-10',8,'Demolizione tramezze cucina e bagno, carico macerie nel cassone. Trovato tubo del gas da spostare: avvisato il cliente.',8,[percorsi[0],percorsi[1]],'approvato'],
 [952,401,'2026-12-11',8,'Tracce per impianto elettrico in soggiorno e camere. Posate 12 scatole.',15,[percorsi[2]],'approvato'],
 [953,401,'2026-12-12',7.5,'Passaggio cavi zona notte, in attesa del materiale per il quadro.',22,[],'inviato'],
 [954,403,'2026-12-12',8,'Montato ponteggio lato nord, prima fila pannelli incollata.',20,[percorsi[3]],'inviato'],
])sql.push(`INSERT INTO public.campo_rapportini(id,company_id,order_id,user_id,role_type,data_lavoro,ore_lavorate,descrizione_lavori,percentuale_avanzamento,foto_urls,stato,approvato,source,meteo) VALUES('${id(n)}','${C}','${id(ord)}','${ADMIN}','employee','${data}',${ore},${q(descr)},${perc},${arr(foto)},'${stato}',${stato==='approvato'},'campo','soleggiato');`);
// Un numero WhatsApp Business di prova (senza credenziali vere): per provare «Invia» dal riepilogo.
sql.push(`INSERT INTO public.ai_whatsapp_numbers(id,company_id,numero,display_name,purpose,stato,phone_number_id,webhook_verified) VALUES('${id(990)}','${C}','+390200000000','SIM Ufficio cantieri','bot_operativo','active','sim-phone-number-id',true);`);
sql.push('COMMIT;');

await eliminaFoto();
nativeSql(v,pulisci);
nativeSql(v,sql.join('\n'));
for(const [n,f] of FOTO.entries()){
 const r=await fetch(`http://127.0.0.1:8086/__os360/storage/v1/object/campo-rapportini/${percorsi[n]}`,{method:'POST',headers:{Authorization:'Bearer '+nativeToken(v,'service_role'),apikey:nativeToken(v,'service_role'),'Content-Type':'image/webp','x-upsert':'true'},body:readFileSync('public/render-references/'+f)});
 if(!r.ok)console.log('Foto non caricata',f,r.status,(await r.text()).slice(0,120));
}
const conta=nativeSql(v,`SELECT (SELECT count(*) FROM public.hr_profili WHERE id::text LIKE 'e5170000%')||' persone, '||(SELECT count(*) FROM public.orders WHERE id::text LIKE 'e5170000%')||' commesse, '||(SELECT count(*) FROM public.mezzi WHERE id::text LIKE 'e5170000%')||' mezzi, '||(SELECT count(*) FROM public.surveys WHERE id::text LIKE 'e5170000%')||' sopralluoghi, '||(SELECT count(*) FROM public.tickets WHERE id::text LIKE 'e5170000%')||' assistenze';`).trim();
console.log('Settimana SIM pronta:',conta);
