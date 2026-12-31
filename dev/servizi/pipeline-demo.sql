-- Solo database locale di prova. Nessun recapito o identificativo reale.
begin;
do $$
declare
 imp uuid:='10000000-0000-4000-8000-000000000001';
 operatore uuid:='c24de8c5-757f-48d4-88bb-d0cfc6cc5a98';
 pipeline uuid:='a2b36fd5-5000-4000-a000-000000000001';
 fase uuid; contatto uuid; r record; i int;
 fasi text[]:=array['Nuovo contatto','Sopralluogo','Preventivo inviato','Trattativa'];
begin
 if not exists(select from companies where id=imp and name='Cantieri Verdi' and sector in ('altro','serramenti')) or not exists(select from profiles where id=operatore and company_id=imp) then raise exception 'Impresa demo assente'; end if;
 if exists(select from marketing_pipelines where id=pipeline) then return;end if;
 update companies set sector='serramenti' where id=imp;
 insert into platform_feature_flags(key,name) values('preventivi_crm','Preventivi') on conflict do nothing;
 insert into company_feature_overrides(company_id,feature_key,is_enabled,access_level,override_reason) values(imp,'preventivi_crm',true,'enabled','Collaudo locale servizi') on conflict do nothing;
 insert into marketing_pipelines(id,company_id,name,position) values(pipeline,imp,'Serramenti · Demo',0);
 for i in 1..4 loop
 insert into marketing_pipeline_stages(pipeline_id,company_id,name,position,win_probability) values(pipeline,imp,fasi[i],i-1,i*20) returning id into fase;
 for r in select * from (values
 (1,'Elisa','Riva','6 finestre in PVC',5900,'Fissare il sopralluogo'),
 (1,'Luca','Costa','Portoncino di ingresso',2800,'Verificare le misure'),
 (2,'Chiara','Ferri','Infissi per villa a schiera',14800,'Rilevare le misure'),
 (2,'Andrea','Villa','Scorrevole per terrazzo',4600,'Controllare la soglia'),
 (3,'Giulia','Fontana','9 serramenti in alluminio',12400,'Confermare le finiture'),
 (3,'Marco','Conti','Finestre con triplo vetro',8100,'Richiamare il cliente'),
 (4,'Sara','Greco','Sostituzione infissi e persiane',16500,'Concordare la data di posa')
 ) x(n,nome,cognome,lavoro,importo,azione) where n=i loop
 insert into marketing_contacts(company_id,first_name,last_name,assigned_to,created_by) values(imp,r.nome,r.cognome,operatore,operatore) returning id into contatto;
 insert into marketing_opportunities(company_id,contact_id,pipeline_id,stage_id,name,value,probability,assigned_to,created_by,next_action,notes)
 values(imp,contatto,pipeline,fase,r.lavoro,r.importo,20*i,operatore,operatore,r.azione,'Opportunità di esempio · Nessun cliente reale');
 end loop;
 end loop;
end $$;
commit;
