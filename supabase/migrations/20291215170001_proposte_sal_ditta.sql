-- Mantiene l'eventuale wrapper commerciale installato sul progetto.
do $install$
declare
  body text := $ddl$create or replace function public.campo_sub_contratti()
returns jsonb
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or public.utente_bloccato() then
    raise exception 'Sessione non autorizzata.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(c order by c->>'stato', c->>'cantiere')
    from (
      select jsonb_build_object(
        'id', cs.id, 'numero', cs.numero_contratto, 'lavori', cs.descrizione_lavori, 'stato', cs.stato,
        'cantiere', concat_ws(' · ', nullif(o.order_code, ''), nullif(left(o.description, 60), '')),
        'importo', coalesce(cs.importo_contrattuale, 0) + coalesce(cs.oneri_sicurezza, 0),
        'ritenuta_pct', cs.ritenuta_garanzia_pct, 'modalita_pagamento', cs.modalita_pagamento,
        'maturato', coalesce((select sum(sa.importo_lordo) from public.sal_subappaltatori sa
                              where sa.contratto_id = cs.id and sa.company_id = cs.company_id and sa.stato in ('verificato', 'pagato')), 0),
        'pagato', coalesce((select sum(coalesce(sa.pagato_registrato, case when sa.stato = 'pagato' then sa.importo_netto else 0 end)) from public.sal_subappaltatori sa
                            where sa.contratto_id = cs.id and sa.company_id = cs.company_id and sa.stato in ('pagato','verificato')), 0),
        'da_pagare', coalesce((select sum(greatest(0,sa.importo_netto-coalesce(sa.pagato_registrato,0))) from public.sal_subappaltatori sa
                               where sa.contratto_id = cs.id and sa.company_id = cs.company_id and sa.stato = 'verificato'), 0),
        'ritenute', coalesce((select sum(sa.ritenuta_importo) from public.sal_subappaltatori sa
                              where sa.contratto_id = cs.id and sa.company_id = cs.company_id and sa.stato in ('verificato', 'pagato')), 0),
        -- Solo estremi delle fatture collegate e della stessa partita IVA.
        'fatture', coalesce((select jsonb_agg(jsonb_build_object(
            'numero', fr.numero_fattura, 'data', fr.data_fattura, 'tipo',fr.tipo_documento,
            'totale',fr.totale_documento) order by fr.data_fattura desc,fr.numero_fattura)
          from public.fatture_ricevute fr
          where fr.company_id=cs.company_id and fr.contratto_subappalto_id=cs.id
            and fr.stato <> 'rifiutata'
            and regexp_replace(upper(btrim(ss.piva)), '^IT', '') ~ '^[0-9]{11}$'
            and regexp_replace(upper(btrim(fr.cedente_piva)), '^IT', '')=regexp_replace(upper(btrim(ss.piva)), '^IT', '')), '[]'::jsonb),
        'sal', coalesce((select jsonb_agg(jsonb_build_object(
                  'numero', sa.numero_sal, 'data', sa.data_emissione, 'lordo', sa.importo_lordo,
                  'netto', sa.importo_netto,
                  'versato', coalesce(sa.pagato_registrato,case when sa.stato='pagato' then sa.importo_netto else 0 end), 'stato', sa.stato, 'pagato_il', sa.data_pagamento)
                  order by sa.numero_sal desc)
                from public.sal_subappaltatori sa where sa.contratto_id = cs.id and sa.company_id = cs.company_id), '[]'::jsonb)
      ) as c
      from public.contratti_subappalto cs
      join public.subappaltatori_sicurezza ss on ss.id = cs.subappaltatore_id
      join public.subappaltatori s on s.id = ss.campo_subappaltatore_id and s.user_id = v_uid
      left join public.orders o on o.id = cs.order_id and o.company_id = cs.company_id
      where s.is_active is true and ss.company_id = cs.company_id and cs.stato in ('attivo', 'completato')
        and cs.company_id = s.company_id
        and coalesce((select a.sub_vede_pagamenti from public.campo_avvisi_azienda a where a.company_id = cs.company_id), true)
    ) x
  ), '[]'::jsonb);
end;
$function$;$ddl$;
  wrapper text;
  target text;
begin
  select prosrc into wrapper from pg_proc where oid=to_regprocedure('public.campo_sub_contratti()');
  target := substring(wrapper from 'private[.]commercial_raw_rpc_[0-9]+');
  if target is not null then
    if not exists (select from pg_proc where oid=to_regprocedure(target||'()')
       and prosecdef and md5(prosrc)='1e4679f8f76e790653c0b2abef1f87c2') then
      raise exception 'Verificare la versione della funzione interna dei contratti';
    end if;
    body := replace(body,'public.campo_sub_contratti()',target||'()');
  elsif wrapper like '%commercial_%' then
    raise exception 'Wrapper commerciale non riconosciuto';
  end if;
  execute body;
end $install$;

revoke all on function public.campo_sub_contratti() from public, anon;
grant execute on function public.campo_sub_contratti() to authenticated;

-- Proposte separate dai movimenti contabili. Nessuna scrittura diretta dal client.
create table public.proposte_sal_ditta (
  id uuid primary key,
  contratto uuid not null references public.contratti_subappalto(id),
  ditta uuid not null references public.subappaltatori(id),
  autore uuid not null,
  periodo date not null,
  lordo numeric(14,2) not null check (lordo>0),
  lavori text not null check (length(lavori) between 3 and 1500),
  creata timestamptz not null default now(),
  esito text check (esito in ('presa_in_carico','integrazione','archiviata')),
  risposta text check (length(risposta) between 3 and 500),
  gestita_da uuid,
  gestita_il timestamptz
);
alter table public.proposte_sal_ditta enable row level security;
revoke all on public.proposte_sal_ditta from public,anon,authenticated;
create index proposte_sal_contratto on public.proposte_sal_ditta(contratto,creata desc);
create unique index proposta_sal_aperta on public.proposte_sal_ditta(contratto,ditta,periodo) where esito is null or esito='presa_in_carico';

create function public.proposte_sal_leggi(p_contratto uuid,p_app boolean)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'data',p.periodo,'lordo',p.lordo,'lavori',p.lavori,
   'esito',p.esito,'risposta',p.risposta,'creata',p.creata) order by p.creata desc),'[]'::jsonb)
 from public.proposte_sal_ditta p
 join public.contratti_subappalto c on c.id=p.contratto
 join public.subappaltatori_sicurezza s on s.id=c.subappaltatore_id and s.company_id=c.company_id
 join public.subappaltatori d on d.id=p.ditta and d.company_id=c.company_id
 where p.contratto=p_contratto and auth.uid() is not null and not public.utente_bloccato() and (
 (p_app and d.user_id=auth.uid() and p.autore=auth.uid() and d.is_active is true and s.campo_subappaltatore_id=d.id
   and c.stato in ('attivo','completato') and coalesce((select a.sub_vede_pagamenti from public.campo_avvisi_azienda a where a.company_id=c.company_id),true))
 or (not p_app and public.has_permission_for_company(auth.uid(),'can_view_subappaltatori_amministrazione',c.company_id)
 and public.puo_vedere_costi(auth.uid(),c.company_id)));
$$;

create function public.proposta_sal_invia(p_id uuid,p_contratto uuid,p_data date,p_lordo numeric,p_lavori text)
returns void language plpgsql security definer set search_path='' as $$
declare v_ditta uuid;
begin
 if to_regprocedure('private.commercial_rpc_assert_legacy(uuid,uuid[])') is not null then
   perform private.commercial_rpc_assert_legacy(null::uuid,array[]::uuid[]);
 end if;
 select d.id into v_ditta from public.contratti_subappalto c
 join public.subappaltatori_sicurezza s on s.id=c.subappaltatore_id and s.company_id=c.company_id
 join public.subappaltatori d on d.id=s.campo_subappaltatore_id and d.company_id=c.company_id
 where c.id=p_contratto and c.stato='attivo' and d.user_id=auth.uid() and d.is_active is true
 and not public.utente_bloccato() and coalesce((select a.sub_vede_pagamenti from public.campo_avvisi_azienda a where a.company_id=c.company_id),true)
 for share of c,s,d;
 if not found then raise exception 'Contratto non disponibile' using errcode='42501'; end if;
 if p_data>current_date or p_data<date '2000-01-01' or p_lordo<>round(p_lordo,2) or p_lordo::text in ('NaN','Infinity','-Infinity') then raise exception 'Data o importo non valido'; end if;
 insert into public.proposte_sal_ditta(id,contratto,ditta,autore,periodo,lordo,lavori)
 values(p_id,p_contratto,v_ditta,auth.uid(),p_data,p_lordo,btrim(p_lavori));
end $$;

create function public.proposta_sal_rispondi(p_id uuid,p_contratto uuid,p_esito text,p_risposta text,p_precedente text)
returns void language plpgsql security definer set search_path='' as $$
declare azienda uuid;
begin
 if to_regprocedure('private.commercial_rpc_assert_legacy(uuid,uuid[])') is not null then
   perform private.commercial_rpc_assert_legacy(null::uuid,array[]::uuid[]);
 end if;
 select company_id into strict azienda from public.contratti_subappalto where id=p_contratto for share;
 perform public.subappalto_lavori_autorizza(azienda);
 update public.proposte_sal_ditta set esito=p_esito,risposta=btrim(p_risposta),gestita_da=auth.uid(),gestita_il=now()
 where id=p_id and contratto=p_contratto and esito is not distinct from p_precedente
 and (esito is null or (esito='presa_in_carico' and p_esito in ('integrazione','archiviata')))
 and p_esito is not null and p_risposta is not null;
 if not found then raise exception 'Rileggi la proposta'; end if;
end $$;
revoke all on function public.proposte_sal_leggi(uuid,boolean),public.proposta_sal_invia(uuid,uuid,date,numeric,text),public.proposta_sal_rispondi(uuid,uuid,text,text,text) from public,anon;
grant execute on function public.proposte_sal_leggi(uuid,boolean),public.proposta_sal_invia(uuid,uuid,date,numeric,text),public.proposta_sal_rispondi(uuid,uuid,text,text,text) to authenticated;
