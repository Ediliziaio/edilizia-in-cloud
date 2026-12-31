-- Nessuna immagine né prompt nel registro. Listino disabilitato finché non approvato.
create table public.planimetria_clip_cinema (
 id uuid primary key default gen_random_uuid(), chiave uuid not null unique,
 company_id uuid not null references public.companies(id) on delete cascade,
 pianta uuid not null references public.planimetrie(id) on delete cascade,
 versione integer not null check(versione>0), autore uuid not null,
 modello text not null check(modello in ('seedance-2.6','seedance-2.6-flash')),
 crediti integer not null check(crediti between 0 and 100),
 stato text not null default 'invio' check(stato in ('invio','attesa','completato','incerto','fallito')),
 polling text, creato timestamptz not null default now()
);
create unique index clip_prova_unica on public.planimetria_clip_cinema(company_id,modello) where crediti=0;
create unique index clip_attiva on public.planimetria_clip_cinema(company_id,pianta,modello) where stato in ('invio','attesa','incerto');
alter table public.planimetria_clip_cinema enable row level security;
revoke all on public.planimetria_clip_cinema from public,anon,authenticated;
grant select,insert,update on public.planimetria_clip_cinema to service_role;
create function public.prenota_clip_cinema(azienda uuid,utente uuid,documento uuid,revisione integer,motore text,prezzo integer,richiesta uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare esito json; sessione uuid:=gen_random_uuid();
begin
 if not exists(select 1 from public.planimetrie where id=documento and company_id=azienda and versione_corrente=revisione and deleted_at is null and stato<>'archiviata' for share) then raise exception 'versione'; end if;
 insert into public.planimetria_clip_cinema(id,chiave,company_id,autore,pianta,versione,modello,crediti)
 values(sessione,richiesta,azienda,utente,documento,revisione,motore,prezzo);
 if prezzo>0 then
   if not exists(select 1 from public.render_credits where company_id=azienda and balance>=prezzo and unlimited is not true for update) then raise exception 'saldo'; end if;
   for i in 1..prezzo loop
    esito:=public.deduct_render_credit_v3(azienda,sessione,utente,jsonb_build_object('origine','planimetria_video','modello',motore));
    if esito->>'status' is distinct from 'ok' or esito->>'ledger_id' is null then raise exception 'saldo';end if;
   end loop;
 end if;
 return sessione;
end;$$;
create function public.annulla_clip_cinema(clip uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare r public.planimetria_clip_cinema;
begin
 update public.planimetria_clip_cinema set stato='fallito' where id=clip and stato in ('invio','attesa','incerto') returning * into r;
 if found and r.crediti>0 then perform public.refund_render_credit_all(r.company_id,r.id,jsonb_build_object('origine','planimetria_video'));end if;
end;$$;
revoke all on function public.prenota_clip_cinema(uuid,uuid,uuid,integer,text,integer,uuid),public.annulla_clip_cinema(uuid) from public,anon,authenticated;
grant execute on function public.prenota_clip_cinema(uuid,uuid,uuid,integer,text,integer,uuid),public.annulla_clip_cinema(uuid) to service_role;
