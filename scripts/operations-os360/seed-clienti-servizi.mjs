/** Contratti di servizio sintetici, solo per il laboratorio nativo isolato. Rilanciabile. */
import {loadNativeRuntime,assertNativeIsolation,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const id=(t,n)=>`d2000000-0000-4000-${t}-${String(n).padStart(12,'0')}`;
const L=n=>id('c100',n),K=n=>id('c200',n),C=n=>id('c300',n);
// Altri clienti, per vedere il registro pieno: [nome, servizio, importo, primo mese, incassati da luglio a dicembre]
const altri=[['Gallo Ristrutturazioni prova',1,800,7,[800,800,800,800,800,800]],['Conti Infissi prova',1,650,7,[650,650,650,650,650,0]],
['Edil Marino prova',2,400,8,[null,400,400,0,0,0]],['Greco Fotovoltaico prova',1,950,9,[null,null,950,950,950,950]],
['Ferri Bagni prova',2,350,7,[350,350,350,350,150,0]],['Costa Coperture prova',1,700,11,[null,null,null,null,700,null]]];
const extra=altri.map(([nome,linea,importo,da,mesi],i)=>{const k=K(20+i),c=C(20+i),q=nome.replaceAll("'","''");
const righe=mesi.flatMap((x,j)=>x===null?[]:[`('${c}','2026-${String(j+7).padStart(2,'0')}-01',${importo},${x},${x>0?`'2026-${String(j+7).padStart(2,'0')}-12'`:'NULL'},'${x>=importo?'incassato':x>0?'parziale':'dovuto'}')`]);
return `INSERT INTO public.marketing_contacts(id,company_id,first_name,company_name,source_channel) VALUES('${k}','${process.argv[2]}','${q}','${q}','cliente_servizio') ON CONFLICT(id) DO NOTHING;
INSERT INTO public.aedix_service_clients(id,product_line_id,contact_id,cliente_nome,billing_model,importo,ricorrenza,stato,data_inizio) VALUES('${c}','${L(linea)}','${k}','${q}','retainer_fisso',${importo},'mensile','attivo','2026-${String(da).padStart(2,'0')}-01');
INSERT INTO public.aedix_service_billings(service_client_id,periodo,importo_dovuto,importo_incassato,data_incasso,stato) VALUES ${righe.join(',')};`}).join('\n');
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='20s';
INSERT INTO public.aedix_product_lines(id,slug,nome,categoria,colore,ordine) VALUES
('${L(1)}','prova-marketing','Marketing Edile (prova)','agenzia','#2563eb',901),('${L(2)}','prova-vendita','Vendita Edile (prova)','consulenza','#f97316',902) ON CONFLICT(id) DO NOTHING;
INSERT INTO public.marketing_contacts(id,company_id,first_name,company_name,source_channel)
SELECT x.id::uuid,c.id,x.n,x.n,'cliente_servizio' FROM (SELECT id FROM public.companies WHERE id='${process.argv[2]}') c,
(VALUES('${K(1)}','Rossi Costruzioni prova'),('${K(2)}','Bianchi Serramenti prova'),('${K(3)}','Verdi Impianti prova'),('${K(4)}','Neri Tetti prova')) x(id,n) ON CONFLICT(id) DO NOTHING;
DELETE FROM public.aedix_service_billings WHERE service_client_id::text LIKE 'd2000000-0000-4000-c300-%';
DELETE FROM public.aedix_service_clients WHERE id::text LIKE 'd2000000-0000-4000-c300-%';
INSERT INTO public.aedix_service_clients(id,product_line_id,contact_id,cliente_nome,billing_model,importo,ricorrenza,stato,data_inizio,commerciale,provvigione_scaglioni) VALUES
('${C(1)}','${L(1)}','${K(1)}','Rossi Costruzioni prova','retainer_fisso',500,'mensile','attivo','2026-09-01','Anna',NULL),
('${C(2)}','${L(2)}','${K(1)}','Rossi Costruzioni prova','retainer_fisso',1200,'annuale','attivo','2026-10-10','Anna',NULL),
('${C(3)}','${L(1)}','${K(2)}','Bianchi Serramenti prova','provvigione',1500,'mensile','attivo','2026-10-01',NULL,'[{"da":0,"a":50000,"pct":3},{"da":50000,"a":null,"pct":2.5}]'),
('${C(4)}','${L(2)}','${K(3)}','Verdi Impianti prova','una_tantum',3000,'una_tantum','pausa','2026-11-01',NULL,NULL),
('${C(5)}','${L(2)}','${K(4)}','Neri Tetti prova','retainer_fisso',300,'mensile','cessato','2026-01-01',NULL,NULL);
INSERT INTO public.aedix_service_billings(service_client_id,periodo,importo_dovuto,importo_incassato,data_incasso,stato) VALUES
('${C(1)}','2026-10-01',500,500,'2026-12-05','incassato'),('${C(1)}','2026-11-01',500,200,'2026-11-20','parziale'),('${C(1)}','2026-12-01',500,0,NULL,'dovuto'),
('${C(2)}','2026-10-01',1200,1200,'2026-10-30','incassato'),('${C(5)}','2026-02-01',300,300,'2026-02-10','incassato');
${extra}
COMMIT;`);
console.log('Contratti di prova pronti');
