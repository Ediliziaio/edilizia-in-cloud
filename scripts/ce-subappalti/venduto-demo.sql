-- Riparto del contratto cliente per il solo laboratorio senza rete CE22.
-- Dati sintetici espliciti. Nessun movimento di cassa, SAL o costo aggiuntivo.
do $$
declare
 a uuid:='d2000000-0000-4000-a000-000000000002';
 o uuid; v uuid; d uuid; r record; n int:=0; s numeric:=0;
begin
 if current_database() !~ '^ce22_[a-f0-9]{10}$' then raise exception 'Solo clone CE22'; end if;
 select ord.id into strict o from orders ord join companies c on c.id=ord.company_id
 where c.id=a and c.email='ce22@example.invalid' and ord.description='Ristrutturazione completa · CE22';
 if exists(select from order_work_phase_voci where order_id=o) then raise exception 'Voci già presenti'; end if;
 for r in select x.*,p.id fase,c.id contratto,c.importo_contrattuale costo,c.subappaltatore_id scheda
 from (values ('Demolizioni',100,'m²',7000),('Elettrico',200,'h',13500),('Idraulico',1,'quota',16000),
 ('Cartongesso',100,'m²',5500),('Finiture',200,'m²',12000),('Posa',1000,'m²',31000)) x(nome,q,um,ricavo)
 join order_work_phases p on p.order_id=o and p.name=x.nome
 join contratti_subappalto c on c.order_id=o and c.numero_contratto='CE22-'||x.nome
 loop
   insert into subappaltatori(company_id,ragione_sociale) values(a,'Prova '||r.nome) returning id into d;
   -- Il trigger degli affidamenti riutilizza la squadra preesistente tramite la FK.
   update external_teams e set subappaltatore_id=d,vat_rate=0 from order_external_teams t
     where e.id=t.external_team_id and e.company_id=a and t.order_id=o and t.phase_id=r.fase;
   if not found then raise exception 'Squadra mancante'; end if;
   update subappaltatori_sicurezza set campo_subappaltatore_id=d where company_id=a and id=r.scheda;
   insert into order_work_phase_voci(company_id,order_id,phase_id,descrizione,origine,origine_id,quantita,unita,importo,costo_manodopera,costo_materiali)
     values(a,o,r.fase,r.nome,'preventivo',gen_random_uuid(),r.q,r.um,r.ricavo,r.costo/r.q,0) returning id into v;
   update order_work_phases set importo_venduto=r.ricavo where id=r.fase and order_id=o;
   insert into subappalto_affidamenti(company_id,order_id,voce_id,subappaltatore_id,contratto_id,quantita,prezzo_unitario,comprende,stato)
     values(a,o,v,d,r.contratto,r.q,r.costo/r.q,'fornitura_e_posa','a_contratto');
   -- Budget originario CE22, distinto dal prezzo della ditta.
   update order_external_teams t set cost_preventivo=b.budget from subappalto_confronti b
     where b.contratto_id=r.contratto and b.versione=1 and t.order_id=o and t.phase_id=r.fase;
   n:=n+1; s:=s+r.ricavo-r.costo;
 end loop;
 if n<>6 or s<>35000 then raise exception 'Riparto CE22 non coerente'; end if;
end$$;
