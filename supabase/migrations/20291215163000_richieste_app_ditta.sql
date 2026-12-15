-- Nessuna lettura diretta del fascicolo da parte della ditta.
create table public.scambi_documenti_ditta (
  id bigint generated always as identity primary key,
  evidenza uuid not null references public.sicurezza_fascicolo(id),
  scheda uuid not null references public.subappaltatori_sicurezza(id),
  ditta uuid not null references public.subappaltatori(id),
  destinatario uuid not null,
  autore uuid not null,
  titolo text not null,
  termine date,
  stato text not null check (stato in ('pubblicata','consegnata','integrazione','accettata','ritirata')),
  messaggio text check(length(messaggio)<=500),
  documento uuid unique references public.subappaltatori_documenti(id),
  creato timestamptz not null default now()
);
create index scambi_doc_evidenza on public.scambi_documenti_ditta(evidenza,id desc);
create index scambi_doc_ditta on public.scambi_documenti_ditta(ditta,destinatario);
alter table public.scambi_documenti_ditta enable row level security;
revoke all on public.scambi_documenti_ditta from public, anon, authenticated;

create function public.scambi_ditta(p_id uuid,p_app boolean)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object(
   'id',x.id::text,'evidenza',x.evidenza,'titolo',x.titolo,'termine',x.termine,
   'stato',x.stato,'messaggio',x.messaggio,'documento',x.documento,'creato',x.creato,
   'percorso',case when not p_app then doc.storage_path end
 ) order by x.id desc),'[]'::jsonb)
 from public.scambi_documenti_ditta x
 join public.sicurezza_fascicolo f on f.id=x.evidenza and f.subappaltatore_id=x.scheda
 join public.subappaltatori_sicurezza s on s.id=x.scheda and s.company_id=f.company_id
 join public.subappaltatori d on d.id=x.ditta and d.company_id=f.company_id
 left join public.subappaltatori_documenti doc on doc.id=x.documento and doc.company_id=f.company_id and doc.subappaltatore_id=d.id
 where not public.utente_bloccato() and (
 (p_app and d.id=p_id and s.campo_subappaltatore_id=d.id and d.is_active is true
   and x.destinatario=auth.uid() and d.user_id=auth.uid())
 or (not p_app and s.id=p_id and public.has_permission_for_company(auth.uid(),'can_view_sicurezza_cantiere',s.company_id))
 );
$$;

create function public.scambio_ditta_scrivi(p_evidenza uuid,p_stato text,p_precedente text,p_documento uuid,p_messaggio text,p_scheda uuid,p_destinatario uuid,p_file text,p_titolo text)
returns void language plpgsql security definer set search_path='' as $$
declare
 f public.sicurezza_fascicolo%rowtype;
 d public.subappaltatori%rowtype;
 ultimo public.scambi_documenti_ditta%rowtype;
 uid uuid := auth.uid();
begin
 if to_regprocedure('private.commercial_rpc_assert_legacy(uuid,uuid[])') is not null then
   perform private.commercial_rpc_assert_legacy(null::uuid,array[]::uuid[]);
 end if;
 if uid is null or public.utente_bloccato() is not false then raise exception 'Accesso non disponibile'; end if;
 select * into f from public.sicurezza_fascicolo where id=p_evidenza for update;
 if not found or f.subappaltatore_id is null then raise exception 'Richiesta non disponibile'; end if;
 select * into ultimo from public.scambi_documenti_ditta where evidenza=f.id order by id desc limit 1;
 if ultimo.id::text is distinct from p_precedente then raise exception 'Stato cambiato. Aggiorna la richiesta.'; end if;
 select a.* into d from public.subappaltatori_sicurezza s join public.subappaltatori a
 on s.campo_subappaltatore_id=a.id and s.company_id=a.company_id
 where s.id=f.subappaltatore_id and s.company_id=f.company_id for share of a,s;
 if p_stato='consegnata' then
   if d.id is null or d.user_id is distinct from uid or d.is_active is not true or d.id is distinct from ultimo.ditta
      or ultimo.destinatario is distinct from uid or ultimo.scheda is distinct from f.subappaltatore_id
      or ultimo.stato not in ('pubblicata','integrazione') or f.stato not in ('richiesto','integrazione')
      or not exists(select 1 from public.subappaltatori_documenti a where a.id=p_documento
        and a.company_id=f.company_id and a.subappaltatore_id=d.id and a.uploaded_by=uid
        and a.status='active' and a.storage_path like f.company_id::text||'/'||d.id::text||'/%'
        and exists(select 1 from storage.objects o where o.bucket_id='subappaltatori-documenti' and o.name=a.storage_path))
      then raise exception 'Consegna non disponibile'; end if;
 else
   if public.has_permission_for_company(uid,'can_view_sicurezza_cantiere',f.company_id) is not true
     or public.utente_sola_lettura(f.company_id) is not false or p_scheda is distinct from f.subappaltatore_id
     or p_documento is not null then raise exception 'Operazione non consentita'; end if;
   if p_stato='ritirata' and ultimo.stato in ('pubblicata','integrazione','consegnata') then
     update public.sicurezza_fascicolo set stato='da_richiedere' where id=f.id and stato in ('richiesto','integrazione') and file_path is null;
     d.id:=ultimo.ditta; d.user_id:=ultimo.destinatario;
   else
     if d.user_id is null or d.is_active is not true or d.user_id is distinct from p_destinatario
       or d.user_id=uid then raise exception 'Controlla il destinatario'; end if;
     if p_stato='pubblicata' and (ultimo.id is null or ultimo.stato='ritirata')
       and f.stato in ('da_richiedere','richiesto','integrazione') and f.file_path is null and f.titolo=p_titolo then
       update public.sicurezza_fascicolo set stato='richiesto' where id=f.id;
     elsif p_stato in ('integrazione','accettata') and ultimo.stato='consegnata'
       and d.id=ultimo.ditta and d.user_id=ultimo.destinatario and f.stato in ('richiesto','integrazione') then
       if p_stato='integrazione' and nullif(btrim(p_messaggio),'') is null then raise exception 'Indica cosa integrare'; end if;
       if p_stato='accettata' then
         if f.file_path is not null or p_file is null or p_file not like f.company_id::text||'/'||f.id::text||'/%'
           or not exists(select 1 from storage.objects where bucket_id='fascicoli-cantiere' and name=p_file)
           then raise exception 'File del fascicolo non disponibile'; end if;
         update public.sicurezza_fascicolo set stato='ricevuto',file_path=p_file,file_name=split_part(p_file,'/',3) where id=f.id;
       else
         update public.sicurezza_fascicolo set stato='integrazione' where id=f.id;
       end if;
     else raise exception 'Passaggio non disponibile'; end if;
   end if;
 end if;
 insert into public.scambi_documenti_ditta(evidenza,scheda,ditta,destinatario,autore,titolo,termine,stato,messaggio,documento)
 values(f.id,f.subappaltatore_id,d.id,d.user_id,uid,
   case when p_stato='pubblicata' then f.titolo else ultimo.titolo end,
   case when p_stato='pubblicata' then f.termine else ultimo.termine end,
   p_stato,nullif(btrim(p_messaggio),''),p_documento);
end $$;
revoke all on function public.scambi_ditta(uuid,boolean), public.scambio_ditta_scrivi(uuid,text,text,uuid,text,uuid,uuid,text,text) from public,anon;
grant execute on function public.scambi_ditta(uuid,boolean), public.scambio_ditta_scrivi(uuid,text,text,uuid,text,uuid,uuid,text,text) to authenticated;
