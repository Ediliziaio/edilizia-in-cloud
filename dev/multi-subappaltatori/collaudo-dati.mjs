// Dati sintetici del collaudo: una commessa realistica (id 12) e una da 100 fasi con 1.000 ditte (id 13).
// Il listino è ridotto a una tabella: la funzione vera dei prezzi proposti si prova nei suoi test.
import { database, conAffidaRighe, id, company, user } from './database.mjs';
export async function databaseCollaudo() {
  const db = await database();
  await db.exec('reset role');
  await conAffidaRighe(db);
  const giorno = n => `current_date + ${n}`;
  await db.exec(`
    alter table order_work_phase_voci add column costo_manodopera numeric;
    alter table subappaltatori_sicurezza add column company_id uuid, add column durc_scadenza date;
    create table listino_prova(ditta uuid, voce uuid, prezzo numeric, primary key(ditta,voce));
    create function public.affidamento_prezzi_proposti(p_order uuid,p_subappaltatore uuid,p_voci jsonb)
      returns table(voce_id uuid,tariffa_id uuid,prezzo numeric,origine text) language sql stable as $$
      select v.id,null::uuid,coalesce(l.prezzo,nullif(v.costo_manodopera,0)),case when l.prezzo is not null then 'listino_ditta' when coalesce(v.costo_manodopera,0)>0 then 'costo_aziendale' else 'manuale' end
      from jsonb_array_elements(p_voci) x join public.order_work_phase_voci v on v.id=(x->>'voce_id')::uuid and v.order_id=p_order
      left join public.listino_prova l on l.ditta=p_subappaltatore and l.voce=v.id$$;
    delete from subappaltatori where company_id='${company}';
    insert into orders values('${id(12)}','${company}',null),('${id(13)}','${company}',null);
    insert into subappaltatori(id,company_id,ragione_sociale) values
      ('${id(40)}','${company}','Intonaci Alfa srl'),('${id(41)}','${company}','Beta Finiture snc'),('${id(42)}','${company}','Edil Gamma srl'),
      ('${id(43)}','${company}','Consorzio Artigiani della Bassa Pianura Intonaci, Rasature e Cappotti Società Cooperativa a r.l.');
    insert into subappaltatori_sicurezza(id,campo_subappaltatore_id,company_id,durc_scadenza) values
      ('${id(50)}','${id(40)}','${company}',${giorno(75)}),('${id(51)}','${id(41)}','${company}',${giorno(-12)});
    insert into order_work_phase_voci(id,order_id,phase_id,descrizione,quantita,unita,importo,costo_materiali,costo_manodopera) values
      ('${id(100)}','${id(12)}','${id(70)}','Intonaco civile per interni a base calce, due mani',100,'m²',3600,3.5,24),
      ('${id(101)}','${id(12)}','${id(70)}','Rasatura armata con rete in fibra di vetro',240,'m²',4800,2,11.5),
      ('${id(102)}','${id(12)}','${id(71)}','Massetto di sottofondo sp. 6 cm',85,'m²',2125,7,9),
      ('${id(103)}','${id(12)}','${id(71)}','Impianto idrico-sanitario bagno, completo di collaudo',1,'a corpo',13500,2500,10000),
      ('${id(104)}','${id(12)}','${id(72)}','Assistenze murarie agli impianti',40,'h',1480,0,28),
      ('${id(105)}','${id(12)}','${id(72)}','Posa controtelai porte interne',7,'pz',980,0,0);
    insert into listino_prova values('${id(40)}','${id(100)}',22),('${id(40)}','${id(101)}',10.5),('${id(41)}','${id(100)}',25);
    insert into subappaltatori(id,company_id,ragione_sociale)
      select ('00000000-0000-4000-c000-'||lpad(n::text,12,'0'))::uuid,'${company}','Impresa n. '||lpad(n::text,4,'0') from generate_series(1,1000) n;
    insert into order_work_phase_voci(id,order_id,phase_id,descrizione,quantita,unita,importo,costo_materiali,costo_manodopera)
      select ('00000000-0000-4000-d000-'||lpad(n::text,12,'0'))::uuid,'${id(13)}',('00000000-0000-4000-e000-'||lpad(((n-1)/2+1)::text,12,'0'))::uuid,
        'Lavorazione '||n||' del computo esteso',50+n,'m²',(50+n)*30,2,20 from generate_series(1,200) n;
    grant select on all tables in schema public to authenticated; grant execute on all functions in schema public to authenticated;
    set test.uid='${user}';`);
  return db;
}
