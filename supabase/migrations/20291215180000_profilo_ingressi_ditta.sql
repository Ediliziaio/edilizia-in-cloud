-- Nessun abbinamento retroattivo per nome. La verifica di accesso resta al registro originale.
create table public.ingressi_operai_ditta (
 ingresso uuid primary key references public.campo_ingressi(id) on delete cascade,
 operaio uuid not null references public.subappaltatori_operai(id) on delete cascade
);
create index ingressi_per_operaio on public.ingressi_operai_ditta(operaio);
create table public.foto_operai_ditta (
 operaio uuid primary key references public.subappaltatori_operai(id) on delete cascade,
 jpeg bytea not null check(octet_length(jpeg) between 4 and 65536 and substring(jpeg from 1 for 3)=decode('ffd8ff','hex'))
);
alter table public.ingressi_operai_ditta enable row level security;
alter table public.foto_operai_ditta enable row level security;
revoke all on public.ingressi_operai_ditta,public.foto_operai_ditta from public,anon,authenticated;

create function public.ingresso_operaio_esterno(p_order_id uuid,p_operaio_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare evento uuid;
begin
 perform private.commercial_rpc_assert_legacy(null::uuid,array[p_order_id,p_operaio_id]);
 if public.utente_sola_lettura(public.get_my_company_id()) is not false then raise exception 'Sola lettura'; end if;
 evento:=public.campo_ingresso_ditta(p_order_id,p_operaio_id);
 insert into public.ingressi_operai_ditta values(evento,p_operaio_id);
 return evento;
end $$;

create function public.profilo_operaio_esterno(p_operaio uuid,p_modifica boolean default false,p_foto text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare azienda uuid; ufficio boolean; attivo boolean;
begin
 if auth.uid() is null or public.utente_bloccato() is not false then raise exception 'Accesso non disponibile';end if;
 perform private.commercial_rpc_assert_legacy(null::uuid,array[p_operaio]);
 select o.company_id,public.has_permission_for_company(auth.uid(),'can_view_sicurezza_cantiere',o.company_id),o.attivo
 into azienda,ufficio,attivo from public.subappaltatori_operai o
 join public.subappaltatori_sicurezza s on s.id=o.subappaltatore_id and s.company_id=o.company_id
 where o.id=p_operaio and (public.has_permission_for_company(auth.uid(),'can_view_sicurezza_cantiere',o.company_id)
 or exists(select from public.subappaltatori d where d.id=s.campo_subappaltatore_id and d.company_id=s.company_id
 and d.is_active and d.user_id=auth.uid() and o.attivo))
 for share of o,s;
 if not found then raise exception 'Addetto non disponibile' using errcode='42501';end if;
 if p_modifica then
   if public.utente_sola_lettura(azienda) is not false or (not attivo and p_foto is not null) then raise exception 'Modifica non disponibile';end if;
   if p_foto is null then delete from public.foto_operai_ditta where operaio=p_operaio;
   else
    if length(p_foto)>87384 then raise exception 'Foto troppo grande'; end if;
    insert into public.foto_operai_ditta values(p_operaio,decode(p_foto,'base64'))
    on conflict(operaio) do update set jpeg=excluded.jpeg;
   end if;
 end if;
 return jsonb_build_object('foto',(select replace(encode(jpeg,'base64'),chr(10),'') from public.foto_operai_ditta where operaio=p_operaio),
 'ingressi',coalesce((select jsonb_agg(x order by x.ora desc) from (
 select i.registrato_il ora,o.order_code codice from public.ingressi_operai_ditta l
 join public.campo_ingressi i on i.id=l.ingresso and i.company_id=azienda
 join public.orders o on o.id=i.order_id and o.company_id=azienda
 where l.operaio=p_operaio order by i.registrato_il desc limit 30) x),'[]'::jsonb));
end $$;
revoke all on function public.profilo_operaio_esterno(uuid,boolean,text),public.ingresso_operaio_esterno(uuid,uuid) from public,anon;
grant execute on function public.profilo_operaio_esterno(uuid,boolean,text),public.ingresso_operaio_esterno(uuid,uuid) to authenticated;
