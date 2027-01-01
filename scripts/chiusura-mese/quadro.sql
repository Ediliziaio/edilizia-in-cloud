-- Dopo integrita.sql. Registro di controllo distinto dalle scritture fiscali.
begin;
set local lock_timeout='3s';
create table if not exists private.prove_mese(
 azienda uuid not null, periodo date not null, versione integer not null,
 autore uuid not null, quando timestamptz not null default now(), motivo text not null,
 dati jsonb not null,primary key(azienda,periodo,versione)
);
revoke all on private.prove_mese from public,anon,authenticated,service_role;

create or replace function public.eic_controllo_mese(p_company uuid,p_mese date,
 p_dati jsonb default null,p_versione int default null,p_motivo text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare fine date:= (p_mese+interval '1 month')::date; v int; ultimo jsonb; storico jsonb; chiuso boolean;
begin
 if auth.uid() is null or public.utente_bloccato() is not false
 or not exists(select from public.companies where id=p_company and titolare_user_id=auth.uid())
 or public.contabilita_puo_leggere(p_company) is not true then raise exception 'Solo titolare autorizzato' using errcode='42501';end if;
 perform private.bank_operativa_access(p_company,p_dati is not null);
 if p_mese is null or extract(day from p_mese)<>1 or extract(year from p_mese) not between 2000 and 2100 then raise exception 'Periodo non valido';end if;
 if p_dati is not null then
   if public.contabilita_puo_scrivere(p_company) is not true then raise exception 'Sola lettura' using errcode='42501';end if;
   perform pg_advisory_xact_lock(hashtextextended(p_company::text||p_mese::text,6123));
   perform 1 from public.contabilita_esercizi where company_id=p_company and anno=extract(year from p_mese) for update;
 end if;
 select exists(select from public.contabilita_esercizi where company_id=p_company and anno=extract(year from p_mese)
    and (chiuso_il is not null or stampato_fino_al>=p_mese)) into chiuso;
 select versione,dati into v,ultimo from private.prove_mese where azienda=p_company and periodo=p_mese order by versione desc limit 1;
 v:=coalesce(v,0);
 if p_dati is not null then
   if chiuso or p_versione is distinct from v then raise exception 'Periodo protetto o versione cambiata. Ricarica.';end if;
   if jsonb_typeof(p_dati) is distinct from 'object' or octet_length(p_dati::text)>1000000
    or p_dati->>'azienda' is distinct from p_company::text or p_dati->>'periodo' is distinct from to_char(p_mese,'YYYY-MM')
    or exists(select from unnest(array['regole','paghe','eventi','tributi','ricevute','cantieri','ore','debiti','denunce']) k where jsonb_typeof(p_dati->k) is distinct from 'array')
    or jsonb_typeof(p_dati->'cassa') is distinct from 'number'
    or jsonb_typeof(p_dati->'conti') is distinct from 'array' or coalesce(length(trim(p_motivo)),0) not between 8 and 240
   then raise exception 'Verifica fascicolo, periodo e motivazione';end if;
   if ultimo is distinct from p_dati then
     if exists(select from jsonb_to_recordset(p_dati->'paghe') x(persona uuid,busta uuid)
      where not exists(select from public.hr_cedolini h where h.id=x.busta and h.employee_id=x.persona and h.company_id=p_company and h.anno=extract(year from p_mese) and h.mese=extract(month from p_mese)))
     or exists(select from jsonb_to_recordset(p_dati->'tributi') x(id uuid)
      where not exists(select from public.f24_entries t where t.id=x.id and t.company_id=p_company and t.anno=extract(year from p_mese) and t.mese=extract(month from p_mese)))
     or exists(select from jsonb_to_recordset(p_dati->'cantieri') x(ordine uuid)
      where not exists(select from public.orders o where o.id=x.ordine and o.company_id=p_company))
     then raise exception 'Riferimenti non disponibili nel periodo';end if;
     -- Riferimenti bancari e protocolli appartengono a una sola competenza.
     perform pg_advisory_xact_lock(hashtextextended(p_company::text,6124));
     if exists(
       select from private.prove_mese a cross join lateral jsonb_array_elements(a.dati->'regole') r
       join jsonb_array_elements(p_dati->'regole') n on n->>'versione'=r->>'versione' and n<>r
       where a.azienda=p_company
     ) then raise exception 'Regola contrattuale modificata. Assegna una nuova versione';end if;
     if exists(
       select from jsonb_array_elements(p_dati->'regole') r
       group by r->>'versione' having count(*)>1 or nullif(trim(r->>'versione'),'') is null
     ) then raise exception 'Versione contrattuale assente o duplicata';end if;
     if exists(
       with altre as (select distinct on(periodo) dati from private.prove_mese
         where azienda=p_company and periodo<>p_mese order by periodo,versione desc)
       select from altre a cross join lateral jsonb_array_elements(a.dati->'ricevute') r
       join jsonb_array_elements(p_dati->'ricevute') n on n->>'ente'=r->>'ente' and n->>'protocollo'=r->>'protocollo'
       union all
       select from altre a cross join lateral jsonb_array_elements(a.dati->'eventi') e
       join jsonb_array_elements(p_dati->'eventi') n on n->>'conto'=e->>'conto' and n->>'id'=e->>'id'
     ) then raise exception 'Protocollo o movimento già assegnato a un altro mese';end if;
     v:=v+1;
     insert into private.prove_mese(azienda,periodo,versione,autore,motivo,dati) values(p_company,p_mese,v,auth.uid(),trim(p_motivo),p_dati);
     -- Solo saldi attestati, alla data esatta e su conti dell'azienda. Ogni versione conserva il dato precedente.
     delete from private.saldi_documentati where azienda=p_company and giorno=fine-1 and fonte like 'Fascicolo %';
     insert into private.saldi_documentati(azienda,conto,giorno,valuta,saldo,fonte,autore)
     select p_company,a.id,fine-1,a.currency,x.estratto/100.0,'Fascicolo '||v||' · '||x.fonte,auth.uid()
     from jsonb_to_recordset(p_dati->'conti') x(id uuid,estratto bigint,fonte text,valuta text)
     join public.bank_accounts a on a.company_id=p_company and a.id=x.id and a.currency=x.valuta
     where length(trim(x.fonte)) between 3 and 120 and x.estratto is not null;
     if (select count(*) from private.saldi_documentati where azienda=p_company and giorno=fine-1 and fonte like 'Fascicolo %')<>jsonb_array_length(p_dati->'conti')
       then raise exception 'Conto, fonte o valuta non validi';end if;
     ultimo:=p_dati;
   end if;
 end if;
 select coalesce(jsonb_agg(to_jsonb(s) order by versione desc),'[]') into storico from
 (select versione,quando,motivo from private.prove_mese where azienda=p_company and periodo=p_mese order by versione desc limit 20) s;
 return jsonb_build_object('azienda',p_company,'periodo',to_char(p_mese,'YYYY-MM'),'versione',v,'dati',ultimo,'storico',storico,'chiuso',chiuso,
 'precedente',(select jsonb_build_object('periodo',dati->>'periodo','debiti',dati->'debiti','paghe',
    (select coalesce(jsonb_agg(jsonb_build_object('persona',p->>'persona','rapporto',p->>'rapporto','tipo',p->>'tipo','netto',p->'netto')),'[]')
     from jsonb_array_elements(dati->'paghe') p))
   from private.prove_mese where azienda=p_company and periodo=(p_mese-interval '1 month')::date order by versione desc limit 1),
 'banca',public.contabilita_quadratura_banca(p_company,fine-1),
 'libri',(select jsonb_build_object('numero',count(*),'dare',coalesce(sum(d),0),'avere',coalesce(sum(a),0),'errate',count(*) filter(where d<>a or d is null or a is null)) from
    (select s.id,sum(r.dare) d,sum(r.avere) a from public.contabilita_scritture s left join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=p_company
     where s.company_id=p_company and s.data_registrazione>=p_mese and s.data_registrazione<fine group by s.id) z),
 'mastri',(select coalesce(jsonb_object_agg(conto_id,saldo),'{}') from
    (select r.conto_id,round(sum(r.dare-r.avere)*100) saldo from public.contabilita_scritture s join public.contabilita_righe r on r.scrittura_id=s.id and r.company_id=p_company
     where s.company_id=p_company and s.data_registrazione<fine and s.esercizio>=(select private.contabilita_anno_partenza(p_company,fine-1)) group by r.conto_id) z),
 'tfr',(select round(sum(m.importo)*100) from public.hr_paghe_movimenti m where m.company_id=p_company and m.tipo='tfr_quota' and m.storno_di is null and m.data>=p_mese and m.data<fine and not exists(select from public.hr_paghe_movimenti x where x.storno_di=m.id)),
 'attesi',(select coalesce(jsonb_agg(id order by id),'[]') from public.employees where company_id=p_company and is_active and (data_assunzione is null or data_assunzione<fine)),
 'buste',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'persona',employee_id,'tipo',mensilita,'stato',stato,'documento',documento_id,
   'netto',round(netto*100),'lordo',round(lordo*100),'contributi',round(contributi_datore*100),'dipendente',round(contributi_dipendente*100),
   'irpef',round(ritenute_irpef*100),'ore',round(ore_lavorate*100),'extra',round(ore_straordinario*100),
   'assenze',round((ore_assenza_giustificate+ore_assenza_non_giustificate)*100)) order by id),'[]')
   from public.hr_cedolini where company_id=p_company and anno=extract(year from p_mese) and mese=extract(month from p_mese)),
 'f24',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'codice',tributo_code,'importo',round(importo*100),'stato',stato,'origine',origine_prima_nota) order by id),'[]')
   from public.f24_entries where company_id=p_company and anno=extract(year from p_mese) and mese=extract(month from p_mese)),
 'ore',(select coalesce(jsonb_agg(jsonb_build_object('persona',persona,'ordine',ordine,'ore',ore)),'[]')
   from (select x->>'employee_id' persona,r.order_id ordine,round(sum((x->>'ore')::numeric)*100) ore
    from public.campo_rapportini r cross join lateral jsonb_array_elements(case when jsonb_typeof(r.presenze_registrate)='array' then r.presenze_registrate else '[]' end) x
    where r.company_id=p_company and r.stato='approvato' and r.data_lavoro>=p_mese and r.data_lavoro<fine and x->>'ore' ~ '^[0-9]+([.][0-9]+)?$'
    group by 1,2) z));
end $$;
revoke all on function public.eic_controllo_mese(uuid,date,jsonb,int,text) from public,anon,service_role;
grant execute on function public.eic_controllo_mese(uuid,date,jsonb,int,text) to authenticated;
-- Anche l'assistente deve distinguere un saldo assente da uno scarto nullo.
do $patch$
declare src text:=pg_get_functiondef('public.silvio_tool_verifica_quadrature_contabili(uuid,date,date)'::regprocedure);
begin
 if strpos(src,'Copertura bancaria incompleta')=0 then
 if strpos(src,'ELSIF abs((v_banca')=0 then raise exception 'Controllo Silvio cambiato';end if;
 execute replace(src,'ELSIF abs((v_banca',$x$ELSIF v_banca->>'differenza' is null then
 v_avvisi:=array_append(v_avvisi,'Copertura bancaria incompleta alla data. Verifica gli estratti per conto e valuta.');
 ELSIF abs((v_banca$x$);
 end if;
end $patch$;
commit;
