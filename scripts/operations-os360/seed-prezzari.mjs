/** Prezzari sintetici, solo per il laboratorio nativo isolato. Rilanciabile. I nomi sono verosimili, le voci e i prezzi inventati. */
import {loadNativeRuntime,assertNativeIsolation,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const q=(s)=>s===null?'NULL':`'${s.replaceAll("'","''")}'`;
const fonti=[];const f=(regione,anno,nome=`Prezzario ${regione} ${anno}`,stato='pubblicato',versione='prova')=>fonti.push([regione,anno,nome,stato,versione]);
for(const r of ['Abruzzo','Basilicata','Campania','Emilia-Romagna','Friuli-Venezia Giulia','Liguria','Lombardia','Marche','Molise','Piemonte','Puglia','Sardegna','Trentino — P.A. Trento','Trentino — P.A. Bolzano',"Valle d'Aosta"])f(r,2026);
f('Calabria',2025,'Prezzario Calabria 2025 – prorogato nel 2026');f('Sicilia',2024,'Prezzario Sicilia 2024 – prorogato al 2026');
f('Lazio',2023,'Tariffa Regione Lazio 2023');f('Umbria',2025,'Prezzario Umbria 2025 – corretto a settembre 2026');
for(const a of [2025,2024,2023])f('Lombardia',a);
for(const p of ['Arezzo','Firenze','Grosseto','Livorno','Lucca','Massa Carrara','Pisa','Pistoia','Prato','Siena'])f('Toscana',2026,`Prezzario Toscana 2026 – ${p}`,'pubblicato',`prova ${p}`);
f('Veneto',2026,'Prezzario Veneto 2026','bozza');f('Veneto',2024,'Prezzario Regione Veneto 2024','archiviato');f('Trento (Prov. Aut.)',2025,'Prezzario Trento (Prov. Aut.) 2025','archiviato');
const id=i=>`d3000000-0000-4000-a000-${String(i+1).padStart(12,'0')}`;
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DELETE FROM public.prezzario_fonte WHERE id::text LIKE 'd3000000-0000-4000-a000-%';
INSERT INTO public.prezzario_fonte(id,regione,anno,nome,stato,versione,url_fonte) VALUES ${fonti.map(([r,a,n,s,ver],i)=>`('${id(i)}',${q(r)},${a},${q(n)},'${s}',${q(ver)},'https://example.com/prezzario')`).join(',')};
INSERT INTO public.prezzario_voce(fonte_id,codice,descrizione,unita_misura,prezzo,ordine)
SELECT f.id,'PROVA.'||lpad(g::text,4,'0'),(ARRAY['Scavo di sbancamento con mezzi meccanici','Demolizione di tramezzi in laterizio','Intonaco civile per interni','Posa di pavimento in gres','Tinteggiatura con idropittura lavabile'])[1+g%5]||' – voce di prova '||g,(ARRAY['mc','mq','mq','mq','mq'])[1+g%5],round((5+(g*7)%90+0.45)::numeric,2),g
FROM public.prezzario_fonte f CROSS JOIN generate_series(1,130) g WHERE f.id::text LIKE 'd3000000-0000-4000-a000-%';
COMMIT;`);
console.log(`${fonti.length} prezzari di prova pronti`);
