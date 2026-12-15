-- Invio esplicito, solo al referente corrente. Nessun allegato ZIP o accesso alle tabelle interne.
create table public.confronto_sal_ditta(
 id uuid primary key default gen_random_uuid(),
 contratto uuid not null references public.contratti_subappalto,
 destinatario uuid not null, ditta uuid not null references public.subappaltatori,
 autore uuid not null, creato timestamptz not null default now(),
 misura uuid references public.subappalto_misure, verbale uuid references public.sal_sub_verbali,
 titolo text not null, testo text not null check(length(testo) between 3 and 600),
 impronta text, risposta text check(length(risposta) between 2 and 120),
 risposto timestamptz, ritirato timestamptz,
 check(num_nonnulls(misura,verbale)=1)
);
create unique index confronto_sal_pdf on public.confronto_sal_ditta(verbale) where ritirato is null;
create unique index confronto_sal_misura on public.confronto_sal_ditta(misura) where ritirato is null and risposto is null;
create index confronto_sal_contratto on public.confronto_sal_ditta(contratto);
alter table public.confronto_sal_ditta enable row level security;
revoke all on public.confronto_sal_ditta from public,anon,authenticated;

create function public.confronti_sal_app(p_contratto uuid,p_app boolean) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'titolo',r.titolo,'testo',r.testo,'misura',r.misura,
 'verbale',r.verbale,'sha',r.impronta,'risposta',r.risposta,'data',r.risposto,'ritirato',r.ritirato,
 'path',case when p_app and r.ritirato is null then v.pdf_path end) order by r.creato desc),'[]'::jsonb)
 from public.confronto_sal_ditta r
 join public.contratti_subappalto c on c.id=r.contratto
 join public.subappaltatori_sicurezza s on s.id=c.subappaltatore_id and s.company_id=c.company_id
 left join public.sal_sub_verbali v on v.id=r.verbale and v.company_id=c.company_id and v.pdf_sha256=r.impronta
 where c.id=p_contratto and auth.uid() is not null and not public.utente_bloccato() and (
 (not p_app and public.has_permission_for_company(auth.uid(),'can_view_subappaltatori_amministrazione',c.company_id)
 and public.puo_vedere_costi(auth.uid(),c.company_id))
 or (p_app and r.ritirato is null and c.stato in ('attivo','completato') and r.destinatario=auth.uid()
 and coalesce((select sub_vede_pagamenti from public.campo_avvisi_azienda where company_id=c.company_id),true)
 and exists(select from public.subappaltatori d where d.id=r.ditta and d.id=s.campo_subappaltatore_id and d.company_id=c.company_id and d.user_id=auth.uid() and d.is_active)));
$$;

create function public.pdf_verbale_condiviso(p_path text) returns boolean language plpgsql stable security definer set search_path='' as $$
declare c uuid;
begin
 select contratto_id into c from public.sal_sub_verbali where pdf_path=p_path and pdf_path=company_id::text||'/'||sal_id::text||'/'||id::text||'.pdf';
 return c is not null and public.confronti_sal_app(c,true) @> jsonb_build_array(jsonb_build_object('path',p_path));
end $$;
create policy verbale_pdf_ditta on storage.objects for select to authenticated
 using (bucket_id='verbali-sal-sub' and public.pdf_verbale_condiviso(name));

create function public.confronto_sal_scrivi(p_contratto uuid,p_azione text,p_id uuid,p_testo text,p_sha text)
returns void language plpgsql security definer set search_path='' as $$
declare c public.contratti_subappalto%rowtype; d public.subappaltatori%rowtype;
 r public.confronto_sal_ditta%rowtype; titolo_riga text; uid uuid:=auth.uid();
begin
 if uid is null or public.utente_bloccato() is not false then raise exception 'Accesso non disponibile';end if;
 perform private.commercial_rpc_assert_legacy(null::uuid,array[p_contratto,p_id]);
 select * into strict c from public.contratti_subappalto where id=p_contratto for share;
 if public.utente_sola_lettura(c.company_id) is not false then raise exception 'Sola lettura';end if;
 if p_azione='rispondi' then
   select * into strict r from public.confronto_sal_ditta where id=p_id and contratto=c.id and ritirato is null and risposto is null for update;
   if p_testo is null or not public.confronti_sal_app(c.id,true) @> jsonb_build_array(jsonb_build_object('id',r.id)) then raise exception 'Richiesta non disponibile';end if;
   if r.verbale is not null then
     update public.sal_sub_verbali v set accettato_il=(now() at time zone 'Europe/Rome')::date,accettato_da=btrim(p_testo),
       accettazione_modo='portale',accettazione_registrata_da=uid,accettazione_registrata_il=now()
     from public.sal_subappaltatori a where v.id=r.verbale and a.id=v.sal_id and a.company_id=c.company_id
     and a.contratto_id=c.id and v.accettato_il is null and v.pdf_sha256=p_sha and p_sha=r.impronta
     and a.stato in ('verificato','pagato') and (v.snapshot->'sal'->>'importo_netto')::numeric=a.importo_netto
     and (v.snapshot->'sal'->>'importo_lordo')::numeric=a.importo_lordo
     and not exists(select from public.sal_sub_verbali n where n.sal_id=a.id and n.created_at>v.created_at);
     if not found then raise exception 'Verbale cambiato o già accettato';end if;
   end if;
   update public.confronto_sal_ditta set risposta=btrim(p_testo),risposto=now() where id=r.id;
   return;
 end if;
 perform public.subappalto_lavori_autorizza(c.company_id);
 if p_azione='ritira' then
   update public.confronto_sal_ditta set ritirato=now() where id=p_id and contratto=c.id and risposto is null and ritirato is null;
   if not found then raise exception 'Richiesta cambiata';end if;
   return;
 end if;
 select a.* into d from public.subappaltatori_sicurezza s join public.subappaltatori a on a.id=s.campo_subappaltatore_id and a.company_id=c.company_id
 where s.id=c.subappaltatore_id and s.company_id=c.company_id and a.is_active for share of s,a;
 if d.user_id is null or d.user_id=uid or c.stato not in ('attivo','completato') or exists(select from public.campo_avvisi_azienda where company_id=c.company_id and sub_vede_pagamenti=false)
 then raise exception 'Verifica account della ditta, contratto e visibilità dei pagamenti';end if;
 if p_azione='misura' then
   select left(x->>'descrizione',180)||' · '||to_char(m.data_rilievo,'DD/MM/YYYY') into titolo_riga
   from public.subappalto_misure m join public.subappalto_quadri_lavori q on q.id=m.quadro_id and q.company_id=c.company_id
   cross join lateral jsonb_array_elements(q.voci) x where m.id=p_id and m.contratto_id=c.id and m.company_id=c.company_id
   and m.stato<>'annullata' and x->>'id'=m.voce_id::text;
 elsif p_azione='verbale' then
   select 'Verbale SAL #'||a.numero_sal into titolo_riga from public.sal_sub_verbali v join public.sal_subappaltatori a on a.id=v.sal_id
   where v.id=p_id and v.contratto_id=c.id and v.company_id=c.company_id and v.accettato_il is null and v.pdf_sha256=p_sha
   and a.company_id=c.company_id and a.contratto_id=c.id and a.stato in ('verificato','pagato') and v.snapshot->'sal'->>'stato' in ('verificato','pagato')
   and not exists(select from public.sal_sub_verbali n where n.sal_id=a.id and n.created_at>v.created_at) for share of v,a;
 end if;
 if titolo_riga is null then raise exception 'Verifica la misura o la versione del verbale';end if;
 insert into public.confronto_sal_ditta(contratto,ditta,destinatario,autore,misura,verbale,titolo,testo,impronta)
 values(c.id,d.id,d.user_id,uid,case when p_azione='misura' then p_id end,case when p_azione='verbale' then p_id end,titolo_riga,btrim(p_testo),case when p_azione='verbale' then p_sha end);
end $$;
revoke all on function public.confronti_sal_app(uuid,boolean),public.pdf_verbale_condiviso(text),public.confronto_sal_scrivi(uuid,text,uuid,text,text) from public,anon;
grant execute on function public.confronti_sal_app(uuid,boolean),public.pdf_verbale_condiviso(text),public.confronto_sal_scrivi(uuid,text,uuid,text,text) to authenticated;
