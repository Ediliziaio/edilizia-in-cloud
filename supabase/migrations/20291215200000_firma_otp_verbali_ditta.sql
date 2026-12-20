set local lock_timeout='4s';
alter table public.signature_requests
  add column confronto_sal_ditta_id uuid references public.confronto_sal_ditta(id),
  drop constraint signature_requests_tipo_documento_check,
  add constraint signature_requests_tipo_documento_check check(tipo_documento in
    ('order','quote','sessione','odv','fv','subappalto','rendiconto','sal','verbale_sub')),
  add constraint firma_verbale_tipo check((tipo_documento is not distinct from 'verbale_sub')=(confronto_sal_ditta_id is not null));
create unique index firma_verbale_aperta on public.signature_requests(confronto_sal_ditta_id)
 where confronto_sal_ditta_id is not null and status in ('pending','otp_verified','signed');

-- Le risposte alle misure restano in app. L'accettazione digitale richiede la sessione OTP.
do $patch$
declare ddl text:=pg_get_functiondef('public.confronto_sal_scrivi(uuid,text,uuid,text,text)'::regprocedure);
begin
 if strpos(ddl,'if r.verbale is not null then')=0 then raise exception 'Controllare la versione degli scambi SAL';end if;
 execute overlay(ddl placing 'if r.verbale is not null then raise exception ''Apri la firma con codice'';end if;
   ' from strpos(ddl,'if r.verbale is not null then') for strpos(ddl,'update public.confronto_sal_ditta set risposta')-strpos(ddl,'if r.verbale is not null then'));
end $patch$;

create function public.verifica_firma_verbale_ditta() returns trigger
language plpgsql security definer set search_path='' as $$
declare r public.confronto_sal_ditta%rowtype; v public.sal_sub_verbali%rowtype;
begin
 if new.confronto_sal_ditta_id is null then return new; end if;
 if tg_op='UPDATE' and old.status='signed' and new.status is distinct from old.status then raise exception 'Firma già conclusa'; end if;
 if tg_op='UPDATE' and (new.status in ('refused','expired','cancelled') or new.status is not distinct from old.status) then return new; end if;
 select * into strict r from public.confronto_sal_ditta where id=new.confronto_sal_ditta_id and ritirato is null and risposto is null for update;
 select v1.* into strict v from public.sal_sub_verbali v1
 join public.sal_subappaltatori a on a.id=v1.sal_id and a.company_id=v1.company_id and a.contratto_id=v1.contratto_id
 join public.contratti_subappalto c on c.id=v1.contratto_id and c.company_id=v1.company_id
 join public.subappaltatori_sicurezza s on s.id=c.subappaltatore_id and s.company_id=c.company_id
 join public.subappaltatori d on d.id=s.campo_subappaltatore_id and d.company_id=c.company_id
 join auth.users u on u.id=d.user_id
 where v1.id=r.verbale and v1.contratto_id=r.contratto and v1.company_id=new.company_id
 and v1.pdf_sha256=r.impronta and r.impronta=new.documento_hash and v1.accettato_il is null
 and a.stato in ('verificato','pagato') and c.stato in ('attivo','completato')
 and d.id=r.ditta and d.is_active and d.user_id=r.destinatario and lower(u.email)=lower(new.signer_email)
 and u.email_confirmed_at is not null and (u.banned_until is null or u.banned_until<now())
 and not exists(select from public.campo_avvisi_azienda where company_id=c.company_id and sub_vede_pagamenti=false)
 and (v1.snapshot->'sal'->>'importo_netto')::numeric=a.importo_netto
 and (v1.snapshot->'sal'->>'importo_lordo')::numeric=a.importo_lordo
 and v1.snapshot->'sal'->>'stato' in ('verificato','pagato')
 and not exists(select from public.sal_sub_verbali n where n.sal_id=a.id and n.created_at>v1.created_at)
 for update of v1 for share of a,c,d,s;
 if tg_op='INSERT' then
   if new.expires_at is null or new.expires_at<=now() or new.status is distinct from 'pending' or new.created_by is distinct from r.autore or new.tipo_firmatario is distinct from 'b2b'
     or new.documento_path is distinct from (new.company_id::text||'/richieste/'||new.id::text||'.pdf')
     or coalesce(length(btrim(new.signer_name)),0) not between 3 and 120 then raise exception 'Richiesta non valida';end if;
 elsif new.status='signed' then
   if old.status is distinct from 'otp_verified' or old.sessione_firma_hash is null or old.sessione_firma_scadenza is null
      or old.sessione_firma_scadenza<=now() or old.expires_at is null or old.expires_at<=now() or new.signed_at is null
      or new.documento_hash_firma is distinct from r.impronta then raise exception 'Verifica del codice o del PDF non valida';end if;
   update public.sal_sub_verbali set accettato_il=(new.signed_at at time zone 'Europe/Rome')::date,
     accettato_da=new.signer_name,accettazione_modo='portale',accettazione_registrata_da=r.destinatario,accettazione_registrata_il=now()
     where id=v.id;
   update public.confronto_sal_ditta set risposta=new.signer_name,risposto=new.signed_at where id=r.id;
 end if;
 return new;
end $$;
revoke all on function public.verifica_firma_verbale_ditta() from public,anon,authenticated;
create trigger verifica_firma_verbale_ditta before insert or update of status on public.signature_requests
 for each row when (new.confronto_sal_ditta_id is not null) execute function public.verifica_firma_verbale_ditta();

create function public.ritiro_firma_verbale_ditta() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.signature_requests set status='cancelled' where confronto_sal_ditta_id=new.id and status in ('pending','otp_verified');
 return new;
end $$;
revoke all on function public.ritiro_firma_verbale_ditta() from public,anon,authenticated;
create trigger ritiro_firma_verbale_ditta after update of ritirato on public.confronto_sal_ditta
 for each row when (new.ritirato is not null and new.verbale is not null) execute function public.ritiro_firma_verbale_ditta();

-- L'accettazione firmata non si rimuove o riscrive come una registrazione cartacea.
create function public.proteggi_verbale_firmato_ditta() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.confronto_sal_ditta r join public.signature_requests f on f.confronto_sal_ditta_id=r.id
   where r.verbale=old.id and f.status='signed') then raise exception 'Il verbale è già firmato con codice';end if;
 return new;
end $$;
revoke all on function public.proteggi_verbale_firmato_ditta() from public,anon,authenticated;
create trigger proteggi_verbale_firmato_ditta before update of accettato_il,accettato_da,accettazione_modo on public.sal_sub_verbali
 for each row execute function public.proteggi_verbale_firmato_ditta();

-- Stato esposto solo con le autorizzazioni della lettura originale.
do $stato$
declare ddl text:=pg_get_functiondef('public.confronti_sal_app(uuid,boolean)'::regprocedure);
begin
 if strpos(ddl,'''sha'',r.impronta')=0 then raise exception 'Formato scambi inatteso';end if;
 execute replace(ddl,'''sha'',r.impronta',$campo$'sha',r.impronta,'firma',
 (select case when f.status in ('pending','otp_verified') and f.expires_at<=now() then 'expired' else f.status end
  from public.signature_requests f where f.confronto_sal_ditta_id=r.id order by f.created_at desc limit 1)$campo$);
end $stato$;
create index firme_confronto_sal_storico on public.signature_requests(confronto_sal_ditta_id,created_at desc) where confronto_sal_ditta_id is not null;

-- Il client non può impostare lo stato OTP o cambiare i riferimenti di queste richieste.
create policy verbale_ditta_insert_server on public.signature_requests as restrictive for insert to authenticated,anon
 with check (confronto_sal_ditta_id is null);
create policy verbale_ditta_update_server on public.signature_requests as restrictive for update to authenticated,anon
 using (confronto_sal_ditta_id is null) with check (confronto_sal_ditta_id is null);
create policy verbale_ditta_delete_server on public.signature_requests as restrictive for delete to authenticated,anon
 using (confronto_sal_ditta_id is null);
